// Browser only. Sign-in with LumoAuth for any framework. Needs: npm install @lumoauth/client
import { AuthModule, LumoAuth, LumoAuthSession } from "@lumoauth/client";

export type LumoAuthSettings = { baseUrl: string; orgId: string; clientId: string };

const PENDING = "lumoauth_pending_sign_in";

/** Call this once in the browser, never during server rendering, and share the result. */
export function createLumoAuth({ baseUrl, orgId, clientId }: LumoAuthSettings) {
  const redirectUri = `${window.location.origin}/auth/callback`;
  const auth = new AuthModule({ baseUrl, orgId, clientId });
  const session = new LumoAuthSession({ auth, redirectUri, scope: "openid profile email" });

  /** A valid access token, or null when nobody is signed in. */
  const getToken = (): Promise<string | null> => session.getToken();

  return {
    getToken,
    /** Permission checks for the interface. The server must check again. */
    client: new LumoAuth({ baseUrl, orgId, clientId, token: async () => (await getToken()) ?? "" }),
    /** Await this before the first decision about access. */
    ready: session.hydrate() as Promise<void>,
    isSignedIn: (): boolean => session.getSnapshot().isSignedIn,
    /** Runs the listener after sign-in, refresh and sign-out. Returns a function that stops it. */
    subscribe: (listener: () => void) => session.subscribe(listener),

    async getUser() {
      const token = await getToken();
      return token ? auth.getUserInfo(token) : null;
    },

    async signIn(returnTo = window.location.pathname + window.location.search): Promise<void> {
      const { url, codeVerifier, state } = await session.buildAuthorizationUrl();
      sessionStorage.setItem(PENDING, JSON.stringify({ codeVerifier, state, returnTo }));
      window.location.assign(url);
    },

    /** Call this on /auth/callback. Returns the path to open next. */
    async handleCallback(): Promise<string> {
      const answer = new URLSearchParams(window.location.search);
      const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? "null") as {
        codeVerifier: string;
        state: string;
        returnTo: string;
      } | null;
      sessionStorage.removeItem(PENDING);
      if (answer.get("error")) throw new Error(answer.get("error_description") ?? "Sign-in failed");
      const code = answer.get("code");
      if (!code || !pending || answer.get("state") !== pending.state) throw new Error("Start the sign-in again");
      await session.adopt(await auth.exchangeCodeForTokens({ code, codeVerifier: pending.codeVerifier, redirectUri }));
      // Only a path inside this app.
      return /^\/(?![/\\])/.test(pending.returnTo) ? pending.returnTo : "/";
    },

    async signOut(): Promise<void> {
      const { accessToken, refreshToken, idToken } = session.getTokens();
      const token = refreshToken ?? accessToken;
      if (token) await auth.revokeToken(token, accessToken ?? undefined);
      await session.clearSession(null, { emit: false });
      window.location.replace(
        auth.buildEndSessionUrl({
          idTokenHint: idToken ?? undefined,
          postLogoutRedirectUri: `${window.location.origin}/`,
        }),
      );
    },
  };
}
