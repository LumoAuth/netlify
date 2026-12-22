import { REGIONS } from "../schema/team-config.js";
import type { SiteConfig } from "../schema/site-config.js";
import { ACTIONS, APP_TYPES, RULES, slugFor } from "./blueprints.js";
import { FRAMEWORKS } from "./frameworks.js";

/** Source text of the files in templates/. */
export type PromptTemplates = { access: string; session: string; approval: string; mcp: string };

const file = (path: string, source: string) => `Create \`${path}\` with exactly this content:\n\n\`\`\`ts\n${source.trim()}\n\`\`\``;

const nextSignIn = () => `Use \`@lumoauth/nextjs\` (version 2) and \`@lumoauth/client\`. Do not write your own OAuth code.

1. \`app/api/auth/[...lumoauth]/route.ts\`:

   \`\`\`ts
   import { createRouteHandler } from "@lumoauth/nextjs/server";
   export const { GET, POST } = createRouteHandler();
   \`\`\`

2. \`proxy.ts\` in the project root, or in \`src/\` when the app uses \`src/app\` (name it \`middleware.ts\` before Next.js 16). List every path that needs sign-in:

   \`\`\`ts
   import { lumoAuthMiddleware } from "@lumoauth/nextjs/server";
   export default lumoAuthMiddleware({ protect: ["/dashboard/:path*"] });
   export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\\\..*).*)"] };
   \`\`\`

3. A client component \`app/providers.tsx\` that wraps \`{children}\` in \`<LumoAuthNextProvider domain orgId clientId afterSignOutUrl="/">\` from \`@lumoauth/nextjs\`, with the three NEXT_PUBLIC_ variables. Use it in \`app/layout.tsx\`.
4. In the header: inside \`<SignedOut>\` a plain link \`<a href="/api/auth/login?return_to=/dashboard">Sign in</a>\`, and inside \`<SignedIn>\` the \`<UserButton afterSignOutUrl="/" />\`. Do not start sign-in with a component or a hook: only the link sets the session cookie.
5. On the server, \`await auth()\` from \`@lumoauth/nextjs/server\` returns \`{ isSignedIn, userId, getToken }\`, and \`await currentUser()\` returns the profile. When the project has \`cacheComponents: true\`, put the component that calls them inside \`<Suspense>\`.`;

const reactSignIn = (read: (name: string) => string, prefix: string) => `Use \`@lumoauth/react\` (version 2) and \`@lumoauth/client\`. Do not write your own OAuth code.

1. Wrap the app in \`<LumoAuthProvider domain={${read(`${prefix}LUMOAUTH_DOMAIN`)}} orgId={${read(`${prefix}LUMOAUTH_ORG_ID`)}} clientId={${read(`${prefix}LUMOAUTH_CLIENT_ID`)}} scope="openid profile email">\`.
2. Add a public route \`/auth/callback\` that renders \`<AuthCallback afterSignInUrl="/dashboard" />\`.
3. In the header: \`<SignInButton />\` inside \`<SignedOut>\`, and \`<UserButton />\` inside \`<SignedIn>\`.
4. Protected pages render \`<RedirectToSignIn />\` inside \`<SignedOut>\` and their content inside \`<SignedIn>\`.
5. When the app renders on the server, render the LumoAuth components only in the browser.
6. Send the token with every call to a function: \`const { getToken } = useAuth()\`, then the header \`Authorization: Bearer \${await getToken()}\`.`;

const otherSignIn = (read: (name: string) => string, prefix: string, session: string) => `Use \`@lumoauth/client\` (version 2). Do not write your own OAuth code.

${file("src/lib/lumoauth-session.ts", session)}

1. Call \`createLumoAuth({ baseUrl, orgId, clientId })\` once in the browser and share the result. The values are ${["DOMAIN", "ORG_ID", "CLIENT_ID"].map((name) => `\`${read(`${prefix}LUMOAUTH_${name}`)}\``).join(", ")}. \`baseUrl\` takes the DOMAIN value.
2. Add a public page \`/auth/callback\`. It calls \`handleCallback()\` in the browser and then opens the path that it returns. Show the error and a sign-in button when it throws.
3. In the header: a button that calls \`signIn()\`, or the person's name and a button that calls \`signOut()\`. Await \`ready\` first, and use \`subscribe()\` to update the header.
4. Protected pages await \`ready\` and call \`signIn()\` when \`isSignedIn()\` is false.
5. Send the token with every call to a function: the header \`Authorization: Bearer \${await getToken()}\`.`;

/**
 * Instructions for the AI agent that builds the app. They contain names and rules, never a secret:
 * the agent finds the values in the environment variables of the project.
 */
export const buildPrompt = (config: SiteConfig, siteName: string, templates: PromptTemplates): string => {
  const framework = FRAMEWORKS[config.framework];
  const { prefix, read } = framework;
  const next = framework.sdk === "@lumoauth/nextjs";
  const has = (id: SiteConfig["mechanisms"][number]) => config.mechanisms.includes(id);
  const mcpOnly = config.appType === "mcp";
  const library = next ? "lib" : "netlify/lib";
  const portal = `${REGIONS[config.region].baseUrl}/orgs/${config.orgId}/portal`;
  const sections: string[] = [];

  const secrets = [
    ...(next ? ["LUMOAUTH_SECRET"] : []),
    ...(has("approvals") ? ["AGENT_CLIENT_SECRET"] : []),
  ];
  sections.push(`Add authentication and authorization to this ${framework.label} app with LumoAuth. The app: ${APP_TYPES[config.appType].label}. Keep the design and the features that the app has.

## Environment variables

The LumoAuth extension has set these variables in Netlify, with different values for production and for previews. Read them by name. Do not write their values into code, and do not create a .env file.

${mcpOnly ? "" : `- Browser: \`${prefix}LUMOAUTH_DOMAIN\`, \`${prefix}LUMOAUTH_ORG_ID\`, \`${prefix}LUMOAUTH_CLIENT_ID\`\n`}- Server: \`LUMOAUTH_URL\`, \`LUMOAUTH_ORG_ID\`, \`LUMOAUTH_CLIENT_ID\`${has("mcp") ? ", `LUMOAUTH_MCP_SERVER_ID`" : ""}${has("approvals") ? ", `AGENT_CLIENT_ID`" : ""}${secrets.length > 0 ? `\n- Secret, server only: ${secrets.map((name) => `\`${name}\``).join(", ")}. Never send it to the browser, log it, or give it a \`${prefix}\` name.` : ""}${mcpOnly ? "" : `\n\nThe callback path is \`${framework.callbackPath}\`. Do not change it: LumoAuth accepts only this path.`}`);

  if (!mcpOnly) {
    sections.push(
      `## Sign-in\n\n${next ? nextSignIn() : framework.sdk === "@lumoauth/react" ? reactSignIn(read, prefix) : otherSignIn(read, prefix, templates.session)}${next ? "" : "\n\nIf this is a single-page app without server rendering, `netlify.toml` needs a redirect from `/*` to `/index.html` with status 200. Otherwise the callback page answers 404."}`,
    );
    sections.push(`## Protect the server

Hiding a button does not protect data. Every function, API route and server action that reads or changes private data must check the caller itself.

${file(`${library}/lumoauth-access.ts`, templates.access)}

${
  next
    ? `The browser holds only a session cookie, so server code starts from \`auth()\`:

\`\`\`ts
import { auth } from "@lumoauth/nextjs/server";
import { can } from "@/${library}/lumoauth-access";

const { isSignedIn, userId, getToken } = await auth();
const accessToken = isSignedIn ? await getToken() : null;
if (!accessToken) return Response.json({ error: "Sign in first" }, { status: 401 });
${has("roles") && config.resources[0] ? `if (!(await can({ accessToken }, "${config.resources[0]}.create"))) return Response.json({ error: "Not allowed" }, { status: 403 });` : "// userId owns the data that this route may touch."}
\`\`\`

\`requireUser\` and \`requirePermission\` are for callers that send a Bearer token.`
    : `Use it in every function:

\`\`\`ts
import { AccessError, ${has("roles") && config.resources[0] ? "requirePermission" : "requireUser"} } from "../lib/lumoauth-access.js";

export default async (request: Request) => {
  try {
    const { userId } = await ${has("roles") && config.resources[0] ? `requirePermission(request, "${config.resources[0]}.create")` : "requireUser(request)"};
    // Read and change only what this person may use.
    return Response.json({ userId });
  } catch (error) {
    if (error instanceof AccessError) return error.response;
    throw error;
  }
};
\`\`\``
}

Store the LumoAuth user ID (\`userId\`) with each row that belongs to a person, and filter every query by it. Never take a user ID, an email address or a role from the request body.`);
  }

  if (has("roles") && config.resources.length > 0) {
    const slug = slugFor(siteName);
    sections.push(`## Roles and permissions

LumoAuth has these permissions: ${config.resources.map((resource) => ACTIONS.map((action) => `\`${resource}.${action}\``).join(", ")).join("; ")}.

Roles: \`${slug}-admin\` has all of them, \`${slug}-editor\` has all except delete, \`${slug}-viewer\` has read only. A new person has no role and so no permission. Show such a person a short page that says to ask an administrator for access.

- Check permissions, never role names. Check the permission of the action: list and open need \`read\`.
- On the server, check before each action, on every request. Do not store the answer.
- In the interface, hide what a person cannot use. ${framework.sdk === "@lumoauth/client" ? "`await client.permissions.check(\"" + config.resources[0] + ".create\")` answers this." : "`<Protect permission=\"" + config.resources[0] + ".create\">` does this."}
- Map each feature of the app to one of these permissions. When a feature fits none, tell me instead of inventing a permission: LumoAuth refuses permissions that do not exist.`);
  }

  if (has("rules") && config.rules.length > 0) {
    sections.push(`## Conditional rules

These rules are active in LumoAuth: ${config.rules.map((id) => RULES[id].label.toLowerCase()).join("; ")}. The permission check already applies them, so do not write them again in code. A person with the right role can therefore still get 403. Say that access was refused and that verifying the email address or turning on MFA at \`${REGIONS[config.region].baseUrl}/account/security\` can help.`);
  }

  if (has("relationships")) {
    sections.push(`## Access per item

Some access depends on the item, for example on one document.

- When people share items inside the app, keep the shares in the app's own database (item ID, user ID, level) and check them there. The LumoAuth API cannot write relationships.
- When an administrator manages the access (teams, departments, folders), LumoAuth holds it. Check it with \`hasRelation(caller, "document", id, "viewer")\` from \`lumoauth-access.ts\`. The administrator enters it at ${portal}/zanzibar/.
- Do both checks: the permission says that a person may edit documents, and the item check says which ones. Answer 404 when a person may not know that an item exists.`);
  }

  if (has("approvals")) {
    sections.push(`## The AI agent asks before risky actions

The app's AI agent has its own identity in LumoAuth. Before it sends money, deletes data, writes to customers or changes access, a person must agree on their phone.

${file(`${library}/lumoauth-approval.ts`, templates.approval)}

- Call \`askForApproval\` inside the tool, right before the action. The model must not be able to skip it.
- Run the action only when the answer is \`approved: true\`, with exactly the values that the person saw.
- The agent acts for the signed-in person: check that person's permission too.
- The person needs the LumoAuth app on a phone. Tell them when \`why\` says so.`);
  }

  if (has("mcp")) {
    sections.push(`## MCP server

The MCP server is registered in LumoAuth as \`${config.mcp?.resource ?? `${config.siteUrl}/mcp`}\`. Keep the path \`/mcp\`.

${file("netlify/functions/mcp.ts", templates.mcp)}

- Replace the example tool with the tools of this app.
- Every tool uses the verified caller. Never add a tool that works without a caller.
- A preview address has no registration of its own, so MCP clients connect to the production address.`);
  }

  sections.push(`## Before you finish

1. Install the packages, run the type check and the build, and fix every error.
2. ${mcpOnly ? "Check that a request to `/mcp` without a token gets 401." : "Check that a request without a token to each protected function gets 401, and that a signed-out visitor cannot open a protected page."}
3. Check that no secret and no \`lmk_\` key is in the code or in the browser bundle.
4. List what you protected and with which check, and what you left public.

More detail: https://docs.lumoauth.dev. When you can run commands, \`npx skills add lumoauth/agent-skills\` installs LumoAuth's instructions for coding agents.`);

  return sections.join("\n\n");
};
