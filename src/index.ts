import { NetlifyExtension } from "@netlify/sdk";
import type { PreviewResult } from "./endpoints/register-preview.js";
import type { SiteConfig } from "./schema/site-config.js";
import type { TeamConfig } from "./schema/team-config.js";

const extension = new NetlifyExtension<SiteConfig, TeamConfig>();

const DOCS = "Add its callback address to the application in LumoAuth to use sign-in there.";

/**
 * Netlify runs this in every build of the team. It does nothing in a project without LumoAuth,
 * and it never fails a build: a preview without sign-in is better than no preview.
 */
extension.addBuildEventHandler("onPreBuild", async ({ constants, extensionEndpointFetch, utils }) => {
  const { CONTEXT, DEPLOY_PRIME_URL, LUMOAUTH_CLIENT_ID, LUMOAUTH_ORG_ID } = process.env;
  if (!LUMOAUTH_CLIENT_ID || !LUMOAUTH_ORG_ID) return;
  if (constants.IS_LOCAL || CONTEXT === "production" || !DEPLOY_PRIME_URL) return;

  const show = (summary: string) => utils.status.show({ title: "LumoAuth", summary });
  try {
    const response = await extensionEndpointFetch("/api/register-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: DEPLOY_PRIME_URL }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`The extension answered ${response.status}`);
    const { result } = (await response.json()) as PreviewResult;
    if (result === "added" || result === "present") show(`Sign-in works at ${DEPLOY_PRIME_URL}`);
    if (result === "manual" || result === "custom") show(`${DEPLOY_PRIME_URL} is not registered. ${DOCS}`);
  } catch (error) {
    console.warn("LumoAuth: could not register this preview.", error instanceof Error ? error.message : error);
    show(`Could not register ${DEPLOY_PRIME_URL}. ${DOCS}`);
  }
});

export { extension };
