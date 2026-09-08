# ADR-007 — Migration and ID Strategy

Status: ACCEPTED  
Date: 2026-09-04

## Context

Proteus poderá ser instalado e atualizado por terceiros. IDs e migrations passam a ser contratos distribuídos; reescrever histórico aplicado quebra consumidores e IDs sequenciais expostos facilitam enumeração.

## Decision

Entidades de domínio próprias do Proteus usarão UUIDv7, gerado na aplicação, armazenado em coluna PostgreSQL nativa `uuid` e representado como string nos contratos TypeScript. UUIDv7 oferece opacidade, estabilidade e melhor localidade temporal de índice que UUIDv4. A implementação usará uma biblioteca pequena, standards-compliant e centralizada no database/config boundary; não haverá geradores locais divergentes.

Tabelas controladas pelo Better Auth manterão o formato de ID oficialmente suportado pelo adapter. Referências a esses IDs serão explicitamente tipadas e armazenadas no tipo compatível; não serão convertidas em Tenant IDs. Todos os IDs públicos serão tratados como não autorizadores: conhecer um ID nunca concede acesso.

Entidades tenant-owned terão `tenantId` FK real. Unicidades de negócio por tenant serão `UNIQUE(tenantId, ...)`; relações entre recursos tenant-owned usarão constraints capazes de impedir associação cross-tenant quando aplicável, inclusive chaves/uniques compostas auxiliares.

Migrations Prisma serão versionadas no repositório. Após merge/publicação, são append-only: correções vêm em nova migration. Mudanças de produção seguem expand → migrate/backfill → contract; deploys não dependem de edição retroativa. Índices refletem queries reais; operações potencialmente bloqueantes terão plano deploy-safe antes de releases consumíveis.

## Rationale

UUIDv7 equilibra identificador opaco distribuível e comportamento de índice. Separar IDs auth-owned evita depender de comportamento não garantido do Better Auth. Histórico append-only é obrigatório para upgrades confiáveis.

## Alternatives Considered

- Inteiro autoincremental: eficiente, mas enumerável e inadequado como ID público distribuído.
- UUIDv4: seguro/opaco, porém pior localidade; aceitável tecnicamente, não escolhido.
- CUID2/ULID em `text`: portáveis, mas perdem o tipo `uuid` nativo; ULID expõe timestamp e ordenação.
- UUID gerado apenas pelo banco: consistente, mas dificulta criar identidade antes da persistência/outbox; UUIDv7 será app-generated.
- Editar migrations antigas: rejeitado após qualquer compartilhamento.

## Consequences

### Positive

- IDs opacos, geráveis antes da transação e amigáveis a índices.
- Migrations atualizáveis por consumidores com histórico confiável.
- Constraints reforçam isolamento além do código.

### Negative / Trade-offs

- Better Auth e domínio podem usar representações de ID diferentes.
- UUIDv7 exige biblioteca/runtime compatível e validação central.
- Expand/contract torna algumas mudanças mais lentas e exige releases intermediárias.

## Invariants

- Um único gerador UUIDv7 para entidades Proteus-owned.
- Nenhum ID sequencial interno é exposto como identificador público.
- Toda entidade tenant-owned possui FK Tenant.
- Unicidade tenant-local inclui `tenantId`.
- Migration compartilhada/mergeada nunca é reescrita ou removida silenciosamente.
- FK/index só é omitido com decisão documentada.

## Agent Guidance

Não use `autoincrement()` em IDs públicos, `cuid()` ad hoc ou `uuid()` v4 em novos models Proteus-owned. Não altere migration histórica para fazer teste passar; crie migration corretiva. Antes de mudança destrutiva, proponha expand/contract e backfill verificável.

## Validation

- Schema lint testa tipos de ID, FKs e tenant-inclusive uniques.
- Testes validam versão/formato UUIDv7 e geração concorrente.
- CI calcula/checka integridade de migrations publicadas e proíbe modificação retroativa.
- Migration tests partem de release anterior e chegam ao HEAD com dados de amostra.
- Review gate exige plano para drop/rename/not-null/backfill/index bloqueante.

## References

- `openstarterkit/prisma/schema.prisma` e migrations versionadas.
- `boxyhq-saas-starter-kit/prisma/schema.prisma` para compound uniques/FKs.
- `trigger-dev/internal-packages/database/CLAUDE.md` para migrations deploy-safe.
- `openmeter/.github/workflows/pr-checks.yaml` para checksum append-only.

