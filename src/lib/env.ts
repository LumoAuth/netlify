import type { NetlifySDKContext } from "@netlify/sdk/ui/functions";
import type { FrameworkId } from "./frameworks.js";
import { FRAMEWORKS } from "./frameworks.js";

export type NetlifyClient = Pick<
  NetlifySDKContext["client"],
  "getEnvironmentVariables" | "createOrUpdateVariable" | "deleteEnvironmentVariable"
>;

export type PlainVariable = { key: string; production: string; preview: string };

/** Names under which the project finds its LumoAuth settings. None of these values is a secret. */
export const settingsVariables = (input: {
  framework: FrameworkId;
  baseUrl: string;
  orgId: string;
  productionClientId: string;
  previewClientId: string;
}): PlainVariable[] => {
  const { prefix } = FRAMEWORKS[input.framework];
  const same = (key: string, value: string) => ({ key, production: value, preview: value });
  const client = (key: string) => ({ key, production: input.productionClientId, preview: input.previewClientId });
  return [
    same(`${prefix}LUMOAUTH_DOMAIN`, input.baseUrl),
    same(`${prefix}LUMOAUTH_ORG_ID`, input.orgId),
    client(`${prefix}LUMOAUTH_CLIENT_ID`),
    // The same settings for server code, under the names that the server SDKs use.
    same("LUMOAUTH_URL", input.baseUrl),
    same("LUMOAUTH_ORG_ID", input.orgId),
    client("LUMOAUTH_CLIENT_ID"),
  ];
};

export class ProjectEnv {
  constructor(
    private readonly client: NetlifyClient,
    private readonly accountId: string,
    private readonly siteId: string,
  ) {}

  async keys(): Promise<Set<string>> {
    const variables = await this.client.getEnvironmentVariables({ accountId: this.accountId, siteId: this.siteId });
    return new Set(variables.map((variable) => variable.key));
  }

  async setPlain(variables: PlainVariable[]): Promise<void> {
    await Promise.all(
      variables.map(({ key, production, preview }) =>
        this.client.createOrUpdateVariable({
          accountId: this.accountId,
          siteId: this.siteId,
          key,
          value: production === preview ? production : this.perContext(production, preview),
        }),
      ),
    );
  }

  /**
   * Stores a value as a Netlify secret. Netlify asks for explicit scopes on a secret, and not every
   * Netlify plan has scopes. There the value becomes an ordinary variable; returns false then.
   */
  async setSecret(key: string, production: string, preview: string): Promise<boolean> {
    const variable = {
      accountId: this.accountId,
      siteId: this.siteId,
      key,
      value: this.perContext(production, preview),
    };
    try {
      await this.client.createOrUpdateVariable({
        ...variable,
        isSecret: true,
        scopes: ["builds", "functions", "runtime"],
      });
      return true;
    } catch {
      await this.client.createOrUpdateVariable(variable);
      return false;
    }
  }

  async remove(keys: string[]): Promise<void> {
    const present = await this.keys();
    await Promise.all(
      keys
        .filter((key) => present.has(key))
        .map((key) =>
          this.client.deleteEnvironmentVariable({ accountId: this.accountId, siteId: this.siteId, key }),
        ),
    );
  }

  private perContext(production: string, preview: string) {
    return { production, deployPreview: preview, branchDeploys: preview, dev: preview };
  }
}
