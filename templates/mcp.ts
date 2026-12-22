// netlify/functions/mcp.ts. Needs: npm install @lumoauth/mcp @modelcontextprotocol/server zod@4
import { getCaller, lumoAuth } from "@lumoauth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Reads LUMOAUTH_URL, LUMOAUTH_ORG_ID and LUMOAUTH_MCP_SERVER_ID.
const auth = lumoAuth();

function buildServer(): McpServer {
  const server = new McpServer({ name: "my-app", version: "1.0.0" });
  server.registerTool(
    "greet",
    { description: "Greets the caller", inputSchema: z.object({ name: z.string() }) },
    async ({ name }, context) => {
      // Use the verified caller for every data query. Never take a user ID from the tool arguments.
      const caller = getCaller(context);
      return { content: [{ type: "text", text: `Hello ${name}. You are ${caller?.sub ?? "unknown"}.` }] };
    },
  );
  return server;
}

const handler = createMcpHandler(() => buildServer());

export default async (request: Request): Promise<Response> => {
  const discovery = await auth.discovery(request);
  if (discovery) return discovery;
  const authInfo = await auth.gate(request);
  if (authInfo instanceof Response) return authInfo;
  return handler.fetch(request, { authInfo });
};

export const config = { path: ["/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/*"] };
