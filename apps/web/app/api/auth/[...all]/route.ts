// Mounts Better Auth's handlers via the Proteus facade (ADR-004). This file
// never imports `better-auth` itself — only `@proteus/auth/server`. See
// packages/auth/src/server/handlers.ts for the actual adapter.
export { GET, POST } from "@proteus/auth/server";
