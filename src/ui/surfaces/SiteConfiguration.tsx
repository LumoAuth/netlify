import {
  Alert,
  Button,
  ButtonGroup,
  Card,
  CardLoader,
  CardTitle,
  ClipboardButton,
  Form,
  FormField,
  Link,
  Select,
  SiteConfigurationSurface,
} from "@netlify/sdk/ui/react/components";
import { useState } from "react";
import * as z from "zod";
import access from "../../../templates/lumoauth-access.ts?raw";
import approval from "../../../templates/lumoauth-approval.ts?raw";
import session from "../../../templates/lumoauth-session.ts?raw";
import mcp from "../../../templates/mcp.ts?raw";
import { buildPrompt } from "../../lib/prompt.js";
import type { SetupReport } from "../../lib/provision.js";
import type { SiteConfig } from "../../schema/site-config.js";
import { REGIONS } from "../../schema/team-config.js";
import { Brand } from "../components/Brand.js";
import { SetupForm } from "../components/SetupForm.js";
import { trpc } from "../trpc.js";

const STATUS = { done: "Done", unchanged: "Already there", warning: "Needs attention", failed: "Failed" } as const;

const Report = ({ report }: { report: SetupReport }) => (
  <Alert type={!report.ok ? "error" : report.steps.some(({ status }) => status === "warning") ? "warn" : "success"}>
    <p className="tw-font-semibold">
      {report.ok ? "LumoAuth is set up for this project." : "Some steps failed. Fix them and run the setup again."}
    </p>
    <ul className="tw-mt-2">
      {report.steps.map(({ label, status, detail }) => (
        <li key={label} className="tw-break-words tw-text-sm">
          <strong>
            {STATUS[status]}: {label}.
          </strong>{" "}
          {detail}
        </li>
      ))}
    </ul>
  </Alert>
);

const PromptCard = ({ config, siteName }: { config: SiteConfig; siteName: string }) => {
  const [open, setOpen] = useState(false);
  const prompt = buildPrompt(config, siteName, { access, session, approval, mcp });
  return (
    <Card>
      <CardTitle>Give this prompt to your AI agent</CardTitle>
      <p>
        Copy the prompt, open Agent Runs and paste it. It fits the choices that you made here, and it holds no secret.
        It also works in Claude Code, Cursor and other coding agents.
      </p>
      <div className="tw-my-4 tw-flex tw-items-center tw-gap-3">
        <span className="tw-flex tw-items-center tw-gap-2 tw-font-semibold">
          <ClipboardButton value={prompt} /> Copy the prompt
        </span>
        <Button href={`https://app.netlify.com/projects/${siteName}/agents`} target="_blank" rel="noreferrer">
          Open Agent Runs
        </Button>
        <Button level="secondary" onClick={() => setOpen(!open)}>
          {open ? "Hide the prompt" : "Read the prompt"}
        </Button>
      </div>
      {open && (
        <pre className="tw-max-h-96 tw-overflow-auto tw-whitespace-pre-wrap tw-break-words tw-rounded tw-border tw-p-4 tw-text-sm">
          {prompt}
        </pre>
      )}
    </Card>
  );
};

const RoleSchema = z.object({
  role: z.string().min(1),
  email: z.string().trim().email("Enter an email address"),
});

const RolesCard = ({ config }: { config: SiteConfig }) => {
  const [done, setDone] = useState<string | null>(null);
  const assign = trpc.site.assignRole.useMutation();
  return (
    <Card>
      <CardTitle>Give a person a role</CardTitle>
      <p className="tw-mb-4">
        New people have no role. Start with yourself: sign up in your app, then make yourself an administrator here.
      </p>
      {done && (
        <Alert type="success" onClose={() => setDone(null)}>
          {done}
        </Alert>
      )}
      <Form
        key={done ?? "form"}
        schema={RoleSchema}
        defaultValues={{ role: config.roles[0]?.slug ?? "", email: "" }}
        submitButtonLabel="Give the role"
        onSubmit={async (values) => {
          await assign.mutateAsync(values);
          setDone(`${values.email} now has the role ${values.role}.`);
        }}
      >
        <FormField name="email" label="Email address" required />
        <Select name="role" label="Role" options={config.roles.map(({ slug, name }) => ({ value: slug, label: name }))} />
      </Form>
    </Card>
  );
};

const DisconnectCard = ({ config, onDone }: { config: SiteConfig; onDone: () => Promise<unknown> }) => {
  const [confirming, setConfirming] = useState(false);
  const disconnect = trpc.site.disconnect.useMutation({ onSuccess: onDone });
  const run = (deleteApplications: boolean) => disconnect.mutate({ deleteApplications });
  return (
    <Card>
      <CardTitle className="tw-mb-4">Disconnect</CardTitle>
      {disconnect.error && <Alert type="error">{disconnect.error.message}</Alert>}
      {confirming ? (
        <>
          <p className="tw-mb-4">
            This removes the LumoAuth variables from the project. Sign-in stops with the next deploy.
            {config.managed &&
              " You can also delete the applications, rules, agent and MCP server in LumoAuth. Then sign-in stops at once. Permissions, roles and people stay."}
          </p>
          <ButtonGroup>
            <Button level="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={disconnect.isPending} onClick={() => run(false)}>
              Remove the variables
            </Button>
            {config.managed && (
              <Button variant="danger" loading={disconnect.isPending} onClick={() => run(true)}>
                Remove and delete in LumoAuth
              </Button>
            )}
          </ButtonGroup>
        </>
      ) : (
        <Button level="secondary" onClick={() => setConfirming(true)}>
          Disconnect this project
        </Button>
      )}
    </Card>
  );
};

export const SiteConfiguration = () => {
  const status = trpc.site.status.useQuery();
  const setUp = trpc.site.setUp.useMutation();
  const [report, setReport] = useState<SetupReport | null>(null);

  if (status.isPending) return <CardLoader />;
  if (status.error) {
    return (
      <SiteConfigurationSurface>
        <Alert type="error">{status.error.message}</Alert>
      </SiteConfigurationSurface>
    );
  }
  const { config, connections, siteName } = status.data;

  return (
    <SiteConfigurationSurface>
      <Brand />
      {report && <Report report={report} />}
      {config && (
        <>
          <Card>
            <CardTitle>LumoAuth is active</CardTitle>
            <p>
              Organization <strong>{config.orgId}</strong>, production client ID <code>{config.productionClientId}</code>
            </p>
            <p className="tw-mt-2">
              <Link href={`${REGIONS[config.region].baseUrl}/orgs/${config.orgId}/portal/`}>Open the LumoAuth portal</Link>
            </p>
            <p className="tw-mt-2 tw-text-sm">
              A deploy reads the variables when it is built. Deploy the project again after a change.
            </p>
          </Card>
          <PromptCard config={config} siteName={siteName} />
          {config.managed && config.roles.length > 0 && <RolesCard config={config} />}
        </>
      )}
      {connections.length === 0 ? (
        <Alert type="info">
          Connect a LumoAuth organization first. A Team Owner does this in the team settings, under Extensions, LumoAuth.
        </Alert>
      ) : (
        <SetupForm
          key={JSON.stringify(config)}
          status={status.data}
          onSubmit={async (input) => {
            setReport(null);
            try {
              setReport(await setUp.mutateAsync(input));
            } finally {
              await status.refetch();
            }
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      {config && (
        <DisconnectCard
          config={config}
          onDone={() => {
            setReport(null);
            return status.refetch();
          }}
        />
      )}
    </SiteConfigurationSurface>
  );
};
