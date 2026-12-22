import { randomBytes } from "node:crypto";
import type { SetupInput, SiteConfig } from "../schema/site-config.js";
import { REGIONS, type Connection } from "../schema/team-config.js";
import { MECHANISMS, permissionsFor, policiesFor, rolesFor } from "./blueprints.js";
import { type ProjectEnv, settingsVariables } from "./env.js";
import { FRAMEWORKS } from "./frameworks.js";
import { type ApplicationUrls, type LumoAuthApi, LumoAuthError } from "./lumoauth-api.js";
import { localOrigins, mergeUrls, productionOrigins, type SiteDetails, urlsFor } from "./urls.js";

export type Step = {
  label: string;
  status: "done" | "unchanged" | "warning" | "failed";
  detail?: string | undefined;
};
export type SetupReport = { ok: boolean; steps: Step[] };

export class SetupError extends Error {}

export type SetupDependencies = {
  /** Null for a connection without an API key. */
  api: LumoAuthApi | null;
  env: ProjectEnv;
  connection: Connection;
  site: SiteDetails;
  previous: SiteConfig | null;
  save: (config: SiteConfig) => Promise<unknown>;
};

export const describeError = (error: unknown): string => {
  if (!(error instanceof LumoAuthError)) return "Netlify or LumoAuth refused the change. Try again in a moment.";
  if (error.code === "feature_not_in_plan" || error.code === "plan_limit_reached") {
    return `${error.message} See https://docs.lumoauth.dev/pricing-matrix`;
  }
  if (error.requiredScopes.length > 0) return `The API key needs the scope ${error.requiredScopes.join(", ")}.`;
  return error.message;
};

const ensureApplication = async (
  api: LumoAuthApi,
  clientId: string | null,
  name: string,
  urls: ApplicationUrls,
): Promise<{ clientId: string; created: boolean }> => {
  const existing = clientId ? await api.getApplication(clientId) : null;
  if (existing) {
    // Addresses that somebody added in LumoAuth stay.
    await api.updateApplication(existing.clientId, mergeUrls(existing, urls));
    return { clientId: existing.clientId, created: false };
  }
  return { clientId: (await api.createApplication(name, urls)).clientId, created: true };
};

/**
 * Brings LumoAuth and the project's environment variables in line with the choices in `input`.
 * Safe to run again: it looks for what it made before, and saves the IDs as soon as it has them.
 */
export const setUpProject = async (input: SetupInput, deps: SetupDependencies): Promise<SetupReport> => {
  const { api, env, connection, site, save } = deps;
  const framework = FRAMEWORKS[input.framework];
  const { baseUrl } = REGIONS[connection.region];
  const wants = (id: keyof typeof MECHANISMS) => input.mechanisms.includes(id);

  // IDs from another organization mean nothing here.
  const previous =
    deps.previous?.region === connection.region && deps.previous.orgId === connection.orgId ? deps.previous : null;

  const steps: Step[] = [];
  const attempt = async (label: string, run: () => Promise<Omit<Step, "label">>) => {
    try {
      steps.push({ label, ...(await run()) });
    } catch (error) {
      if (!(error instanceof LumoAuthError)) console.error(`Setup step failed: ${label}`, error);
      steps.push({ label, status: "failed", detail: describeError(error) });
    }
  };

  const origins = productionOrigins(site);
  const siteUrl = origins[0];
  if (!siteUrl) throw new SetupError("This project has no address yet. Deploy it once, then set up LumoAuth.");

  // Without the applications nothing else makes sense, so an error here ends the setup.
  let productionClientId: string;
  let previewClientId: string;
  if (api) {
    const known = previous?.managed ? previous : null;
    const production = await ensureApplication(
      api,
      known?.productionClientId ?? null,
      `${site.name} (Netlify)`,
      urlsFor(origins, framework.callbackPath),
    );
    productionClientId = production.clientId;
    let preview: Awaited<ReturnType<typeof ensureApplication>>;
    try {
      preview = await ensureApplication(
        api,
        known?.previewClientId ?? null,
        `${site.name} previews (Netlify)`,
        urlsFor(localOrigins(framework), framework.callbackPath),
      );
    } catch (error) {
      // Nothing is saved yet: do not leave an application behind that nobody knows about.
      if (production.created) await api.deleteApplication(productionClientId).catch(() => undefined);
      throw error;
    }
    previewClientId = preview.clientId;
    steps.push({
      label: "Applications in LumoAuth",
      status: production.created || preview.created ? "done" : "unchanged",
      detail: "One for production, and one for Deploy Previews, branch deploys, agent runs and local development.",
    });
  } else {
    if (!input.clientId) throw new SetupError("Enter the client ID of your LumoAuth application.");
    productionClientId = previewClientId = input.clientId;
    steps.push({
      label: "Application in LumoAuth",
      status: "warning",
      detail: `Add these redirect URIs to the application: ${urlsFor([...origins, ...localOrigins(framework)], framework.callbackPath).redirectUris.join(", ")}. Add each address without the path under Browser CORS origins.`,
    });
  }

  const config: SiteConfig = {
    version: 1,
    connectionId: connection.id,
    region: connection.region,
    orgId: connection.orgId,
    framework: input.framework,
    appType: input.appType,
    mechanisms: input.mechanisms,
    resources: input.resources,
    rules: wants("rules") ? input.rules : [],
    managed: api !== null,
    productionClientId,
    previewClientId,
    roles: previous?.roles ?? [],
    policyIds: previous?.policyIds ?? [],
    agentId: previous?.agentId ?? null,
    mcp: previous?.mcp ?? null,
    siteUrl,
    envKeys: deps.previous?.envKeys ?? [],
  };
  await save(config);

  const settings = settingsVariables({
    framework: input.framework,
    baseUrl,
    orgId: connection.orgId,
    productionClientId,
    previewClientId,
  });
  const usesCookieSecret = framework.sdk === "@lumoauth/nextjs";
  const mcpKey = "LUMOAUTH_MCP_SERVER_ID";
  const agentKeys = ["AGENT_CLIENT_ID", "AGENT_CLIENT_SECRET"];

  await attempt("Environment variables", async () => {
    const present = await env.keys();
    await env.setPlain(settings);
    const keys = settings.map(({ key }) => key);
    let secret = true;
    if (usesCookieSecret) {
      keys.push("LUMOAUTH_SECRET");
      // A new value would sign everybody out, so an existing one stays.
      if (!present.has("LUMOAUTH_SECRET")) {
        secret = await env.setSecret(
          "LUMOAUTH_SECRET",
          randomBytes(32).toString("hex"),
          randomBytes(32).toString("hex"),
        );
      }
    }
    // Names of a framework that the project no longer uses.
    const later = [mcpKey, ...agentKeys];
    const stale = config.envKeys.filter((key) => !keys.includes(key) && !later.includes(key));
    await env.remove(stale);
    config.envKeys = [...keys, ...config.envKeys.filter((key) => later.includes(key))];
    return secret
      ? { status: "done", detail: keys.join(", ") }
      : {
          status: "warning",
          detail: `${keys.join(", ")}. Netlify did not accept LUMOAUTH_SECRET as a secret value, so everyone with access to the project's variables can read it.`,
        };
  });

  if (!api) {
    const byHand = input.mechanisms.filter((id) => MECHANISMS[id].needs !== null);
    if (byHand.length > 0) {
      steps.push({
        label: "Access control",
        status: "warning",
        detail: `This connection has no API key, so set these up in LumoAuth: ${byHand.map((id) => MECHANISMS[id].label.toLowerCase()).join(", ")}.${wants("roles") && input.resources.length > 0 ? ` Permissions: ${permissionsFor(input.resources).map(({ slug }) => slug).join(", ")}.` : ""}`,
      });
    }
  } else {
    if (wants("roles") && input.resources.length > 0) {
      const usable: string[] = [];
      for (const resource of input.resources) {
        await attempt(`Permissions for ${resource}`, async () => {
          const created = await Promise.all(permissionsFor([resource]).map((spec) => api.ensurePermission(spec)));
          usable.push(resource);
          return created.some(Boolean)
            ? { status: "done" }
            : { status: "unchanged", detail: "Your organization has these already, and other apps may use them too." };
        });
      }
      if (usable.length > 0) {
        await attempt("Roles", async () => {
          const roles = rolesFor(site.name, usable);
          let created = false;
          for (const role of roles) created = (await api.ensureRole(role)) || created;
          config.roles = roles.map(({ slug, name }) => ({ slug, name }));
          return { status: created ? "done" : "unchanged", detail: roles.map(({ name }) => name).join(", ") };
        });
      }
    }

    if (wants("rules") || config.policyIds.length > 0) {
      await attempt("Conditional rules", async () => {
        const wanted = policiesFor(site.name, config.rules, input.resources);
        const existing = await api.listPolicies();
        const ids: number[] = [];
        let changed = false;
        try {
          for (const policy of wanted) {
            const match = existing.find(({ slug }) => slug === policy.slug);
            ids.push(match ? match.id : await api.createPolicy(policy));
            changed ||= !match;
          }
          for (const id of config.policyIds.filter((id) => !ids.includes(id))) {
            await api.deletePolicy(id);
            changed = true;
          }
          config.policyIds = ids;
        } catch (error) {
          config.policyIds = [...new Set([...config.policyIds, ...ids])];
          throw error;
        }
        return { status: changed ? "done" : "unchanged", detail: `${wanted.length} active` };
      });
    }

    if (wants("approvals")) {
      await attempt("Identity for the AI agent", async () => {
        const present = await env.keys();
        const ours = config.agentId !== null && config.envKeys.includes("AGENT_CLIENT_SECRET");
        if (ours && agentKeys.every((key) => present.has(key))) return { status: "unchanged" };
        if (!ours && agentKeys.some((key) => present.has(key))) {
          return {
            status: "warning",
            detail: "The project already has AGENT_CLIENT_ID or AGENT_CLIENT_SECRET. The extension did not replace them.",
          };
        }
        const agent = await api.createAgent(`${site.name} agent (Netlify)`);
        try {
          await env.setPlain([{ key: "AGENT_CLIENT_ID", production: agent.agentId, preview: agent.agentId }]);
          const secret = await env.setSecret("AGENT_CLIENT_SECRET", agent.clientSecret, agent.clientSecret);
          if (config.agentId) await api.deleteAgent(config.agentId);
          config.agentId = agent.agentId;
          config.envKeys = [...new Set([...config.envKeys, ...agentKeys])];
          return secret
            ? { status: "done", detail: agentKeys.join(", ") }
            : {
                status: "warning",
                detail: "Netlify did not accept AGENT_CLIENT_SECRET as a secret value, so everyone with access to the project's variables can read it.",
              };
        } catch (error) {
          // The secret is shown once. An agent without it is of no use.
          await api.deleteAgent(agent.agentId).catch(() => undefined);
          throw error;
        }
      });
    }

    if (wants("mcp")) {
      await attempt("MCP server", async () => {
        const resource = `${siteUrl}/mcp`;
        const { serverId, created } = await api.ensureMcpServer(`${site.name} (Netlify)`, resource);
        await env.setPlain([{ key: mcpKey, production: serverId, preview: serverId }]);
        config.mcp = { serverId, resource };
        config.envKeys = [...new Set([...config.envKeys, mcpKey])];
        return { status: created ? "done" : "unchanged", detail: `${resource}, ${mcpKey}` };
      });
    }
  }

  await save(config);
  return { ok: steps.every(({ status }) => status !== "failed"), steps };
};

/** Removes the variables, and the objects in LumoAuth when asked. Permissions and roles stay: other apps may use them. */
export const disconnectProject = async (
  config: SiteConfig,
  deps: { api: LumoAuthApi | null; env: ProjectEnv; deleteApplications: boolean },
): Promise<void> => {
  const { api, env, deleteApplications } = deps;
  if (deleteApplications) {
    if (!api || !config.managed) throw new SetupError("Delete the application in LumoAuth: this connection has no API key.");
    await api.deleteApplication(config.productionClientId);
    await api.deleteApplication(config.previewClientId);
    for (const id of config.policyIds) await api.deletePolicy(id);
    if (config.agentId) await api.deleteAgent(config.agentId);
    if (config.mcp) await api.deleteMcpServer(config.mcp.serverId);
  }
  await env.remove(config.envKeys);
};
