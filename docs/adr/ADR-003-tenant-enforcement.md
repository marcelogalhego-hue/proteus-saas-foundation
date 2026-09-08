# ADR-003 — Tenant Enforcement

Status: ACCEPTED  
Date: 2026-09-04

## Context

O maior risco multi-tenant é uma query válida que esquece o scope. Guards de rota como os do BoxyHQ ajudam, mas funções que aceitam apenas ID/slug continuam acessíveis e dependem de memória humana ou do agente.

## Decision

Tenant enforcement será server-only e fail-closed. `TenantContext` será um tipo opaco/nominal que somente o resolver autorizado pode construir após validar sessão, Organization ativa/candidata, Membership vigente, binding e estado do Tenant.

Operações tenant-owned serão expostas por repositories/factories criados com `TenantContext`. O repository retém o `tenantId` validado e suas operações não aceitam substituição desse scope pelo caller. IDs recebidos do cliente nunca formam contexto por si só.

Fail-closed significa:

1. sem sessão autenticada: negar;
2. sem organization candidata: negar ou exigir seleção explícita, sem fallback arbitrário;
3. sem membership válida: negar;
4. sem binding ou Tenant ativo: negar;
5. em qualquer inconsistência/erro de resolução: negar e registrar evento seguro;
6. somente após essas etapas emitir `TenantContext` imutável para a request/operação.

Constraints compostas tenant-inclusive serão usadas quando relacionamentos ou unicidade forem tenant-scoped. RLS ficará preparado, mas desativado até existir ADR de connection/transaction context seguro.

Operações cross-tenant usarão uma API separada, inequivocamente nomeada `SystemDataAccess`, indisponível para feature packages comuns. Seu uso exige actor/reason/correlation context, autorização de system operation e audit.

## Rationale

O tipo e a API transformam tenant scope em pré-condição, enquanto constraints e testes oferecem defesa adicional. Isso reduz o espaço para erro sem criar repository genérico para toda tabela.

## Alternatives Considered

- Middleware apenas: não protege chamadas internas ou queries novas.
- `where: { tenantId }` manual: correto quando lembrado, inseguro como sistema.
- Prisma extension global automática: útil como reforço, mas pode falhar em relações, raw queries e operações administrativas; não será a única defesa.
- RLS imediato: adiado por riscos de pooling/context leakage.

## Consequences

### Positive

- Operação sem contexto válido falha antes da query.
- Escape administrativo fica visível e auditável.
- Testes podem provar isolamento em cada boundary.

### Negative / Trade-offs

- Mais tipos/factories e passagem explícita de contexto.
- System jobs exigem fluxo próprio.
- Nem toda integridade tenant-cross-table pode ser expressa por FK simples sem chaves compostas adicionais.

## Invariants

- Client/browser nunca cria `TenantContext`.
- Repository tenant-owned não aceita `tenantId` arbitrário por método.
- Prisma cru e raw SQL não chegam a feature/app code.
- Ausência, ambiguidade ou erro sempre resulta em deny.
- `SystemDataAccess` nunca é fallback para contornar typing.
- Todo novo repository tenant-owned possui teste cross-tenant negativo.

## Agent Guidance

Não corrija erro de tipo expondo Prisma ou adicionando parâmetro opcional de tenant. Não use `SystemDataAccess` para acelerar feature comum. Ao adicionar raw SQL, isole-o no database package, documente scope e crie teste de vazamento.

## Validation

- Boundary lint impede imports do client cru fora das allowlists.
- Type tests provam que operações tenant-owned não compilam sem `TenantContext`.
- Integration tests criam dois tenants e tentam read/update/delete cruzados.
- CI exige testes de membership revogada e troca de tenant.
- Uso de `SystemDataAccess` é pesquisável, allowlisted e coberto por audit test.

## References

- `boxyhq-saas-starter-kit/models/team.ts` e seus limites disciplinares.
- `openstarterkit/prisma/schema.prisma` como exemplo sem tenant enforcement.
- `ARCHITECTURE_MATRIX.md`, seções B e D.

