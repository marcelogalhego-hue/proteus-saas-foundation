/**
 * INTERNAL subpath `@proteus/database/installation-readiness` (ADR-027).
 *
 * The Platform Admin Bootstrap Gate v1 predicate — consumed by
 * `@proteus/auth` (gates `User` creation via signup / OAuth registration)
 * and `@proteus/invites` (gates invitation issuance) ONLY. Both packages
 * already turn the shared `no-restricted-imports` guardrail off entirely for
 * their own ADR-004 / ADR-015 reasons; this subpath's own doc comment is the
 * authoritative record of its two sanctioned consumers, and
 * `tooling/eslint/index.js` blocks it everywhere else by default.
 *
 * `user-access-control-plane.ts` is the single implementation shared with
 * `@proteus/database/system`'s Platform Admin assignment/read surface — this
 * subpath exposes only the READINESS predicate, never assignment.
 */

export {
  getInstallationReadiness,
  assertUserProvisioningAllowed,
  canProvisionUser,
  PlatformAdminSetupRequiredError,
  type InstallationReadiness,
} from "./user-access-control-plane.js";
