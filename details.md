Add sign-in and access control to your Netlify projects with [LumoAuth](https://lumoauth.dev). Say what kind of app you are building, and the extension sets up LumoAuth, the environment variables and a prompt for your AI agent.

## What you get

- **Sign-in** with passwords, passkeys, social login, single sign-on and MFA, on a page that LumoAuth hosts.
- **Access control that fits your app.** Pick a kind of app, such as a SaaS product, an internal tool, an online store or an MCP server. Then switch each part on or off:
  - roles and permissions
  - conditional rules, such as no deletes without MFA
  - access per item, such as one document or one project
  - approval by a person before an AI agent does something risky
  - a protected MCP server
- **A prompt for Agent Runs.** The extension writes instructions for your framework and your choices. Paste them into Agent Runs, Claude Code or Cursor. They hold no secret.
- **Sign-in in every Deploy Preview.** The extension registers the address of each Deploy Preview, branch deploy and agent run. Previews use an application of their own, so production never accepts them.

## Frameworks

Next.js, TanStack Start, React with Vite, React Router, Vue, SvelteKit, Astro and Nuxt.

## Before you start

You need a LumoAuth organization. You can [create one](https://app.lumoauth.dev/register).

An API key lets the extension set up LumoAuth for you. Create it in the LumoAuth portal under **Developer tools → API keys**. Without a key, you create the application in LumoAuth and enter its client ID. The [pricing page](https://docs.lumoauth.dev/pricing-matrix) shows which plans include the Admin API.

| Scopes of the API key | Needed for |
|---|---|
| `admin:clients:read`, `admin:clients:write` | Applications (always) |
| `admin:permissions:read`, `admin:permissions:write`, `admin:roles:read`, `admin:roles:write` | Roles and permissions |
| `admin:abac:read`, `admin:abac:write` | Conditional rules |
| `admin:agents:read`, `admin:agents:write` | AI agents and MCP servers |

## Set up

1. Install the extension for your team.
2. In the team settings, open **Extensions → LumoAuth** and connect your organization.
3. Open a project and select **LumoAuth** in the navigation of the project. Choose what you are building and select **Set up LumoAuth**.
4. Copy the prompt and paste it into **Agent Runs**.
5. Deploy the project. Sign up in your app, then give yourself the admin role on the **LumoAuth** page of the project.

## Environment variables

The extension writes these variables to the project. The prefix depends on the framework, for example `NEXT_PUBLIC_` or `VITE_`.

| Variable | Value |
|---|---|
| `<prefix>LUMOAUTH_DOMAIN`, `LUMOAUTH_URL` | Address of LumoAuth in your region |
| `<prefix>LUMOAUTH_ORG_ID`, `LUMOAUTH_ORG_ID` | Your organization |
| `<prefix>LUMOAUTH_CLIENT_ID`, `LUMOAUTH_CLIENT_ID` | The application. Production and previews have different values |
| `LUMOAUTH_SECRET` | Next.js only. Encrypts the session cookie |
| `AGENT_CLIENT_ID`, `AGENT_CLIENT_SECRET` | Only with approval for AI actions |
| `LUMOAUTH_MCP_SERVER_ID` | Only with a protected MCP server |

## Good to know

- A Deploy Preview on your own domain (an automatic deploy subdomain) is not registered. Add its callback address to the preview application in LumoAuth.
- An administrator enters the relationships for access per item in the LumoAuth portal. Shares that people make inside your app belong in the app's own database. The prompt explains this to the AI agent.

## Support

Read the [LumoAuth documentation](https://docs.lumoauth.dev) or [contact us](https://lumoauth.dev/contact/).
