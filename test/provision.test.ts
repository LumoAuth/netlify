import { describe, expect, it, vi } from "vitest";
import { ProjectEnv } from "../src/lib/env.js";
import { LumoAuthApi } from "../src/lib/lumoauth-api.js";
import { registerPreview } from "../src/lib/preview.js";
import { disconnectProject, SetupError, setUpProject } from "../src/lib/provision.js";
import type { SetupInput, SiteConfig } from "../src/schema/site-config.js";
import type { Connection } from "../src/schema/team-config.js";
import { fakeLumoAuth, fakeNetlifyEnv } from "./fakes.js";

const connection: Connection = { id: "c1", region: "us", orgId: "acme", apiKey: "sealed", access: ["applications"] };
const site = { id: "s1", name: "shop", custom_domain: "shop.example" };
const everything: SetupInput = {
  connectionId: "c1",
  framework: "nextjs",
  appType: "store",
  mechanisms: ["roles", "rules", "approvals", "mcp"],
  resources: ["orders", "refunds"],
  rules: ["verified_email"],
};

const world = (options?: { secretsWork?: boolean }) => {
  const lumo = fakeLumoAuth();
  const netlify = fakeNetlifyEnv(options);
  const api = new LumoAuthApi("https://lumo.test", "acme", "lmk_test", lumo.fetcher);
  const env = new ProjectEnv(netlify.client, "team", "s1");
  let saved: SiteConfig | null = null;
  const run = (input: Partial<SetupInput> = {}, withApi = true, conn = connection) =>
    setUpProject({ ...everything, ...input }, {
      api: withApi ? api : null,
      env,
      connection: conn,
      site,
      previous: saved,
      save: async (config) => {
        saved = structuredClone(config);
      },
    });
  return { lumo, netlify, api, env, run, config: () => saved! };
};

describe("setUpProject", () => {
  it("creates everything that was chosen", async () => {
    const w = world();
    const report = await w.run();
    expect(report.steps.filter(({ status }) => status !== "done")).toEqual([]);
    expect(w.lumo.clients.size).toBe(2);
    expect(w.lumo.permissions.size).toBe(8);
    expect([...w.lumo.roles.keys()]).toEqual(["shop-admin", "shop-editor", "shop-viewer"]);
    expect(w.lumo.policies.size).toBe(2);
    const { productionClientId, previewClientId } = w.config();
    expect(productionClientId).not.toBe(previewClientId);
    expect(w.lumo.clients.get(productionClientId)).toMatchObject({
      isConfidential: false,
      requiresPkce: true,
      redirectUris: ["https://shop.example/api/auth/callback", "https://shop.netlify.app/api/auth/callback"],
    });
    expect(JSON.stringify(w.lumo.clients.get(productionClientId))).not.toContain("localhost");
    expect(w.netlify.variables.get("NEXT_PUBLIC_LUMOAUTH_CLIENT_ID")?.value).toEqual({
      production: productionClientId,
      deployPreview: previewClientId,
      branchDeploys: previewClientId,
      dev: previewClientId,
    });
    expect(w.netlify.variables.get("LUMOAUTH_SECRET")?.isSecret).toBe(true);
    expect(w.netlify.variables.get("AGENT_CLIENT_SECRET")?.isSecret).toBe(true);
    expect(w.config().envKeys.sort()).toEqual([...w.netlify.variables.keys()].sort());
    expect(JSON.stringify(w.config())).not.toContain("agent-secret");
    expect(w.lumo.calls.every(({ authorization }) => authorization === "ApiKey lmk_test")).toBe(true);
  });

  it("changes nothing when it runs again", async () => {
    const w = world();
    await w.run();
    const before = { config: structuredClone(w.config()), secret: w.netlify.variables.get("LUMOAUTH_SECRET") };
    const report = await w.run();
    expect(report.ok).toBe(true);
    expect(w.config()).toEqual(before.config);
    expect(w.netlify.variables.get("LUMOAUTH_SECRET")).toEqual(before.secret);
    expect([w.lumo.clients.size, w.lumo.agents.size, w.lumo.servers.size, w.lumo.policies.size]).toEqual([2, 1, 1, 2]);
  });

  it("keeps addresses that somebody added, and previews that are registered", async () => {
    const w = world();
    await w.run();
    const id = w.config().productionClientId;
    const client = w.lumo.clients.get(id)!;
    client.redirectUris = [...(client.redirectUris as string[]), "https://extra.example/cb"];
    await registerPreview(w.api, w.config(), "https://deploy-preview-1--shop.netlify.app", "shop", async () => undefined);
    await w.run();
    expect(w.lumo.clients.get(id)!.redirectUris).toContain("https://extra.example/cb");
    expect(w.lumo.clients.get(w.config().previewClientId)!.redirectUris).toContain(
      "https://deploy-preview-1--shop.netlify.app/api/auth/callback",
    );
  });

  it("removes variables of the old framework, and rules that were switched off", async () => {
    const w = world();
    await w.run();
    await w.run({ framework: "react", mechanisms: ["roles"], rules: [] });
    expect(w.netlify.variables.has("NEXT_PUBLIC_LUMOAUTH_CLIENT_ID")).toBe(false);
    expect(w.netlify.variables.has("VITE_LUMOAUTH_CLIENT_ID")).toBe(true);
    expect(w.netlify.variables.has("AGENT_CLIENT_SECRET")).toBe(true);
    expect(w.lumo.policies.size).toBe(0);
  });

  it("adds permissions to a role and never removes one", async () => {
    const w = world();
    await w.run();
    w.lumo.roles.get("shop-viewer")!.permissions.push("custom.read");
    await w.run({ resources: ["orders", "coupons"] });
    expect(w.lumo.roles.get("shop-viewer")!.permissions).toEqual([
      "orders.read",
      "refunds.read",
      "custom.read",
      "coupons.read",
    ]);
  });

  it("reports a reserved name and a missing scope, and does the rest", async () => {
    const w = world();
    w.lumo.forbidden.set("POST /admin/agents", "admin:agents:write");
    const report = await w.run({ resources: ["users", "orders"] });
    expect(report.ok).toBe(false);
    const failed = Object.fromEntries(
      report.steps.filter(({ status }) => status === "failed").map(({ label, detail }) => [label, detail]),
    );
    expect(failed["Permissions for users"]).toContain("reserved");
    expect(failed["Identity for the AI agent"]).toContain("admin:agents:write");
    expect(w.lumo.roles.get("shop-admin")!.permissions).toHaveLength(4);
  });

  it("warns when Netlify does not take secrets", async () => {
    const w = world({ secretsWork: false });
    const report = await w.run();
    expect(report.ok).toBe(true);
    expect(report.steps.filter(({ status }) => status === "warning")).toHaveLength(2);
  });

  it("does not replace agent credentials that it did not create", async () => {
    const w = world();
    w.netlify.variables.set("AGENT_CLIENT_ID", { value: "mine", isSecret: false });
    await w.run();
    expect(w.netlify.variables.get("AGENT_CLIENT_ID")?.value).toBe("mine");
    expect(w.lumo.agents.size).toBe(0);
    expect(w.config().envKeys).not.toContain("AGENT_CLIENT_ID");
  });

  it("deletes the first application when the second one fails", async () => {
    const w = world();
    const create = w.api.createApplication.bind(w.api);
    vi.spyOn(w.api, "createApplication").mockImplementationOnce(create).mockRejectedValueOnce(new Error("down"));
    await expect(w.run()).rejects.toThrow("down");
    expect(w.lumo.clients.size).toBe(0);
  });

  it("starts fresh in another organization", async () => {
    const w = world();
    await w.run();
    const first = w.config().productionClientId;
    await w.run({}, true, { ...connection, id: "c2", orgId: "other" });
    expect(w.config().productionClientId).not.toBe(first);
  });

  it("works with a client ID and no API key", async () => {
    const w = world();
    await expect(w.run({}, false)).rejects.toThrow(SetupError);
    const report = await w.run({ clientId: "typed-in" }, false);
    expect(report.ok).toBe(true);
    expect(w.lumo.calls).toEqual([]);
    expect(w.config()).toMatchObject({ managed: false, productionClientId: "typed-in", previewClientId: "typed-in" });
    expect(w.netlify.variables.get("NEXT_PUBLIC_LUMOAUTH_CLIENT_ID")?.value).toBe("typed-in");
  });
});

describe("disconnectProject", () => {
  it("removes only its own variables, and deletes in LumoAuth when asked", async () => {
    const w = world();
    w.netlify.variables.set("DATABASE_URL", { value: "x", isSecret: true });
    await w.run();
    await disconnectProject(w.config(), { api: null, env: w.env, deleteApplications: false });
    expect([...w.netlify.variables.keys()]).toEqual(["DATABASE_URL"]);
    expect(w.lumo.clients.size).toBe(2);
    await disconnectProject(w.config(), { api: w.api, env: w.env, deleteApplications: true });
    expect([w.lumo.clients.size, w.lumo.policies.size, w.lumo.agents.size, w.lumo.servers.size]).toEqual([0, 0, 0, 0]);
    expect(w.lumo.roles.size).toBe(3);
  });
});

describe("registerPreview", () => {
  const origin = "https://deploy-preview-7--shop.netlify.app";
  const none = async () => undefined;

  it("adds the address once, to the preview application only", async () => {
    const w = world();
    await w.run();
    expect(await registerPreview(w.api, w.config(), origin, "shop", none)).toBe("added");
    expect(await registerPreview(w.api, w.config(), origin, "shop", none)).toBe("present");
    expect(w.lumo.clients.get(w.config().previewClientId)!.allowedOrigins).toContain(origin);
    expect(JSON.stringify(w.lumo.clients.get(w.config().productionClientId))).not.toContain("deploy-preview");
  });

  it("writes again when another build replaced the list", async () => {
    const w = world();
    await w.run();
    const id = w.config().previewClientId;
    const old = structuredClone(w.lumo.clients.get(id)!);
    let raced = false;
    await registerPreview(w.api, w.config(), origin, "shop", async () => {
      if (!raced) w.lumo.clients.set(id, structuredClone(old));
      raced = true;
    });
    expect(w.lumo.clients.get(id)!.allowedOrigins).toContain(origin);
  });
});
