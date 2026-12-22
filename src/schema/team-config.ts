import * as z from "zod";

export const REGIONS = {
  us: { label: "United States", baseUrl: "https://app.lumoauth.dev" },
  eu: { label: "Europe", baseUrl: "https://eu.app.lumoauth.dev" },
} as const;

export const RegionSchema = z.enum(["us", "eu"]);
export type Region = z.output<typeof RegionSchema>;

/** The parts of the Admin API that a connection's API key can reach. */
export const ACCESS_AREAS = ["applications", "roles", "rules", "agents"] as const;
export type AccessArea = (typeof ACCESS_AREAS)[number];

export const ConnectionSchema = z.object({
  id: z.string().min(1),
  region: RegionSchema,
  orgId: z.string().min(1),
  /** Encrypted by src/lib/crypto.ts. Null: the team enters client IDs by hand. */
  apiKey: z.string().nullable(),
  access: z.array(z.enum(ACCESS_AREAS)),
});
export type Connection = z.output<typeof ConnectionSchema>;

export const TeamConfigSchema = z.object({
  version: z.literal(1),
  connections: z.array(ConnectionSchema),
});
export type TeamConfig = z.output<typeof TeamConfigSchema>;

/** What the browser may see. It never holds the key, not even encrypted. */
export type PublicConnection = Omit<Connection, "apiKey"> & { hasApiKey: boolean };

export const AddConnectionSchema = z.object({
  region: RegionSchema,
  orgId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "Enter the slug from the portal address: /orgs/<slug>/portal"),
  apiKey: z
    .string()
    .trim()
    .regex(/^(?:lmk_[A-Za-z0-9]{16,})?$/, "An API key starts with lmk_")
    .optional(),
});
export type AddConnection = z.output<typeof AddConnectionSchema>;
