# ADR-002 — Tenant Model

Status: ACCEPTED  
Date: 2026-09-04

## Context

Better Auth possui Organization, Membership e Invitation, mas o limite de dados e runtime do Proteus é Tenant. Colapsar os dois conceitos tornaria o modelo do core dependente do auth provider e dificultaria novos tipos de tenancy.

## Decision

Organization e Tenant são entidades conceitual e persistentemente distintas. Better Auth é proprietário de User, Organization, Membership e Invitation; Proteus é proprietário de Tenant.

No v0.0.1 haverá binding explícito 1:1. `Tenant` terá seu próprio `id`; o binding guardará `organizationId` com constraint UNIQUE. Organization ID nunca será reutilizado como Tenant ID.

User não terá `tenantId` fixo. O usuário participa de Organizations por Membership. A Organization ativa é somente entrada candidata para resolver Tenant; o servidor revalida sessão, membership e binding antes de emitir `TenantContext`.

Todo recurso tenant-owned referencia `Tenant.id`. Tenant não contém plan, subscription, credits, Stripe customer ou outros conceitos de billing.

## Rationale

A distinção mantém auth substituível em escala razoável, torna o ownership de dados explícito e preserva a possibilidade futura de outro relacionamento entre organização e tenant sem migrar todas as entidades de negócio.

## Alternatives Considered

- `organizationId` como `tenantId`: mais simples inicialmente, mas mistura dois bounded contexts.
- `tenantId` diretamente em User: incompatível com múltiplas memberships.
- Relação N:N desde v0.0.1: flexível, porém sem caso de uso e com complexidade desnecessária.

## Consequences

### Positive

- Recursos permanecem independentes do modelo do Better Auth.
- Billing e tenancy não se contaminam.
- Migração futura de auth não exige reidentificar dados tenant-owned.

### Negative / Trade-offs

- Provisioning precisa criar e reconciliar Organization, Tenant e binding.
- Toda resolução acrescenta uma etapa explícita.

## Invariants

- `Organization.id !== Tenant.id` por definição, mesmo se seus valores pudessem coincidir acidentalmente.
- Nenhum recurso tenant-owned referencia Organization como owner.
- Nenhum User possui tenant fixo.
- O binding 1:1 é garantido no banco, não apenas em código.
- Tenant permanece livre de billing e de conceitos de produtos consumidores.

## Agent Guidance

Nunca renomeie `organizationId` para `tenantId`, copie um no outro ou elimine o binding para “simplificar”. Ao criar recurso de domínio reutilizável, determine se é global, user-owned ou tenant-owned; no último caso, referencie Tenant.

## Validation

- Schema/migration contém IDs separados, FK de binding e UNIQUE em `organizationId` e `tenantId`.
- Testes provam múltiplas memberships por usuário e resolução 1:1.
- Testes negam Organization inexistente, binding ausente/duplicado e membership inválida.
- Guard estrutural sinaliza `organizationId` em models tenant-owned fora do binding/auth.

## References

- `boxyhq-saas-starter-kit/prisma/schema.prisma` como contraponto Team=tenant.
- `deesse-saas-template-multi-tenant/docs/guides/better-auth/org.md` como documentação do plugin, não implementação.
- `ARCHITECTURE_MATRIX.md`, seção D.

