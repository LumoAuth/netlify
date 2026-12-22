import type { Config } from "@netlify/functions";
import { createNetlifyTRPCHandler } from "@netlify/sdk/ui/functions/trpc";
import { appRouter } from "../server/router.js";

export const config: Config = { path: ["/api/trpc{/*}?"] };

export default createNetlifyTRPCHandler({
  endpoint: "/api/trpc",
  router: appRouter,
  createContext: ({ req }) => ({ tokenIssuer: req.headers.get("Nf-UIExt-Netlify-Token-Issuer") }),
});
