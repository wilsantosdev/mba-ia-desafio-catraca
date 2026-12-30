# PRD — Catraca (MVP de Venda de Ingressos)

## 1. Visão Geral

A **Catraca** é uma plataforma de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). Este PRD decompõe o brief do produto (**R01–R13**, gateway simulado assíncrono e API de parceiros de contrato fixo) em **6 features conectadas**, organizadas em **4 waves** com dependências explícitas (`Provides` / `Consumes`) e critérios de aceite intra-feature e cross-feature.

---

## 2. Perfis e Vocabulário Canônico

- **Visitante:** sem login, visualiza a vitrine de eventos publicados e não cancelados.
- **Participante:** cria conta própria (nome, e-mail, senha), entra, sai, compra ingressos na vitrine e visualiza "Meus ingressos".
- **Organizador:** contas provisionadas exclusivamente pela seed (Organizador A e Organizador B). Cria, edita, publica, cancela, faz check-in e vê o painel apenas dos próprios eventos.
- **Parceiro:** sistema externo autenticado pelo cabeçalho `X-Api-Key`.

### Status de Ingresso
| UI (rótulo) | API (valor) | Significado |
| :--- | :--- | :--- |
| `pendente` | `pending` | Compra criada, aguardando resposta do gateway |
| `confirmado` | `confirmed` | Gateway aprovou |
| `recusado` | `declined` | Gateway recusou (vaga liberada) |
| `cancelado` | `cancelled` | Estava `pending` quando o evento foi cancelado |
| `estornado` | `refunded` | Estava `confirmed` quando o evento foi cancelado |

> `checkedIn` (`boolean`) é um atributo separado do status.

---

## 3. Catálogo de Features (`Provides` / `Consumes`)

### `F01` — Identidade, Sessões, Seed & Guardas de Acesso (`auth-access`)
- **Wave:** 1
- **Consumes:** Infraestrutura base do harness (PostgreSQL, migrações, Fastify, React shell).
- **Provides:**
  - Tabelas `users` e `sessions`.
  - Seed idempotente criando Organizador A, Organizador B e Participante padrão.
  - Endpoints e telas de cadastro de participante, login e logout com sessão via cookie `HttpOnly`.
  - Guardas reutilizáveis: `requireParticipant`, `requireOrganizer`, `requirePartnerApiKey` (`X-Api-Key` → `401 {"error":"unauthorized"}`).
  - Proteção da área `/organizer/*` contra visitantes e participantes (**R13**).
- **Critérios de Aceite da Feature:**
  - `F01-AC1`: Seed cria Organizador A, Organizador B e Participante e executa múltiplas vezes de forma idempotente sem erro.
  - `F01-AC2`: Participante consegue criar conta (nome, e-mail, senha), fazer login, consultar sessão atual e fazer logout; não existe cadastro de organizador pela interface.
  - `F01-AC3`: Visitante e Participante não acessam rotas `/api/organizer/*` nem páginas `/organizer/*` (**R13**).
  - `F01-AC4`: `requirePartnerApiKey` rejeita requisições sem `X-Api-Key` ou com chave inválida com `401 {"error":"unauthorized"}`.

---

### `F02` — Gestão de Eventos & Vitrine Pública (`events-catalog`)
- **Wave:** 2
- **Consumes:** `F01` (`requireOrganizer`, `users.id` como `organizer_id`, sessão autenticada).
- **Provides:**
  - Tabela `events` (`draft`, `published`, `cancelled`) com `name`, `starts_at`, `location`, `capacity`, `price_cents`, `organizer_id`.
  - CRUD e publicação de eventos na área de organizador com validação de data futura (**R01**), lotação inteira ≥ 1, preço > 0 e isolamento por `organizer_id` (**R13**).
  - Página de gestão individual `/organizer/events/:eventId` (**R04**).
  - Vitrine pública (`GET /api/events` e página `/`) exibindo apenas eventos `published` (**R02**), com `availableSeats` conforme **R05** (extensível pela tabela de ingressos).
  - Serviço `getEventAvailability` e validação de edição de lotação mínima (**R03**).
- **Critérios de Aceite da Feature:**
  - `F02-AC1`: Criação e edição de evento validam nome, local, lotação (inteiro ≥ 1), preço (> 0) e data de início estritamente no futuro (**R01**).
  - `F02-AC2`: Todo evento nasce como `draft`, permanece fora da vitrine até ser publicado e, após publicado, aparece na vitrine (**R02**).
  - `F02-AC3`: Cada evento possui URL própria de gestão `/organizer/events/:eventId` onde o organizador edita e publica o evento (**R04**).
  - `F02-AC4`: Organizador só lista, visualiza e opera os próprios eventos; Organizador B não vê dados de eventos de Organizador A nem pela URL direta (**R13**).
  - `F02-AC5`: Alteração de lotação e preço funciona em evento publicado ou rascunho respeitando **R01** e **R03** (hook de vagas ocupadas).

---

### `F03` — Motor de Compras, Concorrência (R07), Gateway Assíncrono & "Meus Ingressos" (`ticketing-gateway`)
- **Wave:** 3
- **Consumes:** `F01` (`requireParticipant`, `users`), `F02` (`events`, status `published`, `capacity`, `price_cents`, validação de edição de lotação).
- **Provides:**
  - Tabelas `tickets` (com snapshot `price_cents`, código único `code`, `status`, `checked_in`, `channel`) e `payment_jobs`.
  - Serviço transacional `purchaseTicket()` usando `SELECT ... FOR UPDATE` na linha do evento, garantindo **R05**, **R06** e **R07** sob compras simultâneas.
  - Worker assíncrono do gateway de pagamento simulado (`0001`–`0004` e demais finais de 16 dígitos) atualizando `pending → confirmed | declined` com proteção contra eventos cancelados (**R08**, **R11**).
  - Integração com `F02` para impedir redução de lotação abaixo de vagas ocupadas (**R03**) e refletir `availableSeats` real na vitrine (**R05**).
  - Compra na vitrine (exibindo `Ingressos esgotados` quando sem vaga — **R07**) e página "Meus ingressos" exibindo evento, status em português e código único (**R09**).
- **Critérios de Aceite da Feature:**
  - `F03-AC1`: Compra exige cartão com exatamente 16 dígitos, nasce `pending`, já ocupa vaga e responde imediatamente sem aguardar o gateway (**R05**, **R06**).
  - `F03-AC2`: Gateway simulado aprova final `0001` (2–5s) e `0003` (30–40s), e recusa `0002` (2–5s), `0004` (30–40s) e outros (2–5s), liberando a vaga na recusa (**R08**).
  - `F03-AC3`: Sem vaga disponível, vitrine exibe `Ingressos esgotados` e serviço rejeita compra; compras simultâneas jamais ultrapassam a lotação (**R07**).
  - `F03-AC4`: "Meus ingressos" lista os ingressos do participante com nome do evento, rótulo de status e código único (**R09**).
  - `F03-AC5`: Cada ingresso persiste o `price_cents` vigente no momento da compra; mudanças posteriores de preço não alteram ingressos já emitidos (**R03**).

---

### `F04` — API de Parceiros (`partner-api`)
- **Wave:** 4 *(Paralela com F05 e F06)*
- **Consumes:** `F01` (`requirePartnerApiKey`), `F02` (`events` publicados e `availableSeats`), `F03` (`purchaseTicket()`, consulta de ingressos de qualquer canal).
- **Provides:**
  - `GET /api/partner/events` — retorna array JSON com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` apenas de eventos publicados e não cancelados (**R02**, **R05**).
  - `POST /api/partner/events/:eventId/purchases` — ordem estrita `401 unauthorized` → `422 invalid_request` → `404 event_not_available` → `409 sold_out` → `202 { ticketId, code, status: "pending" }` (**R06**, **R07**, **R08**).
  - `GET /api/partner/tickets/:ticketId` — retorna `{ ticketId, code, eventId, status, checkedIn }` de qualquer canal (vitrine ou parceiro) ou `404 ticket_not_found`.
- **Critérios de Aceite da Feature:**
  - `F04-AC1`: As 3 rotas respondem exatamente conforme o contrato fixo (status HTTP, campos e códigos de erro) e retornam `401 {"error":"unauthorized"}` sem chave ou com chave inválida.
  - `F04-AC2`: `POST /api/partner/events/:eventId/purchases` valida erros na ordem exata (`422 invalid_request` → `404 event_not_available` → `409 sold_out`) e responde `202` com `pending`.
  - `F04-AC3`: Sob rajadas de 30 compras simultâneas em evento novo de lotação 5 (2+ rodadas), a API retorna exatamente `5` respostas `202` e `25` respostas `409`, confirmando 5 ingressos e `availableSeats: 0` (**R07**).
  - `F04-AC4`: `GET /api/partner/tickets/:ticketId` consulta ingressos comprados pela API e pela vitrine e retorna `404 {"error":"ticket_not_found"}` para IDs inexistentes.

---

### `F05` — Check-in & Painel do Evento (`checkin-dashboard`)
- **Wave:** 4 *(Paralela com F04 e F06)*
- **Consumes:** `F01` (`requireOrganizer`), `F02` (`events`, página `/organizer/events/:eventId`, ownership **R13**), `F03` (`tickets`, `code`, `status`, `price_cents`, `checked_in`).
- **Provides:**
  - Endpoint `POST /api/organizer/events/:eventId/check-in` e UI de check-in na página de gestão implementando a lista de precedência exata de **R10**.
  - Endpoint `GET /api/organizer/events/:eventId/dashboard` (e integração no detalhe do evento) + UI do painel na página de gestão exibindo os 6 indicadores de **R12**.
- **Critérios de Aceite da Feature:**
  - `F05-AC1`: Check-in segue estritamente a precedência e textos exatos de **R10**: `Ingresso inválido para este evento` → `Evento cancelado` → `Ingresso não confirmado` → `Ingresso já utilizado` → `Entrada liberada`.
  - `F05-AC2`: Painel exibe `Confirmados` (incluindo os com check-in), `Pendentes`, `Check-ins`, `Vagas disponíveis` (**R05**), `Receita` (preço vigente em cada compra confirmada — **R03**) e `Estornados` (**R12**).
  - `F05-AC3`: Painel e check-in consideram vendas tanto da vitrine quanto da API de parceiros e são exclusivos do organizador dono do evento (**R04**, **R12**, **R13**).

---

### `F06` — Cancelamento Irreversível & Estorno/Cancelamento em Massa (`event-cancellation`)
- **Wave:** 4 *(Paralela com F04 e F05)*
- **Consumes:** `F01` (`requireOrganizer`), `F02` (`events`, página `/organizer/events/:eventId`, bloqueio de edição), `F03` (`tickets`, lock transacional e guarda do worker do gateway).
- **Provides:**
  - Endpoint `POST /api/organizer/events/:eventId/cancel` e ação de cancelar na página de gestão (**R04**, **R11**).
  - Transição atômica irreversível: `events.status = 'cancelled'`, `tickets` `confirmed → refunded` e `pending → cancelled` em <10s.
  - Bloqueio de edição, republicação e novas vendas; `availableSeats = 0` (**R02**, **R05**, **R11**).
  - Garantia de imunidade a respostas tardias do gateway (**R11**).
- **Critérios de Aceite da Feature:**
  - `F06-AC1`: Organizador dono cancela evento publicado de forma irreversível; evento sai da vitrine e da API, recusa novas compras (`404 event_not_available`) e bloqueia edição e republicação (**R02**, **R11**).
  - `F06-AC2`: Em até 10 segundos após o cancelamento, ingressos `confirmed` viram `refunded` e `pending` viram `cancelled`, e `availableSeats` passa a `0` (**R05**, **R11**).
  - `F06-AC3`: Resposta tardia do gateway (cartão `0003` ou `0004`) após o cancelamento não altera o status de nenhum ingresso (**R11**).

---

## 4. Grafo de Dependências e Waves

```mermaid
flowchart TD
    F01["Wave 1: F01 (auth-access)"]
    F02["Wave 2: F02 (events-catalog)"]
    F03["Wave 3: F03 (ticketing-gateway)"]
    F04["Wave 4 (Paralela): F04 (partner-api)"]
    F05["Wave 4 (Paralela): F05 (checkin-dashboard)"]
    F06["Wave 4 (Paralela): F06 (event-cancellation)"]

    F01 --> F02
    F01 --> F03
    F02 --> F03
    F01 --> F04
    F02 --> F04
    F03 --> F04
    F01 --> F05
    F02 --> F05
    F03 --> F05
    F01 --> F06
    F02 --> F06
    F03 --> F06
```

### Plano de Waves
- **Wave 1 (sequencial):** `F01`
- **Wave 2 (sequencial):** `F02`
- **Wave 3 (sequencial):** `F03`
- **Wave 4 (paralela — 3 branches/worktrees simultâneas integradas por PRs):** `F04`, `F05`, `F06`

---

## 5. Critérios Cross-Feature (Cobertura de 100% das 12 Arestas do Grafo)

| ID | Aresta | Critério Cross-Feature | Regras | Contrato(s) |
| :--- | :--- | :--- | :--- | :--- |
| **CF-01** | `F01 → F02` | Organizador A autenticado cria/edita seus eventos; Organizador B, Participante e Visitante recebem bloqueio sem vazamento de dados na lista e na URL direta `/organizer/events/:id`. | R04, R13 | `F02` |
| **CF-02** | `F01 → F03` | Participante criado pela UI de cadastro compra um ingresso na vitrine e vê o ingresso vinculado à sua conta em "Meus ingressos" com evento, status e código. | R06, R09 | `F03` |
| **CF-03** | `F02 → F03` | Compras são aceitas apenas em eventos `published`, gravam o `price_cents` vigente, descontam de `availableSeats` na vitrine e bloqueiam redução de `capacity` abaixo de vagas ocupadas. | R02, R03, R05 | `F03` |
| **CF-04** | `F01 → F04` | Todas as 3 rotas de `/api/partner/*` reutilizam `requirePartnerApiKey` e respondem `401 {"error":"unauthorized"}` quando a chave está ausente ou incorreta. | Auth API | `F04` |
| **CF-05** | `F02 → F04` | `GET /api/partner/events` lista apenas eventos publicados não cancelados com `availableSeats` real; tentativa de compra em evento rascunho ou inexistente retorna `404 {"error":"event_not_available"}`. | R02, R05 | `F04` |
| **CF-06** | `F03 → F04` | Compra via API aciona o mesmo motor transacional (`FOR UPDATE`) e gateway assíncrono da vitrine (30×5 → `5×202` e `25×409`); `GET /api/partner/tickets/:id` retorna status e `checkedIn` de ingressos da API e da vitrine. | R06, R07, R08 | `F04` |
| **CF-07** | `F01 → F05` | Somente o organizador proprietário autenticado acessa o painel e executa check-in do evento; outros organizadores, participantes e visitantes são bloqueados. | R13 | `F05` |
| **CF-08** | `F02 → F05` | Check-in e Painel estão integrados à página de gestão `/organizer/events/:id`; código válido de um evento de outro organizador resulta em `Ingresso inválido para este evento`. | R04, R10 | `F05` |
| **CF-09** | `F03 → F05` | Painel soma vendas da vitrine e da API com o preço vigente no momento de cada compra (`Receita`), e o check-in marca `checkedIn = true` refletido tanto no painel quanto na consulta de ingresso. | R03, R10, R12 | `F05` |
| **CF-10** | `F01 → F06` | Apenas o organizador proprietário autenticado pode cancelar o evento; Organizador B, Participante e Visitante não conseguem cancelar. | R13 | `F06` |
| **CF-11** | `F02 → F06` | Cancelar evento publicado o remove da vitrine e da listagem da API, zera `availableSeats`, bloqueia edição/republicação e faz compras responderem `404 event_not_available`. | R02, R05, R11 | `F06` |
| **CF-12** | `F03 → F06` | Cancelamento transita `confirmed → refunded` e `pending → cancelled` em <10s mantendo imunidade a callback tardio (`0003`/`0004`); no painel `Receita` vai a `R$ 0,00` e `Estornados` contabiliza os estornos; no check-in retorna `Evento cancelado`. | R10, R11, R12 | `F06` |

---

## 6. Rastreabilidade das Regras (R01–R13)

| Regra | Critérios no PRD |
| :--- | :--- |
| **R01** | `F02-AC1`, `F02-AC5` |
| **R02** | `F02-AC2`, `F06-AC1`, `CF-03`, `CF-05`, `CF-11` |
| **R03** | `F02-AC5`, `F03-AC5`, `F05-AC2`, `CF-03`, `CF-09` |
| **R04** | `F02-AC3`, `F05-AC3`, `CF-01`, `CF-08` |
| **R05** | `F03-AC1`, `F05-AC2`, `F06-AC2`, `CF-03`, `CF-05`, `CF-11` |
| **R06** | `F03-AC1`, `CF-02`, `CF-06` |
| **R07** | `F03-AC3`, `F04-AC3`, `CF-06` |
| **R08** | `F03-AC2`, `CF-06` |
| **R09** | `F03-AC4`, `CF-02` |
| **R10** | `F05-AC1`, `CF-08`, `CF-09`, `CF-12` |
| **R11** | `F06-AC1`, `F06-AC2`, `F06-AC3`, `CF-11`, `CF-12` |
| **R12** | `F05-AC2`, `F05-AC3`, `CF-09`, `CF-12` |
| **R13** | `F01-AC3`, `F02-AC4`, `F05-AC3`, `CF-01`, `CF-07`, `CF-10` |

---

## 7. Fora de Escopo

- Deploy em produção/nuvem ou qualquer ambiente além do ambiente local.
- Gateway de pagamento real, envio de e-mails ou notificações.
- Aplicativo mobile e avaliação estética/visual de design.
- Cadastro de organizadores pelo produto (apenas via seed).
- Compra de mais de um ingresso por transação, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (WebSockets/SSE) — recarregar a página é suficiente.
- Regras avançadas de fuso horário (datas de teste possuem folga mínima de um dia).
