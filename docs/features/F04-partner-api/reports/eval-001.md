# Relatório de Avaliação Independente — F04 (`partner-api`)

- **Feature:** `F04` — API de Parceiros (`partner-api`)
- **Data da Avaliação (ISO-8601):** `2026-12-30T22:22:18Z`
- **Branch Avaliada:** `feat/f04-partner-api`
- **Commit Avaliado (SHA completo):** `b98b4bdcf34b06eb462efdc0800f366473ea7513` (`b98b4bd`)
- **Ferramenta & Modelo:** `Antigravity — feature-evaluator subagent (Gemini)`
- **Ambiente de Execução:** Containerizado (`CATRACA_PROJECT=catraca-eval-f04 CATRACA_PORT=3004 ./scripts/up.sh`, gateway simulado padrão, `$KEY=catraca-partner-key-dev-2026`) + `CATRACA_TEST_DB_PORT=55604 ./scripts/gates.sh`
- **Veredicto Geral:** **`APPROVED`** (6/6 itens de contrato `PASS`)

---

## 1. Resumo por Item de Contrato

| Item | Descrição | Veredicto | Evidência Principal |
| :--- | :--- | :---: | :--- |
| `F04-C1` | Autenticação `X-Api-Key` obrigatória nas 3 rotas (CF-04) | **PASS** | Todas as 6 requisições (sem chave e com `X-Api-Key: errada` em `GET /api/partner/events`, `POST /api/partner/events/evt_any/purchases` e `GET /api/partner/tickets/tkt_any`) responderam `401` com corpo exato `{"error":"unauthorized"}` (inclusive antes da validação de payload no `POST`). |
| `F04-C2` | Listagem `GET /api/partner/events` respeita rascunho/publicado e `availableSeats` (R02, R05, CF-05) | **PASS** | Eventos `draft` (`evt_vnpy6tom`, `evt_pjpc01o5`) ausentes (`[]`); após publicar `evt_pjpc01o5`, apareceu apenas o publicado com chaves exatas `{ id, name, startsAt, priceCents, availableSeats }` e `availableSeats` refletindo compras em tempo real (`2 → 1 → 0`). |
| `F04-C3` | Ordem exata de validação na compra (`422 → 404 → 409 → 202`) (R06, R07, CF-05) | **PASS** | Evento inexistente com `"cardNumber":"123"` (bem como e-mail inválido, `buyerEmail` ausente, cartão alfanumérico e JSON malformado) → `422 {"error":"invalid_request"}`; corpo válido em evento inexistente e em `draft` → `404 {"error":"event_not_available"}`; compra válida com vaga → `202 {"ticketId":"tkt_bal3m1eveq11","code":"LE8LSUD3","status":"pending"}`; esgotado → `409 {"error":"sold_out"}`. |
| `F04-C4` | Consulta de ingresso de qualquer canal e `404 ticket_not_found` (CF-06) | **PASS** | `GET /api/partner/tickets/tkt_bal3m1eveq11` (API) e `GET /api/partner/tickets/tkt_3nxlh6qx7n5l` (Vitrine) retornaram `200` com chaves exatas `{ ticketId, code, eventId, status, checkedIn }` (`pending` inicialmente e `confirmed` após 6s); `tkt_inexistente` retornou `404 {"error":"ticket_not_found"}`. |
| `F04-C5` | Concorrência 30 compras simultâneas em lotação 5 (2 rodadas) (R07, CF-06) | **PASS** | Rodada 1 (`evt_0fnov3m5`) e Rodada 2 (`evt_bg501r30`) com `seq 30 \| xargs -P 30` retornaram exatamente `5 × 202` e `25 × 409` em ambas; em 6s (<10s), ambos com `availableSeats: 0` e 5 ingressos `confirmed` de códigos únicos. |
| `F04-C6` | Gates automatizados da feature passando | **PASS** | `CATRACA_TEST_DB_PORT=55604 ./scripts/gates.sh` encerrou com exit code `0`: typecheck, lint, build e 5 arquivos / 34 testes passando contra PostgreSQL real, incluindo `tests/f04-partner-api.test.ts` (9/9 verde). |

---

## 2. Pré-requisitos de Ambiente & Limpeza

### 2.1 Subida e Health Check
```text
Comando: CATRACA_PROJECT=catraca-eval-f04 CATRACA_PORT=3004 ./scripts/up.sh
Saída final:
  Catraca no ar em http://localhost:3004 (seed carregada, gateway simulado).

GET http://localhost:3004/health
{"status":"ok","gatewayMode":"simulated"}
HTTP 200
```

### 2.2 Derrubada e Verificação de Porta Fechada
```text
Comando: CATRACA_PROJECT=catraca-eval-f04 ./scripts/down.sh
Saída:
  Derrubando Catraca (runtime=apple-container, project=catraca-eval-f04)...
  Catraca derrubada com sucesso.

Verificação da porta 3004:
  curl -s --max-time 2 http://localhost:3004/health
  PORT_3004_CLOSED
```

---

## 3. Evidências Detalhadas por Item

### `F04-C1` — Autenticação `X-Api-Key` obrigatória nas 3 rotas (CF-04) — **PASS**

```text
=== F04-C1.1: GET /api/partner/events (sem X-Api-Key) ===
curl -s -w "\nHTTP %{http_code}\n" http://localhost:3004/api/partner/events
{"error":"unauthorized"}
HTTP 401

=== F04-C1.2: GET /api/partner/events (X-Api-Key: errada) ===
curl -s -w "\nHTTP %{http_code}\n" -H "X-Api-Key: errada" http://localhost:3004/api/partner/events
{"error":"unauthorized"}
HTTP 401

=== F04-C1.3: POST /api/partner/events/evt_any/purchases (sem X-Api-Key, corpo inválido) ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"cardNumber":"123"}' http://localhost:3004/api/partner/events/evt_any/purchases
{"error":"unauthorized"}
HTTP 401

=== F04-C1.4: POST /api/partner/events/evt_any/purchases (X-Api-Key: errada, corpo válido) ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: errada" \
  -d '{"buyerEmail":"a@b.com","cardNumber":"4000000000000001"}' http://localhost:3004/api/partner/events/evt_any/purchases
{"error":"unauthorized"}
HTTP 401

=== F04-C1.5: GET /api/partner/tickets/tkt_any (sem X-Api-Key) ===
curl -s -w "\nHTTP %{http_code}\n" http://localhost:3004/api/partner/tickets/tkt_any
{"error":"unauthorized"}
HTTP 401

=== F04-C1.6: GET /api/partner/tickets/tkt_any (X-Api-Key: errada) ===
curl -s -w "\nHTTP %{http_code}\n" -H "X-Api-Key: errada" http://localhost:3004/api/partner/tickets/tkt_any
{"error":"unauthorized"}
HTTP 401
```

---

### `F04-C2` — Listagem `GET /api/partner/events` respeita rascunho/publicado e `availableSeats` (R02, R05, CF-05) — **PASS**

```text
=== Login como Organizador A ===
POST http://localhost:3004/api/auth/login
{"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP 200

=== Criação de 2 eventos em draft ===
E_DRAFT (evt_vnpy6tom):
{"id":"evt_vnpy6tom","organizerId":"usr_org_a","name":"Evento Rascunho F04","startsAt":"2028-05-10T21:00:00.000Z","location":"Bar Central","capacity":10,"priceCents":5000,"status":"draft","occupiedSeats":0,"availableSeats":10,"cancelledAt":null,"createdAt":"2026-12-30T22:21:03.495Z","updatedAt":"2026-12-30T22:21:03.495Z"}

E_PUB (evt_pjpc01o5, capacity=2):
{"id":"evt_pjpc01o5","organizerId":"usr_org_a","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","location":"Casa de Shows","capacity":2,"priceCents":7500,"status":"draft","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:21:03.799Z","updatedAt":"2026-12-30T22:21:03.799Z"}

=== GET /api/partner/events ANTES de publicar (ambos em draft ausentes) ===
curl -s -w "\nHTTP %{http_code}\n" -H "X-Api-Key: catraca-partner-key-dev-2026" http://localhost:3004/api/partner/events
[]
HTTP 200

=== Publicação de evt_pjpc01o5 ===
POST http://localhost:3004/api/organizer/events/evt_pjpc01o5/publish
{"id":"evt_pjpc01o5","organizerId":"usr_org_a","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","location":"Casa de Shows","capacity":2,"priceCents":7500,"status":"published","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:21:03.799Z","updatedAt":"2026-12-30T22:21:03.947Z"}
HTTP 200

=== GET /api/partner/events APÓS publicar (apenas publicado presente, chaves exatas) ===
curl -s -H "X-Api-Key: catraca-partner-key-dev-2026" http://localhost:3004/api/partner/events
[{"id":"evt_pjpc01o5","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","priceCents":7500,"availableSeats":2}]
count: 1 keys: [ 'availableSeats,id,name,priceCents,startsAt' ]
```

---

### `F04-C3` — Ordem exata de validação na compra (`422 → 404 → 409 → 202`) (R06, R07, CF-05) — **PASS**

```text
=== 1) Evento inexistente + cardNumber inválido ("123") -> 422 invalid_request ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: catraca-partner-key-dev-2026" \
  -d '{"buyerEmail":"a@b.com","cardNumber":"123"}' http://localhost:3004/api/partner/events/inexistente/purchases
{"error":"invalid_request"}
HTTP 422

=== 1b) Checagens adicionais de 422 em evento inexistente ===
-- buyerEmail inválido ("not-an-email"):
{"error":"invalid_request"}
HTTP 422
-- buyerEmail ausente:
{"error":"invalid_request"}
HTTP 422
-- cardNumber não numérico (16 chars "400000000000000a"):
{"error":"invalid_request"}
HTTP 422
-- JSON malformado ("{bad json"):
{"error":"invalid_request"}
HTTP 422

=== 2a) Evento inexistente + corpo válido -> 404 event_not_available ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: catraca-partner-key-dev-2026" \
  -d '{"buyerEmail":"a@b.com","cardNumber":"4000000000000001"}' http://localhost:3004/api/partner/events/inexistente/purchases
{"error":"event_not_available"}
HTTP 404

=== 2b) Evento draft (evt_vnpy6tom) + corpo válido -> 404 event_not_available ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: catraca-partner-key-dev-2026" \
  -d '{"buyerEmail":"a@b.com","cardNumber":"4000000000000001"}' http://localhost:3004/api/partner/events/evt_vnpy6tom/purchases
{"error":"event_not_available"}
HTTP 404

=== 3) Compra válida com vaga em evt_pjpc01o5 -> 202 pending ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: catraca-partner-key-dev-2026" \
  -d '{"buyerEmail":"parceiro.buyer@example.com","cardNumber":"4000000000000001"}' http://localhost:3004/api/partner/events/evt_pjpc01o5/purchases
{"ticketId":"tkt_bal3m1eveq11","code":"LE8LSUD3","status":"pending"}
HTTP 202

GET /api/partner/events após 1ª compra (availableSeats caiu de 2 -> 1):
[{"id":"evt_pjpc01o5","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","priceCents":7500,"availableSeats":1}]

=== 4) Compra da 2ª vaga pela Vitrine (Participante) -> esgota evento ===
POST http://localhost:3004/api/events/evt_pjpc01o5/purchases  {"cardNumber":"4000000000000001"}
{"ticketId":"tkt_3nxlh6qx7n5l","code":"K9JRFB43","status":"pending"}
HTTP 202

GET /api/partner/events após 2ª compra (availableSeats = 0):
[{"id":"evt_pjpc01o5","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","priceCents":7500,"availableSeats":0}]

=== 5) Nova compra válida em evento esgotado -> 409 sold_out ===
curl -s -w "\nHTTP %{http_code}\n" -X POST -H "Content-Type: application/json" -H "X-Api-Key: catraca-partner-key-dev-2026" \
  -d '{"buyerEmail":"tarde@example.com","cardNumber":"4000000000000001"}' http://localhost:3004/api/partner/events/evt_pjpc01o5/purchases
{"error":"sold_out"}
HTTP 409
```

---

### `F04-C4` — Consulta de ingresso de qualquer canal e `404 ticket_not_found` (CF-06) — **PASS**

```text
=== Consulta imediata (status pending) ===
GET http://localhost:3004/api/partner/tickets/tkt_bal3m1eveq11 (canal partner):
{"ticketId":"tkt_bal3m1eveq11","code":"LE8LSUD3","eventId":"evt_pjpc01o5","status":"pending","checkedIn":false}
HTTP 200

GET http://localhost:3004/api/partner/tickets/tkt_3nxlh6qx7n5l (canal web/vitrine):
{"ticketId":"tkt_3nxlh6qx7n5l","code":"K9JRFB43","eventId":"evt_pjpc01o5","status":"pending","checkedIn":false}
HTTP 200

=== Após 6s (gateway simulado 0001 = 2–5s) ===
GET http://localhost:3004/api/partner/tickets/tkt_bal3m1eveq11 (API de Parceiros):
{"ticketId":"tkt_bal3m1eveq11","code":"LE8LSUD3","eventId":"evt_pjpc01o5","status":"confirmed","checkedIn":false}
HTTP 200
keys: checkedIn,code,eventId,status,ticketId

GET http://localhost:3004/api/partner/tickets/tkt_3nxlh6qx7n5l (Vitrine / web):
{"ticketId":"tkt_3nxlh6qx7n5l","code":"K9JRFB43","eventId":"evt_pjpc01o5","status":"confirmed","checkedIn":false}
HTTP 200
keys: checkedIn,code,eventId,status,ticketId

=== Consulta de ingresso inexistente ===
curl -s -w "\nHTTP %{http_code}\n" -H "X-Api-Key: catraca-partner-key-dev-2026" http://localhost:3004/api/partner/tickets/tkt_inexistente
{"error":"ticket_not_found"}
HTTP 404
```

---

### `F04-C5` — Concorrência 30 compras simultâneas em lotação 5 (2 rodadas) (R07, CF-06) — **PASS**

```text
Eventos criados e publicados (capacity=5 cada):
  E4 = evt_0fnov3m5 ("Concorrencia E4")
  E5 = evt_bg501r30 ("Concorrencia E5")

=== Rodada 1 (E4 = evt_0fnov3m5): seq 30 | xargs -P 30 ===
   5 202
  25 409

=== Rodada 2 (E5 = evt_bg501r30): seq 30 | xargs -P 30 ===
   5 202
  25 409

=== Após 6s (<10s) — GET /api/partner/events ===
[
  {"id":"evt_pjpc01o5","name":"Show Publicado F04","startsAt":"2028-06-15T21:00:00.000Z","priceCents":7500,"availableSeats":0},
  {"id":"evt_0fnov3m5","name":"Concorrencia E4","startsAt":"2028-07-01T21:00:00.000Z","priceCents":4000,"availableSeats":0},
  {"id":"evt_bg501r30","name":"Concorrencia E5","startsAt":"2028-07-02T21:00:00.000Z","priceCents":4500,"availableSeats":0}
]

=== 5 ingressos confirmados de E4 (evt_0fnov3m5) ===
{"ticketId":"tkt_52qhcavgpdej","code":"3PZ455XA","eventId":"evt_0fnov3m5","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_q8x2odogdoxa","code":"UM8X54W4","eventId":"evt_0fnov3m5","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_vxrdw6g0dtds","code":"FJSMDXAB","eventId":"evt_0fnov3m5","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_gm1d4nkkah1o","code":"TNZ4SXHG","eventId":"evt_0fnov3m5","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_h232uxd7im2c","code":"TCYYNQC2","eventId":"evt_0fnov3m5","status":"confirmed","checkedIn":false}

=== 5 ingressos confirmados de E5 (evt_bg501r30) ===
{"ticketId":"tkt_t0r9jazq2cy7","code":"ATWHFHC9","eventId":"evt_bg501r30","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_lcljwaukfgx5","code":"NEJX6XWB","eventId":"evt_bg501r30","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_3k6qu1ryu4t6","code":"QBSTVLQC","eventId":"evt_bg501r30","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_snk31j91p45n","code":"HQ8LNY4J","eventId":"evt_bg501r30","status":"confirmed","checkedIn":false}
{"ticketId":"tkt_eg9ue6zdg2np","code":"9BVZX25E","eventId":"evt_bg501r30","status":"confirmed","checkedIn":false}
```

---

### `F04-C6` — Gates automatizados da feature passando — **PASS**

```text
Comando: CATRACA_TEST_DB_PORT=55604 ./scripts/gates.sh
Exit code: 0

[gates] 1/4 Typecheck...
  @catraca/server: tsc -p tsconfig.test.json --noEmit -> OK
  @catraca/web:    tsc --noEmit                      -> OK
[gates] 2/4 Lint...
  @catraca/server: eslint src tests -> OK
  @catraca/web:    eslint src       -> OK
[gates] 3/4 Build...
  @catraca/web:    vite build (dist/assets/index-B3O4llbA.js) -> OK (446ms)
  @catraca/server: tsc -p tsconfig.json                       -> OK
[gates] 4/4 Testes automatizados contra PostgreSQL...
  ✓ tests/f03-ticketing.test.ts (7 tests) 5646ms
  ✓ tests/f04-partner-api.test.ts (9 tests) 1611ms
  ✓ tests/f01-auth.test.ts (10 tests) 580ms
  ✓ tests/f02-events.test.ts (7 tests) 273ms
  ✓ tests/health.test.ts (1 test) 133ms

  Test Files  5 passed (5)
       Tests  34 passed (34)
    Duration  9.18s

[gates] Todos os gates passaram!
```

---

## 4. Verificação de Cobertura PRD → Contrato

| Critério PRD | Descrição Resumida | Itens de Contrato | Status |
| :--- | :--- | :--- | :---: |
| `F04-AC1` | As 3 rotas respondem conforme o contrato fixo e retornam `401 {"error":"unauthorized"}` sem chave ou com chave inválida | `F04-C1`, `F04-C2`, `F04-C6` | **PASS** |
| `F04-AC2` | `POST /api/partner/events/:eventId/purchases` valida erros na ordem exata (`422 invalid_request` → `404 event_not_available` → `409 sold_out`) e responde `202` com `pending` | `F04-C3`, `F04-C6` | **PASS** |
| `F04-AC3` (R07) | Sob rajadas de 30 compras simultâneas em evento novo de lotação 5 (2 rodadas), retorna exatamente `5×202` e `25×409`, confirmando 5 ingressos e `availableSeats: 0` | `F04-C5`, `F04-C6` | **PASS** |
| `F04-AC4` | `GET /api/partner/tickets/:ticketId` consulta ingressos comprados pela API e pela vitrine e retorna `404 {"error":"ticket_not_found"}` para IDs inexistentes | `F04-C4`, `F04-C6` | **PASS** |
| `CF-04` (`F01 → F04`) | Todas as 3 rotas `/api/partner/*` reutilizam `requirePartnerApiKey` e respondem `401 {"error":"unauthorized"}` sem chave ou com chave incorreta | `F04-C1`, `F04-C6` | **PASS** |
| `CF-05` (`F02 → F04`) | `GET /api/partner/events` lista apenas eventos publicados não cancelados com `availableSeats` real; compra em rascunho ou inexistente retorna `404 {"error":"event_not_available"}` | `F04-C2`, `F04-C3`, `F04-C6` | **PASS** |
| `CF-06` (`F03 → F04`) | Compra via API aciona o mesmo motor transacional (`FOR UPDATE`) e gateway assíncrono da vitrine (30×5 → `5×202` e `25×409`); `GET /api/partner/tickets/:id` retorna status e `checkedIn` de ingressos da API e da vitrine | `F04-C4`, `F04-C5`, `F04-C6` | **PASS** |
