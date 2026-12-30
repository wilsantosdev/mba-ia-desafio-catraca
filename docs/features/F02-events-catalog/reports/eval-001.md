# Relatório de Avaliação — F02: Gestão de Eventos & Vitrine Pública (`events-catalog`)

## 1. Metadados da Avaliação

| Campo | Valor |
| :--- | :--- |
| **Feature** | `F02` — Gestão de Eventos & Vitrine Pública (`events-catalog`) |
| **Data da Avaliação (ISO-8601)** | `2026-12-30T22:03:53Z` |
| **Branch Avaliada** | `feat/f02-events-catalog` |
| **Commit Avaliado (SHA completo)** | `284e6d979446a16778d625573bfdddb891306624` (`284e6d9`) |
| **Ferramenta & Modelo** | `Antigravity — feature-evaluator subagent (Gemini)` |
| **Ambiente de Teste** | Container isolado (`CATRACA_PROJECT=catraca-eval-f02`, `CATRACA_PORT=3002`, `http://localhost:3002`) |
| **Veredito Geral** | **`APPROVED`** |

---

## 2. Resumo por Item do Contrato

| Item | Descrição | Status | Observação |
| :--- | :--- | :--- | :--- |
| `F02-C1` | Validação de campos e data de início no futuro (R01) | **PASS** | `POST` e `PATCH` rejeitam data no passado (`422`), lotação `0` (`422`), preço `0` (`422`), além de nome/local vazios, lotação fracionária e preço negativo (`422`); criação válida retorna `201`. |
| `F02-C2` | Rascunho fora da vitrine e publicado visível na vitrine (R02) | **PASS** | Evento `E1` nasce `draft` e fica ausente de `GET /api/events` (e `404` em `GET /api/events/$E1`); após `POST /api/organizer/events/$E1/publish`, aparece em `GET /api/events` com `availableSeats: 2` e `priceCents: 10000`. |
| `F02-C3` | Página de gestão individual `/organizer/events/:id` com edição e publicação (R04, R03) | **PASS** | Rota SPA `/organizer/events/$E1` responde `200`, `GET /api/organizer/events/$E1` retorna `200` para Organizador A, e `PATCH` alterando `priceCents` para `15000` e `capacity` para `3` responde `200` e reflete na vitrine (`availableSeats: 3`, `priceCents: 15000`). |
| `F02-C4` | Isolamento de organizador e bloqueio de acesso (R13, CF-01) | **PASS** | Organizador B não vê `E1` em `GET /api/organizer/events` (mesmo possuindo evento próprio `E2`) e recebe `404` em `GET`/`PATCH`/`publish` de `E1` sem vazamento de dados; Participante recebe `403` e Visitante recebe `401` sem vazamento de dados; SPA `/organizer/events/$E1` não vaza dados no HTML e aplica `OrganizerGuard` + bloqueio em erro `401`/`403`/`404`. |
| `F02-C5` | Gates automatizados da feature passando | **PASS** | `./scripts/gates.sh` encerrou com exit code `0` (typecheck, lint, build e 3 arquivos / 18 testes incluindo `tests/f02-events.test.ts` com 7/7 passando). |

---

## 3. Evidências Detalhadas por Item

### Pré-requisitos de Ambiente (`up.sh` + `/health` + Login Seed)

Subida do ambiente containerizado:
```bash
CATRACA_PROJECT=catraca-eval-f02 CATRACA_PORT=3002 ./scripts/up.sh
# Saída final:
# Catraca no ar em http://localhost:3002 (seed carregada, gateway simulado).
```

Verificação de saúde e autenticação das contas seed:
```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/health
# {"status":"ok","gatewayMode":"simulated"}
# HTTP_STATUS:200

curl -sS -c orga.cookies -H "Content-Type: application/json" \
  -d '{"email":"organizador.a@catraca.local","password":"CatracaOrgA!2026"}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/auth/login
# {"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
# HTTP_STATUS:200

curl -sS -c orgb.cookies -H "Content-Type: application/json" \
  -d '{"email":"organizador.b@catraca.local","password":"CatracaOrgB!2026"}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/auth/login
# {"user":{"id":"usr_org_b","name":"Organizador B","email":"organizador.b@catraca.local","role":"organizer"}}
# HTTP_STATUS:200

curl -sS -c part.cookies -H "Content-Type: application/json" \
  -d '{"email":"participante@catraca.local","password":"CatracaPart!2026"}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/auth/login
# {"user":{"id":"usr_part_1","name":"Participante Padrão","email":"participante@catraca.local","role":"participant"}}
# HTTP_STATUS:200
```

---

### `F02-C1` — Validação de campos e data de início no futuro (R01) — **PASS**

Datas utilizadas na execução:
- `YESTERDAY=2026-12-29T22:02:58.433Z`
- `FUTURE=2027-01-06T22:02:58.459Z`

#### 1. `POST /api/organizer/events` com data de ontem (rejeitado `422`):
```bash
curl -sS -b orga.cookies -H "Content-Type: application/json" \
  -d '{"name":"Show Passado","startsAt":"2026-12-29T22:02:58.433Z","location":"Bar Central","capacity":10,"priceCents":5000}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
```
Resposta:
```json
{"error":"starts_at_must_be_future","message":"A data de início deve estar no futuro."}
```
`HTTP_STATUS:422`

#### 2. `POST /api/organizer/events` com `capacity: 0` (rejeitado `422`):
```bash
curl -sS -b orga.cookies -H "Content-Type: application/json" \
  -d '{"name":"Show Zero Cap","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar Central","capacity":0,"priceCents":5000}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
```
Resposta:
```json
{"error":"invalid_capacity","message":"A lotação deve ser um número inteiro maior ou igual a 1."}
```
`HTTP_STATUS:422`

#### 3. `POST /api/organizer/events` com `priceCents: 0` (rejeitado `422`):
```bash
curl -sS -b orga.cookies -H "Content-Type: application/json" \
  -d '{"name":"Show Zero Price","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar Central","capacity":10,"priceCents":0}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
```
Resposta:
```json
{"error":"invalid_price","message":"O preço do ingresso deve ser maior que zero."}
```
`HTTP_STATUS:422`

#### 4. Validações extras de borda em `POST /api/organizer/events` (rejeitadas `422`):
- Nome em branco (`"   "`): `HTTP 422` `{"error":"invalid_request","message":"Nome do evento é obrigatório."}`
- Local vazio (`""`): `HTTP 422` `{"error":"invalid_request","message":"Local do evento é obrigatório."}`
- Lotação não inteira (`2.5`): `HTTP 422` `{"error":"invalid_capacity","message":"A lotação deve ser um número inteiro maior ou igual a 1."}`
- Preço negativo (`-100`): `HTTP 422` `{"error":"invalid_price","message":"O preço do ingresso deve ser maior que zero."}`

#### 5. `POST /api/organizer/events` válido (cria `E1` com `201`):
```bash
curl -sS -b orga.cookies -H "Content-Type: application/json" \
  -d '{"name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
```
Resposta:
```json
{"id":"evt_kx95gzau","organizerId":"usr_org_a","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000,"status":"draft","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:02:58.683Z","updatedAt":"2026-12-30T22:02:58.683Z"}
```
`HTTP_STATUS:201` (`E1 = evt_kx95gzau`)

#### 6. `PATCH /api/organizer/events/evt_kx95gzau` com data no passado, lotação `0` e preço `0` (rejeitados `422`):
```bash
curl -sS -X PATCH -b orga.cookies -H "Content-Type: application/json" \
  -d '{"startsAt":"2026-12-29T22:02:58.433Z"}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"starts_at_must_be_future","message":"A data de início deve estar no futuro."}
# HTTP_STATUS:422

curl -sS -X PATCH -b orga.cookies -H "Content-Type: application/json" \
  -d '{"capacity":0}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"invalid_capacity","message":"A lotação deve ser um número inteiro maior ou igual a 1."}
# HTTP_STATUS:422

curl -sS -X PATCH -b orga.cookies -H "Content-Type: application/json" \
  -d '{"priceCents":0}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"invalid_price","message":"O preço do ingresso deve ser maior que zero."}
# HTTP_STATUS:422
```

---

### `F02-C2` — Rascunho fora da vitrine e publicado visível na vitrine (R02) — **PASS**

#### 1. `E1` criado acima nasceu com `"status":"draft"`. Visitante (sem cookie) consulta vitrine `GET /api/events` e detalhe `GET /api/events/$E1`:
```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/events
# []
# HTTP_STATUS:200

curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/events/evt_kx95gzau
# {"error":"event_not_found","message":"Evento não encontrado."}
# HTTP_STATUS:404
```
Confirmado: evento em `draft` não aparece na vitrine pública.

#### 2. Organizador A publica `E1`:
```bash
curl -sS -X POST -b orga.cookies \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau/publish
```
Resposta:
```json
{"id":"evt_kx95gzau","organizerId":"usr_org_a","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000,"status":"published","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:02:58.683Z","updatedAt":"2026-12-30T22:02:58.773Z"}
```
`HTTP_STATUS:200`

#### 3. Visitante consulta `GET /api/events` e `GET /api/events/$E1` após publicação:
```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/events
```
Resposta:
```json
[{"id":"evt_kx95gzau","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000,"availableSeats":2}]
```
`HTTP_STATUS:200`

```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/events/evt_kx95gzau
```
Resposta:
```json
{"id":"evt_kx95gzau","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000,"availableSeats":2}
```
`HTTP_STATUS:200`

Confirmado: `E1` aparece com `availableSeats: 2` e `priceCents: 10000`.

---

### `F02-C3` — Página de gestão individual `/organizer/events/:id` com edição e publicação (R04, R03) — **PASS**

#### 1. Rota SPA `/organizer/events/evt_kx95gzau`:
```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/organizer/events/evt_kx95gzau
```
Resposta (`HTTP_STATUS:200`):
```html
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Catraca — Ingressos para Eventos</title>
    <script type="module" crossorigin src="/assets/index-hFdd62Qj.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-B13c_-88.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
```
Verificado também em `web/src/App.tsx` e `web/src/pages/OrganizerEventManagePage.tsx`: a rota `/organizer/events/:eventId` está montada sob `OrganizerGuard` e provê visualização do evento, botão `Publicar evento` (quando `draft`), formulário de edição (habilitado para `draft`/`published`) e seções estruturadas para Painel, Check-in e Cancelamento.

#### 2. `GET /api/organizer/events/evt_kx95gzau` como Organizador A:
```bash
curl -sS -b orga.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
```
Resposta (`HTTP_STATUS:200`):
```json
{"id":"evt_kx95gzau","organizerId":"usr_org_a","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":2,"priceCents":10000,"status":"published","occupiedSeats":0,"availableSeats":2,"cancelledAt":null,"createdAt":"2026-12-30T22:02:58.683Z","updatedAt":"2026-12-30T22:02:58.773Z"}
```

#### 3. `PATCH /api/organizer/events/evt_kx95gzau` atualizando preço para `15000` e lotação para `3`:
```bash
curl -sS -X PATCH -b orga.cookies -H "Content-Type: application/json" \
  -d '{"priceCents":15000,"capacity":3}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
```
Resposta (`HTTP_STATUS:200`):
```json
{"id":"evt_kx95gzau","organizerId":"usr_org_a","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":3,"priceCents":15000,"status":"published","occupiedSeats":0,"availableSeats":3,"cancelledAt":null,"createdAt":"2026-12-30T22:02:58.683Z","updatedAt":"2026-12-30T22:02:58.823Z"}
```

#### 4. Confirmação na vitrine pública `GET /api/events`:
```json
[{"id":"evt_kx95gzau","name":"Jazz Noite Eval F02","startsAt":"2027-01-06T22:02:58.459Z","location":"Bar do Jazz SP","capacity":3,"priceCents":15000,"availableSeats":3}]
```
`HTTP_STATUS:200`

---

### `F02-C4` — Isolamento de organizador e bloqueio de acesso (R13, CF-01) — **PASS**

#### 1. Organizador B tentando listar, visualizar, editar e publicar `E1` (`evt_kx95gzau`):
```bash
curl -sS -b orgb.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
# []
# HTTP_STATUS:200

curl -sS -b orgb.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"event_not_found","message":"Evento não encontrado."}
# HTTP_STATUS:404

curl -sS -X PATCH -b orgb.cookies -H "Content-Type: application/json" \
  -d '{"name":"Hacked","priceCents":100}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"event_not_found","message":"Evento não encontrado."}
# HTTP_STATUS:404

curl -sS -X POST -b orgb.cookies \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau/publish
# {"error":"event_not_found","message":"Evento não encontrado."}
# HTTP_STATUS:404
```
Isolamento bidirecional verificado adicionalmente criando `E2` (`evt_ndcmlcet`, `"Workshop Org B"`) como Organizador B:
- `GET /api/organizer/events` como Organizador B retornou apenas `[evt_ndcmlcet]` (sem `evt_kx95gzau`).
- `GET /api/organizer/events` como Organizador A retornou apenas `[evt_kx95gzau]` (sem `evt_ndcmlcet`).

#### 2. Participante tentando acessar `E1`:
```bash
curl -sS -b part.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"forbidden","message":"Acesso negado."}
# HTTP_STATUS:403

curl -sS -X PATCH -b part.cookies -H "Content-Type: application/json" \
  -d '{"name":"HackedPart"}' \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"forbidden","message":"Acesso negado."}
# HTTP_STATUS:403
```

#### 3. Visitante (sem cookie) tentando acessar `/api/organizer/events` e `/api/organizer/events/$E1`:
```bash
curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events/evt_kx95gzau
# {"error":"unauthorized","message":"Autenticação obrigatória."}
# HTTP_STATUS:401

curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3002/api/organizer/events
# {"error":"unauthorized","message":"Autenticação obrigatória."}
# HTTP_STATUS:401
```

#### 4. Integridade de `E1` e ausência de vazamento:
- Nenhuma resposta de bloqueio (`404`/`403`/`401`) retornou nome, local, lotação, preço ou qualquer campo de `E1`.
- `GET /organizer/events/evt_kx95gzau` (HTML da SPA) para Participante e Visitante retornou apenas o shell estático `<div id="root"></div>` sem dados SSR de `E1`; no cliente, `OrganizerGuard` bloqueia Participante/Visitante e `OrganizerEventManagePage` exibe apenas `Acesso negado` em `401`/`403`/`404`.
- Reconsulta de `E1` como Organizador A confirmou que `name: "Jazz Noite Eval F02"`, `priceCents: 15000`, `capacity: 3` permaneceram intactos após as tentativas de alteração por Organizador B e Participante.

---

### `F02-C5` — Gates automatizados da feature passando — **PASS**

Execução de `./scripts/gates.sh`:
```text
[gates] 1/4 Typecheck...
> @catraca/server@1.0.0 typecheck -> tsc -p tsconfig.test.json --noEmit
> @catraca/web@1.0.0 typecheck -> tsc --noEmit

[gates] 2/4 Lint...
> @catraca/server@1.0.0 lint -> eslint src tests
> @catraca/web@1.0.0 lint -> eslint src

[gates] 3/4 Build...
> @catraca/web@1.0.0 build -> vite build (✓ 52 modules transformed, built in 434ms)
> @catraca/server@1.0.0 build -> tsc -p tsconfig.json

[gates] 4/4 Testes automatizados contra PostgreSQL...
 ✓ tests/f02-events.test.ts (7 tests) 319ms
 ✓ tests/f01-auth.test.ts (10 tests) 679ms
 ✓ tests/health.test.ts (1 test) 128ms

 Test Files  3 passed (3)
      Tests  18 passed (18)
   Duration  1.66s

[gates] Todos os gates passaram!
Command exited with code 0.
```

---

### Teardown e Verificação de Porta Fechada

```bash
CATRACA_PROJECT=catraca-eval-f02 ./scripts/down.sh
# Derrubando Catraca (runtime=apple-container, project=catraca-eval-f02)...
# Catraca derrubada com sucesso.

curl -sS --max-time 2 http://localhost:3002/health
# curl: (7) Failed to connect to localhost port 3002 after 0 ms: Couldn't connect to server
```

---

## 4. Verificação de Cobertura PRD → Contrato

Todos os critérios de aceite de `F02` e o critério cross-feature `CF-01` definidos em `docs/PRD.md` estão integralmente cobertos pelo `contract.md` e foram verificados nesta avaliação:

| Critério no PRD | Regras | Itens do Contrato | Status na Avaliação |
| :--- | :--- | :--- | :--- |
| `F02-AC1` | R01 | `F02-C1`, `F02-C5` | **PASS** — Criação e edição validam nome, local, lotação inteira ≥ 1, preço > 0 e data estritamente no futuro. |
| `F02-AC2` | R02 | `F02-C2`, `F02-C5` | **PASS** — Evento nasce `draft`, fica fora da vitrine pública até ser publicado e aparece em `GET /api/events` após publicação. |
| `F02-AC3` | R04 | `F02-C3`, `F02-C5` | **PASS** — Rota individual `/organizer/events/:eventId` disponível para gestão, edição e publicação do evento. |
| `F02-AC4` | R13 | `F02-C4`, `F02-C5` | **PASS** — Isolamento estrito por `organizer_id` na listagem e no acesso direto por URL/API sem vazamento de dados. |
| `F02-AC5` | R01, R03 | `F02-C1`, `F02-C3`, `F02-C5` | **PASS** — Edição de preço e lotação aceita em evento publicado (e validada contra R01/R03). |
| `CF-01` (`F01 → F02`) | R04, R13 | `F02-C4`, `F02-C5` | **PASS** — Organizador A opera seus eventos; Organizador B, Participante e Visitante são bloqueados sem vazamento de dados. |
