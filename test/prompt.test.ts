import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_TYPE_IDS, APP_TYPES, MECHANISM_IDS } from "../src/lib/blueprints.js";
import { FRAMEWORK_IDS, FRAMEWORKS } from "../src/lib/frameworks.js";
import { buildPrompt } from "../src/lib/prompt.js";
import type { SiteConfig } from "../src/schema/site-config.js";

const read = (name: string) => readFileSync(new URL(`../templates/${name}`, import.meta.url), "utf8");
const templates = {
  access: read("lumoauth-access.ts"),
  session: read("lumoauth-session.ts"),
  approval: read("lumoauth-approval.ts"),
  mcp: read("mcp.ts"),
};

const config = (overrides: Partial<SiteConfig>): SiteConfig => ({
  version: 1,
  connectionId: "c",
  region: "eu",
  orgId: "acme",
  framework: "nextjs",
  appType: "saas",
  mechanisms: [],
  resources: ["projects"],
  rules: [],
  managed: true,
  productionClientId: "p",
  previewClientId: "t",
  roles: [],
  policyIds: [],
  agentId: null,
  mcp: null,
  siteUrl: "https://shop.example",
  envKeys: [],
  ...overrides,
});

describe("buildPrompt", () => {
  it.each(FRAMEWORK_IDS)("is complete for %s", (framework) => {
    for (const appType of APP_TYPE_IDS) {
      const text = buildPrompt(
        config({ framework, appType, mechanisms: [...APP_TYPES[appType].mechanisms], rules: ["mfa_delete"] }),
        "shop",
        templates,
      );
      const own = Object.values(templates).reduce((rest, source) => rest.replace(source.trim(), ""), text);
      expect(own).not.toMatch(/undefined|\[object|\\`/);
      expect((text.match(/```/g) ?? []).length % 2).toBe(0);
      if (appType !== "mcp") {
        expect(text).toContain(`${FRAMEWORKS[framework].prefix}LUMOAUTH_CLIENT_ID`);
        expect(text).toContain(FRAMEWORKS[framework].callbackPath);
      }
    }
  });

  it("has a section for each mechanism only when it is on", () => {
    const heading = {
      roles: "## Roles and permissions",
      rules: "## Conditional rules",
      relationships: "## Access per item",
      approvals: "## The AI agent asks",
      mcp: "## MCP server",
    };
    const none = buildPrompt(config({}), "shop", templates);
    const all = buildPrompt(config({ mechanisms: [...MECHANISM_IDS], rules: ["mfa_delete"] }), "shop", templates);
    for (const text of Object.values(heading)) {
      expect(none).not.toContain(text);
      expect(all).toContain(text);
    }
  });
});
