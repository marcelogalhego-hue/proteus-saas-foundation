# ADR-006 — Prisma Data-Access Strategy

Status: ACCEPTED  
Date: 2026-09-04

## Context

Prisma será o ORM, mas um client cru disponível em apps/features torna possível esquecer tenant scope. Uma camada repository universal também esconderia Prisma sem representar invariantes reais.

## Decision

`packages/database` será proprietário exclusivo do Prisma schema, generated client, conexão, migrations e transaction primitives. O client cru não será exportado pelo public entrypoint comum.

Auth adapter/migrations e infraestrutura autorizada terão entrypoints internos explícitos. Domínios tenant-owned usarão repositories pequenos por aggregate/boundary. Uma factory recebe `TenantContext` e retorna operações já vinculadas ao tenant; métodos recebem IDs/dados da operação, não um `tenantId` substituível.

Transações tenant-owned serão abertas pelo database package e entregarão ao callback repositories scoped ao mesmo tenant e transaction client. Raw queries ficam em módulos internos nomeados, parametrizados e testados.

Cross-tenant/system access será exposto somente por `SystemDataAccess`, em entrypoint separado, com `SystemOperationContext` contendo actor/service identity, reason e correlation ID. Importadores serão allowlisted; toda mutação deverá emitir audit.

Não haverá `GenericRepository<T>` ou repository por tabela. Repositories existem onde encapsulam ownership, constraints, transação ou policy de acesso.

## Rationale

Isso torna scope parte da construção da API sem perder as vantagens do Prisma. O escape hatch visível evita que admin jobs contaminem o caminho comum.

## Alternatives Considered

- Exportar Prisma e exigir `where tenantId`: rejeitado por depender de disciplina.
- Prisma Client extension como única proteção: insuficiente para raw SQL, relações e system paths; pode ser usada como defesa adicional.
- Repository genérico completo: abstração custosa e pouco expressiva.
- RLS imediato: adiado conforme ADR-003.

## Consequences

### Positive

- Tenant scope é estrutural nas APIs comuns.
- System access é pesquisável e auditável.
- Prisma permanece disponível onde agrega valor.

### Negative / Trade-offs

- Exige entrypoints internos, factories e alguma duplicação intencional.
- Queries ad hoc precisam ser promovidas a operações nomeadas.

## Invariants

- Apps e feature packages não importam `PrismaClient` nem generated client.
- Repository scoped não aceita override de tenant.
- Toda entidade tenant-owned possui ownership explícito.
- `SystemDataAccess` não é importável pelo entrypoint padrão.
- Raw SQL não interpola input e possui teste de tenant scope.

## Agent Guidance

Não “simplifique” exportando `prisma`. Não crie repository genérico. Se uma operação não cabe no boundary, crie uma operação nomeada com invariantes explícitas. O escape hatch exige justificativa; erros de typing não são justificativa.

## Validation

- ESLint/dependency-cruiser equivalente bloqueia imports proibidos.
- Type tests verificam que factory exige TenantContext.
- Integration tests com dois tenants cobrem CRUD e relações.
- CI lista/allowlista usos de `SystemDataAccess` e raw SQL.
- Audit test comprova mutações administrativas.

## References

- `boxyhq-saas-starter-kit/models/team.ts` como exemplo dos riscos de métodos não scoped.
- `openstarterkit/prisma/schema.prisma` como referência Prisma/constraints.
- `deesse-saas-template-multi-tenant/packages/database/src/client.ts` e `test-utils.ts` para lifecycle/testes, adaptados a Prisma.
- `ARCHITECTURE_MATRIX.md`, seção B.

