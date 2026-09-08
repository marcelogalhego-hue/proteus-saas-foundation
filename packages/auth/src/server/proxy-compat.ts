import "server-only";

/**
 * Server-only entrypoint for the reverse-proxy Origin compatibility layer on
 * the Better Auth API path (ADR-009). The implementation is the single shared
 * rule in `@proteus/config` (`parseProxyCompatMode` / `resolveCompatOrigin` /
 * `normalizeProxyCompatRequest`), reused verbatim by `apps/web/proxy.ts` for
 * the Next.js Server Action path. This file only adds the `server-only` guard
 * for the import path used by `handlers.ts`.
 */
export { normalizeProxyCompatRequest } from "@proteus/config";
