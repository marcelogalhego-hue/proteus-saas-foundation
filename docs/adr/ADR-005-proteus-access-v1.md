# ADR-005 — Proteus Access V1

Status: ACCEPTED  
Date: 2026-09-04

## Context

Proteus precisa de autorização reutilizável sem prender o core ao RBAC do auth provider ou antecipar um policy engine complexo. Permission, policy e entitlement respondem perguntas diferentes.

## Decision

`packages/access` será um boundary próprio. Sua operação conceitual recebe `actor`, `tenant`, `action`, `resource` e `context`, retornando uma decisão explícita `{ allowed, reasonCode }`. Deny é o default; ausência de informação nunca produz allow.

Pipeline V1:

1. actor autenticado;
2. TenantContext válido;
3. membership válida;
4. system/organization role aplicável;
5. permission para action/resource;
6. policy de instância/contexto;
7. entitlement, somente quando a capability comercial existir;
8. allow/deny com reason code estável.

Permission descreve capacidade concedida por role. Policy avalia condições/relacionamentos da instância. Entitlement descreve disponibilidade/limite comercial. Os três não serão armazenados ou avaliados como um conceito único.

No v0.0.1 serão implementados contratos, reason codes mínimos e ao menos uma decisão server-side real para dashboard/recurso tenant-owned. Não haverá DSL, custom-role builder ou motor genérico de ABAC.

## Rationale

A matriz simples do BoxyHQ é compreensível, enquanto a avaliação explainable do Unkey demonstra o valor de reason codes. Separar os conceitos evita que billing ou Better Auth se tornem o autorizador.

## Alternatives Considered

- Role check direto nos handlers: espalha enforcement e não cobre resource policy.
- RBAC do Better Auth: acoplado ao provider e insuficiente para entitlements.
- Policy engine/DSL desde o início: custo e risco sem requisitos reais.

## Consequences

### Positive

- Contrato uniforme, testável e explainable.
- Evolução futura para policies/entitlements sem reescrever handlers.
- Default deny reduz permissões acidentais.

### Negative / Trade-offs

- Pipeline adiciona tipos e decisões explícitas.
- Reason codes viram contrato que precisa de governança.

## Invariants

- Toda decisão tenant-owned recebe TenantContext válido.
- UI hiding não substitui enforcement server-side.
- Nenhuma role concede acesso implicitamente fora da matriz/policy.
- Entitlement nunca concede permission ausente.
- Falha de avaliação resulta em deny.
- Reason code não expõe informação sensível ao cliente; detalhe completo fica em log/audit seguro.

## Agent Guidance

Não adicione `if (role === ...)` em route/action para contornar Access. Não misture plan/credit em Permission. Ao criar action/resource/reason code, atualize tipos, matriz, testes positivos e negativos.

## Validation

- Unit tests cobrem cada linha da permission matrix e default deny.
- Integration tests cobrem actor não autenticado, membership inválida e resource de outro tenant.
- Boundary lint proíbe feature code de importar internals de role/membership.
- CI exige ao menos um teste de enforcement por nova action protegida.

## References

- `boxyhq-saas-starter-kit/lib/permissions.ts`, `models/user.ts` e `lib/rbac.ts`.
- `unkey/web/internal/rbac/src/permissions.ts` e `rbac.ts` (package MIT; influência conceitual).
- `ARCHITECTURE_MATRIX.md`, seção E.

