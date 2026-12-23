import {
  Alert,
  Button,
  Card,
  CardLoader,
  CardTitle,
  Form,
  FormField,
  FormFieldSecret,
  Link,
  Select,
  TeamConfigurationSurface,
} from "@netlify/sdk/ui/react/components";
import { useState } from "react";
import {
  ACCESS_AREAS,
  type AccessArea,
  AddConnectionSchema,
  type PublicConnection,
  REGIONS,
} from "../../schema/team-config.js";
import { Brand } from "../components/Brand.js";
import { trpc } from "../trpc.js";

const AREA_LABELS: Record<AccessArea, string> = {
  applications: "applications",
  roles: "roles and permissions",
  rules: "conditional rules",
  agents: "AI agents and MCP servers",
};

const regionOptions = Object.entries(REGIONS).map(([value, { label }]) => ({ value, label }));

const Connection = ({ connection }: { connection: PublicConnection }) => {
  const utils = trpc.useUtils();
  const [confirming, setConfirming] = useState(false);
  const remove = trpc.team.remove.useMutation({ onSuccess: () => utils.team.connections.invalidate() });
  const missing = ACCESS_AREAS.filter((area) => !connection.access.includes(area));
  return (
    <li className="tw-flex tw-items-start tw-justify-between tw-gap-4 tw-py-4">
      <div>
        <p className="tw-font-semibold">
          {connection.orgId} <span className="tw-font-normal">({REGIONS[connection.region].label})</span>
        </p>
        <p className="tw-text-sm">
          {connection.hasApiKey
            ? `Sets up ${connection.access.map((area) => AREA_LABELS[area]).join(", ")}.`
            : "No API key. Each project needs the client ID of an application that you create in LumoAuth."}
        </p>
        {connection.hasApiKey && missing.length > 0 && (
          <p className="tw-text-sm">The key has no access to {missing.map((area) => AREA_LABELS[area]).join(", ")}.</p>
        )}
        {remove.error && <Alert type="error">{remove.error.message}</Alert>}
        {confirming && (
          <p className="tw-text-sm">
            Projects that use this connection keep working. New Deploy Previews will not get sign-in.
          </p>
        )}
      </div>
      {confirming ? (
        <div className="tw-flex tw-shrink-0 tw-gap-2">
          <Button level="secondary" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate({ id: connection.id })}>
            Remove
          </Button>
        </div>
      ) : (
        <Button level="secondary" onClick={() => setConfirming(true)}>
          Remove
        </Button>
      )}
    </li>
  );
};

export const TeamConfiguration = () => {
  const utils = trpc.useUtils();
  const connections = trpc.team.connections.useQuery();
  const [added, setAdded] = useState<string | null>(null);
  const connect = trpc.team.connect.useMutation({
    onSuccess: async (connection) => {
      setAdded(connection.orgId);
      await utils.team.connections.invalidate();
    },
  });

  if (connections.isPending) return <CardLoader />;
  const list = connections.data ?? [];

  return (
    <TeamConfigurationSurface>
      <Brand />
      {connections.error && <Alert type="error">{connections.error.message}</Alert>}
      {added && (
        <Alert type="success" onClose={() => setAdded(null)}>
          {added} is connected. Now open a project and select LumoAuth in the navigation of the project. Add sign-in there.
        </Alert>
      )}
      {list.length > 0 && (
        <Card>
          <CardTitle>Connected organizations</CardTitle>
          <ul className="tw-divide-y">
            {list.map((connection) => (
              <Connection key={connection.id} connection={connection} />
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <CardTitle>{list.length > 0 ? "Connect another organization" : "Connect LumoAuth"}</CardTitle>
        <p className="tw-mb-6">
          No LumoAuth organization yet? <Link href="https://app.lumoauth.dev/register">Create one</Link>.
        </p>
        <Form
          key={added ?? "new"}
          schema={AddConnectionSchema}
          defaultValues={{ region: "us", orgId: "", apiKey: "" }}
          submitButtonLabel="Connect"
          onSubmit={async (values) => {
            await connect.mutateAsync(values);
          }}
        >
          <Select name="region" label="Region" options={regionOptions} helpText="Where your organization was created." />
          <FormField
            name="orgId"
            label="Organization slug"
            placeholder="acme-corp"
            helpText="The part after /orgs/ in the address of the LumoAuth portal."
            required
          />
          <FormFieldSecret
            name="apiKey"
            label="API key (recommended)"
            helpText={
              <span>
                With a key, the extension creates the applications, roles and rules for you. Create it in LumoAuth under
                Developer tools, API keys, with the scopes <code>admin:clients:read</code> and <code>admin:clients:write</code>.
                Add the read and write scopes of <code>admin:permissions</code>, <code>admin:roles</code>,{" "}
                <code>admin:abac</code> and <code>admin:agents</code> for access control. The key is stored encrypted.
                Leave it empty to enter client IDs yourself.
              </span>
            }
          />
        </Form>
      </Card>
    </TeamConfigurationSurface>
  );
};
