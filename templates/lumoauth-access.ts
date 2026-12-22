// Server only. Checks LumoAuth access tokens and permissions. Needs: npm install jose
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

const setting = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Open the LumoAuth extension in Netlify and run the setup.`);
  return value;
};

const ALGORITHMS = ["RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512"];

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Send `response` to the caller when a check throws this error. */
export class AccessError extends Error {
  constructor(
    readonly status: 401 | 403 | 503,
    message: string,
  ) {
    super(message);
  }

  get response(): Response {
    const headers: Record<string, string> = this.status === 401 ? { "WWW-Authenticate": "Bearer" } : {};
    return Response.json({ error: this.message }, { status: this.status, headers });
  }
}

export type Caller = {
  /** The LumoAuth user ID. Store it with the rows that belong to this person. */
  userId: string;
  accessToken: string;
  claims: JWTPayload;
};

/** Verifies the access token that the browser sent. Throws AccessError 401. */
export async function requireUser(request: Request): Promise<Caller> {
  const accessToken = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!accessToken) throw new AccessError(401, "Sign in first");

  const issuer = `${setting("LUMOAUTH_URL")}/orgs/${setting("LUMOAUTH_ORG_ID")}/api/v1`;
  keys ??= createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  const audience = setting("LUMOAUTH_CLIENT_ID");
  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(accessToken, keys, {
      issuer,
      audience,
      typ: "at+jwt",
      algorithms: ALGORITHMS,
      requiredClaims: ["exp", "iat", "sub"],
      clockTolerance: 30,
    }));
  } catch {
    throw new AccessError(401, "The access token is invalid or expired");
  }
  // A DPoP-bound token must not work as a plain Bearer token.
  if (claims.cnf !== undefined || !claims.sub) throw new AccessError(401, "The access token is not accepted here");
  return { userId: claims.sub, accessToken, claims };
}

async function ask(path: string, accessToken: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const response = await fetch(`${setting("LUMOAUTH_URL")}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401) throw new AccessError(401, "The access token is invalid or expired");
    if (!response.ok) throw new Error(`LumoAuth answered ${response.status}`);
    return ((await response.json()) as { allowed?: unknown }).allowed === true;
  } catch (error) {
    if (error instanceof AccessError) throw error;
    console.error("Access check failed", error);
    // No answer means no access.
    throw new AccessError(503, "Access could not be checked. Try again in a moment.");
  }
}

/** Asks LumoAuth whether this person may do something, for example `projects.update`. Roles and rules both count. */
export const can = (caller: Pick<Caller, "accessToken">, permission: string): Promise<boolean> =>
  ask("/api/v1/authz/check", caller.accessToken, { permission });

/** Throws AccessError 401 or 403. Call it first in every function that reads or changes protected data. */
export async function requirePermission(request: Request, permission: string): Promise<Caller> {
  const caller = await requireUser(request);
  if (!(await can(caller, permission))) throw new AccessError(403, `You do not have the permission ${permission}`);
  return caller;
}

/** Access to one item, for example hasRelation(caller, "document", id, "editor"). */
export async function hasRelation(
  caller: Pick<Caller, "accessToken" | "userId">,
  type: string,
  id: string,
  relation: string,
): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return false;
  return ask("/api/v1/authz/zanzibar/check", caller.accessToken, {
    object: `${type}:${id}`,
    relation,
    subject: `user:${caller.userId}`,
  });
}
