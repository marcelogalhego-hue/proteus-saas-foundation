# Admin UI Polish v1 — stage log and approved next scope

Presentation-only polish of the tenant administration screens
(`/workspace/members`, `/workspace/roles`) and the shell. Every stage uses
`@proteus/ui` primitives and theme tokens only, keeps behavior, RBAC, routes
and authorization unchanged, and is validated on desktop + mobile, light +
dark, across several presets.

## Completed stages

| Stage | Scope | Commit |
|---|---|---|
| 1 | Members table + Manage Access sheet: shared role badges (OWNER / ADMIN / MEMBER / additional roles, no-role state), compact row action, member identity, sheet hierarchy | `f5ed9c4` |
| 2 | Roles page + Edit permissions sheet: role badges, permission summary, Foundation vs Product origin derived from `foundationPermissionIds` (never hardcoded), readable permission rows | `7b894e1` |
| 3 | Shell + navigation: active section on sub-pages, non-color active cue, focus rings, one quiet style for top-bar controls, user menu identity + icons | `bf18b3e` |
| 4 | Forms and states: `AccessDenied` / tenant-unavailable / empty states, invite form layout, field vs form-level errors, loading states, warning contrast | `2ac497c` |
| — | Canonical `<Toaster />` + `toast()` in `@proteus/ui` (Radix Toast, no new dependency), mounted once in the root layout; invitation success confirmed only after the invite is created **and** its email delivered | `98a0523` |

## Stage 5 — approved scope (not yet implemented)

1. **Revoke-invite confirmation.** Replace the native `window.confirm` /
   `window.alert` in `RevokeInviteButton` with a canonical, accessible
   AlertDialog primitive in `@proteus/ui` (focus trap, Escape/cancel,
   destructive confirm action, translated labels).
2. **Consistent success feedback.** Reuse the existing `toast()` for
   assigning/removing roles (Manage Access), granting/revoking permissions
   (Edit permissions) and revoking invitations. Show success **only after
   the server action confirms the operation** (`result.ok`); failures keep
   their current inline error handling and never produce a success toast.
3. **Versioned visual-regression harness.** Commit the SSR + headless
   Chromium harness used in stages 1–4 as reproducible dev tooling, scoped
   to the administrative screens and states already worked on (Members,
   Manage Access, Roles, Edit permissions, shell, invite form, page states,
   toast), with layout assertions (no horizontal overflow, fixed
   header/footer in view, row actions in view, consistent control heights).

**Out of scope for stage 5:** loading skeletons, reorganizing workspace
navigation, general component refactors, and any RBAC change. The automatic
ADMIN permission policy is a separate topic (see ADR-029's deferred
Product-owned role policy).

## Future opportunities — NOT approved for implementation

Recorded for later evaluation only. None of these is part of stage 5.

- **Shared components.** The error callout is repeated in the three admin
  sheets, and the page-state markup (`AccessDenied`, tenant unavailable,
  empty states) follows one pattern in several places. Extract only when a
  clear, reusable abstraction exists (stable props, more than one real
  consumer beyond these screens) — not merely to remove duplication.
- **Page loading.** Evaluate `loading.tsx` and skeletons for the workspace
  routes, driven by the real navigation experience (measured latency on
  a development deployment), not assumed.
- **Workspace navigation.** Current state (verified): the sidebar item
  "Workspace" links to `/workspace`, which redirects to `/workspace/members`;
  **no link anywhere in the UI points to `/workspace/roles`** — it is only
  reachable by typing the URL. That is a concrete discoverability gap to
  evaluate. Do not presume a tabbed index page is the answer; any solution
  must keep the existing access controls (Roles requires
  `proteus.access.role.write`, and should only be offered to actors who hold
  it).

## Technical debt (separate, not in this stage)

- **Access-denied pages respond with HTTP 200, not 403** (first slice of
  `requirePagePermission` / `<AccessDenied />`, see `apps/web/AGENTS.md`,
  "Protected pages"). Proper 403 semantics remain a follow-up; do not change
  this behavior as part of the UI polish.
