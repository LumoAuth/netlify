import { Alert, Card, CardTitle, Checkbox, Form, FormField, Select } from "@netlify/sdk/ui/react/components";
import { useEffect, useRef } from "react";
import * as z from "zod";
import {
  APP_TYPE_IDS,
  APP_TYPES,
  type AppTypeId,
  MECHANISM_IDS,
  MECHANISMS,
  type MechanismId,
  RULE_IDS,
  RULES,
  type RuleId,
} from "../../lib/blueprints.js";
import { FRAMEWORK_IDS, FRAMEWORKS, type FrameworkId } from "../../lib/frameworks.js";
import { ResourceSchema, type SetupInput } from "../../schema/site-config.js";
import { REGIONS } from "../../schema/team-config.js";
import { type Outputs, trpc } from "../trpc.js";

type Status = Outputs["site"]["status"];

const parseResources = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];

const FormSchema = z.object({
  connectionId: z.string().min(1, "Choose a connection"),
  framework: z.enum(FRAMEWORK_IDS),
  appType: z.enum(APP_TYPE_IDS),
  clientId: z.string(),
  resources: z.string().superRefine((text, context) => {
    const resources = parseResources(text);
    const bad = resources.find((resource) => !ResourceSchema.safeParse(resource).success);
    if (bad) context.addIssue({ code: "custom", message: `${bad} is not valid. Use lowercase letters, digits, - and _` });
    if (resources.length > 12) context.addIssue({ code: "custom", message: "Enter up to 12 names" });
  }),
  mechanisms: z.record(z.boolean()),
  rules: z.record(z.boolean()),
});

const flags = <Id extends string>(ids: readonly Id[], on: readonly string[]) =>
  Object.fromEntries(ids.map((id) => [id, on.includes(id)]));
const chosen = <Id extends string>(ids: readonly Id[], values: Record<string, boolean>) =>
  ids.filter((id) => values[id]);

const Addresses = ({ framework }: { framework: FrameworkId }) => {
  const { data } = trpc.site.addresses.useQuery({ framework });
  if (!data) return null;
  return (
    <Alert type="info">
      <p>
        In LumoAuth, create a <strong>Single-page or mobile app</strong> with these values. Add the address of each
        Deploy Preview in which you want to test sign-in.
      </p>
      <dl className="tw-mt-2 tw-break-all tw-text-sm">
        <dt className="tw-font-semibold">Redirect URIs</dt>
        {data.redirectUris.map((uri) => (
          <dd key={uri}>{uri}</dd>
        ))}
        <dt className="tw-mt-2 tw-font-semibold">Browser CORS origins</dt>
        {data.allowedOrigins.map((uri) => (
          <dd key={uri}>{uri}</dd>
        ))}
        <dt className="tw-mt-2 tw-font-semibold">Post-logout redirect URIs</dt>
        {data.postLogoutRedirectUris.map((uri) => (
          <dd key={uri}>{uri}</dd>
        ))}
      </dl>
    </Alert>
  );
};

/** Changes the ticked options when the person picks another kind of app. */
const Defaults = ({ appType, apply }: { appType: AppTypeId; apply: (appType: AppTypeId) => void }) => {
  const last = useRef(appType);
  useEffect(() => {
    if (last.current === appType) return;
    last.current = appType;
    apply(appType);
  }, [appType, apply]);
  return null;
};

export const SetupForm = ({
  status,
  onSubmit,
}: {
  status: Status;
  onSubmit: (input: SetupInput) => Promise<void>;
}) => {
  const { config, connections } = status;
  const appType = config?.appType ?? "saas";
  const connected = connections.find(({ id }) => id === config?.connectionId) ?? connections[0];
  return (
    <Card>
      <CardTitle className="tw-mb-4">{config ? "Change the setup" : "Add LumoAuth to this project"}</CardTitle>
      <Form
        schema={FormSchema}
        submitButtonLabel={config ? "Update" : "Set up LumoAuth"}
        defaultValues={{
          connectionId: connected?.id ?? "",
          framework: config?.framework ?? status.detectedFramework ?? "react",
          appType,
          clientId: config && !config.managed ? config.productionClientId : "",
          resources: (config?.resources ?? APP_TYPES[appType].resources).join(", "),
          mechanisms: flags(MECHANISM_IDS, config?.mechanisms ?? APP_TYPES[appType].mechanisms),
          rules: flags(RULE_IDS, config?.rules ?? ["verified_email"]),
        }}
        onSubmit={(values) =>
          onSubmit({
            connectionId: values.connectionId,
            framework: values.framework,
            appType: values.appType,
            mechanisms: chosen<MechanismId>(MECHANISM_IDS, values.mechanisms),
            resources: parseResources(values.resources),
            rules: values.mechanisms.rules ? chosen<RuleId>(RULE_IDS, values.rules) : [],
            ...(values.clientId.trim() ? { clientId: values.clientId.trim() } : {}),
          })
        }
      >
        {({ context }) => {
          const values = context.watch();
          const connection = connections.find(({ id }) => id === values.connectionId);
          const on = (id: MechanismId) => values.mechanisms?.[id] === true;
          const blocked = MECHANISM_IDS.filter((id) => {
            const { needs } = MECHANISMS[id];
            return on(id) && needs !== null && connection?.hasApiKey === true && !connection.access.includes(needs);
          });
          return (
            <>
              <Defaults
                appType={values.appType}
                apply={(next) => {
                  context.setValue("resources", APP_TYPES[next].resources.join(", "));
                  for (const id of MECHANISM_IDS) {
                    context.setValue(
                      `mechanisms.${id}`,
                      (APP_TYPES[next].mechanisms as readonly string[]).includes(id),
                    );
                  }
                }}
              />
              {connections.length > 1 && (
                <Select
                  name="connectionId"
                  label="LumoAuth organization"
                  options={connections.map(({ id, orgId, region }) => ({
                    value: id,
                    label: `${orgId} (${REGIONS[region].label})`,
                  }))}
                />
              )}
              <Select
                name="appType"
                label="What are you building?"
                options={APP_TYPE_IDS.map((value) => ({ value, label: APP_TYPES[value].label }))}
                helpText={APP_TYPES[values.appType]?.help}
              />
              <Select
                name="framework"
                label="Framework"
                options={FRAMEWORK_IDS.map((value) => ({ value, label: FRAMEWORKS[value].label }))}
                helpText="Sets the names of the environment variables. For a new app, pick the framework that you will ask the AI agent to use."
              />
              {connection && !connection.hasApiKey && (
                <>
                  <Addresses framework={values.framework} />
                  <FormField name="clientId" label="Client ID" helpText="Copy it from the application in LumoAuth." required />
                </>
              )}
              <fieldset className="tw-flex tw-flex-col tw-gap-4">
                <legend className="tw-mb-4 tw-font-semibold">Access control</legend>
                {MECHANISM_IDS.map((id) => (
                  <Checkbox
                    key={id}
                    name={`mechanisms.${id}`}
                    label={MECHANISMS[id].label}
                    helpText={MECHANISMS[id].help}
                  />
                ))}
              </fieldset>
              {(on("roles") || on("rules")) && (
                <FormField
                  name="resources"
                  label="What do people work with in the app?"
                  placeholder="projects, invoices"
                  helpText="Names separated by commas. Each one gets permissions to read, create, update and delete."
                />
              )}
              {on("rules") && (
                <fieldset className="tw-flex tw-flex-col tw-gap-4">
                  <legend className="tw-mb-4 tw-font-semibold">Rules</legend>
                  {RULE_IDS.map((id) => (
                    <Checkbox key={id} name={`rules.${id}`} label={RULES[id].label} />
                  ))}
                </fieldset>
              )}
              {blocked.length > 0 && (
                <Alert type="warn">
                  The API key of this organization cannot set up{" "}
                  {blocked.map((id) => MECHANISMS[id].label.toLowerCase()).join(", ")}. Connect the organization again in
                  the team settings with a key that has more scopes.
                </Alert>
              )}
            </>
          );
        }}
      </Form>
    </Card>
  );
};
