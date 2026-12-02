# FlutterForge agents, skills, and MCP

Open **Skills & tools** in project chat to configure the engineer. Built-in skills remain in Skills; Custom skills accepts text or a SKILL.md file (up to 12,000 characters). Enabled custom skills are included in the single engineer’s Build/Chat context and Plan requests. Existing team execution is separate and does not consume these custom capabilities.

## Connect external tools

In MCP, save a Streamable HTTP endpoint, then click Test connection to perform MCP initialization and discover tool schemas. A saved endpoint is not shown as verified until this handshake succeeds. Verification is a point-in-time check, not a persistent connection. Disable or remove servers to revoke future tool calls.

Configure the engine process before starting it:

```sh
FLUTTERFORGE_MCP_ALLOWED_ORIGINS=https://tools.example.com,http://127.0.0.1:3001
FF_MCP_TOKEN_DESIGN=your-secret-token
```

The allowlist is an operator-controlled trust boundary: only add origins you trust, including any explicitly local service. Redirects are rejected. HTTP is limited to explicitly allowed loopback origins; other origins require HTTPS. URL credentials and query tokens are rejected. Authentication is an optional bearer token read from a server-side environment variable beginning with FF_MCP_TOKEN_. Secrets are not stored in project settings or returned to the browser. OAuth, external stdio, resources, prompts, and automatic token refresh are not implemented.

The engineer uses mcp_list_tools to inspect a connected server and mcp_call_tool to invoke a tool. External calls are available in Build mode and require the existing studio approval. Chat remains read-only with its existing tool allowlist. The discovery/call session has a 30-second deadline and closes after use.

## Expose FlutterForge to MCP clients

The included stdio server uses the official MCP SDK. Set FLUTTERFORGE_PROJECT_ID and FLUTTERFORGE_API_TOKEN (a valid platform bearer token), and optionally FLUTTERFORGE_API_URL (default http://127.0.0.1:8787). Launch with `npm run mcp`, or configure your client to invoke `node --import tsx/esm /absolute/path/to/flutterforge/server/mcp.ts` with its working directory set to the FlutterForge checkout. For clients without a working-directory setting, use the checkout’s absolute node_modules/tsx/dist/esm/index.mjs path as the --import argument. A compiled distribution can run `node /absolute/path/to/dist-server/mcp.js`.

The bridge provides flutterforge_status, flutterforge_capabilities, and flutterforge_plan. Planning saves a plan and consumes model usage. Set FLUTTERFORGE_MCP_ALLOW_BUILD=1 to additionally expose flutterforge_build. It does not expose approval bypasses. Follow build progress and approve external actions in Studio. Access tokens retain the platform’s existing project permissions and expiry; replace expired tokens in your MCP client configuration.

Custom skills and connections are scoped by tenant and project and use optimistic revision checks to prevent overwriting changes from another session.
