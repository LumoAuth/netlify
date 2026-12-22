import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AccessError, hasRelation, requirePermission, requireUser } from "../templates/lumoauth-access.js";

const base = "https://lumo.test";
const issuer = `${base}/orgs/acme/api/v1`;
let privateKey: CryptoKey;
let allowed: unknown = true;
let status = 200;

const token = (claims: Record<string, unknown> = {}, options: { aud?: string; typ?: string; exp?: string } = {}) =>
  new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "k", typ: options.typ ?? "at+jwt" })
    .setIssuer(issuer)
    .setAudience(options.aud ?? "client")
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime(options.exp ?? "5m")
    .sign(privateKey);

const request = (value?: string) =>
  new Request("https://shop.example/api", value ? { headers: { Authorization: `Bearer ${value}` } } : {});

beforeAll(async () => {
  Object.assign(process.env, { LUMOAUTH_URL: base, LUMOAUTH_ORG_ID: "acme", LUMOAUTH_CLIENT_ID: "client" });
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k", alg: "ES256", use: "sig" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (url: string | URL) =>
    String(url).endsWith("jwks.json") ? Response.json({ keys: [jwk] }) : Response.json({ allowed }, { status }),
  );
});
afterAll(() => vi.unstubAllGlobals());

const code = async (promise: Promise<unknown>) => {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  return error instanceof AccessError ? error.status : error;
};

describe("the guard that goes into the app", () => {
  it("accepts a good token", async () => {
    expect((await requireUser(request(await token()))).userId).toBe("user-1");
  });
  it("refuses a missing, foreign, expired, bound or ID token", async () => {
    expect(await code(requireUser(request()))).toBe(401);
    expect(await code(requireUser(request(await token({}, { aud: "preview-client" }))))).toBe(401);
    expect(await code(requireUser(request(await token({}, { exp: "-5m" }))))).toBe(401);
    expect(await code(requireUser(request(await token({ cnf: { jkt: "x" } }))))).toBe(401);
    expect(await code(requireUser(request(await token({}, { typ: "JWT" }))))).toBe(401);
  });
  it("allows only a clear yes", async () => {
    const good = await token();
    const check = () => code(requirePermission(request(good), "orders.read"));
    allowed = true;
    expect(await check()).toBeNull();
    allowed = false;
    expect(await check()).toBe(403);
    allowed = "true";
    expect(await check()).toBe(403);
    status = 500;
    expect(await check()).toBe(503);
    status = 200;
  });
  it("does not build a relationship from a strange ID", async () => {
    allowed = true;
    const caller = { accessToken: "x", userId: "user-1" };
    expect(await hasRelation(caller, "document", "a#owner@user:user-1", "viewer")).toBe(false);
    expect(await hasRelation(caller, "document", "a1", "viewer")).toBe(true);
  });
});
