# ADR-001 — Monorepo Topology

Status: ACCEPTED  
Date: 2026-09-04

Language: translated from Portuguese into English on 2026-12-24 (architect decision FQ-6). The decision, status, date, and history are unchanged; this is an editorial translation only.

## Context

Proteus is a distributable, reusable, self-hostable foundation. The monorepo needs to express domain boundaries without reproducing the excessive surface of starters that create a package for every future integration.

## Decision

Use Node.js as the baseline runtime, pnpm workspaces, and Turborepo. The root will have `apps/`, `packages/`, `tooling/`, `docs/`, and `docker/`.

In v0.0.1 only the following will exist:

- `apps/web`;
- `packages/auth`, `packages/tenancy`, `packages/access`, `packages/database`, `packages/ui`, and `packages/config`;
- `tooling/eslint`, `tooling/typescript`, and `tooling/testing`.

Packages for billing, credits, storage, jobs, webhooks, notifications, worker, and AI will not be created before they contain a real capability.

Apps may depend on packages. Packages never depend on apps. Dependencies between packages will be explicit, directed, and verified by lint/tooling/CI. Internal imports will use stable workspace names; unpublished deep imports will be forbidden.

## Rationale

This topology preserves reuse and future independent deployment while keeping the first graph small. Deesse demonstrates useful boundaries; next-forge demonstrates a broad taxonomy, but also the cost of packages that are only vendor re-exports.

## Alternatives Considered

- A single application: simple now, but makes extracting auth/access/data and distribution harder.
- A complete catalog similar to next-forge: extensible, but creates abstractions and maintenance with no use.
- Bun as the baseline: rejected; pnpm and Node.js are already product decisions.

## Consequences

### Positive

- An understandable, verifiable graph.
- Capabilities appear when they have real behavior.
- Core packages can be tested without the application.

### Negative / Trade-offs

- Some integrations will start inside an existing package and will be extracted only once the boundary is proven.
- Import and ownership rules require tooling from the start.

## Invariants

- No package imports code from `apps/*`.
- No empty package anticipates a future milestone.
- A provider SDK is not re-exported as if it were a domain contract.
- The core does not mandatorily depend on an external SaaS.
- Code specific to a consuming product never enters the core monorepo.

## Agent Guidance

Before creating a package or app, demonstrate the capability, ownership, and consumers. Do not replicate the structure of a reference. Do not introduce npm, yarn, or Bun. Do not bypass boundaries with aliases, deep relative paths, or circular dependencies.

## Validation

- CI runs a graph check and forbids package → app and cycles.
- Lint forbids undeclared imports and private deep imports.
- A structural test checks the set of workspaces allowed in the milestone.
- The Turbo build declares the relevant inputs, outputs, and environment variables.

## References

- `deesse-saas-template-multi-tenant/pnpm-workspace.yaml` and `turbo.json`.
- `next-forge/apps`, `next-forge/packages`, and `skills/next-forge/SKILL.md`.
- `ARCHITECTURE_MATRIX.md`, section A.
