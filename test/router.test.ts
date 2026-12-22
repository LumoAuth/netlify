import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "../src/server/router.js";
import type { Context } from "../src/server/trpc.js";
import { fakeLumoAuth, fakeNetlifyEnv } from "./fakes.js";

const API_KEY = `lmk_${"a".repeat(40)}`;

const setup = (overrides: { tokenIssuer?: string; siteAccount?: string; denied?: boolean } = {}) => {
  let team: unknown = null;
  let project: unknown = null;
  const env = fakeNetlifyEnv();
  const guard = () => {
    if (overrides.denied) throw new Error("401 from Netlify");
  };
  const client = {
    ...env.client,
    getTeamConfiguration: async () => (guard(), team && { config: team }),
    upsertTeamConfiguration: async (_: string, config: unknown) => (guard(), void (team = config)),
    getSiteConfiguration: async () => (guard(), project && { config: project }),
    upsertSiteConfiguration: async (_: string, __: string, config: unknown) => (guard(), void (project = config)),
    deleteSiteConfiguration: async () => (guard(), void (project = null)),
    getSite: async (id: string) => (guard(), { id, name: "shop", account_id: overrides.siteAccount ?? "team" }),
  };
  const caller = appRouter.createCaller({
    client,
    teamId: "team",
    siteId: "s1",
    auth: { netlifyToken: "token" },
    tokenIssuer: overrides.tokenIssuer ?? "jigsaw",
  } as unknown as Context);
  return { caller, stored: () => ({ team, project }), env };
};

const input = {
  connectionId: "",
  framework: "react" as const,
  appType: "saas" as const,
  mechanisms: ["roles" as const],
  resources: ["projects"],
  rules: [],
};

let lumo: ReturnType<typeof fakeLumoAuth>;
beforeEach(() => {
  process.env.EXTENSION_ENCRYPTION_KEY = "ab".repeat(32);
  lumo = fakeLumoAuth();
  vi.stubGlobal("fetch", lumo.fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.EXTENSION_ENCRYPTION_KEY;
});

describe("router", () => {
  it("never gives the key to the browser, and stores it encrypted", async () => {
    const { caller, stored } = setup();
    const connection = await caller.team.connect({ region: "us", orgId: "acme", apiKey: API_KEY });
    expect(connection).toMatchObject({ hasApiKey: true, access: ["applications", "roles", "rules", "agents"] });
    const seen = JSON.stringify([connection, await caller.team.connections(), await caller.site.status()]);
    expect(seen).not.toContain("apiKey\"");
    expect(seen).not.toContain("v1.");
    expect(JSON.stringify(stored().team)).not.toContain(API_KEY);
  });

  it("notes what the key cannot reach, and refuses a key without applications", async () => {
    const { caller, stored } = setup();
    lumo.forbidden.set("GET /admin/agents", "admin:agents:read");
    expect((await caller.team.connect({ region: "us", orgId: "acme", apiKey: API_KEY })).access).not.toContain("agents");
    lumo.forbidden.set("GET /admin/clients", "admin:clients:read");
    const before = JSON.stringify(stored().team);
    await expect(caller.team.connect({ region: "eu", orgId: "acme", apiKey: API_KEY })).rejects.toThrow("admin:clients:read");
    expect(JSON.stringify(stored().team)).toBe(before);
  });

  it("sets up a project, assigns its own roles only, and disconnects", async () => {
    const { caller, stored, env } = setup();
    const { id } = await caller.team.connect({ region: "us", orgId: "acme", apiKey: API_KEY });
    expect((await caller.site.setUp({ ...input, connectionId: id })).ok).toBe(true);
    await caller.site.assignRole({ role: "shop-admin", email: "a@b.test" });
    await expect(caller.site.assignRole({ role: "tenant-admin", email: "a@b.test" })).rejects.toThrow("no such role");
    await caller.site.disconnect({ deleteApplications: true });
    expect(stored().project).toBeNull();
    expect(env.variables.size).toBe(0);
    expect(lumo.clients.size).toBe(0);
  });

  it("refuses builds and projects of another team", async () => {
    await expect(setup({ tokenIssuer: "buildbot" }).caller.team.connections()).rejects.toThrow("Not available to builds");
    await expect(setup({ siteAccount: "other" }).caller.site.status()).rejects.toThrow("another team");
  });

  it("hides internal errors", async () => {
    const { caller } = setup({ denied: true });
    await expect(caller.team.connections()).rejects.toThrow(/^Something went wrong/);
    await expect(caller.site.status()).rejects.toThrow(/^Something went wrong/);
  });

  it("does not overwrite settings that it cannot read", async () => {
    const { caller, stored } = setup();
    await caller.team.connect({ region: "us", orgId: "acme", apiKey: "" });
    (stored().team as { version: number }).version = 2;
    await expect(caller.team.connect({ region: "us", orgId: "b", apiKey: "" })).rejects.toThrow("not readable");
  });
});
