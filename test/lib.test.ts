import { describe, expect, it } from "vitest";
import { permissionsFor, policiesFor, rolesFor, slugFor } from "../src/lib/blueprints.js";
import { decrypt, encrypt, EncryptionKeyError } from "../src/lib/crypto.js";
import { settingsVariables } from "../src/lib/env.js";
import { dropOldPreviews, previewOrigin, productionOrigins, urlsFor } from "../src/lib/urls.js";
import { AddConnectionSchema } from "../src/schema/team-config.js";
import { ResourceSchema } from "../src/schema/site-config.js";

const key = Buffer.alloc(32, 7);

describe("crypto", () => {
  it("returns the text that went in", () => {
    const sealed = encrypt("lmk_secret", "team:one", key);
    expect(sealed).not.toContain("lmk_secret");
    expect(decrypt(sealed, "team:one", key)).toBe("lmk_secret");
  });
  it("refuses another team, another key and a changed text", () => {
    const sealed = encrypt("lmk_secret", "team:one", key);
    expect(() => decrypt(sealed, "team:two", key)).toThrow();
    expect(() => decrypt(sealed, "team:one", Buffer.alloc(32, 8))).toThrow();
    expect(() => decrypt(`${sealed.slice(0, -2)}AA`, "team:one", key)).toThrow();
    expect(() => decrypt("v1.AAAA", "team:one", key)).toThrow();
  });
  it("needs a key of 32 bytes", () => {
    process.env.EXTENSION_ENCRYPTION_KEY = "short";
    expect(() => encrypt("a", "b")).toThrow(EncryptionKeyError);
    delete process.env.EXTENSION_ENCRYPTION_KEY;
  });
});

describe("previewOrigin", () => {
  it.each([
    ["https://deploy-preview-12--shop.netlify.app", "https://deploy-preview-12--shop.netlify.app"],
    ["https://agent-66f0c--shop.netlify.app/some/path?x=1", "https://agent-66f0c--shop.netlify.app"],
    ["https://my-branch--shop.netlify.app", "https://my-branch--shop.netlify.app"],
  ])("accepts %s", (url, origin) => expect(previewOrigin(url, "shop")).toBe(origin));
  it.each([
    "https://shop.netlify.app",
    "https://evil--othershop.netlify.app",
    "https://x--other--shop.netlify.app.evil.com",
    "https://evil.com/--shop.netlify.app",
    "https://evil.com#--shop.netlify.app",
    "https://user@x--shop.netlify.app",
    "https://x--shop.netlify.app:8443",
    "https://a.b--shop.netlify.app",
    "https://--shop.netlify.app",
    "not a url",
  ])("refuses %s", (url) => expect(previewOrigin(url, "shop")).toBeNull());
});

describe("addresses", () => {
  it("puts the custom domain first and removes duplicates", () => {
    expect(
      productionOrigins({
        id: "1",
        name: "shop",
        custom_domain: "shop.example",
        ssl_url: "https://shop.example",
        url: "http://shop.example",
        domain_aliases: ["www.shop.example"],
      }),
    ).toEqual(["https://shop.example", "https://shop.netlify.app", "https://www.shop.example"]);
  });
  it("drops the oldest previews only", () => {
    const urls = urlsFor(
      ["http://localhost:8888", ...[1, 2, 3].map((n) => `https://deploy-preview-${n}--shop.netlify.app`)],
      "/auth/callback",
    );
    expect(dropOldPreviews(urls, "shop", 2).redirectUris).toEqual([
      "http://localhost:8888/auth/callback",
      "https://deploy-preview-2--shop.netlify.app/auth/callback",
      "https://deploy-preview-3--shop.netlify.app/auth/callback",
    ]);
  });
});

describe("blueprints", () => {
  it("makes four permissions for each resource", () => {
    expect(permissionsFor(["purchase_orders"])).toContainEqual({
      slug: "purchase_orders.update",
      name: "Edit purchase orders",
      resource: "purchase_orders",
      action: "update",
    });
  });
  it("gives each role less than the one before", () => {
    expect(rolesFor("My--Shop", ["orders"]).map(({ slug, permissions }) => [slug, permissions.length])).toEqual([
      ["my-shop-admin", 4],
      ["my-shop-editor", 3],
      ["my-shop-viewer", 1],
    ]);
    expect(slugFor("--")).toBe("app");
  });
  it("makes rules that only deny", () => {
    const policies = policiesFor("shop", ["verified_email", "mfa_delete"], ["orders", "refunds"]);
    expect(policies).toHaveLength(4);
    expect(policies.every(({ effect }) => effect === "deny")).toBe(true);
    expect(new Set(policies.map(({ slug }) => slug)).size).toBe(4);
  });
});

describe("schemas", () => {
  it("accepts resource names that LumoAuth accepts", () => {
    expect(ResourceSchema.safeParse("purchase_orders").success).toBe(true);
    for (const bad of ["Orders", "a.b", "1st", "a b", "", "a__b"]) expect(ResourceSchema.safeParse(bad).success).toBe(false);
  });
  it("accepts an empty key and refuses other secrets", () => {
    const base = { region: "us", orgId: "acme" };
    expect(AddConnectionSchema.safeParse({ ...base, apiKey: "" }).success).toBe(true);
    expect(AddConnectionSchema.safeParse({ ...base, apiKey: "sk_live_1234567890123456" }).success).toBe(false);
    expect(AddConnectionSchema.safeParse({ ...base, orgId: "acme/../other" }).success).toBe(false);
  });
});

it("gives previews their own client ID", () => {
  const variables = settingsVariables({
    framework: "astro",
    baseUrl: "https://app.lumoauth.dev",
    orgId: "acme",
    productionClientId: "p",
    previewClientId: "t",
  });
  expect(variables).toContainEqual({ key: "PUBLIC_LUMOAUTH_CLIENT_ID", production: "p", preview: "t" });
});
