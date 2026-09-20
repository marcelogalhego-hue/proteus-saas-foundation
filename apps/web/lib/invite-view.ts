/**
 * Which state the public `/invite/[token]` page renders — a pure decision
 * over facts the page has already resolved (the token via `@proteus/invites`,
 * the actor via `@proteus/auth`), so the whole matrix is unit-testable.
 *
 * `invalid` deliberately covers not-found / expired / revoked / declined /
 * already-used alike (ADR-015 §30: the token lookup itself collapses them,
 * so the page cannot be used to probe invite state or account existence).
 */
export type InviteViewState =
  | "invalid"
  | "sign-in-required"
  | "email-mismatch"
  | "verify-email"
  | "ready";

export function decideInviteView(input: {
  usable: boolean;
  hasActor: boolean;
  emailVerified: boolean;
  emailMatches: boolean;
}): InviteViewState {
  if (!input.usable) return "invalid";
  if (!input.hasActor) return "sign-in-required";
  // A mismatched identity is denied before anything else: verifying the
  // wrong account's email would never make this invitation acceptable.
  if (!input.emailMatches) return "email-mismatch";
  if (!input.emailVerified) return "verify-email";
  return "ready";
}
