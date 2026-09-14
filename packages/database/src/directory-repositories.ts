import { getScopedPrismaClient } from "./client.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";

/**
 * Tenant Member Directory read persistence (ADR-023). The runtime side of
 * `@proteus/database/directory`, re-exported through `directory-store.ts` and
 * lint-allowlisted to `@proteus/directory` ONLY.
 *
 * Reads `User` (a GLOBAL model, ADR-011) filtered by a real, ACTIVE
 * `TenantMembership` row for the given tenant — never the reverse. There is
 * no write path here at all: this file only ever reads.
 *
 * PRIMARY isolation: `assertTenantScope` rejects a forged scope; every query
 * below filters on the captured `scope.tenantId` via a `tenantMemberships:
 * { some: { tenantId, status: "ACTIVE" } }` relation condition — a User with
 * no such row, in ANY other tenant or none at all, is never returned. Wrapped
 * in `runWithTenantScope` for consistency with every other tenant-bound
 * repository in this package, even though `User` itself carries no
 * `tenantId` column for the client-extension backstop to reinforce.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/** Safe display identity only — see `packages/directory/src/types.ts` for the public DTO this mirrors. */
export interface TenantMemberView {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

export interface TenantMemberPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TenantMemberPageResult {
  readonly members: TenantMemberView[];
  readonly nextCursor: string | null;
}

const SELECT = { id: true, name: true, email: true } as const;

function toView(row: { id: string; name: string; email: string }): TenantMemberView {
  return { userId: row.id, name: row.name, email: row.email };
}

// cursor = base64url of `${name}|${userId}` — `name` is not unique, so
// `userId` is the tiebreaker that makes both the ORDER BY and the cursor
// comparison deterministic (mirrors `@proteus/database/audit`'s
// `${occurredAt}|${id}` cursor exactly, same rationale: the sort key and the
// cursor key must be the identical pair, or pagination can skip or repeat
// rows). `name` may itself contain "|"; splitting on the LAST occurrence
// still isolates `userId` correctly since Better-Auth-generated ids never do.
export function encodeTenantMemberCursor(view: TenantMemberView): string {
  return Buffer.from(`${view.name}|${view.userId}`, "utf8").toString("base64url");
}

function decodeTenantMemberCursor(cursor: string): { name: string; userId: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) throw new Error("Invalid tenant member cursor.");
  const name = raw.slice(0, sep);
  const userId = raw.slice(sep + 1);
  if (userId.length === 0) throw new Error("Invalid tenant member cursor.");
  return { name, userId };
}

/** The exact same `(name, userId)` pair the ORDER BY below sorts by — keeping the two coupled here, in one function, is what prevents skip/duplicate bugs. */
function cursorWhere(cursor: string | undefined): Record<string, unknown> {
  if (cursor === undefined) return {};
  const c = decodeTenantMemberCursor(cursor);
  return {
    OR: [{ name: { gt: c.name } }, { AND: [{ name: c.name }, { id: { gt: c.userId } }] }],
  };
}

export interface TenantMemberReader {
  list(page: TenantMemberPage): Promise<TenantMemberPageResult>;
  get(userId: string): Promise<TenantMemberView | null>;
}

export function createTenantMemberReader(scope: TenantScope): TenantMemberReader {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  const run = <T>(fn: () => Promise<T>): Promise<T> => runWithTenantScope(scope, async () => await fn());

  return {
    list(page) {
      const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
      return run(async () => {
        const rows = await prisma.user.findMany({
          where: {
            tenantMemberships: { some: { tenantId, status: "ACTIVE" } },
            ...cursorWhere(page.cursor),
          },
          select: SELECT,
          // SAME (name, userId) pair `cursorWhere` compares against — the
          // coupling that guarantees no row is ever skipped or repeated
          // across pages.
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: limit + 1,
        });
        const hasMore = rows.length > limit;
        const members = rows.slice(0, limit).map(toView);
        const nextCursor = hasMore && members.length > 0 ? encodeTenantMemberCursor(members[members.length - 1]!) : null;
        return { members, nextCursor };
      });
    },
    async get(userId) {
      return run(async () => {
        const row = await prisma.user.findFirst({
          where: { id: userId, tenantMemberships: { some: { tenantId, status: "ACTIVE" } } },
          select: SELECT,
        });
        return row ? toView(row) : null;
      });
    },
  };
}
