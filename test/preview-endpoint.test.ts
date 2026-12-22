import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encrypt, keyContext } from "../src/lib/crypto.js";
import { fakeLumoAuth } from "./fakes.js";

const context = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@netlify/sdk/ui/functions", () => ({
  withNetlifySDKContext: (handler: (req: Request, ctx: unknown) => unknown) => (req: Request) =>
    handler(req, context.current),
}));

const { default: endpoint } = await import("../src/endpoints/register-preview.js");
const { extension } = await import("../src/index.js");

const settings = {
  version: 1,
  connectionId: "c1",
  region: "us",
  orgId: "acme",
  framework: "react",
  appType: "signin",
  mechanisms: [],
  resources: [],
  rules: [],
  managed: true,
  productionClientId: "client-1",
  previewClientId: "client-2",
  roles: [],
  policyIds: [],
  agentId: null,
  mcp: null,
  siteUrl: "https://shop.netlify.app",
  envKeys: [],
};
let lumo: ReturnType<typeof fakeLumoAuth>;

const use = (site: unknown = settings, account = "team") => {
  context.current = {
    teamId: "team",
    siteId: "s1",
    auth: { netlifyToken: "t" },
    client: {
      getSiteConfiguration: async () => site && { config: site },
      getTeamConfiguration: async () => ({
        config: {
          version: 1,
          connections: [
            { id: "c1", region: "us", orgId: "acme", apiKey: encrypt("lmk_x", keyContext("team", "c1")), access: [] },
          ],
        },
      }),
      getSite: async () => ({ id: "s1", name: "shop", account_id: account }),
    },
  };
};

const call = async (url: string) => {
  const run = endpoint as unknown as (req: Request) => Promise<Response>;
  const response = await run(
    new Request("https://ext.test/api/register-preview", { method: "POST", body: JSON.stringify({ url }) }),
  );
  return [response.status, await response.json()];
};

beforeEach(() => {
  process.env.EXTENSION_ENCRYPTION_KEY = "cd".repeat(32);
  lumo = fakeLumoAuth();
  for (const id of ["client-1", "client-2"]) {
    lumo.clients.set(id, { clientId: id, redirectUris: [], allowedOrigins: [], postLogoutRedirectUris: [] });
  }
  vi.stubGlobal("fetch", lumo.fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete process.env.EXTENSION_ENCRYPTION_KEY;
});

describe("register-preview", () => {
  const good = "https://agent-1--shop.netlify.app";
  it("registers an address of this project", async () => {
    use();
    expect(await call(good)).toEqual([200, { result: "added" }]);
    expect(lumo.clients.get("client-2")!.allowedOrigins).toEqual([good]);
    expect(lumo.clients.get("client-1")!.allowedOrigins).toEqual([]);
  });
  it("does not register anything else", async () => {
    use();
    expect(await call("https://evil.example")).toEqual([200, { result: "custom" }]);
    use(settings, "other-team");
    expect((await call(good))[0]).toBe(403);
    use(null);
    expect(await call(good)).toEqual([200, { result: "off" }]);
    use({ ...settings, managed: false });
    expect(await call(good)).toEqual([200, { result: "manual" }]);
    expect(lumo.calls).toEqual([]);
  });
});

describe("build handler", () => {
  type Handler = (input: unknown) => Promise<void>;
  const handlers = extension.getBuildEventHandlersToRun() as unknown as Record<string, unknown>;
  const run = async (fetcher: () => Promise<Response>) => {
    const entry = [handlers.onPreBuild].flat()[0] as Handler | { function: Handler };
    const show = vi.fn();
    // The SDK makes its own extensionEndpointFetch on top of the global fetch.
    const sent = vi.fn((..._: unknown[]) => fetcher());
    vi.stubGlobal("fetch", sent);
    await (typeof entry === "function" ? entry : entry.function)({
      constants: { IS_LOCAL: false, SITE_ID: "s1", ACCOUNT_ID: "team" },
      utils: { status: { show } },
    });
    return { show, sent };
  };
  const env = (values: Record<string, string>) => {
    for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
  };
  const preview = {
    CONTEXT: "deploy-preview",
    DEPLOY_PRIME_URL: "https://deploy-preview-1--shop.netlify.app",
    LUMOAUTH_CLIENT_ID: "client-2",
    LUMOAUTH_ORG_ID: "acme",
  };

  it("does nothing without LumoAuth, and nothing in production", async () => {
    const fetcher = async () => Response.json({ result: "added" });
    env({ ...preview, LUMOAUTH_CLIENT_ID: "" });
    expect((await run(fetcher)).sent).not.toHaveBeenCalled();
    env({ ...preview, CONTEXT: "production" });
    expect((await run(fetcher)).sent).not.toHaveBeenCalled();
  });
  it("registers a preview, and never fails the build", async () => {
    env(preview);
    const { show, sent } = await run(async () => Response.json({ result: "added" }));
    expect(sent).toHaveBeenCalledOnce();
    expect(show.mock.calls[0]![0].summary).toContain("Sign-in works");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failed = await run(async () => Promise.reject(new Error("down")));
    expect(failed.show.mock.calls[0]![0].summary).toContain("Could not register");
  });
});
