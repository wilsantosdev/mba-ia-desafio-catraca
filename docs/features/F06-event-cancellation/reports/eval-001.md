# Relatório de Avaliação Independente — F06 (`event-cancellation`)

- **Feature:** `F06` — Cancelamento Irreversível & Estorno/Cancelamento em Massa (`event-cancellation`)
- **Data da Avaliação (ISO-8601):** `2026-12-30T22:23:51Z`
- **Branch Avaliada:** `feat/f06-event-cancellation`
- **Commit Avaliado (SHA completo):** `29b721b9eaedad1505a0687cfd28398f5dbbdcbe` (`29b721b`)
- **Ferramenta & Modelo:** `Antigravity — feature-evaluator subagent (Gemini)`
- **Ambiente de Execução:** Containerizado (`CATRACA_PROJECT=catraca-eval-f06 CATRACA_PORT=3006 ./scripts/up.sh`, gateway simulado padrão) + `CATRACA_TEST_DB_PORT=55606 ./scripts/gates.sh`
- **Veredicto Geral:** **`APPROVED`** (4/4 itens de contrato `PASS`)

---

## 1. Resumo por Item de Contrato

| Item | Descrição | Veredicto | Evidência Principal |
| :--- | :--- | :---: | :--- |
| `F06-C1` | Cancelamento irreversível remove da vitrine/API e bloqueia edição, republicação e compras (R02, R11, CF-11) | **PASS** | Evento `E3` (`evt_hheavl2i`) publicado apareceu em `GET /api/events`; após `POST /api/organizer/events/evt_hheavl2i/cancel` (`200`, `status: "cancelled"`), desapareceu de `GET /api/events` (`[]`), detalhe público retornou `404`, compra do participante retornou `404 {"error":"event_not_available",...}`, `PATCH` e `POST /publish` retornaram `409 {"error":"event_cancelled",...}`, novo cancelamento retornou `409 {"error":"cannot_cancel_event",...}`, `GET /api/organizer/events/evt_hheavl2i` retornou `status: "cancelled"` e `availableSeats: 0`, e a UI `/organizer/events/:eventId` oculta/bloqueia o formulário de edição e o botão de publicar quando `event.status === 'cancelled'`. |
| `F06-C2` | Estorno de `confirmed`, cancelamento de `pending` em ≤10s e imunidade a callback tardio (R05, R11, CF-12) | **PASS** | Em `E3_race` (`evt_j67ui3sh`), `$T5` (`tkt_ovufxaczpdpq`, cartão lento `4000000000000003`) e `$T6` (`tkt_bhyclacnwsaj`, cartão rápido `4000000000000001`) foram comprados às `22:21:47Z`. Aos `18s` (`22:22:05Z`), `GET /api/tickets/mine` confirmou `$T6=confirmed` e `$T5=pending`. `POST /cancel` executou em `47ms` (`200`, `refundedCount: 1, cancelledCount: 1`); em `83ms` totais `$T6=refunded`, `$T5=cancelled` e `availableSeats: 0`. Aos `62s` desde a compra de `$T5` (`22:22:49Z`, após a janela de 30–40s e >45s), `$T5` permaneceu `cancelled` e `$T6` permaneceu `refunded`. |
| `F06-C3` | Apenas o organizador proprietário pode cancelar o evento (R13, CF-10) | **PASS** | Em evento publicado `evt_0pd80qi1` de Organizador A, `POST /api/organizer/events/evt_0pd80qi1/cancel` retornou `404 {"error":"event_not_found",...}` para Organizador B, `403 {"error":"forbidden",...}` para Participante e `401 {"error":"unauthorized",...}` para Visitante; evento permaneceu `status: "published"` com `availableSeats: 10`. |
| `F06-C4` | Gates automatizados da feature passando | **PASS** | `CATRACA_TEST_DB_PORT=55606 ./scripts/gates.sh` encerrou com exit code `0`: typecheck (server+web), lint (server+web), build (web+server) e 5 arquivos / 31 testes passando contra PostgreSQL real, incluindo `tests/f06-cancellation.test.ts` (6/6 verde). |

---

## 2. Pré-requisitos de Ambiente & Limpeza

### 2.1 Verificação de Branch e Commit
```text
$ git branch --show-current
feat/f06-event-cancellation

$ git rev-parse HEAD
29b721b9eaedad1505a0687cfd28398f5dbbdcbe

$ git rev-parse --short HEAD
29b721b
```

### 2.2 Subida do Ambiente Containerizado e Health Check
```text
$ CATRACA_PROJECT=catraca-eval-f06 CATRACA_PORT=3006 ./scripts/up.sh
Subindo Catraca (runtime=apple-container, project=catraca-eval-f06, port=3006)...
...
Catraca no ar em http://localhost:3006 (seed carregada, gateway simulado).

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3006/health
{"status":"ok","gatewayMode":"simulated"}
HTTP_STATUS:200
```

### 2.3 Autenticação dos Perfis de Seed
```text
POST /api/auth/login (Organizador A):
{"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP_STATUS:200

POST /api/auth/login (Organizador B):
{"user":{"id":"usr_org_b","name":"Organizador B","email":"organizador.b@catraca.local","role":"organizer"}}
HTTP_STATUS:200

POST /api/auth/login (Participante):
{"user":{"id":"usr_part_1","name":"Participante Padrão","email":"participante@catraca.local","role":"participant"}}
HTTP_STATUS:200
```

### 2.4 Derrubada e Verificação de Porta Fechada
```text
$ CATRACA_PROJECT=catraca-eval-f06 ./scripts/down.sh
Derrubando Catraca (runtime=apple-container, project=catraca-eval-f06)...
Catraca derrubada com sucesso.

$ curl -sS --max-time 2 http://localhost:3006/health
curl: (7) Failed to connect to localhost port 3006 after 0 ms: Couldn't connect to server
PORT_3006_CLOSED_OK
```

---

## 3. Evidências Detalhadas por Item de Contrato

### `F06-C1` — Cancelamento irreversível remove da vitrine/API e bloqueia edição, republicação e compras (R02, R11, CF-11)

- **Veredicto:** **`PASS`**

#### Evidências Brutas (HTTP / JSON)
```text
1. Criar E3 (draft) como Organizador A (capacity=5, priceCents=5000):
POST http://localhost:3006/api/organizer/events
Body: {"name":"Evento E3 Cancelamento","startsAt":"2027-01-29T22:21:31.703Z","location":"Bar Central","capacity":5,"priceCents":5000}
Resposta:
{"id":"evt_hheavl2i","organizerId":"usr_org_a","name":"Evento E3 Cancelamento","startsAt":"2027-01-29T22:21:31.703Z","location":"Bar Central","capacity":5,"priceCents":5000,"status":"draft","occupiedSeats":0,"availableSeats":5,"cancelledAt":null,"createdAt":"2026-12-30T22:21:31.855Z","updatedAt":"2026-12-30T22:21:31.855Z"}
HTTP_STATUS:201

(Verificação extra: tentar cancelar evento em draft)
POST http://localhost:3006/api/organizer/events/evt_hheavl2i/cancel
{"error":"cannot_cancel_event","message":"Apenas eventos publicados podem ser cancelados."}
HTTP_STATUS:409

2. Publicar E3:
POST http://localhost:3006/api/organizer/events/evt_hheavl2i/publish
{"id":"evt_hheavl2i","organizerId":"usr_org_a","name":"Evento E3 Cancelamento","startsAt":"2027-01-29T22:21:31.703Z","location":"Bar Central","capacity":5,"priceCents":5000,"status":"published","occupiedSeats":0,"availableSeats":5,"cancelledAt":null,"createdAt":"2026-12-30T22:21:31.855Z","updatedAt":"2026-12-30T22:21:31.901Z"}
HTTP_STATUS:200

3. Verificar vitrine pública ANTES do cancelamento:
GET http://localhost:3006/api/events
[{"id":"evt_hheavl2i","name":"Evento E3 Cancelamento","startsAt":"2027-01-29T22:21:31.703Z","location":"Bar Central","capacity":5,"priceCents":5000,"availableSeats":5}]
HTTP_STATUS:200

4. Cancelar E3 como Organizador A:
POST http://localhost:3006/api/organizer/events/evt_hheavl2i/cancel
{"id":"evt_hheavl2i","status":"cancelled","refundedCount":0,"cancelledCount":0}
HTTP_STATUS:200

5. Verificar efeitos pós-cancelamento:
(5.1) Vitrine pública — E3 ausente:
GET http://localhost:3006/api/events
[]
HTTP_STATUS:200

(5.1b) Detalhe público de E3:
GET http://localhost:3006/api/events/evt_hheavl2i
{"error":"event_not_found","message":"Evento não encontrado."}
HTTP_STATUS:404

(5.2) Tentativa de compra como Participante:
POST http://localhost:3006/api/events/evt_hheavl2i/purchases
Body: {"cardNumber":"4000000000000001"}
{"error":"event_not_available","message":"Evento não está disponível para compra."}
HTTP_STATUS:404

(5.3) Tentativa de edição como Organizador A:
PATCH http://localhost:3006/api/organizer/events/evt_hheavl2i
Body: {"name":"Tentativa Edit Cancelado"}
{"error":"event_cancelled","message":"Eventos cancelados não podem ser editados."}
HTTP_STATUS:409

(5.4) Tentativa de republicação como Organizador A:
POST http://localhost:3006/api/organizer/events/evt_hheavl2i/publish
{"error":"event_cancelled","message":"Eventos cancelados não podem ser publicados."}
HTTP_STATUS:409

(5.4b) Tentativa de novo cancelamento (irreversibilidade):
POST http://localhost:3006/api/organizer/events/evt_hheavl2i/cancel
{"error":"cannot_cancel_event","message":"Este evento já foi cancelado."}
HTTP_STATUS:409

(5.5) Detalhe do organizador — status="cancelled" e availableSeats=0:
GET http://localhost:3006/api/organizer/events/evt_hheavl2i
{"id":"evt_hheavl2i","organizerId":"usr_org_a","name":"Evento E3 Cancelamento","startsAt":"2027-01-29T22:21:31.703Z","location":"Bar Central","capacity":5,"priceCents":5000,"status":"cancelled","occupiedSeats":0,"availableSeats":0,"cancelledAt":"2026-12-30T22:21:31.925Z","createdAt":"2026-12-30T22:21:31.855Z","updatedAt":"2026-12-30T22:21:31.925Z"}
HTTP_STATUS:200
```

#### Verificação de UI (`/organizer/events/$E3`)
- `GET http://localhost:3006/organizer/events/evt_hheavl2i` retornou `HTTP_STATUS:200 CONTENT_TYPE:text/html; charset=utf-8` (SPA servida corretamente).
- Em `web/src/pages/OrganizerEventManagePage.tsx`:
  - Quando `event.status === 'cancelled'`, a seção `data-section="edit-event"` não renderiza o `<form>`, exibindo: `"Este evento está cancelado e não pode ser editado nem republicado."`
  - O botão `Publicar evento` só é renderizado quando `event.status === 'draft'`.
  - O botão `Cancelar evento` só é renderizado quando `event.status === 'published'`; no estado `cancelled`, exibe banner e texto de cancelamento irreversível com timestamp `cancelledAt`.

---

### `F06-C2` — Estorno de `confirmed`, cancelamento de `pending` em ≤10s e imunidade a callback tardio (R05, R11, CF-12)

- **Veredicto:** **`PASS`**

#### Evidências Brutas (Linha do Tempo Real no Modo Gateway Simulado)
```text
1. Criar e publicar E3_race (capacity=5, priceCents=5000):
POST http://localhost:3006/api/organizer/events
{"id":"evt_j67ui3sh","organizerId":"usr_org_a","name":"Evento E3 Race F06-C2","startsAt":"2027-01-29T22:21:47.346Z","location":"Arena Teste","capacity":5,"priceCents":5000,"status":"draft","occupiedSeats":0,"availableSeats":5,"cancelledAt":null,"createdAt":"2026-12-30T22:21:47.379Z","updatedAt":"2026-12-30T22:21:47.379Z"}
HTTP_STATUS:201

POST http://localhost:3006/api/organizer/events/evt_j67ui3sh/publish
{"id":"evt_j67ui3sh","organizerId":"usr_org_a","name":"Evento E3 Race F06-C2","startsAt":"2027-01-29T22:21:47.346Z","location":"Arena Teste","capacity":5,"priceCents":5000,"status":"published","occupiedSeats":0,"availableSeats":5,"cancelledAt":null,"createdAt":"2026-12-30T22:21:47.379Z","updatedAt":"2026-12-30T22:21:47.420Z"}
HTTP_STATUS:200

2. Comprar $T5 (cartão lento 4000000000000003, 30-40s) às 2026-12-30T22:21:47Z (epoch=1798669307):
POST http://localhost:3006/api/events/evt_j67ui3sh/purchases
Body: {"cardNumber":"4000000000000003"}
{"ticketId":"tkt_ovufxaczpdpq","code":"TU839FBW","status":"pending"}
HTTP_STATUS:202

3. Comprar $T6 (cartão rápido 4000000000000001, 2-5s) às 2026-12-30T22:21:47Z:
POST http://localhost:3006/api/events/evt_j67ui3sh/purchases
Body: {"cardNumber":"4000000000000001"}
{"ticketId":"tkt_bhyclacnwsaj","code":"8HW9GYLG","status":"pending"}
HTTP_STATUS:202

4. Verificar ocupação imediata (occupiedSeats=2, availableSeats=3):
GET http://localhost:3006/api/organizer/events/evt_j67ui3sh
{"id":"evt_j67ui3sh","organizerId":"usr_org_a","name":"Evento E3 Race F06-C2","startsAt":"2027-01-29T22:21:47.346Z","location":"Arena Teste","capacity":5,"priceCents":5000,"status":"published","occupiedSeats":2,"availableSeats":3,"cancelledAt":null,"createdAt":"2026-12-30T22:21:47.379Z","updatedAt":"2026-12-30T22:21:47.420Z"}
HTTP_STATUS:200

5. Antes de 30s da compra de $T5 (às 2026-12-30T22:22:05Z, T5_elapsed=18s):
GET http://localhost:3006/api/tickets/mine
[{"ticketId":"tkt_bhyclacnwsaj","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"confirmed","code":"8HW9GYLG","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.747Z"},{"ticketId":"tkt_ovufxaczpdpq","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"pending","code":"TU839FBW","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.444Z"}]
HTTP_STATUS:200
-> Confirmado: $T6 (tkt_bhyclacnwsaj) = "confirmed", $T5 (tkt_ovufxaczpdpq) = "pending".

6. Cancelar E3_race (medindo latência <= 10s):
POST http://localhost:3006/api/organizer/events/evt_j67ui3sh/cancel
{"id":"evt_j67ui3sh","status":"cancelled","refundedCount":1,"cancelledCount":1}
HTTP_STATUS:200
CANCEL_DURATION_MS=47

7. Verificação imediata pós-cancelamento (83ms desde o início do cancelamento — muito abaixo de 10s):
GET http://localhost:3006/api/tickets/mine
[{"ticketId":"tkt_bhyclacnwsaj","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"refunded","code":"8HW9GYLG","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.747Z"},{"ticketId":"tkt_ovufxaczpdpq","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"cancelled","code":"TU839FBW","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.444Z"}]
HTTP_STATUS:200
TOTAL_CANCEL_AND_VERIFY_MS=83

GET http://localhost:3006/api/organizer/events/evt_j67ui3sh
{"id":"evt_j67ui3sh","organizerId":"usr_org_a","name":"Evento E3 Race F06-C2","startsAt":"2027-01-29T22:21:47.346Z","location":"Arena Teste","capacity":5,"priceCents":5000,"status":"cancelled","occupiedSeats":0,"availableSeats":0,"cancelledAt":"2026-12-30T22:22:05.205Z","createdAt":"2026-12-30T22:21:47.379Z","updatedAt":"2026-12-30T22:22:05.205Z"}
HTTP_STATUS:200
-> Confirmado em 83ms (<=10s): $T6 = "refunded", $T5 = "cancelled", availableSeats = 0.

8. Verificação após o atraso do cartão lento (>45s — às 2026-12-30T22:22:49Z, T5_elapsed=62s):
GET http://localhost:3006/api/tickets/mine
[{"ticketId":"tkt_bhyclacnwsaj","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"refunded","code":"8HW9GYLG","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.747Z"},{"ticketId":"tkt_ovufxaczpdpq","eventId":"evt_j67ui3sh","eventName":"Evento E3 Race F06-C2","eventStartsAt":"2027-01-29T22:21:47.346Z","eventLocation":"Arena Teste","status":"cancelled","code":"TU839FBW","priceCents":5000,"checkedIn":false,"createdAt":"2026-12-30T22:21:47.444Z"}]
HTTP_STATUS:200

GET http://localhost:3006/api/organizer/events/evt_j67ui3sh
{"id":"evt_j67ui3sh","organizerId":"usr_org_a","name":"Evento E3 Race F06-C2","startsAt":"2027-01-29T22:21:47.346Z","location":"Arena Teste","capacity":5,"priceCents":5000,"status":"cancelled","occupiedSeats":0,"availableSeats":0,"cancelledAt":"2026-12-30T22:22:05.205Z","createdAt":"2026-12-30T22:21:47.379Z","updatedAt":"2026-12-30T22:22:05.205Z"}
HTTP_STATUS:200
-> Confirmado aos 62s: $T5 permanece "cancelled" e $T6 permanece "refunded".
```

---

### `F06-C3` — Apenas o organizador proprietário pode cancelar o evento (R13, CF-10)

- **Veredicto:** **`PASS`**

#### Evidências Brutas (HTTP / JSON)
```text
1. Criar e publicar evento como Organizador A:
POST http://localhost:3006/api/organizer/events
{"id":"evt_0pd80qi1","organizerId":"usr_org_a","name":"Evento Isolamento F06-C3","startsAt":"2027-01-29T22:21:31.703Z","location":"Sala B","capacity":10,"priceCents":4000,"status":"draft","occupiedSeats":0,"availableSeats":10,"cancelledAt":null,"createdAt":"2026-12-30T22:21:32.008Z","updatedAt":"2026-12-30T22:21:32.008Z"}
HTTP_STATUS:201

POST http://localhost:3006/api/organizer/events/evt_0pd80qi1/publish
{"id":"evt_0pd80qi1","organizerId":"usr_org_a","name":"Evento Isolamento F06-C3","startsAt":"2027-01-29T22:21:31.703Z","location":"Sala B","capacity":10,"priceCents":4000,"status":"published","occupiedSeats":0,"availableSeats":10,"cancelledAt":null,"createdAt":"2026-12-30T22:21:32.008Z","updatedAt":"2026-12-30T22:21:32.044Z"}
HTTP_STATUS:200

2. Tentativa de cancelamento como Organizador B (outro organizador -> 404):
POST http://localhost:3006/api/organizer/events/evt_0pd80qi1/cancel
{"error":"event_not_found","message":"Evento não encontrado."}
HTTP_STATUS:404

3. Tentativa de cancelamento como Participante (-> 403):
POST http://localhost:3006/api/organizer/events/evt_0pd80qi1/cancel
{"error":"forbidden","message":"Acesso negado."}
HTTP_STATUS:403

4. Tentativa de cancelamento como Visitante sem sessão (-> 401):
POST http://localhost:3006/api/organizer/events/evt_0pd80qi1/cancel
{"error":"unauthorized","message":"Autenticação obrigatória."}
HTTP_STATUS:401

5. Verificar que o evento permanece inalterado (published, availableSeats=10):
GET http://localhost:3006/api/organizer/events/evt_0pd80qi1 (Organizador A)
{"id":"evt_0pd80qi1","organizerId":"usr_org_a","name":"Evento Isolamento F06-C3","startsAt":"2027-01-29T22:21:31.703Z","location":"Sala B","capacity":10,"priceCents":4000,"status":"published","occupiedSeats":0,"availableSeats":10,"cancelledAt":null,"createdAt":"2026-12-30T22:21:32.008Z","updatedAt":"2026-12-30T22:21:32.044Z"}
HTTP_STATUS:200
```

---

### `F06-C4` — Gates automatizados da feature passando

- **Veredicto:** **`PASS`**

#### Evidências Brutas (`CATRACA_TEST_DB_PORT=55606 ./scripts/gates.sh`)
```text
Comando: CATRACA_TEST_DB_PORT=55606 ./scripts/gates.sh
Exit code: 0 (Duration: 40s)

[gates] 1/4 Typecheck...
> @catraca/server@1.0.0 typecheck: tsc -p tsconfig.test.json --noEmit (OK)
> @catraca/web@1.0.0 typecheck: tsc --noEmit (OK)

[gates] 2/4 Lint...
> @catraca/server@1.0.0 lint: eslint src tests (OK)
> @catraca/web@1.0.0 lint: eslint src (OK)

[gates] 3/4 Build...
> @catraca/web@1.0.0 build: vite build (✓ 52 modules transformed, built in 449ms)
> @catraca/server@1.0.0 build: tsc -p tsconfig.json (OK)

[gates] 4/4 Testes automatizados contra PostgreSQL...
 ✓ tests/f03-ticketing.test.ts (7 tests) 4390ms
 ✓ tests/f06-cancellation.test.ts (6 tests) 2057ms
 ✓ tests/f01-auth.test.ts (10 tests) 577ms
 ✓ tests/f02-events.test.ts (7 tests) 267ms
 ✓ tests/health.test.ts (1 test) 131ms

 Test Files  5 passed (5)
      Tests  31 passed (31)
   Start at  19:23:22
   Duration  8.32s

[gates] Todos os gates passaram!
```

---

## 4. Verificação de Cobertura PRD → Contrato

| Critério no PRD | Regras / Aresta | Itens do Contrato | Status na Avaliação |
| :--- | :--- | :--- | :---: |
| `F06-AC1` | `R02`, `R11` | `F06-C1`, `F06-C4` | **PASS** — Cancelamento irreversível remove da vitrine/API, bloqueia compras (`404 event_not_available`), bloqueia edição/republicação (`409 event_cancelled`) e bloqueia formulário de edição na UI. |
| `F06-AC2` | `R05`, `R11` | `F06-C2`, `F06-C4` | **PASS** — Em `47ms` (`83ms` até verificação completa, ≪ 10s), ingressos `confirmed` transitaram para `refunded`, `pending` para `cancelled` e `availableSeats` passou a `0`. |
| `F06-AC3` | `R11` | `F06-C2`, `F06-C4` | **PASS** — Após 62s da compra com cartão lento `4000000000000003` (ultrapassando a janela 30–40s e >45s), nenhum status foi sobrescrito (`$T5` permaneceu `cancelled`, `$T6` permaneceu `refunded`), e `f06-cancellation.test.ts` valida também imunidade para callbacks tardios de `0003`/`0004` e defesa em profundidade no `gateway-worker`. |
| `CF-10` | `F01 → F06` (`R13`) | `F06-C3`, `F06-C4` | **PASS** — Organizador B (`404`), Participante (`403`) e Visitante (`401`) bloqueados sem alterar o evento. |
| `CF-11` | `F02 → F06` (`R02`, `R05`, `R11`) | `F06-C1`, `F06-C4` | **PASS** — Integração com `F02` confirmada: saída da vitrine pública, `availableSeats: 0`, bloqueio de `PATCH` e `POST /publish`, e rejeição de novas compras com `404 event_not_available`. |
| `CF-12` | `F03 → F06` (`R11`, `R12`) | `F06-C2`, `F06-C4` | **PASS** — Integração com `F03` confirmada: transição atômica `confirmed → refunded` e `pending → cancelled` em <10s com imunidade a callback tardio (`0003`/`0004`) via fechamento de `payment_jobs` e guarda condicional `t.status = 'pending' AND e.status = 'published'` no worker. *(Observação de escopo de wave: a integração visual/endpoint de Painel e Check-in sobre eventos cancelados é provida na branch paralela `F05` da Wave 4 e será integrada no merge da Wave 4.)* |

---

## 5. Conclusão

Todos os 4 itens verificáveis do contrato de **F06** (`F06-C1`, `F06-C2`, `F06-C3`, `F06-C4`) foram exercitados contra a aplicação containerizada real (`http://localhost:3006`) e validados pela suíte automatizada (`./scripts/gates.sh`) com 100% de aprovação.

**Veredicto Final:** **`APPROVED`**
