/**
 * Runs the setup against a real LumoAuth server. Skipped unless these variables are set:
 * LIVE_URL, LIVE_ORG, LIVE_API_KEY (an organization that may be changed), and optionally
 * LIVE_TOKEN_EMAIL (a person in it who gets the viewer role).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProjectEnv } from "../src/lib/env.js";
import { LumoAuthApi } from "../src/lib/lumoauth-api.js";
import { registerPreview } from "../src/lib/preview.js";
import { disconnectProject, setUpProject } from "../src/lib/provision.js";
import type { SetupInput, SiteConfig } from "../src/schema/site-config.js";
import { fakeNetlifyEnv } from "./fakes.js";

const { LIVE_URL, LIVE_ORG, LIVE_API_KEY, LIVE_TOKEN_EMAIL } = process.env;

describe.skipIf(!LIVE_URL || !LIVE_ORG || !LIVE_API_KEY)("against a real server", () => {
  const name = `nf-${Date.now().toString(36)}`;
  const { client, variables } = fakeNetlifyEnv();
  const env = new ProjectEnv(client, "team", "site");
  let api: LumoAuthApi;
  let saved: SiteConfig | null = null;
  const input: SetupInput = {
    connectionId: "c",
    framework: "react",
    appType: "store",
    mechanisms: ["roles", "rules", "approvals", "mcp"],
    resources: [`${name.replace("-", "_")}_orders`],
    rules: ["verified_email", "mfa_delete", "weekday_changes"],
  };
  const run = () =>
    setUpProject(input, {
      api,
      env,
      connection: { id: "c", region: "us", orgId: LIVE_ORG!, apiKey: "x", access: [] },
      site: { id: "site", name },
      previous: saved,
      save: async (config) => {
        saved = structuredClone(config);
      },
    });

  beforeAll(() => {
    api = new LumoAuthApi(LIVE_URL!, LIVE_ORG!, LIVE_API_KEY!);
  });
  afterAll(async () => {
    if (saved) await disconnectProject(saved, { api, env, deleteApplications: true });
  });

  it("probes the key", async () => {
    expect(await api.probe()).toEqual(["applications", "roles", "rules", "agents"]);
    const wrong = new LumoAuthApi(LIVE_URL!, LIVE_ORG!, `lmk_${"0".repeat(40)}`);
    await expect(wrong.probe()).rejects.toMatchObject({ status: 401 });
  });

  it("sets up everything, and nothing twice", async () => {
    const first = await run();
    expect(first.steps.filter(({ status }) => status !== "done")).toEqual([]);
    const config = structuredClone(saved);
    const second = await run();
    expect(second.ok).toBe(true);
    expect(saved).toEqual(config);
    expect(variables.has("AGENT_CLIENT_SECRET")).toBe(true);
  });

  it("registers parallel previews without losing one", async () => {
    const origins = [1, 2, 3].map((n) => `https://deploy-preview-${n}--${name}.netlify.app`);
    await Promise.all(origins.map((origin) => registerPreview(api, saved!, origin, name)));
    const application = await api.getApplication(saved!.previewClientId);
    expect(application?.allowedOrigins).toEqual(expect.arrayContaining(origins));
    expect(application?.redirectUris).toContain("http://localhost:8888/auth/callback");
  });

  it("extends a role", async () => {
    input.resources.push(`${name.replace("-", "_")}_refunds`);
    expect((await run()).ok).toBe(true);
  });

  it.skipIf(!LIVE_TOKEN_EMAIL)("gives a role to a person", async () => {
    await api.assignRole(`${name}-viewer`, LIVE_TOKEN_EMAIL!);
  });
});
