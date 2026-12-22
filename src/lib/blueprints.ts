/**
 * The kinds of app that a person can pick, and the access control that fits each one.
 * A choice only sets defaults: every mechanism can be switched on or off afterwards.
 */
export const MECHANISMS = {
  roles: {
    label: "Roles and permissions",
    help: "Each person gets a role, and each role allows certain actions.",
    needs: "roles",
  },
  rules: {
    label: "Conditional rules",
    help: "Block an action by a condition, for example when a person has not turned on MFA.",
    needs: "rules",
  },
  relationships: {
    label: "Access per item",
    help: "Check access to one project or document. An administrator sets up the relationships in LumoAuth.",
    needs: null,
  },
  approvals: {
    label: "Human approval for AI actions",
    help: "Your app's AI agent gets its own identity, and a person approves risky actions on their phone.",
    needs: "agents",
  },
  mcp: {
    label: "Protected MCP server",
    help: "Only signed-in people and registered agents can call the MCP server in this project.",
    needs: "agents",
  },
} as const;

export type MechanismId = keyof typeof MECHANISMS;
export const MECHANISM_IDS = Object.keys(MECHANISMS) as [MechanismId, ...MechanismId[]];

export type AppType = {
  label: string;
  help: string;
  mechanisms: readonly MechanismId[];
  resources: readonly string[];
};

export const APP_TYPES = {
  signin: {
    label: "Sign-in only",
    help: "Accounts and a user menu. Every signed-in person can do the same things.",
    mechanisms: [],
    resources: [],
  },
  saas: {
    label: "SaaS product",
    help: "Customers with admins, editors and viewers.",
    mechanisms: ["roles"],
    resources: ["projects", "reports"],
  },
  internal: {
    label: "Internal tool",
    help: "Staff only, with stricter rules for changes.",
    mechanisms: ["roles", "rules"],
    resources: ["records", "exports"],
  },
  content: {
    label: "Content site or CMS",
    help: "Public pages, and an editor area behind sign-in.",
    mechanisms: ["roles"],
    resources: ["posts", "media"],
  },
  store: {
    label: "Online store",
    help: "Customer accounts, and an order desk for staff.",
    mechanisms: ["roles", "rules"],
    resources: ["products", "orders", "refunds"],
  },
  workspace: {
    label: "Shared workspace",
    help: "Documents and projects that belong to teams.",
    mechanisms: ["roles", "relationships"],
    resources: ["documents", "folders"],
  },
  agent: {
    label: "AI agent app",
    help: "An assistant that acts for people and asks before risky steps.",
    mechanisms: ["roles", "approvals"],
    resources: ["conversations", "actions"],
  },
  mcp: {
    label: "MCP server",
    help: "Tools that AI clients such as Claude and ChatGPT call.",
    mechanisms: ["mcp"],
    resources: [],
  },
} as const satisfies Record<string, AppType>;

export type AppTypeId = keyof typeof APP_TYPES;
export const APP_TYPE_IDS = Object.keys(APP_TYPES) as [AppTypeId, ...AppTypeId[]];

export const ACTIONS = ["read", "create", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

const ACTION_VERBS: Record<Action, string> = { read: "View", create: "Create", update: "Edit", delete: "Delete" };

export type PermissionSpec = { slug: string; name: string; resource: string; action: Action };

export const permissionsFor = (resources: readonly string[]): PermissionSpec[] =>
  resources.flatMap((resource) =>
    ACTIONS.map((action) => ({
      slug: `${resource}.${action}`,
      name: `${ACTION_VERBS[action]} ${resource.replace(/[_-]/g, " ")}`,
      resource,
      action,
    })),
  );

export type RoleSpec = { slug: string; name: string; description: string; permissions: string[] };

const ROLE_LEVELS: { id: string; label: string; actions: readonly Action[] }[] = [
  { id: "admin", label: "Admin", actions: ACTIONS },
  { id: "editor", label: "Editor", actions: ["read", "create", "update"] },
  { id: "viewer", label: "Viewer", actions: ["read"] },
];

/** A Netlify project name as a LumoAuth slug: `my--app-` becomes `my-app`. */
export const slugFor = (siteName: string): string =>
  siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "") || "app";

/** Role slugs start with the project name, because one organization can hold many apps. */
export const rolesFor = (siteName: string, resources: readonly string[]): RoleSpec[] =>
  ROLE_LEVELS.map(({ id, label, actions }) => ({
    slug: `${slugFor(siteName)}-${id}`,
    name: `${siteName} ${label}`,
    description: `Created by the Netlify extension for ${siteName}`,
    permissions: resources.flatMap((resource) => actions.map((action) => `${resource}.${action}`)),
  }));

export const RULES = {
  verified_email: {
    label: "Block people whose email address is not verified",
    actions: ["*"],
    condition: { subject: "user.emailVerified", operator: "equals", value: false },
  },
  mfa_delete: {
    label: "Block deletes by people who have not turned on MFA",
    actions: ["delete"],
    condition: { subject: "user.mfaEnabled", operator: "equals", value: false },
  },
  weekday_changes: {
    label: "Block changes at the weekend",
    actions: ["create", "update", "delete"],
    condition: { subject: "environment.isWeekend", operator: "equals", value: true },
  },
} as const;

export type RuleId = keyof typeof RULES;
export const RULE_IDS = Object.keys(RULES) as [RuleId, ...RuleId[]];

export type PolicySpec = {
  slug: string;
  name: string;
  resourceType: string;
  action: string;
  effect: "deny";
  conditions: { operator: "AND"; conditions: { subject: string; operator: string; value: boolean }[] };
};

/** Rules only ever deny, so a rule can never give a person more than their role does. */
export const policiesFor = (siteName: string, rules: readonly RuleId[], resources: readonly string[]): PolicySpec[] =>
  rules.flatMap((id) =>
    resources.flatMap((resource) =>
      RULES[id].actions.map((action) => ({
        slug: `${slugFor(siteName)}-${id.replace(/_/g, "-")}-${resource}${action === "*" ? "" : `-${action}`}`,
        name: `${siteName}: ${RULES[id].label.toLowerCase()} (${resource}${action === "*" ? "" : ` ${action}`})`,
        resourceType: resource,
        action,
        effect: "deny" as const,
        conditions: { operator: "AND" as const, conditions: [{ ...RULES[id].condition }] },
      })),
    ),
  );
