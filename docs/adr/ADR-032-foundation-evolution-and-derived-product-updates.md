# ADR-032 — Foundation Evolution and Derived-Product Updates

Status: ACCEPTED (architect decision FQ-3, 2026-12-24; proposed the same day
and revised before acceptance)
Implementation: NOT IMPLEMENTED. This ADR defines a process; no command,
schema, provenance field, or tooling exists for it. The process is **not
validated**: the rehearsal in "Validation" has not been performed.
Relates to: ADR-016 (Install / Bootstrap — provenance records, §28), ADR-017
(Project Initialization — "Risks / backlog A — Upstream sync / upgrade"),
ADR-018 (Product Persistence v1 — §6 shared migration history, §9 v2 exit
criteria), ADR-020 (Product-Owned Code Root v1 — `product/**` is never
overwritten implicitly), ADR-034 (Versioning and Release Policy),
`ARCHITECTURE.md` §2 (foundation scope) and §18.2 (Derived Product Foundation
Updates).
Date: 2026-12-24

## Context

Facts at revision `1139f77` (2026-12-22):

- `proteus create` produces an **independent copy** with no Git link to
  Proteus (ADR-017). `proteus.source.json` records only what the product was
  *created* from: the full source commit, and a release tag only when the
  source HEAD is exactly that tag.
- There is **no update / synchronize operation**. `ARCHITECTURE.md` §18.2
  records the question and twelve design dimensions (A–L); ADR-017 backlog A
  lists a future `proteus upgrade` / `proteus diff` as PLANNED.
- Foundation and product share **one append-only migration history**
  (ADR-018 §1). Ordering foundation migrations against migrations a product
  already applied is explicitly unsolved (ADR-018 §6).
- `product/**`, `packages/database/prisma/schema/product/**` and
  `<timestamp>_product_<name>` migrations are product-owned and are excluded
  when `proteus create` runs from a derived product (ADR-018 §7, ADR-020).
- Several inherited files are **mixed**: they ship from Proteus and today
  receive product edits — `apps/web/lib/permissions.ts`,
  `apps/web/lib/theme-presets.ts`, `apps/web/messages/{en-US,pt-BR}.json`,
  and `apps/web/components/shell/nav-items.ts`. Inherited `AGENTS.md` files
  may also gain product guidance (§18.2 I). Separating them is planned
  (`ARCHITECTURE.md` §4a, "Composition without editing foundation files").
- Release state: tag `v0.2.0` at `50ee055` with release notes; `CHANGELOG.md`
  added on 2026-12-24. Installer version metadata is inconsistent (ADR-034).

## Decision

Keep products in **independent repositories**. A product adopts the
foundation **as a whole, one release at a time**. Each product decides when to
adopt a release. No foundation change propagates automatically.

### 1. Full-release updates

- Proteus publishes **one consolidated version per release** (ADR-034).
- A product updates by adopting a complete foundation release. There is
  **no** installation or update of individual foundation components at this
  stage.
- The update applies to the **application installation**, which serves every
  tenant of that installation with the same code. Tenants are never updated
  individually.
- Product customizations are preserved: product-owned paths are never
  overwritten, and mixed files are reconciled hunk by hunk.
- The process must work when the application is built outside the server
  that runs it.

### 2. Provenance and update history

- `proteus.source.json` keeps recording the origin of the product. Its meaning
  does not change (`ARCHITECTURE.md` §18.2 A).
- Each product keeps its update history in **`product/FOUNDATION_UPDATES.md`**.
  `product/**` is product-owned, is never overwritten by an update (ADR-020),
  and is not copied into the next product by `proteus create`.
- If a product was derived from a commit that is not a release, record the
  full source commit hash.

### 3. What each release provides

For each release, the release notes and `CHANGELOG.md` list: affected
contracts, breaking changes, environment requirements, dependencies,
configuration changes, migrations, adoption instructions, tests, and the
recovery strategy.

### 4. Procedure for each consumer (manual, agent-assisted)

1. Identify the release already adopted and the target release. Record the
   product's current commit.
2. Read the release notes and `CHANGELOG.md`. Compare source, target, and local
   changes. Classify files as common, product-only, generated, or mixed.
3. Prepare an isolated change in the consumer's repository. Apply the release.
   Record conflicts. Preserve domain code.
4. Check the migration sequence, data state, enabled configuration, and
   runtime compatibility. If an incompatibility has no safe resolution, stop
   the update for that consumer and record the decision it needs.
5. Validate in an isolated environment first: a clean install and an update of
   a representative copy; authentication, tenant isolation, permissions,
   files, and at least one product flow.
6. Record the evidence, approve adoption, release through the consumer's own
   process, and check operation afterwards. Update
   `product/FOUNDATION_UPDATES.md` only with the result actually achieved.

A coding agent may perform steps 1–5 under the product owner's supervision.
Approval (step 6) stays with a person.

### 5. Database and rollback

While the migration history is shared (ADR-018 §1), check the order,
identifiers, dependencies, and effects of foundation and consumer migrations.
Never rewrite an applied migration (ADR-007); propose an incremental
correction for any divergence. Changing the persistence strategy needs its own
decision (ADR-018 §9).

Before any data change, have a recoverable backup, a tested restore, and a
rollback point. If the previous version cannot run on the new schema,
reverting the code alone does not restore service: define a forward fix or a
compatible restore, and assess the effect on writes made after the change.

### 6. Urgent fixes (exception)

The normal path is a full release. For an urgent security or data-integrity
fix, Proteus publishes a patch release whenever possible. If a product must
contain a problem before it can adopt that release, a local containment is
allowed only if it is authorized, temporary, and logged in
`product/FOUNDATION_UPDATES.md` with the plan to reconcile it. The
containment ends when the product adopts the full release that contains the
fix. No divergence becomes permanent without the architect's decision.

### 7. Minimum record in `product/FOUNDATION_UPDATES.md`

| Field | Content |
|---|---|
| Identification | Date, owner, update type, status. |
| Source | Release adopted before; target release. |
| Target | Product commits before and after the integration. |
| Impact | Components, dependencies, configuration, migrations, conflicts resolved or pending. |
| Verification | Evidence, result, planned recovery, follow-up. |

### 8. Preconditions for full-release updates

Updating a foundation that is embedded in independent products works only
with:
- well-defined code boundaries (`ARCHITECTURE.md` §4a);
- composition that does not require editing foundation files (planned);
- compatible migrations (ADR-018 §6);
- validation of the resulting product.

Until these hold and the rehearsal below has passed, the procedure is
documented, not proven.

## Future direction (not decided in detail, not to be built now)

An **Update Center** reachable by the Platform Admin of each derived
application could:
- show the installed version;
- list the available releases and their `CHANGELOG.md`;
- classify updates as mandatory, recommended, or optional;
- request an update, follow its execution, and keep a history of results.

GitHub Releases is a candidate distribution channel. Both need their own
decision when there is a concrete need. The manual procedure above is designed
so that it can later be automated by such a center without changing what is
recorded.

## Alternatives Considered

| Strategy | Assessment |
|---|---|
| Initial copy with no update process | Low initial cost; fixes and divergence are hard to track. |
| **Manual, full-release updates (accepted)** | Fits a small number of consumers. Needs discipline in logging and testing. |
| Per-component installation or updates | Rejected for now: multiplies compatibility combinations without a demonstrated benefit. |
| Published packages, a patch generator, or an update CLI (ADR-017 backlog A) | Reassess when there is measurable repetition, frequent conflicts, or recurring delay in propagating fixes. |
| One monorepo holding all products | Couples release coordination and removes product autonomy. Would need a separate decision. |

## Consequences

### Positive

- Preserves product autonomy; needs no new distribution infrastructure.
- One version per release keeps compatibility reasoning simple.

### Negative / Trade-offs

- Integration cost grows with divergence and with the number of consumers.
- Until composition is separated, mixed files make every update partly manual.
- The shared migration history remains the main technical risk (ADR-018 §6).

Record effort, conflicts, and time-to-adopt for critical fixes. Revisit this
strategy if manual maintenance stops being reliable.

## What this ADR does not decide

- It does not change `proteus.source.json`, `.proteus/instance.json`, or the
  installer's identity constants (see ADR-034).
- It does not choose a persistence v2 or a migration-ordering mechanism.
- It does not authorize creating tags, updating products, changing code, or
  running migrations.
- A compiled build artifact is a deployment concern; it does not synchronize
  source code between products.

## Validation (required before the procedure is considered proven)

On a disposable derived product, perform one full-release update that
includes:
- a common change;
- a local customization;
- a product migration interleaved with a foundation migration;
- an urgent-fix containment reconciled by the full release.

Check the log and the recovery path. This rehearsal has **not** been
performed.

## References

- `ARCHITECTURE.md` §2, §4a, §18.2
- `CHANGELOG.md`
- `docs/adr/ADR-017-project-initialization-foundation-v1.md` — "Risks / backlog A"
- `docs/adr/ADR-018-product-persistence-foundation-v1.md` — §6, §7, §9
- `docs/adr/ADR-020-product-owned-code-root-v1.md`
- `docs/adr/ADR-034-versioning-and-release-policy-v1.md`
- `docs/audits/FOUNDATION-ADHERENCE.md` — R22, FQ-3, section 5
- `docs/BACKLOG_FOUNDATION.md` — EVO-01 to EVO-05
