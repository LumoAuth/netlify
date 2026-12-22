export type Framework = {
  label: string;
  /** The prefix that the framework needs before it shows a variable to browser code. */
  prefix: string;
  sdk: "@lumoauth/nextjs" | "@lumoauth/react" | "@lumoauth/client";
  devPort: number;
  callbackPath: string;
  /** How browser code reads a public variable. */
  read: (name: string) => string;
};

const viteLike = (label: string, sdk: Framework["sdk"], prefix = "VITE_", devPort = 5173): Framework => ({
  label,
  prefix,
  sdk,
  devPort,
  callbackPath: "/auth/callback",
  read: (name) => `import.meta.env.${name}`,
});

export const FRAMEWORKS = {
  nextjs: {
    label: "Next.js (App Router)",
    prefix: "NEXT_PUBLIC_",
    sdk: "@lumoauth/nextjs",
    devPort: 3000,
    callbackPath: "/api/auth/callback",
    read: (name: string) => `process.env.${name}`,
  },
  tanstack: viteLike("TanStack Start", "@lumoauth/react", "VITE_", 3000),
  react: viteLike("React with Vite", "@lumoauth/react"),
  "react-router": viteLike("React Router or Remix", "@lumoauth/react"),
  vue: viteLike("Vue with Vite", "@lumoauth/client"),
  svelte: {
    ...viteLike("SvelteKit", "@lumoauth/client", "PUBLIC_"),
    read: (name: string) => `env.${name}, with env from "$env/dynamic/public"`,
  },
  astro: viteLike("Astro", "@lumoauth/client", "PUBLIC_", 4321),
  nuxt: {
    ...viteLike("Nuxt", "@lumoauth/client", "NUXT_PUBLIC_", 3000),
    read: (name: string) =>
      `useRuntimeConfig().public.${name
        .replace("NUXT_PUBLIC_", "")
        .toLowerCase()
        .replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())}, declared under runtimeConfig.public in nuxt.config.ts`,
  },
  other: viteLike("Another framework with Vite", "@lumoauth/client"),
} as const satisfies Record<string, Framework>;

export type FrameworkId = keyof typeof FRAMEWORKS;
export const FRAMEWORK_IDS = Object.keys(FRAMEWORKS) as [FrameworkId, ...FrameworkId[]];

/** Netlify's name for a detected framework, translated to ours. Unknown names give null. */
export const detectFramework = (name: unknown): FrameworkId | null => {
  if (typeof name !== "string") return null;
  const known: Record<string, FrameworkId> = {
    next: "nextjs",
    nextjs: "nextjs",
    "tanstack-start": "tanstack",
    remix: "react-router",
    "react-router": "react-router",
    vite: "react",
    vue: "vue",
    "svelte-kit": "svelte",
    sveltekit: "svelte",
    astro: "astro",
    nuxt: "nuxt",
    nuxt3: "nuxt",
  };
  return known[name.toLowerCase()] ?? null;
};
