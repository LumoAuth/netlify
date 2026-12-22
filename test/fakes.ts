import type { NetlifyClient } from "../src/lib/env.js";

type Handler = (body: Record<string, unknown>, match: RegExpMatchArray) => { status?: number; body: unknown };

export type Call = { method: string; path: string; body: Record<string, unknown>; authorization: string | null };

/** An in-memory LumoAuth with the behaviour that the extension relies on. */
export const fakeLumoAuth = () => {
  const clients = new Map<string, Record<string, unknown>>();
  const permissions = new Set<string>();
  const roles = new Map<string, { slug: string; permissions: string[] }>();
  const policies = new Map<number, { id: number; slug: string }>();
  const agents = new Set<string>();
  const servers = new Map<string, string>();
  const calls: Call[] = [];
  /** Paths that answer 403, as they do for a key without the scope. */
  const forbidden = new Map<string, string>();
  let next = 1;

  const conflict = { status: 409, body: { error: "conflict", message: "Exists" } };
  const missing = { status: 404, body: { error: "not_found", message: "Not found" } };
  const list = (rows: unknown[]) => ({ body: { data: rows, meta: { hasNextPage: false } } });

  const routes: [string, RegExp, Handler][] = [
    ["GET", /^\/admin\/clients$/, () => list([...clients.values()])],
    ["POST", /^\/admin\/clients$/, (body) => {
      const clientId = `client-${next++}`;
      clients.set(clientId, { ...body, clientId });
      return { status: 201, body: { data: clients.get(clientId) } };
    }],
    ["GET", /^\/admin\/clients\/([^/]+)$/, (_, [, id]) => (clients.has(id!) ? { body: { data: clients.get(id!) } } : missing)],
    ["PATCH", /^\/admin\/clients\/([^/]+)$/, (body, [, id]) => {
      clients.set(id!, { ...clients.get(id!), ...body });
      return { body: { data: clients.get(id!) } };
    }],
    ["DELETE", /^\/admin\/clients\/([^/]+)$/, (_, [, id]) => (clients.delete(id!) ? { body: {} } : missing)],
    ["GET", /^\/admin\/permissions$/, () => list([])],
    ["POST", /^\/admin\/permissions$/, (body) => {
      const slug = String(body.slug);
      if (slug.startsWith("users.")) {
        return { status: 400, body: { error: "validation_error", message: "This slug is reserved for a system permission" } };
      }
      if (permissions.has(slug)) return conflict;
      permissions.add(slug);
      return { status: 201, body: { data: body } };
    }],
    ["GET", /^\/admin\/roles$/, () => list([])],
    ["POST", /^\/admin\/roles$/, (body) => {
      const slug = String(body.slug);
      if (roles.has(slug)) return conflict;
      roles.set(slug, { slug, permissions: body.permissions as string[] });
      return { status: 201, body: { data: body } };
    }],
    ["GET", /^\/admin\/roles\/([^/]+)$/, (_, [, slug]) => ({
      body: { data: { slug, permissions: roles.get(slug!)!.permissions.map((entry) => ({ slug: entry })) } },
    })],
    ["PUT", /^\/admin\/roles\/([^/]+)\/permissions$/, (body, [, slug]) => {
      roles.get(slug!)!.permissions = body.permissions as string[];
      return { body: {} };
    }],
    ["POST", /^\/admin\/roles\/([^/]+)\/users$/, () => ({ body: {} })],
    ["GET", /^\/abac\/policies$/, () => list([...policies.values()])],
    ["POST", /^\/abac\/policies$/, (body) => {
      const id = next++;
      policies.set(id, { id, slug: String(body.slug) });
      return { status: 201, body: { data: { id } } };
    }],
    ["DELETE", /^\/abac\/policies\/(\d+)$/, (_, [, id]) => (policies.delete(Number(id)) ? { body: {} } : missing)],
    ["GET", /^\/admin\/agents$/, () => list([])],
    ["POST", /^\/admin\/agents$/, () => {
      const agentId = `agt_${next++}`;
      agents.add(agentId);
      return { status: 201, body: { data: { agentId, clientSecret: "agent-secret" } } };
    }],
    ["DELETE", /^\/admin\/agents\/([^/]+)$/, (_, [, id]) => (agents.delete(id!) ? { body: {} } : missing)],
    ["GET", /^\/admin\/mcp\/servers$/, () =>
      list([...servers].map(([server_id, resource_uri]) => ({ server_id, resource_uri })))],
    ["POST", /^\/admin\/mcp\/servers$/, (body) => {
      const id = `mcp_${next++}`;
      servers.set(id, String(body.resource_uri));
      return { status: 201, body: { data: { server_id: id } } };
    }],
    ["DELETE", /^\/admin\/mcp\/servers\/([^/]+)$/, (_, [, id]) => (servers.delete(id!) ? { body: {} } : missing)],
  ];

  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/orgs\/[^/]+\/api\/v1/, "");
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ method, path, body, authorization: new Headers(init?.headers).get("Authorization") });
    const scope = forbidden.get(`${method} ${path}`);
    if (scope) {
      return Response.json(
        { error: "insufficient_scope", message: "Missing scope", details: { required_scopes: [scope] } },
        { status: 403 },
      );
    }
    for (const [verb, pattern, handler] of routes) {
      const match = path.match(pattern);
      if (verb === method && match) {
        const answer = handler(body, match);
        return Response.json(answer.body, { status: answer.status ?? 200 });
      }
    }
    throw new Error(`No fake for ${method} ${path}`);
  }) as typeof fetch;

  return { fetcher, clients, permissions, roles, policies, agents, servers, calls, forbidden };
};

export type StoredVariable = { value: unknown; isSecret: boolean };

export const fakeNetlifyEnv = (options: { secretsWork?: boolean } = {}) => {
  const variables = new Map<string, StoredVariable>();
  const client = {
    getEnvironmentVariables: async () => [...variables.keys()].map((key) => ({ key })),
    createOrUpdateVariable: async (input: { key: string; value: unknown; isSecret?: boolean }) => {
      if (input.isSecret && options.secretsWork === false) throw new Error("scopes are not available");
      variables.set(input.key, { value: input.value, isSecret: input.isSecret === true });
    },
    deleteEnvironmentVariable: async ({ key }: { key: string }) => {
      variables.delete(key);
    },
  } as unknown as NetlifyClient;
  return { client, variables };
};
