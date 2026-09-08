# ADR-001 — Monorepo Topology

Status: ACCEPTED  
Date: 2026-09-04

## Context

Proteus é uma foundation distribuível, reutilizável e self-hostable. O monorepo precisa expressar boundaries de domínio sem reproduzir a superfície excessiva de starters que criam um package para cada integração futura.

## Decision

Usar Node.js como runtime baseline, pnpm workspaces e Turborepo. A raiz terá `apps/`, `packages/`, `tooling/`, `docs/` e `docker/`.

No v0.0.1 existirão somente:

- `apps/web`;
- `packages/auth`, `packages/tenancy`, `packages/access`, `packages/database`, `packages/ui` e `packages/config`;
- `tooling/eslint`, `tooling/typescript` e `tooling/testing`.

Packages para billing, credits, storage, jobs, webhooks, notifications, worker e AI não serão criados antes de conterem uma capability real.

Apps podem depender de packages. Packages nunca dependem de apps. Dependências entre packages serão explícitas, direcionadas e verificadas por lint/tooling/CI. Imports internos usarão nomes estáveis de workspace; deep imports não publicados serão proibidos.

## Rationale

Essa topologia preserva reuso e deploy independente futuro, mantendo pequeno o primeiro grafo. Deesse demonstra boundaries úteis; next-forge demonstra uma taxonomia ampla, mas também o custo de packages que são apenas reexports de vendors.

## Alternatives Considered

- Aplicação única: simples agora, mas dificulta extração de auth/access/data e distribuição.
- Catálogo completo semelhante ao next-forge: extensível, porém cria abstrações e manutenção sem uso.
- Bun como baseline: rejeitado; pnpm e Node.js já são decisões do produto.

## Consequences

### Positive

- Grafo compreensível e verificável.
- Capabilities surgem quando têm comportamento real.
- Packages centrais podem ser testados sem a aplicação.

### Negative / Trade-offs

- Algumas integrações começarão dentro de um package existente e serão extraídas apenas quando o boundary estiver comprovado.
- Regras de imports e ownership exigem tooling desde o início.

## Invariants

- Nenhum package importa código de `apps/*`.
- Nenhum package vazio antecipa milestone futuro.
- SDK de provider não é reexportado como se fosse contrato de domínio.
- O core não depende obrigatoriamente de SaaS externo.
- Código específico de produto consumidor nunca entra no monorepo core.

## Agent Guidance

Antes de criar package ou app, demonstre a capability, ownership e consumidores. Não replique a estrutura de uma referência. Não introduza npm, yarn ou Bun. Não contorne boundaries com aliases, caminhos relativos profundos ou dependência circular.

## Validation

- CI executa verificação do grafo e proíbe package → app e ciclos.
- Lint proíbe imports não declarados e deep imports privados.
- Teste estrutural confere o conjunto permitido de workspaces no milestone.
- Build Turbo declara inputs, outputs e variáveis de ambiente relevantes.

## References

- `deesse-saas-template-multi-tenant/pnpm-workspace.yaml` e `turbo.json`.
- `next-forge/apps`, `next-forge/packages` e `skills/next-forge/SKILL.md`.
- `ARCHITECTURE_MATRIX.md`, seção A.

