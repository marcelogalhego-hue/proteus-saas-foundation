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

### Known open gap today

There is **not yet a settled decision** on where a consuming product's own
**tenant-owned data models** (their database schema, migrations, and
tenant-scoped repositories) should live. The foundation ships none yet. When
your first product feature needs to persist its own tenant-owned records, expect
the agent to **surface this as an architectural decision** (likely needing a new
ADR) rather than silently adding tables to the `@proteus/database` package. This
is intentional — it's the first thing to resolve when real product development
starts.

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
> - Product-specific — nothing goes into `packages/*`.
> - Tenant: every read/write is scoped to the resolved `TenantContext`;
>   cross-tenant access must be impossible (negative test required).
> - Auth/access: `getAuthenticatedActor` → `resolveTenantContext` →
>   `requirePermission("equipment.item.write")` before create/edit.
> - Data model: a tenant-owned `EquipmentItem`. **Persistence location is the
>   open architectural gap** — architect to decide/record before the coder
>   starts this part.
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
4. **Surfaces the open gap** — flags that where the tenant-owned model lives is
   an unresolved architectural decision and asks you to confirm the approach.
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
