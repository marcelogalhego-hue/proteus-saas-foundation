# ADR-008 — Agent-Native Governance

Status: ACCEPTED  
Date: 2026-09-04

## Context

Agentes produzem mudanças rapidamente e podem violar invariantes sem sinais óbvios. Documentação isolada envelhece; enforcement sem explicação também é contornado. Proteus precisa ser legível por humanos e seguro para Codex, Claude Code e outros agentes.

## Decision

O primeiro scaffold terá:

- `AGENTS.md` raiz curto, com princípios, mapa de arquitetura, roteamento para ADRs, boundaries, definition of done e comandos permitidos/proibidos;
- instruções scoped em `packages/database`, `packages/auth`, `packages/tenancy` e `packages/access`;
- `docs/adr` como registro normativo e documentação de arquitetura separada para mapas/fluxos;
- regras de migrations, segurança, package boundaries e testes obrigatórios;
- CI gates que materializam invariantes críticas.

`CLAUDE.md`, quando necessário, será uma ponte mínima que aponta para `AGENTS.md` e instruções scoped, nunca uma segunda cópia normativa.

Cada regra de alto risco buscará quatro camadas: regra escrita + type/system boundary + teste + CI gate. Instruções explicam o porquê, indicam o caminho canônico e distinguem operações proibidas de escape hatches autorizadas.

Definition of done mínimo: format/lint/typecheck/build; testes unit/integration relevantes; testes negativos de tenant/access; migrations verificadas; documentação/ADR atualizada quando contrato mudar; nenhuma dependência externa obrigatória introduzida; working tree revisada sem mudanças acidentais.

## Rationale

Deesse demonstra instruções hierárquicas e razões; Trigger.dev converte invariantes em guards; OpenMeter separa orientação geral de skills procedurais e trata código/testes como comportamento; Open SaaS verifica artefatos derivados.

## Alternatives Considered

- Apenas README/AGENTS raiz: contexto insuficiente nos boundaries de risco.
- CLAUDE.md completo duplicado: inevitável drift.
- Instrução sem enforcement: útil, porém insuficiente contra erro silencioso.
- Auditoria obrigatória por agente/SaaS: contraria provider independence; poderá ser opcional.

## Consequences

### Positive

- Agentes recebem contexto localizado e verificável.
- Regras críticas falham no CI em vez de depender da revisão humana.
- ADRs permanecem fonte normativa única.

### Negative / Trade-offs

- Instruções e guards precisam de manutenção contínua.
- Gates aumentam tempo de CI e podem exigir atualização coordenada quando a arquitetura muda.

## Invariants

- ADR aceito prevalece sobre exemplos, README e comentários antigos.
- CLAUDE.md não duplica conteúdo normativo.
- Instrução não concede autorização para ação destrutiva ou fora do escopo.
- Guard crítico não pode ser silently skipped por falta de infraestrutura.
- Mudança de boundary/invariante atualiza documentação, teste e gate no mesmo change set.
- Nenhuma instrução depende obrigatoriamente de rede ou SaaS externo para ser compreendida.

## Agent Guidance

Leia o AGENTS aplicável e os ADRs citados antes de editar. Não contorne failing guard; explique a incompatibilidade e proponha alteração de ADR quando a decisão realmente mudou. Não execute migration destrutiva, install, push ou segredo externo sem autorização. Trate código/teste como evidência do comportamento atual e ADR como norma pretendida.

## Validation

- CI valida package graph, imports, migrations, schema tenant-aware e suites obrigatórias.
- Job agregador falha se um gate requerido foi omitido ou skipped indevidamente.
- Teste/lint verifica links para ADRs e ausência de duplicação normativa em CLAUDE.md.
- Revisão periódica de drift entre ADRs, código, testes e instructions; automação por agente é opcional e read-only.
- Branch protection exige o conjunto de gates definido no architecture document.

## References

- `deesse-saas-template-multi-tenant/AGENTS.md` e `packages/{api,database}/AGENTS.md`.
- `trigger-dev/AGENTS.md`, `CLAUDE.md` e scoped instructions.
- `openmeter/AGENTS.md` e `.agents/skills`.
- `open-saas/template/app/AGENTS.md`.
- `ARCHITECTURE_MATRIX.md`, seções O e P.

