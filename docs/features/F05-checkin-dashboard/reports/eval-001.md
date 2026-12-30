# Relatório de Avaliação — F05: Check-in & Painel do Evento (`eval-001`)

| Campo | Valor |
| :--- | :--- |
| **Feature** | `F05` — Check-in & Painel do Evento (`checkin-dashboard`) |
| **Branch** | `feat/f05-checkin-dashboard` |
| **Evaluated Commit SHA** | `3fe102ad403c07bca515997fb7d04d3bf903b1a7` (`3fe102a`) |
| **Evaluation Date (ISO-8601)** | `2026-12-30T22:23:29Z` |
| **Tool & Model** | `Antigravity — feature-evaluator subagent (Gemini)` |
| **Runtime Avaliado** | `CATRACA_PROJECT=catraca-eval-f05 CATRACA_PORT=3005 ./scripts/up.sh` (Apple Container + PostgreSQL 17, gateway simulado) |
| **Overall Verdict** | **APPROVED** |

---

## 1. Resumo por Item do Contrato

| Item | Descrição | Regras / Critérios | Veredito |
| :--- | :--- | :--- | :--- |
| `F05-C1` | Todas as 5 mensagens exatas e precedência do check-in | R10, `F05-AC1`, `CF-08` | **PASS** |
| `F05-C2` | Painel R12 com receita histórica e vendas da Vitrine + API | R03, R05, R12, `F05-AC2`, `F05-AC3`, `CF-09` | **PASS** |
| `F05-C3` | Isolamento de acesso no check-in e painel | R13, `F05-AC3`, `CF-07` | **PASS** |
| `F05-C4` | Gates automatizados da feature passando (`./scripts/gates.sh`) | `F05-AC1..AC3`, `CF-07..CF-09` | **PASS** |

---

## 2. Pré-requisitos de Ambiente

- Branch verificada: `feat/f05-checkin-dashboard`
- Commit verificado antes da avaliação: `3fe102ad403c07bca515997fb7d04d3bf903b1a7` (`3fe102a`)
- Ambiente subido com `CATRACA_PROJECT=catraca-eval-f05 CATRACA_PORT=3005 ./scripts/up.sh`:
  - `Catraca no ar em http://localhost:3005 (seed carregada, gateway simulado).`
- Health check:
  ```text
  $ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3005/health
  {"status":"ok","gatewayMode":"simulated"}
  HTTP_STATUS:200
  ```

---

## 3. Evidências Brutas por Item

### `F05-C1` — Todas as 5 mensagens exatas e precedência do check-in (R10, CF-08) — **PASS**

#### Setup ao vivo
- Logins realizados (`HTTP 200`):
  - Organizador A (`usr_org_a`), Organizador B (`usr_org_b`), Participante (`usr_part_1`).
- Organizador A criou e publicou `E1` (`evt_e4qizyog`, `capacity: 2`, `priceCents: 10000`).
- Organizador B criou e publicou `E2` (`evt_s1v9zh9i`, `capacity: 5`, `priceCents: 5000`).
- Participante comprou:
  - `C1` (`LGNM8K9C`) em `E1` com cartão `4111111111110001` → `confirmed` após gateway simulado (2–5s).
  - `C2` (`VARGGCFX`) em `E1` com cartão `4111111111110002` → inicialmente `pending`, depois `declined`.
  - `C3` (`2LJU6FC4`) em `E2` com cartão `4111111111110001` → `confirmed`.

#### Resultados de `POST /api/organizer/events/$E1/check-in` (Organizador A)

```text
# 0. C2 enquanto ainda pending -> Ingresso não confirmado
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"VARGGCFX"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":false,"message":"Ingresso não confirmado"}
HTTP_STATUS:200

# 1. C1 (confirmado de E1, 1ª vez) -> Entrada liberada
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"LGNM8K9C"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":true,"message":"Entrada liberada"}
HTTP_STATUS:200

# 2. C1 (confirmado de E1, 2ª vez) -> Ingresso já utilizado
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"LGNM8K9C"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":false,"message":"Ingresso já utilizado"}
HTTP_STATUS:200

# 3. C2 (declined em E1) -> Ingresso não confirmado
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"VARGGCFX"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":false,"message":"Ingresso não confirmado"}
HTTP_STATUS:200

# 4. ZZZZZZZZ (inexistente) -> Ingresso inválido para este evento
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"ZZZZZZZZ"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":false,"message":"Ingresso inválido para este evento"}
HTTP_STATUS:200

# 5. C3 (confirmado, mas pertencente ao evento E2 do Organizador B) -> Ingresso inválido para este evento
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"2LJU6FC4"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"allowed":false,"message":"Ingresso inválido para este evento"}
HTTP_STATUS:200
```

#### Precedência em evento cancelado (`EC = evt_drgzrm64`, ingresso próprio `CC = DNRGNM8N`)
Após marcar `UPDATE events SET status = 'cancelled' WHERE id = 'evt_drgzrm64'` via PostgreSQL do container (`catraca-eval-f05-db`):

```text
# 6a. Código válido do próprio evento cancelado -> Evento cancelado
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"DNRGNM8N"}' http://localhost:3005/api/organizer/events/evt_drgzrm64/check-in
{"allowed":false,"message":"Evento cancelado"}
HTTP_STATUS:200

# 6b. Código inexistente em evento cancelado -> Ingresso inválido para este evento (precedência passo 1 > passo 2)
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"ZZZZZZZZ"}' http://localhost:3005/api/organizer/events/evt_drgzrm64/check-in
{"allowed":false,"message":"Ingresso inválido para este evento"}
HTTP_STATUS:200

# 6c. Código de outro evento (C1 de E1) em evento cancelado -> Ingresso inválido para este evento
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"LGNM8K9C"}' http://localhost:3005/api/organizer/events/evt_drgzrm64/check-in
{"allowed":false,"message":"Ingresso inválido para este evento"}
HTTP_STATUS:200

# 6d. Código próprio já marcado como refunded em evento cancelado -> Evento cancelado (precedência passo 2 > passo 3)
$ container exec catraca-eval-f05-db psql -U catraca -d catraca -c "UPDATE tickets SET status = 'refunded' WHERE code = 'DNRGNM8N';"
UPDATE 1
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"DNRGNM8N"}' http://localhost:3005/api/organizer/events/evt_drgzrm64/check-in
{"allowed":false,"message":"Evento cancelado"}
HTTP_STATUS:200

# 6e. Painel do evento cancelado com 1 ingresso refunded
$ curl -sS -b orgA.txt http://localhost:3005/api/organizer/events/evt_drgzrm64/dashboard
{"confirmed":0,"pending":0,"checkedIn":0,"availableSeats":0,"revenueCents":0,"refunded":1}
HTTP_STATUS:200
```

Todas as 5 mensagens literais de **R10** e a ordem estrita de precedência foram confirmadas sem desvios.

---

### `F05-C2` — Painel R12 com receita histórica e vendas da Vitrine + API (R03, R05, R12, CF-09) — **PASS**

#### Receita histórica em `E1` (`evt_e4qizyog`)
1. Confirmados 2 ingressos a `R$ 100,00` (`10000` centavos): `C1` (`LGNM8K9C`, com check-in) e `C4` (`ZYKSASY3`).
2. Evento `E1` editado via `PATCH /api/organizer/events/evt_e4qizyog` para `capacity: 3` e `priceCents: 15000` (`HTTP 200`, `occupiedSeats: 2`, `availableSeats: 1`).
3. Comprado 3º ingresso `C5` (`4MHHN3D7`) a `R$ 150,00` (`15000` centavos):
   - Enquanto `C5` estava `pending`:
     ```text
     {"confirmed":2,"pending":1,"checkedIn":1,"availableSeats":0,"revenueCents":20000,"refunded":0}
     HTTP_STATUS:200
     ```
   - Após confirmação de `C5`:
     ```text
     $ curl -sS -b orgA.txt http://localhost:3005/api/organizer/events/evt_e4qizyog/dashboard
     {"confirmed":3,"pending":0,"checkedIn":1,"availableSeats":0,"revenueCents":35000,"refunded":0}
     HTTP_STATUS:200
     ```

#### Persistência em banco e consulta do participante (`checkedIn: true` e snapshot `price_cents`)
```text
$ container exec catraca-eval-f05-db psql -U catraca -d catraca -c "SELECT code, status, checked_in, checked_in_at IS NOT NULL AS has_checked_in_at, price_cents, channel FROM tickets WHERE event_id = 'evt_e4qizyog' ORDER BY created_at;"
   code   |  status   | checked_in | has_checked_in_at | price_cents | channel 
----------+-----------+------------+-------------------+-------------+---------
 LGNM8K9C | confirmed | t          | t                 |       10000 | web
 VARGGCFX | declined  | f          | f                 |       10000 | web
 ZYKSASY3 | confirmed | f          | f                 |       10000 | web
 4MHHN3D7 | confirmed | f          | f                 |       15000 | web
(4 rows)

# GET /api/tickets/mine (filtrado para evt_e4qizyog)
{"code":"4MHHN3D7","status":"confirmed","checkedIn":false,"priceCents":15000}
{"code":"ZYKSASY3","status":"confirmed","checkedIn":false,"priceCents":10000}
{"code":"VARGGCFX","status":"declined","checkedIn":false,"priceCents":10000}
{"code":"LGNM8K9C","status":"confirmed","checkedIn":true,"priceCents":10000}
```

#### Consolidação de canais `web` + `partner` e edge cases de código
Em evento adicional `EM` (`capacity: 3`, 1 ingresso `channel='web'` confirmado a `10000` + 1 ingresso `channel='partner'` confirmado a `12000`, código `PRTNR001`):
```text
# Check-in de ingresso de parceiro com espaços nas extremidades (trim)
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"  PRTNR001  "}' http://localhost:3005/api/organizer/events/$EM/check-in
{"allowed":true,"message":"Entrada liberada"}
HTTP_STATUS:200

# Código vazio / apenas espaços
$ curl -sS -b orgA.txt -H "Content-Type: application/json" -d '{"code":"   "}' http://localhost:3005/api/organizer/events/$EM/check-in
{"allowed":false,"message":"Ingresso inválido para este evento"}
HTTP_STATUS:200

# Painel consolidando web (10000) + partner (12000, checked in)
$ curl -sS -b orgA.txt http://localhost:3005/api/organizer/events/$EM/dashboard
{"confirmed":2,"pending":0,"checkedIn":1,"availableSeats":1,"revenueCents":22000,"refunded":0}
HTTP_STATUS:200
```

#### Verificação da UI (`/organizer/events/:eventId` e bundle compilado)
```text
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3005/organizer/events/evt_e4qizyog
HTTP_STATUS:200 (index.html servindo /assets/index-kPSRu83q.js)

UI_LABEL_FOUND: Confirmados
UI_LABEL_FOUND: Pendentes
UI_LABEL_FOUND: Check-ins
UI_LABEL_FOUND: Vagas disponíveis
UI_LABEL_FOUND: Receita
UI_LABEL_FOUND: Estornados
UI_LABEL_FOUND: Validar entrada
UI_LABEL_FOUND: Painel do Evento
```

---

### `F05-C3` — Isolamento de acesso no check-in e painel (R13, CF-07) — **PASS**

Todas as requisições abaixo foram feitas contra `E1` (`evt_e4qizyog`, de propriedade do Organizador A), utilizando no check-in um ingresso confirmado válido e ainda não utilizado (`ZYKSASY3`):

```text
# Organizador B -> GET dashboard
$ curl -sS -b orgB.txt http://localhost:3005/api/organizer/events/evt_e4qizyog/dashboard
{"error":"event_not_found"}
HTTP_STATUS:404

# Organizador B -> POST check-in
$ curl -sS -b orgB.txt -H "Content-Type: application/json" -d '{"code":"ZYKSASY3"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"error":"event_not_found"}
HTTP_STATUS:404

# Participante -> GET dashboard
$ curl -sS -b part.txt http://localhost:3005/api/organizer/events/evt_e4qizyog/dashboard
{"error":"forbidden","message":"Acesso negado."}
HTTP_STATUS:403

# Participante -> POST check-in
$ curl -sS -b part.txt -H "Content-Type: application/json" -d '{"code":"ZYKSASY3"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"error":"forbidden","message":"Acesso negado."}
HTTP_STATUS:403

# Visitante (sem autenticação) -> GET dashboard
$ curl -sS http://localhost:3005/api/organizer/events/evt_e4qizyog/dashboard
{"error":"unauthorized","message":"Autenticação obrigatória."}
HTTP_STATUS:401

# Visitante (sem autenticação) -> POST check-in
$ curl -sS -H "Content-Type: application/json" -d '{"code":"ZYKSASY3"}' http://localhost:3005/api/organizer/events/evt_e4qizyog/check-in
{"error":"unauthorized","message":"Autenticação obrigatória."}
HTTP_STATUS:401
```

#### Verificação de integridade pós-tentativas (zero vazamento e zero mutação de estado)
```text
$ container exec catraca-eval-f05-db psql -U catraca -d catraca -c "SELECT code, status, checked_in FROM tickets WHERE code = 'ZYKSASY3';"
   code   |  status   | checked_in 
----------+-----------+------------
 ZYKSASY3 | confirmed | f
(1 row)

$ curl -sS -b orgA.txt http://localhost:3005/api/organizer/events/evt_e4qizyog/dashboard
{"confirmed":3,"pending":0,"checkedIn":1,"availableSeats":0,"revenueCents":35000,"refunded":0}
HTTP_STATUS:200
```

---

### `F05-C4` — Gates automatizados da feature passando — **PASS**

Executado `CATRACA_TEST_DB_PORT=55605 ./scripts/gates.sh` em `/Users/wilson/Projects/fullcycle/pos-IA/desafios-wilson/catraca-wt-f05`:

```text
[gates] 1/4 Typecheck...
> @catraca/server@1.0.0 typecheck -> tsc -p tsconfig.test.json --noEmit (OK)
> @catraca/web@1.0.0 typecheck -> tsc --noEmit (OK)

[gates] 2/4 Lint...
> @catraca/server@1.0.0 lint -> eslint src tests (OK)
> @catraca/web@1.0.0 lint -> eslint src (OK)

[gates] 3/4 Build...
> @catraca/web@1.0.0 build -> vite build (✓ 52 modules transformed, built in 488ms)
> @catraca/server@1.0.0 build -> tsc -p tsconfig.json (OK)

[gates] 4/4 Testes automatizados contra PostgreSQL...
 ✓ tests/f03-ticketing.test.ts (7 tests) 6231ms
 ✓ tests/f05-checkin-dashboard.test.ts (6 tests) 2207ms
 ✓ tests/f01-auth.test.ts (10 tests) 591ms
 ✓ tests/f02-events.test.ts (7 tests) 284ms
 ✓ tests/health.test.ts (1 test) 132ms

 Test Files  5 passed (5)
      Tests  31 passed (31)
   Duration  10.34s

[gates] Todos os gates passaram!
Command exited with code 0.
```

---

## 4. Verificação de Cobertura PRD → Contrato

| Critério no PRD | Regras | Itens do Contrato | Status |
| :--- | :--- | :--- | :--- |
| `F05-AC1` | R10 | `F05-C1`, `F05-C4` | **Coberto & PASS** |
| `F05-AC2` | R03, R05, R12 | `F05-C2`, `F05-C4` | **Coberto & PASS** |
| `F05-AC3` | R04, R12, R13 | `F05-C2`, `F05-C3`, `F05-C4` | **Coberto & PASS** |
| `CF-07` (`F01 → F05`) | R13 | `F05-C3`, `F05-C4` | **Coberto & PASS** |
| `CF-08` (`F02 → F05`) | R04, R10 | `F05-C1`, `F05-C4` | **Coberto & PASS** |
| `CF-09` (`F03 → F05`) | R03, R10, R12 | `F05-C2`, `F05-C4` | **Coberto & PASS** |

---

## 5. Limpeza de Ambiente (Teardown)

```text
$ CATRACA_PROJECT=catraca-eval-f05 ./scripts/down.sh
Derrubando Catraca (runtime=apple-container, project=catraca-eval-f05)...
Catraca derrubada com sucesso.

$ curl -sS --max-time 2 http://localhost:3005/health
curl: (7) Failed to connect to localhost port 3005 after 0 ms: Couldn't connect to server
PORT_3005_CLOSED_OK

$ container ls | grep catraca-eval-f05 || echo "NO_EVAL_F05_CONTAINERS"
NO_EVAL_F05_CONTAINERS
```
