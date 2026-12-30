# AGENTS.md — Catraca

Este arquivo é a porta de entrada única para qualquer agente (implementador ou avaliador) que trabalhe no repositório **Catraca**.

## 1. Comandos do Harness

Execute sempre a partir da raiz do repositório:

| Ação | Comando | Descrição |
| :--- | :--- | :--- |
| **Subir ambiente completo** | `./scripts/up.sh` | Sobe PostgreSQL + aplicação (`$WEB` e `$API` em `http://localhost:3000`), aplica migrações, carrega seed idempotente e aguarda `/health` responder `200`. Funciona a partir de um clone limpo sem passos extras. |
| **Derrubar ambiente** | `./scripts/down.sh` | Para e remove todos os containers e redes do projeto. Após rodar, nenhuma porta do produto responde e nenhum container do projeto continua rodando. |
| **Rodar gates e testes** | `./scripts/gates.sh` | Executa typecheck (`tsc --noEmit`), lint, build (backend + frontend) e suíte automatizada de testes (unitários, integração, concorrência R07 e corrida R08×R11) contra PostgreSQL real. |

> **Modo padrão:** Gateway de pagamento **simulado** (sem nenhuma chave externa). Cartões de 16 dígitos: finais `0001` (aprovado, 2–5s), `0002` (recusado, 2–5s), `0003` (aprovado, 30–40s), `0004` (recusado, 30–40s), outros (recusado, 2–5s).

## 2. Regras do Projeto

1. **Zero commits diretos na `main`:** Todo trabalho acontece em branch dedicada (`chore/...`, `feat/f0X-...`, `docs/...`) e é integrado à `main` por Pull Request.
2. **Conventional Commits:** Usar prefixos padrão (`feat(f01): ...`, `fix(f03): ...`, `test(f04): ...`, `docs(eval): ...`, `chore(harness): ...`).
3. **Separação estrita entre Implementador e Avaliador:**
   - Quem implementou a feature **nunca** a avalia nem cria arquivos em `reports/`.
   - A avaliação é executada por um agente novo, em contexto vazio, contra o `contract.md` da feature.
4. **Imutabilidade de relatórios de avaliação:**
   - Cada avaliação gera um arquivo novo (`docs/features/<ID>-<slug>/reports/eval-001.md`, `eval-002.md`, ...).
   - Um relatório commitado **nunca** pode ser alterado depois (`git log -- <relatorio>` deve mostrar exatamente 1 commit).
   - Se houver item reprovado (`FAIL`), o implementador corrige em um novo commit e um novo avaliador gera um novo relatório (`eval-002.md`).
5. **Regras de negócio obrigatórias (R01–R13):**
   - Toda compra usa lock transacional `SELECT ... FOR UPDATE` na linha do evento (R07).
   - Preço pago é gravado em `tickets.price_cents` no momento da compra (R03/R12).
   - Cancelamento transita `confirmed → refunded` e `pending → cancelled` atomicamente, e callbacks tardios do gateway jamais sobrescrevem ingressos fora de `pending` ou de eventos não publicados (R11).
   - Check-in respeita estritamente a ordem de precedência e as mensagens exatas de R10.
   - Isolamento de organizador (R13): Organizador B, Participante e Visitante nunca recebem dados de eventos de outro organizador.
6. **Contrato fixo da API de Parceiros:**
   - Autenticação via `X-Api-Key` (`401 {"error":"unauthorized"}` nas 3 rotas).
   - Ordem de validação em `POST /api/partner/events/{eventId}/purchases`: `401` → `422 invalid_request` → `404 event_not_available` → `409 sold_out` → `202 pending`.

## 3. Credenciais da Seed & Variáveis

- `$WEB`: `http://localhost:3000`
- `$API`: `http://localhost:3000`
- `$KEY` (`X-Api-Key`): `catraca-partner-key-dev-2026`
- Organizador A: `organizador.a@catraca.local` / `CatracaOrgA!2026`
- Organizador B: `organizador.b@catraca.local` / `CatracaOrgB!2026`
- Participante (seed): `participante@catraca.local` / `CatracaPart!2026`

## 4. Mapa de Artefatos

- **PRD:** `docs/PRD.md`
- **Estado do projeto:** `docs/state.json`
- **Features (spec, plano, contrato e relatórios):**
  - `docs/features/F01-auth-access/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `docs/features/F02-events-catalog/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `docs/features/F03-ticketing-gateway/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `docs/features/F04-partner-api/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `docs/features/F05-checkin-dashboard/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
  - `docs/features/F06-event-cancellation/` (`spec.md`, `plan.md`, `contract.md`, `reports/`)
- **Scripts de harness:** `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`
- **Código-fonte:** `server/` (backend Fastify + PostgreSQL + testes Vitest) e `web/` (frontend React + Vite)
