/**
 * Pure core of `requirePagePermission` (`lib/permissions.ts`) — no imports,
 * so it can be behavior-tested directly.
 *
 * Runs `check` (a `requirePermission` call). A denial recognized by
 * `isAccessDenied` becomes `{ allowed: false, ... }`; EVERY other error is
 * rethrown unchanged — deployment faults (`AccessError`), Next.js control-flow
 * throws (`redirect()`, `notFound()`), and unexpected failures must keep
 * surfacing as they do today.
 *
 * First slice (option B): the caller renders `<AccessDenied />`, which is
 * served with HTTP 200 — NOT 403. Proper 403 semantics are a follow-up.
 */
export type PagePermissionResult<Reason extends string = string> =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: Reason; readonly permission: string };

export async function toPagePermissionResult<Denied extends { reason: string; permission: string }>(
  check: () => Promise<void>,
  isAccessDenied: (err: unknown) => err is Denied,
): Promise<PagePermissionResult<Denied["reason"]>> {
  try {
    await check();
    return { allowed: true };
  } catch (err) {
    if (isAccessDenied(err)) {
      return { allowed: false, reason: err.reason, permission: err.permission };
    }
    throw err;
  }
}
