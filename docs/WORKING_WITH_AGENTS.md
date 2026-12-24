# Working with AI coding agents on a Proteus product

This guide is for the **person** building a product on Proteus — a developer or
technical founder, not necessarily an experienced software architect. It
explains how Proteus is set up so that AI coding agents (Claude Code, Codex,
and similar) can work in your product repository safely, and the two workflows
Proteus supports for that.

For the agent-facing version of the same material, see the root `AGENTS.md`
section **"For Coding Agents: Start Here"**.

---

## 1. What "agent-friendly" means here — and what it does not

**Proteus does not provide, run, host, or orchestrate any coding agent.** There
is no "Proteus agent," no bundled assistant, no API key to buy, nothing to log
into. You bring your own agent (Claude Code, Codex, Cursor, …) and point it at
your product repository.

What Proteus *does* provide is **repository context that lets an external agent
work correctly without you re-explaining the architecture every time**:

- `AGENTS.md` at the repo root and inside each foundation package — the rules,
  the architecture map, and the boundaries an agent must respect.
- `docs/adr/` — the *Architecture Decision Records*: the authoritative,
  numbered decisions behind how Proteus is built. These outrank everything else.
- `ARCHITECTURE.md` — the consolidated architecture view.
- `docs/PRODUCT_CAPABILITIES.md` — exactly what is **implemented**,
  **configurable**, or still **planned**, so an agent never builds on a feature
  that doesn't exist yet.
- Enforced code boundaries and tests — so a wrong instruction fails a check
  instead of silently shipping.

All of this is copied into your product when you run `proteus create`. An agent
opening your fresh product repo can read it and orient itself.

**Agent-friendly is not agent-autonomous.** The context makes correct work
easier and mistakes more visible. It does not mean an agent can change
architecture without your review, that documentation replaces tests, or that a
security rule can be guessed from a prompt. You still review the work.

---

## 2. The two development modes

Proteus supports two first-class workflows. **Neither is secondary**, and both
are governed by the *same* `AGENTS.md` rules, the same ADRs, the same public
APIs, and the same tests.

### Mode A — Architect + Coder

You (or an "architect" agent you talk to separately) do the thinking first:
analyze the product need, decide how it fits Proteus, decide what is
product-specific vs. reusable, and write a short **implementation
specification**. You then hand that spec to a **coding agent working in the
repository**, which implements exactly that scope and reports back.

```
        HUMAN
          │  product goal + constraints
          ▼
   ARCHITECT  (you, or an architect agent — no repo edits)
          │  implementation specification
          ▼
   CODING AGENT  ⟷  PROTEUS PRODUCT REPOSITORY
          │  implementation report
          ▼
   ARCHITECT  reviews
          │
          ▼
     NEXT DECISION
```

### Mode B — Single Agent

You give one coding agent the objective and let it do both jobs: understand the
foundation and design the approach first, then implement.

```
        HUMAN
          │  product objective
          ▼
   SINGLE CODING AGENT  ⟷  PROTEUS PRODUCT REPOSITORY
          │
          ▼
   DISCOVER → DESIGN → PLAN → IMPLEMENT → VERIFY → REPORT
```

### When to use which

| Situation | Mode |
|---|---|
| Non-trivial feature, cross-cutting decisions, or you want to approve the design before code | **A** |
| You already know the approach and just need it built to spec | **A** (short spec) |
| You have a capable agent and want it to propose and execute end to end | **B** |
| Exploratory / small / well-bounded change | **B** |
| "Analyze X, don't code yet" | Either — it's an analysis-only task; code comes in a later turn |

**You can switch modes within the same product**, feature by feature. The
repository doesn't care which mode you're in — the rules are identical.

---

## 3. How you start each workflow

You do **not** need special syntax, flags, or the words "Mode A / Mode B". The
agent infers its role from how you phrase the task.

| What you say | What the agent does |
|---|---|
| "Implement exactly the following approved plan: …" | acts as **coder** — preserves your decisions, implements the scope |
| "Make only these approved changes: …" | acts as **coder** |
| "Here is the architecture. Implement Phase 1." | acts as **coder** |
| "Build equipment management for this product." | acts as **single agent** — discovers, proposes a plan, then implements |
| "Design and implement tenant-scoped equipment records." | acts as **single agent** |
| "Analyze how we should add billing. Don't write code." | **analysis only** — returns a recommendation |

### Ready to start? Copy one of these prompts

Pick your mode and paste the matching prompt into a fresh conversation,
replacing `<PRODUCT>` with your product name. That's enough to begin.

**These are starting prompts, not required system prompts.** The repository is
the durable source of technical context. You do **not** need to paste the
stack, package maps, architectural invariants, ADR summaries, authorization
rules, or tenancy rules into any conversation — a coding agent with repository
access is expected to read that material from the repository itself. In
**Architect + Coder** mode the architect may **not** have repository access;
when repository truth matters it should ask the coder to inspect and report,
not guess. (See §7 — "You don't need mega-prompts".)

#### Mode A — Architect + Coder

Sequence: **you → architect → requirements / architecture → coder in the
repository → implementation report → architect → next decision.** The first
conversation is normally with the **architect**, which can be a human, a
ChatGPT / Claude / similar conversation acting as architect, or another
reasoning agent. The **coder** is a separate agent with direct repository
access.

Starter prompt for the **architect**:

```
We are starting development of <PRODUCT> on an installed Proteus foundation.
We will use Architect + Coder mode, and you are the architect.

A separate coding agent has direct access to the product repository and will
implement approved work. You do not edit the repository yourself.

Your job:
- run product discovery with me;
- help define requirements and architecture;
- separate product-domain requirements from potentially reusable foundation
  concerns;
- when repository truth matters, ask the coder to inspect and report it
  rather than guessing;
- turn approved decisions into clear implementation specs for the coder;
- review the coder's implementation reports before we continue.

Do not reproduce the Proteus architecture in every coder instruction — the
repository carries its own AGENTS.md files, ADRs, and scoped guidance, and the
coder reads them directly.

If a requirement exposes a missing, ambiguous, or inadequate reusable
foundation capability, raise it as a foundation question — do not have the
coder build a silent product workaround.

Start now by asking me about: the problem; the target user; the initial scope;
the main workflows; the important domain concepts; and the major decisions
still open.
```

**When the architect is ready to involve the coder**, it produces an
implementation specification (or a read-only repository-inspection request) and
hands it to the coder. The coder does **not** need another long prompt
explaining Proteus. A short handoff is enough — and normally **the architect
generates it for you**, so you never have to maintain a permanent coder
prompt:

```
Work in Architect + Coder mode.

First, read the repository-local AGENTS.md (root and the nearest scoped one)
and any ADRs it points to.

Implement the attached specification, and only its approved scope.

If it materially conflicts with repository truth, an accepted ADR, an
invariant, or a public contract, stop and report the conflict — do not
redesign around it.

Run the appropriate scoped checks and report the result.

[attach the implementation specification]
```

#### Mode B — Single Agent

Sequence: **you → agent in the repository → Discover → Classify → Design →
Plan → Implement → Verify → Report.**

Starter prompt for the **single agent**:

```
We are starting development of <PRODUCT> on this installed Proteus foundation.
Work in Single Agent mode.

Before changing anything, onboard yourself from the repository's own
instructions — the root AGENTS.md ("For Coding Agents: Start Here"), the
scoped AGENTS.md files, and the ADRs they reference.

Then start product discovery with me. Do not implement substantial
functionality until we have established: the problem; the target user; the
initial scope; the main workflows; and the important domain concepts.

For substantial requirements, state explicitly which parts are product-domain
behavior and which are potentially reusable Proteus foundation concerns.

If you hit an unresolved foundation question (see ARCHITECTURE.md section 18),
surface it — do not invent a product workaround or quietly modify the
foundation.

For substantial work, follow the repository's documented loop:
Discover -> Classify -> Design -> Plan -> Implement -> Verify -> Report.
```

You can start in one mode and move to the other later (§2, "When to use
which").

### What the architect sends the coder (Mode A)

A specification is **recommended, not a mandatory template**. Include only
what's relevant to the task. A good spec usually covers:

- the objective and the business constraints;
- the approved scope, and what is explicitly **out of scope**;
- architectural decisions already made (so the coder doesn't re-litigate them);
- which app / packages are affected;
- product-specific vs. reusable-foundation classification;
- tenant, authentication, and authorization implications;
- any new product permissions;
- data model / migration needs;
- audit, storage, i18n, and UI requirements as applicable;
- acceptance criteria / tests;
- files or areas that must **not** change;
- whether the agent is authorized to commit and push.

Plain-language prompts are fine. You should **not** have to write a giant
architecture essay — the repository already carries the stable architecture.
Your prompt mainly conveys the *product* intent and any decisions you've
already made.

### What the coder returns (Mode A and Mode B)

A concise report that is useful to someone who did **not** watch the edits.
Relevant items only:

1. what was implemented;
2. files changed;
3. architectural compliance — which ADRs / invariants applied and how they were honored;
4. schema / migration changes;
5. permissions and security implications;
6. tests / checks run and their results;
7. any deviations from the approved plan (and why);
8. issues discovered;
9. decisions that need your input;
10. `git diff` / status;
11. commit / push status.

Small changes get a short report. Don't expect (or ask for) bureaucracy on a
one-line fix.

---

## 4. Product vs. foundation — the decision that matters most

Proteus is a **reusable foundation**. Your product is built **on top of it**, in
the application layer (`apps/web/`). The foundation packages (`packages/*`) are
shared machinery — auth, tenancy, authorization, invites, audit, file storage,
and so on.

The default rule the agent follows:

> **Do not change Proteus foundation code just because the product needs a
> feature.** Compose the existing foundation APIs from the application layer.
> Only change a `@proteus/*` package when the need is genuinely reusable by
> *any* future Proteus product — and that is an explicit decision, not a
> convenience.

In **Mode A**, if the coder thinks a foundation change is needed, it stops and
tells the architect; the architect decides whether it's (a) product-specific
after all, (b) a real reusable-foundation gap, or (c) something intentionally
deferred. In **Mode B**, the single agent has to justify — in its plan, before
coding — *why this is reusable foundation and not product behavior*.

Either way, a material foundation change comes with an updated ADR, updated
tests, and updated docs — not a quiet edit.

---

## 5. When an agent finds an architectural gap

Real product work will sometimes hit a question Proteus hasn't answered yet. The
expected behavior is:

1. the agent **does not** hard-code a workaround into foundation internals;
2. it **names the gap precisely** — what's missing, which package, who needs it;
3. it classifies it as product-specific, reusable-foundation, or deferred;
4. it brings the decision back to you (or the architect) instead of resolving a
   cross-cutting architecture question on its own.

The agent records the gap as a **Proteus Foundation Question** — need,
evidence, reuse, alternatives, impact, and recommendation — using the template
in the root `AGENTS.md` ("Safe foundation evolution"). How to classify the
responsibility (Core, Shared Capability, or Product Feature) is in
`ARCHITECTURE.md` §2.

### Foundation questions relevant to product work

`ARCHITECTURE.md` §18 tracks these. Two matter for product work:

- **Where product data models live** (§18.1) — **decided and IMPLEMENTED.**
  ADR-018 (Product Persistence Foundation v1) settles where a consuming
  product's tenant-owned models, migrations, and repositories live, and the
  folder / seam / tooling all exist. Follow ADR-018; do not reopen the decision.
  The rules a product agent needs:

  | Question | Answer |
  |---|---|
  | Where product `.prisma` model sources live | `packages/database/prisma/schema/product/**` (empty in the Proteus source — you add files here **after `proteus create`**) |
  | How product migrations are named | `<timestamp>_product_<name>` |
  | Where product migrations live | `packages/database/prisma/schema/migrations/` (the one shared, append-only history) |
  | How product repositories obtain DB access | the `@proteus/database/product` seam — `import { newId, withProductTenantDb } from "@proteus/database/product"`; `withProductTenantDb(tenantContext, ({ prisma, tenantId }) => …)`; build your repository on top, no method takes a `tenantId` |
  | Tenant-owned model shape | non-null `tenantId String @db.Uuid @map("tenant_id")` + `@@index([tenantId, …])` + tenant-inclusive `@@unique([tenantId, …])`; **no** `tenant Tenant @relation(...)` field; **never** edit `packages/database/prisma/schema/foundation/**` |
  | Primary key (ADR-007) | `id String @id @db.Uuid` with **no** `@default`; mint it with `newId()` from `@proteus/database/product` (`data: { id: newId(), … }`). No `@default(uuid())`, no DB UUID default, no second generator, no private ID import |
  | Referential integrity | hand-author `ALTER TABLE "<t>" ADD CONSTRAINT … FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE;` into the `_product_` migration — `prisma migrate diff` does **not** emit it |
  | Tests | a negative cross-tenant test is **mandatory** for every product tenant-owned model (ADR-011 §14) |

- **Bringing later Proteus changes into an existing product** (§18.2) — still
  **open.** Proteus
  has `create`, `install`, and `doctor` — but **no** update / synchronize
  operation yet. If Proteus improves after you've already created your product
  (a bug fix, a security fix, doc updates), there is currently no automatic way
  to pull those in; it's a controlled, manual step for now. An agent asked to do
  this should **flag it and point at §18.2**, not invent an updater or a sync
  command. ADR-032 (ACCEPTED, not implemented, not yet rehearsed) defines
  the manual procedure: whole foundation releases, one at a time, with the
  history kept in `product/FOUNDATION_UPDATES.md`.

---

## 6. Practical examples

Generic examples — no product-specific detail. They teach the *method*, not
prompt wording.

### Example — Mode A (Architect + Coder)

**You → architect:**
> "I need a tenant-scoped equipment management feature: list, create, edit, and
> retire equipment items, visible only within the current workspace. Only users
> with an 'equipment manager' role should be able to create or edit."

**Architect produces a spec (sketch):**
> - Scope: `apps/web` routes + server actions + UI for equipment CRUD; a new
>   `equipment.item.read` / `equipment.item.write` permission pair.
> - Product-specific — product repository/domain logic stays out of `packages/*`.
>   (Under ADR-018, product `.prisma` model sources live in
>   `packages/database/prisma/schema/product/`; the repository is built on
>   `@proteus/database/product` in `apps/web` — see the persistence line below.)
> - Tenant: every read/write is scoped to the resolved `TenantContext`;
>   cross-tenant access must be impossible (negative test required).
> - Auth/access: `getAuthenticatedActor` → `resolveTenantContext` →
>   `requirePermission("equipment.item.write")` before create/edit.
> - Data model: a tenant-owned `EquipmentItem` — **`.prisma` source in
>   `packages/database/prisma/schema/product/`** (structural `tenant_id`, no
>   Prisma `Tenant` relation; `id String @id @db.Uuid` with no `@default`), a
>   `<timestamp>_product_equipment` migration in the shared history with a
>   hand-authored `tenant_id → tenant(id) ON DELETE CASCADE` FK, and a
>   repository on `@proteus/database/product` (`newId`, `withProductTenantDb`).
>   Follows ADR-018 (Product Persistence v1) / ADR-007 (ids).
> - Audit: record `equipment.item.created` / `.retired` via the audit
>   foundation.
> - i18n: all labels through `next-intl`, en-US + pt-BR.
> - Out of scope: bulk import, attachments, history view.
> - Do not modify any `packages/*`. Commit allowed; do not push.

**You → coding agent:**
> "Implement the approved equipment management spec below. Use the existing
> Proteus tenancy, authorization, and audit foundations. Do not redesign the
> architecture. [paste spec]"

The coder reads `AGENTS.md` + `apps/web/AGENTS.md` + the cited ADRs, confirms the
spec matches repository truth, implements the app-layer code, writes the
enforcement and cross-tenant tests, and reports back.

### Example — Mode B (Single Agent)

**You → coding agent:**
> "Build a tenant-scoped equipment management feature (list / create / edit /
> retire, workspace-scoped, create+edit gated to an 'equipment manager' role).
> Analyze the existing Proteus foundations first and propose the implementation
> plan before writing code."

The agent then:

1. **Discovers** — reads the root and `apps/web` `AGENTS.md`, the tenancy /
   access / audit package guides, and the relevant ADRs.
2. **Classifies** — this is product-specific; nothing belongs in `packages/*`.
3. **Designs** — actor → tenant context → permission check flow; the
   `equipment.item.*` permissions; a tenant-owned `EquipmentItem` model;
   `equipment.item.*` audit events; i18n keys.
4. **Checks the persistence decision** — where the tenant-owned model lives is
   settled and implemented by ADR-018 (Product Persistence v1): `.prisma` source
   under `packages/database/prisma/schema/product/`, a `<timestamp>_product_*`
   migration with a hand-authored tenant FK, a repository on
   `@proteus/database/product`. Flags any genuinely new foundation question
   instead of inventing a workaround.
5. **Plans** — posts a short plan for your approval.
6. **Implements** — only after the plan is agreed, using the public APIs.
7. **Verifies** — scoped typecheck / lint / tests, including a negative
   cross-tenant test.
8. **Reports** — summary, files, compliance, tests, open questions, diff.

---

## 7. You don't need mega-prompts

Proteus is designed so the **repository** carries the stable architecture. Your
prompt should mainly say:

- **what** you want (the product objective);
- **business constraints** that matter;
- **decisions you've already made**;
- the **scope** you want done now.

You do not need to paste Proteus's architecture, its rules, or its API list into
every prompt — the agent reads them from the repo. If you find yourself writing
a long architecture prompt every time, that's a sign something is missing from
the repo docs; tell the maintainers.

---

*Related: root `AGENTS.md` ("For Coding Agents: Start Here"), `apps/web/AGENTS.md`
(the app-layer cookbook), `docs/PRODUCT_CAPABILITIES.md` (implemented vs.
planned), `docs/adr/` (authoritative decisions).*
