import type { NetlifySDKContext } from "@netlify/sdk/ui/functions";
import { decrypt, keyContext } from "../lib/crypto.js";
import { LumoAuthApi } from "../lib/lumoauth-api.js";
import type { SiteDetails } from "../lib/urls.js";
import { type SiteConfig, SiteConfigSchema } from "../schema/site-config.js";
import { type Connection, REGIONS, type TeamConfig, TeamConfigSchema } from "../schema/team-config.js";

/**
 * The team and project IDs of a request are plain headers, so they prove nothing by themselves.
 * Every read below goes through Netlify's API with the caller's token, and Netlify checks the token.
 */
type Client = NetlifySDKContext["client"];

/** Thrown for stored data that does not parse, so that nothing overwrites it by accident. */
export class StoredConfigError extends Error {}

export const loadTeam = async (client: Client, teamId: string): Promise<TeamConfig> => {
  const stored = await client.getTeamConfiguration(teamId);
  if (!stored || Object.keys((stored.config as object | null) ?? {}).length === 0) return { version: 1, connections: [] };
  const parsed = TeamConfigSchema.safeParse(stored.config);
  if (!parsed.success) throw new StoredConfigError("The saved team settings are not readable");
  return parsed.data;
};

export const loadSiteConfig = async (client: Client, teamId: string, siteId: string): Promise<SiteConfig | null> => {
  const stored = await client.getSiteConfiguration(teamId, siteId);
  if (!stored || Object.keys((stored.config as object | null) ?? {}).length === 0) return null;
  const parsed = SiteConfigSchema.safeParse(stored.config);
  if (!parsed.success) throw new StoredConfigError("The saved project settings are not readable");
  return parsed.data;
};

/** Null when the project belongs to another team. */
export const loadSite = async (client: Client, teamId: string, siteId: string): Promise<SiteDetails | null> => {
  const site = (await client.getSite(siteId)) as unknown as SiteDetails;
  return site.id === siteId && (site.account_id === undefined || site.account_id === teamId) ? site : null;
};

export const apiFor = (teamId: string, connection: Connection): LumoAuthApi | null =>
  connection.apiKey
    ? new LumoAuthApi(
        REGIONS[connection.region].baseUrl,
        connection.orgId,
        decrypt(connection.apiKey, keyContext(teamId, connection.id)),
      )
    : null;
