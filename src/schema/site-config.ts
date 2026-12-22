import * as z from "zod";
import { APP_TYPE_IDS, MECHANISM_IDS, RULE_IDS } from "../lib/blueprints.js";
import { FRAMEWORK_IDS } from "../lib/frameworks.js";

/** `invoices`, `purchase_orders`. The same rule as a LumoAuth permission slug, without dots. */
const RESOURCE = /^[a-z][a-z0-9]*(?:[_-][a-z0-9]+)*$/;

export const ResourceSchema = z
  .string()
  .max(40)
  .regex(RESOURCE, "Use lowercase letters, digits, hyphens and underscores, for example purchase_orders");

export const SetupInputSchema = z.object({
  connectionId: z.string().min(1),
  framework: z.enum(FRAMEWORK_IDS),
  appType: z.enum(APP_TYPE_IDS),
  mechanisms: z.array(z.enum(MECHANISM_IDS)),
  resources: z.array(ResourceSchema).max(12),
  rules: z.array(z.enum(RULE_IDS)),
  /** Client ID of an existing application, for a connection without an API key. */
  clientId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]{4,128}$/, "Copy the client ID from the application in LumoAuth")
    .optional(),
});
export type SetupInput = z.output<typeof SetupInputSchema>;

export const SiteConfigSchema = z.object({
  version: z.literal(1),
  connectionId: z.string(),
  region: z.enum(["us", "eu"]),
  orgId: z.string(),
  framework: z.enum(FRAMEWORK_IDS),
  appType: z.enum(APP_TYPE_IDS),
  mechanisms: z.array(z.enum(MECHANISM_IDS)),
  resources: z.array(z.string()),
  rules: z.array(z.enum(RULE_IDS)),
  /** True when LumoAuth holds the applications that this extension created. */
  managed: z.boolean(),
  productionClientId: z.string(),
  previewClientId: z.string(),
  roles: z.array(z.object({ slug: z.string(), name: z.string() })),
  policyIds: z.array(z.number()),
  agentId: z.string().nullable(),
  mcp: z.object({ serverId: z.string(), resource: z.string() }).nullable(),
  siteUrl: z.string(),
  /** Every variable that the extension wrote, so that it can remove them. */
  envKeys: z.array(z.string()),
});
export type SiteConfig = z.output<typeof SiteConfigSchema>;
