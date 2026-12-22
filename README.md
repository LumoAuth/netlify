# LumoAuth extension for Netlify

This Netlify extension adds sign-in and access control to Netlify projects. It is made for people who build apps with Netlify's Agent Runs: they say what kind of app they build, and they get a working LumoAuth setup and a prompt for the AI agent.

`details.md` is the text of the listing in Netlify, and describes the extension for its users. This file is for the people who work on it.

## How it works

| Part | Files | What it does |
|---|---|---|
| Team settings | `src/ui/surfaces/TeamConfiguration.tsx` | Connects LumoAuth organizations with a region, a slug and an optional API key |
| Project settings | `src/ui/surfaces/SiteConfiguration.tsx`, `src/ui/components/SetupForm.tsx` | Choice of app, framework and access control, the prompt, roles for people |
| Kinds of app | `src/lib/blueprints.ts` | The access control, permissions, roles and rules that fit each kind of app |
| Setup | `src/lib/provision.ts` | Creates or updates everything in LumoAuth and the environment variables. Safe to run again |
| Prompt | `src/lib/prompt.ts`, `templates/` | Builds the instructions. The files in `templates/` go into the prompt word for word, and the type check and the tests cover them |
| Previews | `src/index.ts`, `src/endpoints/register-preview.ts` | A build handler registers the address of each Deploy Preview, branch deploy and agent run |

To add a kind of app or a rule, add an entry to `APP_TYPES` or `RULES` in `blueprints.ts`. To add a framework, add an entry to `FRAMEWORKS` in `frameworks.ts`.

### Security decisions

- The API key of an organization is encrypted (AES-256-GCM) before it goes into Netlify's team configuration, because builds can read that configuration. Only the functions of this extension hold `EXTENSION_ENCRYPTION_KEY`. The key never returns to the browser.
- Team and project IDs in a request are headers without a signature. Every endpoint first reads from Netlify with the caller's token, and Netlify checks that token.
- Builds cannot use the settings API. They can only register an address of the form `<name>--<project>.netlify.app`, and only on the preview application.
- Production and previews use two public applications with PKCE, so there is no client secret. The server code in the prompt checks the audience, so production refuses tokens from previews.
- Rules only deny. No rule can give a person more than the role does.

## Develop

```bash
npm install
npm run check        # type check and tests
npm run build        # the same build that Netlify runs
npm run dev:open     # needs `npx netlify login` and a linked project
```

`npm run dev:open` shows the settings pages inside Netlify at https://app.netlify.com/extension-ui/dev.

`test/live.test.ts` runs the setup against a real LumoAuth server. Use an organization for tests only:

```bash
LIVE_URL=https://app.lumoauth.dev LIVE_ORG=my-test-org LIVE_API_KEY=lmk_... npx vitest run test/live.test.ts
```

It deletes the applications, rules, agent and MCP server that it made. The permissions and roles stay.

## Publish

A Team Owner does these steps.

1. Put this folder in a Git repository and create a Netlify project from it. The project hosts the settings pages and the functions. Then turn off project protection for its production deploy. Netlify must be able to read the project without a login. This command must print `sdkVersion`, not a login page:

   ```bash
   curl https://<your-project>.netlify.app/manifest.json
   ```

   If Netlify says that the extension is deprecated and mentions SDK v2, check this first.
2. Set the encryption key in that project. Keep a copy: without it, every team must connect again.

   ```bash
   netlify env:set EXTENSION_ENCRYPTION_KEY "$(openssl rand -hex 32)" --secret --context production --scope functions
   ```

3. In Netlify, open **Extensions → Created by your team → Create an extension** and choose the project. Select these permission scopes and no others: **Site** (Read) and **Environment variable** (Read, Write and Delete).
4. Copy the slug that Netlify shows into `extension.yaml`, commit, and deploy again.
5. Install the extension on your own team and test it with a project. A private extension is visible to your team only.
6. Make it public when it works. A public extension cannot become private again. To appear in Netlify's directory, apply to the technology partner program with `assets/logo.png` and `details.md`.

## License

MIT
