import { type Context as NetlifyContext } from "@netlify/sdk/ui/functions/trpc";
import { initTRPC, TRPCError } from "@trpc/server";
import { EncryptionKeyError } from "../lib/crypto.js";
import { LumoAuthError } from "../lib/lumoauth-api.js";
import { describeError, SetupError } from "../lib/provision.js";
import { loadSite, StoredConfigError } from "./context.js";

export type Context = NetlifyContext<{ tokenIssuer: string | null }>;

const trpc = initTRPC.context<Context>().create({ isDev: false });

/** Only messages that were written for the person reach the browser. */
const translate = (cause: unknown): TRPCError => {
  if (cause instanceof LumoAuthError) {
    return new TRPCError({ code: "BAD_REQUEST", message: describeError(cause), cause });
  }
  if (cause instanceof SetupError || cause instanceof StoredConfigError) {
    return new TRPCError({ code: "BAD_REQUEST", message: cause.message, cause });
  }
  if (cause instanceof EncryptionKeyError) {
    return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The extension is not set up to store API keys.", cause });
  }
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Something went wrong. Try again in a moment.", cause });
};

export const router = trpc.router;

export const teamProcedure = trpc.procedure
  .use(async ({ next }) => {
    const result = await next();
    if (!result.ok && result.error.code === "INTERNAL_SERVER_ERROR") throw translate(result.error.cause ?? result.error);
    return result;
  })
  .use(async ({ ctx, next }) => {
    // Builds hold a token too, and a build runs code from pull requests. It may not change settings.
    if (ctx.tokenIssuer === "buildbot") throw new TRPCError({ code: "FORBIDDEN", message: "Not available to builds" });
    if (!ctx.teamId || !ctx.auth.netlifyToken) throw new TRPCError({ code: "UNAUTHORIZED", message: "Open this page in Netlify" });
    return next({ ctx: { ...ctx, teamId: ctx.teamId } });
  });

export const siteProcedure = teamProcedure.use(async ({ ctx, next }) => {
  if (!ctx.siteId) throw new TRPCError({ code: "BAD_REQUEST", message: "Open this page from a project" });
  const site = await loadSite(ctx.client, ctx.teamId, ctx.siteId);
  if (!site) throw new TRPCError({ code: "FORBIDDEN", message: "This project belongs to another team" });
  return next({ ctx: { ...ctx, siteId: ctx.siteId, site } });
});
