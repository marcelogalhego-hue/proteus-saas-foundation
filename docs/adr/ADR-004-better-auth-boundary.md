# ADR-004 — Better Auth Boundary

Status: ACCEPTED  
Date: 2026-09-04

## Context

Better Auth foi escolhido para identity/authentication e possui recursos de Organizations. Espalhar seus tipos e APIs tornaria sessions, tenancy e autorização dependentes de detalhes do provider.

## Decision

`packages/auth` será proprietário da configuração, adapter Prisma, handlers e chamadas server/client do Better Auth. Ele exporá contratos neutros do Proteus sempre que o caller não precisar de um conceito específico do provider: `AuthenticatedActor`, `AuthSession`, `OrganizationIdentity`, `MembershipIdentity` e operações de login/logout/session/org/membership/invitation.

Better Auth será responsável por identity, authentication, sessions, OAuth, organization lifecycle, memberships, invitations e, futuramente, 2FA/passkeys. Não será responsável por Tenant, permissions, policies ou entitlements.

Somente `packages/auth` e a integração autorizada em `packages/database` podem importar Better Auth diretamente. Route handlers adaptam requests ao facade; apps não consultam tabelas de auth para decidir autorização. A troca futura de provider não precisa ser plug-and-play, mas deve ficar concentrada no boundary.

## Rationale

Deesse e OpenStarterKit confirmam que uma facade pequena evita reconsultas e vazamento de detalhes. A separação preserva a regra “Better Auth authenticates; Proteus authorizes”.

## Alternatives Considered

- Uso direto em toda aplicação: menos código inicial, alto acoplamento.
- Interface universal para trocar auth sem esforço: abstração prematura e incapaz de esconder recursos específicos.
- Usar RBAC do Organization plugin como autorização completa: mistura auth e domínio.

## Consequences

### Positive

- Evolução/configuração do Better Auth fica localizada.
- Access recebe identidade neutra e testável.
- Organizations não se confundem com Tenant.

### Negative / Trade-offs

- Nem toda API avançada caberá em contratos genéricos; adapters específicos podem ser necessários dentro do package.
- Tipos serão mapeados entre provider e Proteus.

## Invariants

- Better Auth autentica; Proteus Access autoriza.
- Session/cookie nunca carrega autoridade definitiva de permissions/entitlements.
- Tipos Better Auth não atravessam livremente packages.
- Membership é revalidada ao resolver TenantContext.
- Eventos de auth que exigem durabilidade não dependem apenas de fire-and-forget.

## Agent Guidance

Não importe `better-auth` fora das allowlists. Não use `session.user.role` para autorizar recurso tenant-owned. Não adicione campos comerciais a User/Organization apenas porque o plugin permite metadata.

## Validation

- Dependency rule permite imports Better Auth apenas no boundary.
- Contract tests cobrem facade e adapter Prisma.
- Tests cobrem revogação, session ausente, membership revogada e Organization ativa inválida.
- CI procura imports proibidos e decisões de autorização baseadas diretamente na session.

## References

- `deesse-saas-template-multi-tenant/packages/auth/src/auth.ts`.
- `deesse-saas-template-multi-tenant/packages/api/src/index.ts`.
- `openstarterkit/src/auth.ts` e `src/lib/auth/index.ts`.
- `ARCHITECTURE_MATRIX.md`, seção C.

