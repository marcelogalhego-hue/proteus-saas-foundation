# ADR-008 — Agent-Native Governance

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only. The gap between the CI gates listed under "Validation" and the ones actually implemented is recorded separately in `docs/audits/FOUNDATION-ADHERENCE.md` (R24) — it is not a change to this ADR.

## Context

Agents produce changes quickly and can violate invariants without obvious signals. Documentation on its own goes stale; enforcement without explanation also gets worked around. Proteus must be readable by humans and safe for Codex, Claude Code, and other agents.

## Decision

The first scaffold will have:

- a short root `AGENTS.md`, with principles, an architecture map, routing to the ADRs, boundaries, a definition of done, and allowed/forbidden commands;
- scoped instructions in `packages/database`, `packages/auth`, `packages/tenancy`, and `packages/access`;
- `docs/adr` as the normative record, with separate architecture documentation for maps and flows;
- rules for migrations, security, package boundaries, and mandatory tests;
- CI gates that materialize critical invariants.

`CLAUDE.md`, when needed, will be a minimal bridge pointing to `AGENTS.md` and the scoped instructions, never a second normative copy.

Each high-risk rule will aim for four layers: written rule + type/system boundary + test + CI gate. Instructions explain the why, point to the canonical path, and distinguish forbidden operations from authorized escape hatches.

Minimum definition of done: format/lint/typecheck/build; relevant unit/integration tests; negative tenant/access tests; migrations verified; documentation/ADR updated when a contract changes; no mandatory external dependency introduced; working tree reviewed with no accidental changes.

## Rationale

Deesse demonstrates hierarchical instructions and their reasons; Trigger.dev turns invariants into guards; OpenMeter separates general guidance from procedural skills and treats code/tests as behavior; Open SaaS verifies derived artifacts.

## Alternatives Considered

- Root README/AGENTS only: insufficient context at the risky boundaries.
- A complete, duplicated CLAUDE.md: inevitable drift.
- Instructions without enforcement: useful, but insufficient against silent errors.
- Mandatory auditing by an agent/SaaS: contradicts provider independence; may be optional.

## Consequences

### Positive

- Agents receive localized, verifiable context.
- Critical rules fail in CI instead of depending on human review.
- ADRs remain the single normative source.

### Negative / Trade-offs

- Instructions and guards need continuous maintenance.
- Gates increase CI time and may require coordinated updates when the architecture changes.

## Invariants

- An accepted ADR prevails over examples, README, and old comments.
- CLAUDE.md does not duplicate normative content.
- An instruction does not grant authorization for a destructive or out-of-scope action.
- A critical guard cannot be silently skipped for lack of infrastructure.
- A boundary/invariant change updates documentation, test, and gate in the same change set.
- No instruction depends on the network or an external SaaS in order to be understood.

## Agent Guidance

Read the applicable AGENTS file and the cited ADRs before editing. Do not work around a failing guard; explain the incompatibility and propose an ADR change when the decision has really changed. Do not run a destructive migration, an install, a push, or use an external secret without authorization. Treat code/tests as evidence of current behavior and the ADR as the intended norm.

## Validation

- CI validates the package graph, imports, migrations, tenant-aware schema, and mandatory suites.
- An aggregator job fails if a required gate was omitted or improperly skipped.
- A test/lint checks links to ADRs and the absence of normative duplication in CLAUDE.md.
- Periodic review of drift between ADRs, code, tests, and instructions; automation by an agent is optional and read-only.
- Branch protection requires the set of gates defined in the architecture document.

## References

- `deesse-saas-template-multi-tenant/AGENTS.md` and `packages/{api,database}/AGENTS.md`.
- `trigger-dev/AGENTS.md`, `CLAUDE.md`, and scoped instructions.
- `openmeter/AGENTS.md` and `.agents/skills`.
- `open-saas/template/app/AGENTS.md`.
- `ARCHITECTURE_MATRIX.md`, sections O and P.
