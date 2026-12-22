import type { AccessArea } from "../schema/team-config.js";
import type { PermissionSpec, PolicySpec, RoleSpec } from "./blueprints.js";

export class LumoAuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requiredScopes: string[] = [],
  ) {
    super(message);
    this.name = "LumoAuthError";
  }
}

export type Application = {
  clientId: string;
  redirectUris: string[];
  allowedOrigins: string[];
  postLogoutRedirectUris: string[];
};
export type ApplicationUrls = Omit<Application, "clientId">;

type Body = Record<string, unknown>;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

/** The part of the LumoAuth Admin API that the extension uses. */
export class LumoAuthApi {
  private readonly root: string;

  constructor(
    baseUrl: string,
    orgId: string,
    private readonly apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.root = `${baseUrl}/orgs/${encodeURIComponent(orgId)}/api/v1`;
  }

  private async request(method: string, path: string, body?: Body): Promise<Body> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.root}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `ApiKey ${this.apiKey}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        // The key must never follow a redirect to another host.
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new LumoAuthError(0, "unreachable", "LumoAuth did not answer. Try again in a moment.");
    }
    const data = (await response.json().catch(() => ({}))) as Body;
    if (!response.ok) {
      const details = (data.details ?? {}) as Body;
      throw new LumoAuthError(
        response.status,
        typeof data.error === "string" ? data.error : "error",
        typeof data.message === "string" ? data.message : `LumoAuth answered ${response.status}`,
        strings(details.required_scopes),
      );
    }
    return data;
  }

  private async data(method: string, path: string, body?: Body): Promise<Body> {
    return ((await this.request(method, path, body)).data ?? {}) as Body;
  }

  /** Which areas the key can read. Throws when it cannot manage applications at all. */
  async probe(): Promise<AccessArea[]> {
    await this.request("GET", "/admin/clients?limit=1");
    const areas: [AccessArea, string[]][] = [
      ["roles", ["/admin/roles?limit=1", "/admin/permissions?limit=1"]],
      ["rules", ["/abac/policies?limit=1"]],
      ["agents", ["/admin/agents?limit=1"]],
    ];
    const reachable = await Promise.all(
      areas.map(async ([area, paths]) => {
        try {
          await Promise.all(paths.map((path) => this.request("GET", path)));
          return area;
        } catch (error) {
          if (error instanceof LumoAuthError && error.status === 403) return null;
          throw error;
        }
      }),
    );
    return ["applications", ...reachable.filter((area) => area !== null)];
  }

  private application(data: Body): Application {
    return {
      clientId: String(data.clientId),
      redirectUris: strings(data.redirectUris),
      allowedOrigins: strings(data.allowedOrigins),
      postLogoutRedirectUris: strings(data.postLogoutRedirectUris),
    };
  }

  async getApplication(clientId: string): Promise<Application | null> {
    try {
      return this.application(await this.data("GET", `/admin/clients/${encodeURIComponent(clientId)}`));
    } catch (error) {
      if (error instanceof LumoAuthError && error.status === 404) return null;
      throw error;
    }
  }

  /** A public client with PKCE: no secret has to be stored anywhere. */
  async createApplication(name: string, urls: ApplicationUrls): Promise<Application> {
    return this.application(
      await this.data("POST", "/admin/clients", {
        name,
        isConfidential: false,
        requiresPkce: true,
        accessTokenFormat: "jwt",
        grantTypes: ["authorization_code", "refresh_token"],
        scopes: ["openid", "profile", "email", "offline_access"],
        ...urls,
      }),
    );
  }

  async updateApplication(clientId: string, urls: ApplicationUrls): Promise<Application> {
    return this.application(await this.data("PATCH", `/admin/clients/${encodeURIComponent(clientId)}`, urls));
  }

  async deleteApplication(clientId: string): Promise<void> {
    await this.ignore(404, () => this.request("DELETE", `/admin/clients/${encodeURIComponent(clientId)}`));
  }

  /** Returns false when the permission was there already. */
  async ensurePermission(permission: PermissionSpec): Promise<boolean> {
    return this.ignore(409, () => this.request("POST", "/admin/permissions", { ...permission }));
  }

  /** Creates the role, or adds the missing permissions to it. Never takes one away. */
  async ensureRole(role: RoleSpec): Promise<boolean> {
    if (await this.ignore(409, () => this.request("POST", "/admin/roles", { ...role }))) return true;
    const path = `/admin/roles/${encodeURIComponent(role.slug)}`;
    const existing = await this.data("GET", path);
    const held = Array.isArray(existing.permissions)
      ? existing.permissions.map((permission: Body) => String(permission.slug))
      : [];
    const missing = role.permissions.filter((slug) => !held.includes(slug));
    if (missing.length > 0) {
      await this.request("PUT", `${path}/permissions`, { permissions: [...held, ...missing] });
    }
    return false;
  }

  async assignRole(roleSlug: string, email: string): Promise<void> {
    await this.request("POST", `/admin/roles/${encodeURIComponent(roleSlug)}/users`, { userId: email });
  }

  async listPolicies(): Promise<{ id: number; slug: string }[]> {
    const policies: { id: number; slug: string }[] = [];
    for (let page = 1; page <= 50; page++) {
      const answer = await this.request("GET", `/abac/policies?limit=100&page=${page}`);
      const rows = Array.isArray(answer.data) ? (answer.data as Body[]) : [];
      policies.push(...rows.map((row) => ({ id: Number(row.id), slug: String(row.slug) })));
      if ((answer.meta as Body | undefined)?.hasNextPage !== true) break;
    }
    return policies;
  }

  async createPolicy(policy: PolicySpec): Promise<number> {
    return Number((await this.data("POST", "/abac/policies", { ...policy })).id);
  }

  async deletePolicy(id: number): Promise<void> {
    await this.ignore(404, () => this.request("DELETE", `/abac/policies/${id}`));
  }

  async createAgent(name: string): Promise<{ agentId: string; clientSecret: string }> {
    const data = await this.data("POST", "/admin/agents", {
      name,
      description: "Created by the Netlify extension",
      identityType: "client_secret",
      canActOnBehalfOfUsers: true,
    });
    return { agentId: String(data.agentId), clientSecret: String(data.clientSecret) };
  }

  async deleteAgent(agentId: string): Promise<void> {
    await this.ignore(404, () => this.request("DELETE", `/admin/agents/${encodeURIComponent(agentId)}`));
  }

  async ensureMcpServer(name: string, resource: string): Promise<{ serverId: string; created: boolean }> {
    for (let page = 1; page <= 50; page++) {
      const answer = await this.request("GET", `/admin/mcp/servers?limit=100&page=${page}`);
      const rows = Array.isArray(answer.data) ? (answer.data as Body[]) : [];
      const match = rows.find((row) => row.resource_uri === resource);
      if (match) return { serverId: String(match.server_id), created: false };
      if ((answer.meta as Body | undefined)?.hasNextPage !== true) break;
    }
    const data = await this.data("POST", "/admin/mcp/servers", {
      name,
      resource_uri: resource,
      endpoint_url: resource,
      scopes_supported: ["mcp:read", "mcp:write"],
      basic_scopes: ["mcp:read"],
    });
    return { serverId: String(data.server_id), created: true };
  }

  async deleteMcpServer(serverId: string): Promise<void> {
    await this.ignore(404, () => this.request("DELETE", `/admin/mcp/servers/${encodeURIComponent(serverId)}`));
  }

  private async ignore(status: number, call: () => Promise<unknown>): Promise<boolean> {
    try {
      await call();
      return true;
    } catch (error) {
      if (error instanceof LumoAuthError && error.status === status) return false;
      throw error;
    }
  }
}
