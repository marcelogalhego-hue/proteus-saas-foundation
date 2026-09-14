import { AccessError } from "./errors.js";
import {
  PROTEUS_ACCESS_PERMISSIONS,
  buildPermissionRegistry,
  type PermissionRegistry,
} from "./permissions.js";

/**
 * The ACTIVE permission registry `authorize()` consults to decide whether a
 * requested permission id is known (ADR-012 §7, §13).
 *
 * This is module-graph-local state, NOT process-global — a plain module-level
 * `let`, same as any other module. Under Next.js (or any bundler) a server
 * application can legitimately end up with SEVERAL separate instantiations of
 * this module (route handlers, server actions, middleware, RSC, … each their
 * own module graph), each getting its OWN fresh copy of `active` starting from
 * the default below. A single "activate once at process startup" call (e.g.
 * from `instrumentation.ts`) does NOT reach the other graphs (ADR-012 §26 /
 * ADR-024). `ensureActivePermissionRegistry` (below) is the sanctioned way to
 * activate correctly: call it from the SAME module graph that will call
 * `authorize()` — see `apps/web/lib/permissions.ts` (ADR-024) for the
 * canonical composition point every derived product gets from `proteus create`.
 *
 * Default: just Proteus's own `proteus.access.*` vocabulary, so Access
 * management calls resolve even before an application composes a full registry.
 *
 * This is code state, not runtime configuration — it never changes an ALLOW
 * outcome, only whether an unknown permission fails closed via throw (dev/test)
 * or via DENY + loud audit (production).
 */
let active: PermissionRegistry = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);

/** The permission-id set `ensureActivePermissionRegistry` last installed IN THIS MODULE GRAPH, if any. */
let ensuredIds: readonly string[] | undefined;

/**
 * Raw, unconditional activation — always replaces `active`, regardless of
 * what was there before. The low-level primitive: tests use this to swap
 * registries freely between cases; `ensureActivePermissionRegistry` (below)
 * is the safer, idempotent choice for a real application's startup path.
 */
export function setActivePermissionRegistry(registry: PermissionRegistry): void {
  active = registry;
}

export function getActivePermissionRegistry(): PermissionRegistry {
  return active;
}

/** Test/teardown helper — restore the Proteus-only default and clear `ensureActivePermissionRegistry`'s own idempotency state. */
export function resetActivePermissionRegistry(): void {
  active = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);
  ensuredIds = undefined;
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((id, i) => id === sortedB[i]);
}

/**
 * Idempotently install `registry` as the active registry for THIS module
 * graph (ADR-024, extending ADR-012 §5/§13). The sanctioned way for an
 * application to activate its composed Foundation + Product registry —
 * safe to call from every server entrypoint / module graph that will call
 * `authorize()`, and cheap enough to call defensively on every such import.
 *
 * - First call in this module graph: installs `registry`, records its
 *   permission-id set, returns it.
 * - A later call with the SAME effective permission-id set (order-insensitive
 *   — namespace/description differences don't matter, only which ids exist,
 *   since that's all `authorize()`'s `.has(id)` ever reads): a no-op, returns
 *   the existing active registry unchanged.
 * - A later call with a DIFFERENT permission-id set: throws
 *   `AccessError("REGISTRY_CONFLICT")` rather than silently replacing
 *   authorization state — two different composed registries active in
 *   sequence in the same module graph is a configuration bug (e.g. two
 *   competing bootstrap modules), not something to paper over.
 *
 * Does NOT share state across separate module graphs (no `globalThis`, no
 * cross-process coordination) — correctness comes from calling this in every
 * graph that authorizes, not from one graph's call reaching another's. This
 * function does not change `authorize()`'s behavior in any way: an
 * unregistered permission still fails exactly as before (ADR-012 §7), and the
 * Platform Admin override (ADR-019) still only ever applies to a permission
 * this registry already recognizes.
 */
export function ensureActivePermissionRegistry(registry: PermissionRegistry): PermissionRegistry {
  const candidateIds = registry.ids();
  if (ensuredIds !== undefined) {
    if (sameIdSet(ensuredIds, candidateIds)) {
      return active;
    }
    throw new AccessError(
      "REGISTRY_CONFLICT",
      `ensureActivePermissionRegistry() was already called in this runtime with a different ` +
        `permission set (${ensuredIds.length} id(s)) than this call (${candidateIds.length} id(s)). ` +
        `Call it once per server module graph with the SAME composed Foundation + Product descriptor ` +
        `lists every time — never with a different list to intentionally replace it.`,
    );
  }
  active = registry;
  ensuredIds = candidateIds;
  return active;
}
