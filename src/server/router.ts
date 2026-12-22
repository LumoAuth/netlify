import { randomUUID } from "node:crypto";
import * as z from "zod";
import { encrypt, keyContext } from "../lib/crypto.js";
import { ProjectEnv } from "../lib/env.js";
import { detectFramework, FRAMEWORKS } from "../lib/frameworks.js";
import { LumoAuthApi } from "../lib/lumoauth-api.js";
import { disconnectProject, SetupError, setUpProject } from "../lib/provision.js";
import { localOrigins, productionOrigins, urlsFor } from "../lib/urls.js";
import { SetupInputSchema } from "../schema/site-config.js";
import {
  AddConnectionSchema,
  type Connection,
  type PublicConnection,
  REGIONS,
  type TeamConfig,
} from "../schema/team-config.js";
import { apiFor, loadSiteConfig, loadTeam } from "./context.js";
import { router, siteProcedure, teamProcedure } from "./trpc.js";

const toPublic = ({ apiKey, ...connection }: Connection): PublicConnection => ({
  ...connection,
  hasApiKey: apiKey !== null,
});

const find = (team: TeamConfig, id: string): Connection => {
  const connection = team.connections.find((entry) => entry.id === id);
  if (!connection) throw new SetupError("The connection to LumoAuth was removed. Choose another one.");
  return connection;
};

export const appRouter = router({
  team: router({
    connections: teamProcedure.query(async ({ ctx }) =>
      (await loadTeam(ctx.client, ctx.teamId)).connections.map(toPublic),
    ),

    /** Adds an organization, or replaces the key of one that is there. */
    connect: teamProcedure.input(AddConnectionSchema).mutation(async ({ ctx, input }) => {
      const team = await loadTeam(ctx.client, ctx.teamId);
      const known = team.connections.find((entry) => entry.region === input.region && entry.orgId === input.orgId);
      const id = known?.id ?? randomUUID();
      const connection: Connection = { id, region: input.region, orgId: input.orgId, apiKey: null, access: [] };
      if (input.apiKey) {
        connection.access = await new LumoAuthApi(REGIONS[input.region].baseUrl, input.orgId, input.apiKey).probe();
        connection.apiKey = encrypt(input.apiKey, keyContext(ctx.teamId, id));
      }
      await ctx.client.upsertTeamConfiguration(ctx.teamId, {
        version: 1,
        connections: known
          ? team.connections.map((entry) => (entry.id === id ? connection : entry))
          : [...team.connections, connection],
      } satisfies TeamConfig);
      return toPublic(connection);
    }),

    remove: teamProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
      const team = await loadTeam(ctx.client, ctx.teamId);
      await ctx.client.upsertTeamConfiguration(ctx.teamId, {
        version: 1,
        connections: team.connections.filter(({ id }) => id !== input.id),
      } satisfies TeamConfig);
    }),
  }),

  site: router({
    status: siteProcedure.query(async ({ ctx }) => {
      const [team, config] = await Promise.all([
        loadTeam(ctx.client, ctx.teamId),
        loadSiteConfig(ctx.client, ctx.teamId, ctx.siteId),
      ]);
      return {
        siteName: ctx.site.name,
        origins: productionOrigins(ctx.site),
        detectedFramework: detectFramework(ctx.site.published_deploy?.framework),
        connections: team.connections.map(toPublic),
        config,
      };
    }),

    setUp: siteProcedure.input(SetupInputSchema).mutation(async ({ ctx, input }) => {
      const [team, previous] = await Promise.all([
        loadTeam(ctx.client, ctx.teamId),
        loadSiteConfig(ctx.client, ctx.teamId, ctx.siteId),
      ]);
      const connection = find(team, input.connectionId);
      return setUpProject(input, {
        api: apiFor(ctx.teamId, connection),
        env: new ProjectEnv(ctx.client, ctx.teamId, ctx.siteId),
        connection,
        site: ctx.site,
        previous,
        save: (config) => ctx.client.upsertSiteConfiguration(ctx.teamId, ctx.siteId, config),
      });
    }),

    assignRole: siteProcedure
      .input(z.object({ role: z.string(), email: z.string().trim().email("Enter an email address") }))
      .mutation(async ({ ctx, input }) => {
        const [team, config] = await Promise.all([
          loadTeam(ctx.client, ctx.teamId),
          loadSiteConfig(ctx.client, ctx.teamId, ctx.siteId),
        ]);
        // Only the roles of this project: the key could hand out every role of the organization.
        if (!config?.roles.some(({ slug }) => slug === input.role)) throw new SetupError("This project has no such role.");
        const api = apiFor(ctx.teamId, find(team, config.connectionId));
        if (!api) throw new SetupError("Assign roles in LumoAuth: this connection has no API key.");
        await api.assignRole(input.role, input.email);
      }),

    disconnect: siteProcedure
      .input(z.object({ deleteApplications: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        const [team, config] = await Promise.all([
          loadTeam(ctx.client, ctx.teamId),
          loadSiteConfig(ctx.client, ctx.teamId, ctx.siteId),
        ]);
        if (!config) return;
        await disconnectProject(config, {
          api: input.deleteApplications ? apiFor(ctx.teamId, find(team, config.connectionId)) : null,
          env: new ProjectEnv(ctx.client, ctx.teamId, ctx.siteId),
          deleteApplications: input.deleteApplications,
        });
        await ctx.client.deleteSiteConfiguration(ctx.teamId, ctx.siteId);
      }),

    /** The addresses to enter by hand for a connection without an API key. */
    addresses: siteProcedure.input(SetupInputSchema.pick({ framework: true })).query(({ ctx, input }) => {
      const framework = FRAMEWORKS[input.framework];
      return urlsFor([...productionOrigins(ctx.site), ...localOrigins(framework)], framework.callbackPath);
    }),
  }),
});

export type AppRouter = typeof appRouter;
