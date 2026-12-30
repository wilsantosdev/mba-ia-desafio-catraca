# Relatório de Avaliação Independente — F03 (`ticketing-gateway`)

- **Feature:** `F03` — Motor de Compras, Concorrência (R07), Gateway Assíncrono & "Meus Ingressos" (`ticketing-gateway`)
- **Data da Avaliação (ISO-8601):** `2026-12-30T22:13:13Z`
- **Branch Avaliada:** `feat/f03-ticketing-gateway`
- **Commit Avaliado (SHA completo):** `7351b5be17c0996ee021cc8c5d0c9efe760bec08` (`7351b5b`)
- **Ferramenta & Modelo:** `Antigravity — feature-evaluator subagent (Gemini)`
- **Ambiente de Execução:** Containerizado (`CATRACA_PROJECT=catraca-eval-f03 CATRACA_PORT=3003 ./scripts/up.sh`, gateway simulado padrão) + `./scripts/gates.sh`
- **Veredicto Geral:** **`APPROVED`** (5/5 itens de contrato `PASS`)

---

## 1. Resumo por Item de Contrato

| Item | Descrição | Veredicto | Evidência Principal |
| :--- | :--- | :---: | :--- |
| `F03-C1` | Compra pela vitrine nasce `pending`, ocupa vaga e confirma em ≤5s com cartão `0001` (R06, R08, R09, CF-02) | **PASS** | `POST /api/events/evt_wppr524w/purchases` retornou `202` em `8.9ms` (`status: "pending"`, `code: "CYJBZ2FF"`); `availableSeats` caiu imediatamente de `2 → 1`; após 5s `GET /api/tickets/mine` retornou `status: "confirmed"` com nome do evento e código; bundle UI mapeia `confirmed → "confirmado"`. |
| `F03-C2` | Validação de cartão 16 dígitos e liberação de vaga na recusa (R05, R06, R08) | **PASS** | Cartões `"123"` e `"400000000000000a"` rejeitados com `422 invalid_request` sem criar ingresso; cartão `4000000000000002` retornou `202 pending` ocupando a última vaga (`availableSeats: 0`) e após 6s transitou para `declined` liberando a vaga (`availableSeats: 1`). |
| `F03-C3` | Esgotamento (`Ingressos esgotados`) e concorrência sob 30 compras simultâneas (R07) | **PASS** | Com `availableSeats: 0`, nova compra retornou `409 {"error":"sold_out","message":"Ingressos esgotados"}` e o bundle frontend servido em `/` renderiza `Ingressos esgotados`. Nas 2 rodadas de 30 compras simultâneas contra eventos de lotação 5: exatamente `5×202` e `25×409` em ambas as rodadas, `availableSeats: 0` e 5 ingressos `confirmed` com códigos únicos. |
| `F03-C4` | Integração com F02: rascunho recusado, redução de lotação bloqueada e snapshot de preço (R02, R03, CF-03) | **PASS** | Compra em evento `draft` retornou `404 event_not_available`; `PATCH capacity: 1` com 2 vagas ocupadas retornou `422 capacity_below_occupied`; `PATCH capacity: 3, priceCents: 15000` retornou `200`; ingressos anteriores mantiveram `priceCents: 10000` e o novo ingresso gravou `priceCents: 15000`. |
| `F03-C5` | Gates automatizados da feature passando | **PASS** | `./scripts/gates.sh` terminou com exit code `0` (typecheck, lint, build e 4 suítes / 25 testes contra PostgreSQL real, incluindo `tests/f03-ticketing.test.ts` 7/7 verde). |

---

## 2. Pré-requisitos de Ambiente & Limpeza

### 2.1 Subida e Health Check
```text
Comando: CATRACA_PROJECT=catraca-eval-f03 CATRACA_PORT=3003 ./scripts/up.sh
Saída final: Catraca no ar em http://localhost:3003 (seed carregada, gateway simulado).

GET http://localhost:3003/health
{"status":"ok","gatewayMode":"simulated"}
HTTP_STATUS=200
```

### 2.2 Verificação do Bundle Frontend Servido (`http://localhost:3003/`)
```text
HTML servido em /:
  <script type="module" crossorigin src="/assets/index-B3O4llbA.js"></script>

Strings verificadas diretamente em GET http://localhost:3003/assets/index-B3O4llbA.js:
  "cancelado"
  "confirmado"
  "estornado"
  "pendente"
  "recusado"
  Ingressos esgotados
```
Além disso, inspeção de `web/src/pages/HomePage.tsx` e `web/src/pages/MyTicketsPage.tsx` + `web/src/utils/format.ts` confirmou:
- `HomePage.tsx`: quando `event.availableSeats === 0` ou ao receber `409 sold_out`, renderiza `<span className="sold-out">Ingressos esgotados</span>`.
- `MyTicketsPage.tsx` / `format.ts`: exibe `ticket.eventName`, `ticket.code` e `ticketStatusLabel(ticket.status)` (`pending → "pendente"`, `confirmed → "confirmado"`, `declined → "recusado"`, `cancelled → "cancelado"`, `refunded → "estornado"`).

### 2.3 Derrubada e Verificação de Porta Fechada
```text
Comando: CATRACA_PROJECT=catraca-eval-f03 ./scripts/down.sh
Saída:
  Derrubando Catraca (runtime=apple-container, project=catraca-eval-f03)...
  Catraca derrubada com sucesso.

Verificação da porta 3003:
  curl -sS --max-time 2 http://localhost:3003/health
  curl: (7) Failed to connect to localhost port 3003 after 0 ms: Couldn't connect to server
  PORT_3003_CLOSED
```

---

## 3. Evidências Detalhadas por Item

### `F03-C1` — Compra pela vitrine nasce `pending`, ocupa vaga e confirma em ≤5s com cartão `0001` — **PASS**

1. **Login como Organizador A e criação/publicação do evento (lotação `2`, preço `10000`):**
```text
POST http://localhost:3003/api/auth/login
{"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP_STATUS=200

POST http://localhost:3003/api/organizer/events
Body: {"name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000}
Resp: {"id":"evt_wppr524w","organizerId":"usr_org_a","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"status":"draft","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:11:28.698Z","updatedAt":"2026-12-30T22:11:28.698Z"}
HTTP_STATUS=201

POST http://localhost:3003/api/organizer/events/evt_wppr524w/publish
Resp: {"id":"evt_wppr524w","organizerId":"usr_org_a","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"status":"published","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:11:28.698Z","updatedAt":"2026-12-30T22:11:28.743Z"}
HTTP_STATUS=200

GET http://localhost:3003/api/events (antes da compra):
[{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":2}]
```

2. **Cadastro de novo participante (`CF-02`) e compra imediata com cartão `4000000000000001`:**
```text
POST http://localhost:3003/api/auth/register
Body: {"name":"Participante Eval F03","email":"eval.f03.part1@catraca.local","password":"EvalPassword123!"}
Resp: {"user":{"id":"usr_b1f3e069-613a-4e60-a177-15de50c8ff56","name":"Participante Eval F03","email":"eval.f03.part1@catraca.local","role":"participant"}}
HTTP_STATUS=201

POST http://localhost:3003/api/events/evt_wppr524w/purchases
Body: {"cardNumber":"4000000000000001"}
Resp: {"ticketId":"tkt_d9xjt2o73mgb","code":"CYJBZ2FF","status":"pending"}
HTTP_STATUS=202
TIME_TOTAL=0.008894
```

3. **Checagem imediata (`availableSeats` cai de `2 → 1` e `GET /api/tickets/mine` mostra `pending`):**
```text
GET http://localhost:3003/api/events:
[{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":1}]

GET http://localhost:3003/api/tickets/mine:
[{"ticketId":"tkt_d9xjt2o73mgb","eventId":"evt_wppr524w","eventName":"Show F03 Eval","eventStartsAt":"2027-06-15T20:00:00.000Z","eventLocation":"Bar Catraca","status":"pending","code":"CYJBZ2FF","priceCents":10000,"checkedIn":false,"createdAt":"2026-12-30T22:11:28.844Z"}]
HTTP_STATUS=200
```

4. **Checagem após 5 segundos (`status: "confirmed"`, `availableSeats: 1`):**
```text
GET http://localhost:3003/api/tickets/mine:
[{"ticketId":"tkt_d9xjt2o73mgb","eventId":"evt_wppr524w","eventName":"Show F03 Eval","eventStartsAt":"2027-06-15T20:00:00.000Z","eventLocation":"Bar Catraca","status":"confirmed","code":"CYJBZ2FF","priceCents":10000,"checkedIn":false,"createdAt":"2026-12-30T22:11:28.844Z"}]
HTTP_STATUS=200

GET http://localhost:3003/api/events:
[{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":1}]
```

---

### `F03-C2` — Validação de cartão 16 dígitos e liberação de vaga na recusa — **PASS**

1. **Tentativas com cartões inválidos (`"123"` e `"400000000000000a"`):**
```text
POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"123"}
{"error":"invalid_request","message":"Número de cartão inválido. Informe exatamente 16 dígitos numéricos."}
HTTP_STATUS=422

POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"400000000000000a"}
{"error":"invalid_request","message":"Número de cartão inválido. Informe exatamente 16 dígitos numéricos."}
HTTP_STATUS=422

Verificação de integridade após rejeições:
  TICKET_COUNT= 1
  EVENT= [{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":1}]
```

2. **Compra da vaga restante com cartão `4000000000000002` (recusado 2–5s):**
```text
POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"4000000000000002"}
{"ticketId":"tkt_fgu09lkfxj02","code":"38CXTHHC","status":"pending"}
HTTP_STATUS=202
TIME_TOTAL=0.056920

Imediato:
  EVENT_IMMEDIATE= [{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":0}]
  GET /api/tickets/mine -> tkt_fgu09lkfxj02 status="pending", tkt_d9xjt2o73mgb status="confirmed"

Após 6 segundos:
  EVENT_AFTER_6S= [{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":1}]
  GET /api/tickets/mine ->
  [
    {"ticketId":"tkt_fgu09lkfxj02","eventId":"evt_wppr524w","eventName":"Show F03 Eval","eventStartsAt":"2027-06-15T20:00:00.000Z","eventLocation":"Bar Catraca","status":"declined","code":"38CXTHHC","priceCents":10000,"checkedIn":false,"createdAt":"2026-12-30T22:11:43.357Z"},
    {"ticketId":"tkt_d9xjt2o73mgb","eventId":"evt_wppr524w","eventName":"Show F03 Eval","eventStartsAt":"2027-06-15T20:00:00.000Z","eventLocation":"Bar Catraca","status":"confirmed","code":"CYJBZ2FF","priceCents":10000,"checkedIn":false,"createdAt":"2026-12-30T22:11:28.844Z"}
  ]
  HTTP_STATUS=200
```

---

### `F03-C3` — Esgotamento (`Ingressos esgotados`) e concorrência sob 30 compras simultâneas (R07) — **PASS**

1. **Preenchimento de lotação (`availableSeats = 0`) e rejeição `409 sold_out`:**
```text
POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"4000000000000001"}
{"ticketId":"tkt_sbq1m6ef7rz0","code":"B9S4PTSE","status":"pending"}
HTTP_STATUS=202

GET http://localhost:3003/api/events:
EVENT_FULL= [{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"availableSeats":0}]

Nova compra com availableSeats=0:
POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"4000000000000001"}
{"error":"sold_out","message":"Ingressos esgotados"}
HTTP_STATUS=409
```

2. **Concorrência — 2 rodadas de 30 compras simultâneas (`seq 30 | xargs -P 30 ...`) contra 2 eventos novos de lotação 5:**
```text
=== Rodada 1: evt_zyti2wfj (Concorrencia R1, capacity=5) ===
R1 STATUS COUNTS:
   5 202
  25 409
R1 DISTINCT BODIES BY STATUS (non-202):
  25 409 {"error":"sold_out","message":"Ingressos esgotados"}
R1 202 RESPONSES:
  {"ticketId":"tkt_jrhpd9zape6s","code":"CHUD7VBW","status":"pending"}
  {"ticketId":"tkt_8rb0g6eo9fau","code":"EXGWXXL3","status":"pending"}
  {"ticketId":"tkt_s6tg6e7r7vgt","code":"DZJ8UAXR","status":"pending"}
  {"ticketId":"tkt_0wqr3cxqey4q","code":"CY8VE87V","status":"pending"}
  {"ticketId":"tkt_uidcy2el95i8","code":"G4TB9HMP","status":"pending"}
R1_EVENT_AFTER= [{"id":"evt_zyti2wfj","name":"Concorrencia R1","startsAt":"2027-07-01T20:00:00.000Z","location":"Arena 1","capacity":5,"priceCents":10000,"availableSeats":0}]

=== Rodada 2: evt_hmjzj444 (Concorrencia R2, capacity=5) ===
R2 STATUS COUNTS:
   5 202
  25 409
R2 DISTINCT BODIES BY STATUS (non-202):
  25 409 {"error":"sold_out","message":"Ingressos esgotados"}
R2 202 RESPONSES:
  {"ticketId":"tkt_3azgdfp9yj9p","code":"68BETTGV","status":"pending"}
  {"ticketId":"tkt_q3g4cgd9sxj0","code":"99FUBFNQ","status":"pending"}
  {"ticketId":"tkt_jczwmagmpl13","code":"2WJS96DZ","status":"pending"}
  {"ticketId":"tkt_1pssqpop567d","code":"HQK2QABQ","status":"pending"}
  {"ticketId":"tkt_tfhaw3r2t9hb","code":"NGUWFJFG","status":"pending"}
R2_EVENT_AFTER= [{"id":"evt_hmjzj444","name":"Concorrencia R2","startsAt":"2027-07-02T20:00:00.000Z","location":"Arena 2","capacity":5,"priceCents":10000,"availableSeats":0}]

=== Verificação após 5s em GET /api/tickets/mine ===
evt_wppr524w total= 3 confirmed= 2 uniqueCodes= 3 statuses= [ 'confirmed', 'declined', 'confirmed' ]
evt_zyti2wfj total= 5 confirmed= 5 uniqueCodes= 5 statuses= [ 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed' ]
evt_hmjzj444 total= 5 confirmed= 5 uniqueCodes= 5 statuses= [ 'confirmed', 'confirmed', 'confirmed', 'confirmed', 'confirmed' ]
```

---

### `F03-C4` — Integração com F02: rascunho recusado, redução de lotação bloqueada e snapshot de preço — **PASS**

1. **Compra em evento rascunho (`draft`) recusada com `404`:**
```text
Evento criado em draft: DRAFT_ID=evt_py8gtmwp
POST http://localhost:3003/api/events/evt_py8gtmwp/purchases  {"cardNumber":"4000000000000001"}
{"error":"event_not_available","message":"Evento não está disponível para compra."}
HTTP_STATUS=404
```

2. **Bloqueio de redução de lotação abaixo de vagas ocupadas (`occupiedSeats: 2`, `PATCH capacity: 1` → `422`):**
```text
GET http://localhost:3003/api/organizer/events/evt_wppr524w
{"id":"evt_wppr524w","organizerId":"usr_org_a","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":2,"priceCents":10000,"status":"published","occupiedSeats":2,"availableSeats":0,"cancelledAt":null,"createdAt":"2026-12-30T22:11:28.698Z","updatedAt":"2026-12-30T22:11:28.743Z"}
HTTP_STATUS=200

PATCH http://localhost:3003/api/organizer/events/evt_wppr524w  {"capacity":1}
{"error":"capacity_below_occupied","message":"A lotação não pode ser menor que o número de vagas já ocupadas."}
HTTP_STATUS=422
```

3. **Aumento de lotação (`capacity: 3`) e alteração de preço (`priceCents: 15000`) + snapshot de preço no novo ingresso:**
```text
PATCH http://localhost:3003/api/organizer/events/evt_wppr524w  {"capacity":3,"priceCents":15000}
{"id":"evt_wppr524w","organizerId":"usr_org_a","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":3,"priceCents":15000,"status":"published","occupiedSeats":2,"availableSeats":1,"cancelledAt":null,"createdAt":"2026-12-30T22:11:28.698Z","updatedAt":"2026-12-30T22:12:23.289Z"}
HTTP_STATUS=200

GET http://localhost:3003/api/events:
[{"id":"evt_wppr524w","name":"Show F03 Eval","startsAt":"2027-06-15T20:00:00.000Z","location":"Bar Catraca","capacity":3,"priceCents":15000,"availableSeats":1}]

POST http://localhost:3003/api/events/evt_wppr524w/purchases  {"cardNumber":"4000000000000001"}
{"ticketId":"tkt_p7f3yi7svyk2","code":"BYXS6NN2","status":"pending"}
HTTP_STATUS=202

Após 5s — GET http://localhost:3003/api/tickets/mine (filtrado por evt_wppr524w):
[
  { "ticketId": "tkt_p7f3yi7svyk2", "code": "BYXS6NN2", "status": "confirmed", "priceCents": 15000 },
  { "ticketId": "tkt_sbq1m6ef7rz0", "code": "B9S4PTSE", "status": "confirmed", "priceCents": 10000 },
  { "ticketId": "tkt_fgu09lkfxj02", "code": "38CXTHHC", "status": "declined",  "priceCents": 10000 },
  { "ticketId": "tkt_d9xjt2o73mgb", "code": "CYJBZ2FF", "status": "confirmed", "priceCents": 10000 }
]
```

4. **Checagens adicionais de guarda de acesso e isolamento de participante:**
```text
Visitante (sem sessão):
  GET  /api/tickets/mine                       -> 401 {"error":"unauthorized","message":"Autenticação obrigatória."}
  POST /api/events/evt_wppr524w/purchases      -> 401 {"error":"unauthorized","message":"Autenticação obrigatória."}
Organizador A:
  GET  /api/tickets/mine                       -> 403 {"error":"forbidden","message":"Acesso restrito a participantes."}
  POST /api/events/evt_wppr524w/purchases      -> 403 {"error":"forbidden","message":"Acesso restrito a participantes."}
Outro participante (participante@catraca.local):
  GET  /api/tickets/mine                       -> 200 [] (isolamento entre participantes preservado)
```

---

### `F03-C5` — Gates automatizados da feature passando — **PASS**

```text
Comando: ./scripts/gates.sh
Exit code: 0

[gates] 1/4 Typecheck...
  @catraca/server: tsc -p tsconfig.test.json --noEmit -> OK
  @catraca/web:    tsc --noEmit                      -> OK
[gates] 2/4 Lint...
  @catraca/server: eslint src tests -> OK
  @catraca/web:    eslint src       -> OK
[gates] 3/4 Build...
  @catraca/web:    vite build (dist/assets/index-B3O4llbA.js) -> OK (428ms)
  @catraca/server: tsc -p tsconfig.json                       -> OK
[gates] 4/4 Testes automatizados contra PostgreSQL...
  ✓ tests/f03-ticketing.test.ts (7 tests) 4420ms
  ✓ tests/f01-auth.test.ts (10 tests) 568ms
  ✓ tests/f02-events.test.ts (7 tests) 262ms
  ✓ tests/health.test.ts (1 test) 129ms

  Test Files  4 passed (4)
       Tests  25 passed (25)
    Duration  6.10s

[gates] Todos os gates passaram!
```

---

## 4. Verificação de Cobertura PRD → Contrato

| Critério PRD | Descrição Resumida | Itens de Contrato | Status |
| :--- | :--- | :--- | :---: |
| `F03-AC1` (R05, R06) | Cartão 16 dígitos obrigatório, compra nasce `pending`, ocupa vaga imediatamente sem aguardar gateway | `F03-C1`, `F03-C2`, `F03-C5` | **PASS** |
| `F03-AC2` (R08) | Gateway simulado aprova `0001`/`0003` e recusa `0002`/`0004`/outros liberando vaga na recusa | `F03-C1`, `F03-C2`, `F03-C5` | **PASS** |
| `F03-AC3` (R07) | Esgotado exibe `Ingressos esgotados` e retorna `409 sold_out`; compras simultâneas jamais excedem lotação | `F03-C3`, `F03-C5` | **PASS** |
| `F03-AC4` (R09) | "Meus ingressos" lista ingressos do participante com nome do evento, rótulo de status em português e código único | `F03-C1`, `F03-C5` | **PASS** |
| `F03-AC5` (R03) | Cada ingresso persiste snapshot `price_cents` vigente no momento da compra; reajustes posteriores não alteram ingressos emitidos | `F03-C4`, `F03-C5` | **PASS** |
| `CF-02` (`F01 → F03`) | Participante recém-cadastrado compra ingresso e o vê vinculado à própria conta em "Meus ingressos" | `F03-C1`, `F03-C5` | **PASS** |
| `CF-03` (`F02 → F03`) | Compras apenas em `published`, snapshot de preço, desconto em `availableSeats` e bloqueio de redução de `capacity` abaixo de vagas ocupadas | `F03-C4`, `F03-C5` | **PASS** |
