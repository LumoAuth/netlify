import type { ApplicationUrls } from "./lumoauth-api.js";
import { type Framework } from "./frameworks.js";

/** The fields of a Netlify project that the extension reads. The API returns more than the SDK's type names. */
export type SiteDetails = {
  id: string;
  name: string;
  account_id?: string | undefined;
  url?: string | undefined;
  ssl_url?: string | undefined;
  custom_domain?: string | null | undefined;
  domain_aliases?: string[] | null | undefined;
  published_deploy?: { framework?: string | null | undefined } | null | undefined;
};

const originOf = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    return `https://${url.host}`;
  } catch {
    return null;
  }
};

const unique = <T>(values: T[]): T[] => [...new Set(values)];

/** The main address first, then every other address of the production site. */
export const productionOrigins = (site: SiteDetails): string[] =>
  unique(
    [site.custom_domain, site.ssl_url, site.url, `${site.name}.netlify.app`, ...(site.domain_aliases ?? [])]
      .map(originOf)
      .filter((origin) => origin !== null),
  );

export const localOrigins = (framework: Framework): string[] =>
  unique(["http://localhost:8888", `http://localhost:${framework.devPort}`]);

export const urlsFor = (origins: string[], callbackPath: string): ApplicationUrls => ({
  redirectUris: origins.map((origin) => `${origin}${callbackPath}`),
  allowedOrigins: [...origins],
  postLogoutRedirectUris: origins.map((origin) => `${origin}/`),
});

export const mergeUrls = (current: ApplicationUrls, added: ApplicationUrls): ApplicationUrls => ({
  redirectUris: unique([...current.redirectUris, ...added.redirectUris]),
  allowedOrigins: unique([...current.allowedOrigins, ...added.allowedOrigins]),
  postLogoutRedirectUris: unique([...current.postLogoutRedirectUris, ...added.postLogoutRedirectUris]),
});

export const includesUrls = (current: ApplicationUrls, wanted: ApplicationUrls): boolean =>
  (["redirectUris", "allowedOrigins", "postLogoutRedirectUris"] as const).every((field) =>
    wanted[field].every((value) => current[field].includes(value)),
  );

/**
 * The origin of a Deploy Preview, branch deploy or agent run of this project, or null.
 * The address comes from a build, so only `<prefix>--<this project>.netlify.app` counts.
 */
export const previewOrigin = (value: string, siteName: string): string | null => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const suffix = `--${siteName.toLowerCase()}.netlify.app`;
  const prefix = url.hostname.endsWith(suffix) ? url.hostname.slice(0, -suffix.length) : "";
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(prefix) && url.port === "" && url.username === ""
    ? `https://${url.hostname}`
    : null;
};

/** Old previews go first, so that the list of a busy project stays short. */
export const MAX_PREVIEWS = 100;

export const dropOldPreviews = (urls: ApplicationUrls, siteName: string, keep = MAX_PREVIEWS): ApplicationUrls => {
  const trim = (values: string[]) => {
    const previews = values.filter((value) => previewOrigin(value, siteName) !== null);
    const dropped = new Set(previews.slice(0, Math.max(0, previews.length - keep)));
    return values.filter((value) => !dropped.has(value));
  };
  return {
    redirectUris: trim(urls.redirectUris),
    allowedOrigins: trim(urls.allowedOrigins),
    postLogoutRedirectUris: trim(urls.postLogoutRedirectUris),
  };
};
