import type { SiteConfig } from "../schema/site-config.js";
import { FRAMEWORKS } from "./frameworks.js";
import type { LumoAuthApi } from "./lumoauth-api.js";
import { dropOldPreviews, includesUrls, mergeUrls, urlsFor } from "./urls.js";

/**
 * Lets one preview address use sign-in. LumoAuth compares redirect URIs exactly and has no wildcards,
 * so each Deploy Preview, branch deploy and agent run needs its own entry.
 * Only the preview application changes. Production never accepts a preview address.
 */
export const registerPreview = async (
  api: LumoAuthApi,
  config: SiteConfig,
  origin: string,
  siteName: string,
  wait = (attempt: number) => new Promise<void>((done) => setTimeout(done, attempt * 300 + Math.random() * 300)),
): Promise<"added" | "present"> => {
  const wanted = urlsFor([origin], FRAMEWORKS[config.framework].callbackPath);
  // Two builds can write the list at the same time. Read it again, and repeat when the entry is gone.
  for (let attempt = 1; attempt <= 4; attempt++) {
    const application = await api.getApplication(config.previewClientId);
    if (!application) throw new Error("The preview application no longer exists in LumoAuth");
    if (includesUrls(application, wanted)) return attempt === 1 ? "present" : "added";
    await api.updateApplication(config.previewClientId, dropOldPreviews(mergeUrls(application, wanted), siteName));
    await wait(attempt);
  }
  const application = await api.getApplication(config.previewClientId);
  if (application && includesUrls(application, wanted)) return "added";
  throw new Error("Another build kept replacing the list of preview addresses");
};
