import type { Config } from "@netlify/functions";
import { withNetlifySDKContext } from "@netlify/sdk/ui/functions";
import { registerPreview } from "../lib/preview.js";
import { previewOrigin } from "../lib/urls.js";
import { apiFor, loadSite, loadSiteConfig, loadTeam } from "../server/context.js";

export const config: Config = { path: "/api/register-preview", method: "POST" };

/** What the build handler shows. `manual` and `custom` need a person to add the address. */
export type PreviewResult = { result: "added" | "present" | "manual" | "custom" | "off" };

const answer = (result: PreviewResult["result"], status = 200) => Response.json({ result }, { status });

/** Called by the build handler, with the token that Netlify gave to the build. */
export default withNetlifySDKContext(async (req, { client, teamId, siteId, auth }) => {
  if (!teamId || !siteId || !auth.netlifyToken) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const settings = await loadSiteConfig(client, teamId, siteId);
    if (!settings) return answer("off");
    if (!settings.managed) return answer("manual");
    const [site, team, body] = await Promise.all([
      loadSite(client, teamId, siteId),
      loadTeam(client, teamId),
      req.json().catch(() => null) as Promise<{ url?: unknown } | null>,
    ]);
    if (!site) return Response.json({ error: "forbidden" }, { status: 403 });
    const origin = typeof body?.url === "string" ? previewOrigin(body.url, site.name) : null;
    if (!origin) return answer("custom");
    const connection = team.connections.find(({ id }) => id === settings.connectionId);
    const api = connection ? apiFor(teamId, connection) : null;
    if (!api) return answer("manual");
    return answer(await registerPreview(api, settings, origin, site.name));
  } catch (error) {
    console.error("Could not register a preview", { siteId, error });
    return Response.json({ error: "failed" }, { status: 502 });
  }
});
