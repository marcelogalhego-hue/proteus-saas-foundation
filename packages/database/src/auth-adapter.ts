import "server-only";

import type { PrismaClient } from "@prisma/client";

import { getBasePrismaClient } from "./client.js";

/**
 * Authorized internal entrypoint (ADR-004, ADR-006): `packages/database`
 * owns the Prisma client and connection lifecycle exclusively. This module
 * is the ONE narrow, explicitly-named exception to "the raw client is never
 * exported from the common public entrypoint" — it exists solely so
 * `packages/auth` can construct Better Auth's Prisma adapter
 * (`@better-auth/prisma-adapter`), which requires a live `PrismaClient`
 * instance.
 *
 * Nothing else may import from `@proteus/database/auth-adapter`. Feature
 * code and tenant-owned domains must go through this package's public
 * entrypoint (`@proteus/database`) or a `TenantContext`-scoped repository —
 * never this one, and never `@prisma/client` directly.
 */

/**
 * Returns the shared, plain `PrismaClient` singleton for Better Auth's
 * adapter. This is the SAME underlying client/connection the tenancy
 * control-plane reads and `SystemDataAccess` use (`packages/database/src/client.ts`),
 * so the process holds exactly one Prisma connection pool. Better Auth only
 * touches GLOBAL identity tables, which the tenant-scope extension would pass
 * through untouched anyway; it is handed the un-extended client to keep its
 * adapter's expected `PrismaClient` type exact.
 */
export function getPrismaClientForAuth(): PrismaClient {
  return getBasePrismaClient();
}
