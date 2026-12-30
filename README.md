# Catraca — Do Brief ao Produto em Modo Agente

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construído do zero em modo agente com **SDD (Spec-Driven Development)**, **Harness Engineering**, **wave paralela integrada por Pull Requests** e **avaliação independente por subagentes de contexto vazio**.

---

## Como rodar

### Pré-requisitos
- **Linux ou macOS** (no Windows, usar WSL)
- **Docker** (Docker Engine / Docker Compose; também compatível automaticamente com Apple Container CLI no macOS)
- **Git**
- **Node.js LTS** (v20+ / v22 LTS)

### Comandos do Harness (a partir da raiz do repositório)

| Ação | Comando | O que faz |
| :--- | :--- | :--- |
| **Subir tudo (clone limpo)** | `./scripts/up.sh` | Constrói e sobe PostgreSQL 17 + aplicação, aplica migrações SQL, carrega a seed idempotente (2 organizadores + 1 participante) no modo gateway simulado (sem nenhuma chave real) e aguarda `GET /health` responder `200`. |
| **Derrubar tudo** | `./scripts/down.sh` | Para e remove todos os containers, volumes temporários e redes do projeto. Após executar, nenhuma porta do produto responde e nenhum container do projeto continua rodando. |
| **Rodar gates e testes** | `./scripts/gates.sh` | Instala dependências se necessário (`npm ci`), executa `typecheck`, `lint`, `build` (backend + frontend) e toda a suíte automatizada Vitest contra PostgreSQL real (incluindo regras R01–R13, API de Parceiros, concorrência R07 e corrida R08×R11), limpando o banco efêmero de teste ao final. |

> Também disponíveis via npm: `npm run up`, `npm run down`, `npm run gates`.

---

## Endereços

| Variável | Endereço | Descrição |
| :--- | :--- | :--- |
| **`$WEB`** | `http://localhost:3000` | Interface web (Vitrine, Cadastro/Login, Meus Ingressos, Área do Organizador e Gestão do Evento) |
| **`$API`** | `http://localhost:3000` | API HTTP e API de Parceiros (`/api/partner/events`, `/api/partner/events/{eventId}/purchases`, `/api/partner/tickets/{ticketId}`) |

---

## Credenciais

As contas abaixo são criadas automaticamente e de forma idempotente pela seed na subida (`./scripts/up.sh`):

| Papel | E-mail / Cabeçalho | Senha / Valor |
| :--- | :--- | :--- |
| **Organizador A** | `organizador.a@catraca.local` | `CatracaOrgA!2026` |
| **Organizador B** | `organizador.b@catraca.local` | `CatracaOrgB!2026` |
| **Participante (seed)** | `participante@catraca.local` | `CatracaPart!2026` |
| **Chave de Parceiro (`$KEY`)** | Cabeçalho `X-Api-Key` | `catraca-partner-key-dev-2026` |

### Cartões do Gateway Simulado (modo padrão)
Todo cartão deve possuir exatamente **16 dígitos** (ex.: `4000000000000001`):
- Final `0001`: **aprovado** em 2–5 segundos
- Final `0002`: **recusado** em 2–5 segundos
- Final `0003`: **aprovado** em 30–40 segundos
- Final `0004`: **recusado** em 30–40 segundos
- Qualquer outro final (16 dígitos): **recusado** em 2–5 segundos

---

## Mapa dos Artefatos

### Documentação Base e Harness
- **Porta de entrada dos agentes:** [`AGENTS.md`](./AGENTS.md) (com [`CLAUDE.md`](./CLAUDE.md) apontando para `AGENTS.md`)
- **PRD completo (features, `Provides`/`Consumes`, grafo, waves, critérios cross-feature, R01–R13 e fora de escopo):** [`docs/PRD.md`](./docs/PRD.md)
- **Estado do projeto:** [`docs/state.json`](./docs/state.json)
- **Scripts de harness:** [`scripts/up.sh`](./scripts/up.sh), [`scripts/down.sh`](./scripts/down.sh), [`scripts/gates.sh`](./scripts/gates.sh)

### Features (`spec.md`, `plan.md`, `contract.md` e relatórios imutáveis)

| ID | Wave | Feature | Spec / Plano / Contrato | Relatório de Avaliação (mais recente) | Pull Request |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **F01** | 1 | Identidade, Sessões, Seed & Guardas de Acesso | [`docs/features/F01-auth-access/`](./docs/features/F01-auth-access/) | [`eval-001.md`](./docs/features/F01-auth-access/reports/eval-001.md) | [PR #2](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/2) |
| **F02** | 2 | Gestão de Eventos & Vitrine Pública | [`docs/features/F02-events-catalog/`](./docs/features/F02-events-catalog/) | [`eval-001.md`](./docs/features/F02-events-catalog/reports/eval-001.md) | [PR #3](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/3) |
| **F03** | 3 | Motor de Compras, Concorrência R07, Gateway & Meus Ingressos | [`docs/features/F03-ticketing-gateway/`](./docs/features/F03-ticketing-gateway/) | [`eval-001.md`](./docs/features/F03-ticketing-gateway/reports/eval-001.md) | [PR #4](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/4) |
| **F04** | **4 (Paralela)** | API de Parceiros (Contrato Fixo) | [`docs/features/F04-partner-api/`](./docs/features/F04-partner-api/) | [`eval-001.md`](./docs/features/F04-partner-api/reports/eval-001.md) | [PR #5](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/5) |
| **F05** | **4 (Paralela)** | Check-in (R10) & Painel do Evento (R12) | [`docs/features/F05-checkin-dashboard/`](./docs/features/F05-checkin-dashboard/) | [`eval-001.md`](./docs/features/F05-checkin-dashboard/reports/eval-001.md) | [PR #6](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/6) |
| **F06** | **4 (Paralela)** | Cancelamento Irreversível & Estorno/Cancelamento (R11) | [`docs/features/F06-event-cancellation/`](./docs/features/F06-event-cancellation/) | [`eval-001.md`](./docs/features/F06-event-cancellation/reports/eval-001.md) | [PR #7](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/7) |

### PRs da Wave Paralela (Wave 4)
As features **`F04`**, **`F05`** e **`F06`** foram implementadas e avaliadas simultaneamente em 3 `git worktree`s e branches separadas (`feat/f04-partner-api`, `feat/f05-checkin-dashboard`, `feat/f06-event-cancellation`), com resolução de conflitos de merge em `server/src/app.ts`, `web/src/api/client.ts` e `web/src/pages/OrganizerEventManagePage.tsx`, e integradas à `main` pelos PRs abaixo (o primeiro commit de cada PR é anterior ao último commit dos outros dois):
- **F04 (`partner-api`):** https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/5
- **F05 (`checkin-dashboard`):** https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/6
- **F06 (`event-cancellation`):** https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/7

*(Infraestrutura/Wave 0: [PR #1](https://github.com/wilsantosdev/mba-ia-desafio-catraca/pull/1).)*

---

## Decisões

### 1. Stack e por quê
- **Node.js 22 LTS + TypeScript + Fastify** no backend (`server/`) servindo a API e os arquivos estáticos do frontend **React 19 + Vite** (`web/`) na **mesma origem (`http://localhost:3000`)**.
  - Origem única elimina fricção de CORS/cookies `HttpOnly`, simplifica o ambiente (`$WEB` e `$API` em `http://localhost:3000`) e garante fallback SPA para acesso direto à URL de gestão `/organizer/events/:id` (R04/R13).
  - Roda 100% em containers no `./scripts/up.sh` e usa apenas Node.js LTS + Docker + Git na máquina do avaliador.
- **PostgreSQL 17 (`postgres:17`) via `pg`** com migrações SQL versionadas (`server/src/db/migrations/`) e seed idempotente (`server/src/db/seed.ts`) executadas automaticamente na subida.
- **Scripts dual-runtime (`scripts/_container.sh`):** utilizam `docker compose` / `docker` quando o Docker daemon está ativo e fazem fallback automático para Apple Container CLI no macOS.

### 2. Como R07 foi garantida sob concorrência
- Toda compra — seja pela Vitrine (`web`) ou pela API de Parceiros (`partner`) — passa pelo mesmo serviço transacional `purchaseTicket()` (`server/src/modules/tickets/service.ts`).
- Dentro de uma transação PostgreSQL, a primeira operação é um **lock pessimista de linha no evento**:
  ```sql
  SELECT id, capacity, price_cents, status FROM events WHERE id = $1 FOR UPDATE
  ```
- Sob esse lock exclusivo (que serializa apenas compras simultâneas para o **mesmo** evento), o serviço verifica `status = 'published'`, conta `COUNT(*) FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`, rejeita com `409 sold_out` se `occupied >= capacity`, ou insere o ingresso (`status = 'pending'`, gravando o snapshot de `price_cents` vigente — R03/R12) e agenda o job do gateway, fazendo `COMMIT` em poucos milissegundos.
- O pool `pg` usa `max: 50` conexões para absorver rajadas de 30+ requisições simultâneas sem timeouts, e a edição de lotação (R03) e o cancelamento (R11) também adquirem `SELECT ... FOR UPDATE` na mesma linha do evento.
- Validado repetidamente nos testes automatizados (`f03-ticketing.test.ts` e `f04-partner-api.test.ts`) e contra o ambiente containerizado real com rajadas paralelas (`seq 30 | xargs -P 30 curl ...`) em eventos novos de lotação 5 (exatamente `5×202` e `25×409`).

### 3. Como a resposta assíncrona do gateway foi implementada
- Ao criar a compra, `purchaseTicket()` insere um registro na tabela `payment_jobs` com o resultado simulado (`confirmed` ou `declined`) e o instante `execute_at` conforme os últimos 4 dígitos do cartão (`0001`–`0004` e padrão) e responde imediatamente HTTP `202` com `status: "pending"` sem bloquear a requisição (R06).
- Um worker assíncrono (`server/src/modules/tickets/gateway-worker.ts`) varre `payment_jobs WHERE processed_at IS NULL AND execute_at <= NOW()` periodicamente (`FOR UPDATE SKIP LOCKED`) e atualiza o ingresso com uma **guarda condicional atômica**:
  ```sql
  UPDATE tickets t
  SET status = $2, updated_at = NOW()
  FROM events e
  WHERE t.id = $1
    AND t.event_id = e.id
    AND t.status = 'pending'
    AND e.status = 'published'
  ```
- Quando o evento é cancelado (`server/src/modules/cancellation/service.ts`), a transação sob `FOR UPDATE` marca `events.status = 'cancelled'`, converte atomicamente `confirmed → refunded` e `pending → cancelled` em milissegundos (<10s) e fecha os `payment_jobs` pendentes. Mesmo se um callback do gateway já estivesse em voo, o `UPDATE` condicional garante que **nenhum ingresso cancelado ou estornado jamais tenha o status alterado** (R11).

### 4. Como a avaliação foi isolada do implementador
- Foram definidos dois papéis estritamente separados de subagentes:
  - **`feature-implementer`:** implementa a feature na branch/worktree, escreve testes e executa `./scripts/gates.sh`, mas **nunca** escreve relatórios em `reports/` nem avalia o próprio trabalho.
  - **`feature-evaluator`:** instanciado sempre como um **subagente novo de contexto completamente vazio** após o commit do implementador. Recebe apenas o caminho do repositório/worktree, o commit SHA a avaliar, `AGENTS.md` e o `contract.md` da feature; sobe a aplicação real containerizada em uma instância dedicada, exercita cada item do contrato com evidências brutas (comandos, respostas HTTP, rajadas concorrentes, espera real dos cartões lentos e execução de `./scripts/gates.sh`) e commita exclusivamente o novo relatório imutável `docs/features/<ID>-<slug>/reports/eval-NNN.md`.
- Nenhum relatório de avaliação foi alterado após o commit que o criou (`git log --format="%h %ad" --date=iso -- <relatorio>` retorna exatamente 1 commit para cada relatório).
