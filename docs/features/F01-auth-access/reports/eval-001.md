# Relatório de Avaliação — F01: Identidade, Sessões, Seed & Guardas de Acesso (`auth-access`)

- **Feature ID & Nome:** `F01` — Identidade, Sessões, Seed & Guardas de Acesso (`auth-access`)
- **Data da Avaliação (ISO-8601):** `2026-12-30T21:54:55Z`
- **Branch Avaliada:** `feat/f01-auth-access`
- **Commit SHA Avaliado:** `b9b47817dbf409af3ded627d17ffa0ba4e9ffcc7` (`b9b4781`)
- **Ferramenta & Modelo:** `Antigravity — feature-evaluator subagent (Gemini)`
- **Ambiente de Execução:** Containerizado via `CATRACA_PROJECT=catraca-eval-f01 CATRACA_PORT=3001 ./scripts/up.sh` (runtime `apple-container`, PostgreSQL 17 real, `http://localhost:3001`)
- **Veredito Geral:** **`APPROVED`** (5/5 itens do contrato com status `PASS`)

---

## 1. Resumo dos Itens do Contrato

| Item | Descrição | Veredito | Evidência Principal |
| :--- | :--- | :---: | :--- |
| `F01-C1` | Seed idempotente com 2 organizadores e 1 participante | **PASS** | 2 reexecuções consecutivas da seed (`exit 0`, exatamente 3 registros em `users`); logins de Organizador A (`organizer`), Organizador B (`organizer`) e Participante (`participant`) retornaram `200`. |
| `F01-C2` | Cadastro, login, sessão e logout de participante (sem cadastro de organizador) | **PASS** | `POST /api/auth/register` com `"role":"organizer"` retornou `201` com `role: "participant"` e cookie `HttpOnly`; `GET /api/auth/me` retornou usuário autenticado; `POST /api/auth/logout` retornou `204`; novo `GET /api/auth/me` (inclusive reenviando cookie revogado) retornou `{"user":null}`. |
| `F01-C3` | Bloqueio da área de organizador para visitante e participante (R13) | **PASS** | `/api/organizer/ping` e `/api/organizer/me` retornaram `401` para visitante, `403` para participante e `200` para organizador; `/organizer` e `/organizer/events/123` servem shell SPA (`index.html`) sem dados sensíveis, protegido por `OrganizerGuard` no bundle React. |
| `F01-C4` | Guarda `requirePartnerApiKey` rejeita chave ausente/inválida | **PASS** | `GET /api/partner/ping` sem `X-Api-Key`, com `X-Api-Key: invalida` e com `X-Api-Key` vazio retornou exatamente HTTP `401` e `{"error":"unauthorized"}`; chave válida retornou `200 {"ok":true}`. |
| `F01-C5` | Gates automatizados da feature passando | **PASS** | `./scripts/gates.sh` concluiu com exit code `0`: typecheck, lint, build (`web` + `server`) e Vitest (`2 passed (2)`, `11 passed (11)`, incluindo `tests/f01-auth.test.ts` com 10/10 testes verdes). |

---

## 2. Pré-requisitos e Ciclo de Vida do Ambiente

### Subida (`./scripts/up.sh`) e `/health`
```text
$ CATRACA_PROJECT=catraca-eval-f01 CATRACA_PORT=3001 ./scripts/up.sh
Subindo Catraca (runtime=apple-container, project=catraca-eval-f01, port=3001)...
...
Catraca no ar em http://localhost:3001 (seed carregada, gateway simulado).

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/health
{"status":"ok","gatewayMode":"simulated"}
HTTP_STATUS:200
```

### Encerramento (`./scripts/down.sh`)
```text
$ CATRACA_PROJECT=catraca-eval-f01 ./scripts/down.sh
Derrubando Catraca (runtime=apple-container, project=catraca-eval-f01)...
Catraca derrubada com sucesso.

$ curl -sS --max-time 2 http://localhost:3001/health
curl: (7) Failed to connect to localhost port 3001 after 0 ms: Couldn't connect to server

$ container ls -a | grep catraca-eval-f01 || echo "No catraca-eval-f01 containers found."
No catraca-eval-f01 containers found.
```

---

## 3. Evidências Detalhadas por Item do Contrato

### `F01-C1` — Seed idempotente com 2 organizadores e 1 participante (`PASS`)

**Comandos e saídas brutas:**
```text
$ container exec catraca-eval-f01-app node server/dist/db/seed.js
Seed run 1 exit: 0

$ container exec catraca-eval-f01-app node server/dist/db/seed.js
Seed run 2 exit: 0

$ container exec catraca-eval-f01-db psql -U catraca -d catraca -c "SELECT id, name, email, role FROM users ORDER BY id;"
     id     |        name         |            email            |    role     
------------+---------------------+-----------------------------+-------------
 usr_org_a  | Organizador A       | organizador.a@catraca.local | organizer
 usr_org_b  | Organizador B       | organizador.b@catraca.local | organizer
 usr_part_1 | Participante Padrão | participante@catraca.local  | participant
(3 rows)

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"organizador.a@catraca.local","password":"CatracaOrgA!2026"}'
{"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP_STATUS:200

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"organizador.b@catraca.local","password":"CatracaOrgB!2026"}'
{"user":{"id":"usr_org_b","name":"Organizador B","email":"organizador.b@catraca.local","role":"organizer"}}
HTTP_STATUS:200

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"participante@catraca.local","password":"CatracaPart!2026"}'
{"user":{"id":"usr_part_1","name":"Participante Padrão","email":"participante@catraca.local","role":"participant"}}
HTTP_STATUS:200

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"organizador.a@catraca.local","password":"wrong"}'
{"error":"invalid_credentials","message":"E-mail ou senha inválidos."}
HTTP_STATUS:401
```

**Análise:** Após a seed inicial da subida e mais 2 execuções manuais consecutivas (total 3 execuções), nenhum erro ocorreu, não houve duplicação na tabela `users` e todas as 3 contas padrão autenticaram com HTTP `200` e seus respectivos papéis (`organizer`, `organizer`, `participant`).

---

### `F01-C2` — Cadastro, login, sessão e logout de participante (sem cadastro de organizador) (`PASS`)

**Comandos e saídas brutas:**
```text
# 1. Cadastro tentando escalar papel com "role":"organizer"
$ curl -sS -D reg_headers.txt -c part_new.cookies -w "\nHTTP_STATUS:%{http_code}\n" \
  -X POST http://localhost:3001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Participante Eval","email":"novo.part.eval@catraca.local","password":"SenhaSegura!2026","role":"organizer"}'
{"user":{"id":"usr_981f0dc9-1481-4faf-90f2-762ebd3cf919","name":"Participante Eval","email":"novo.part.eval@catraca.local","role":"participant"}}
HTTP_STATUS:201

# Header Set-Cookie retornado:
set-cookie: catraca_session=96a51bea06a2514761ace6464884bdd0d5b448bfa0874116452de5d6899fb0b0; Path=/; Expires=Wed, 06 Jan 2027 21:54:08 GMT; HttpOnly; SameSite=Lax

# 2. Tentativa de cadastro duplicado
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" \
  -X POST http://localhost:3001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Outro","email":"novo.part.eval@catraca.local","password":"SenhaSegura!2026"}'
{"error":"email_in_use","message":"E-mail já está em uso."}
HTTP_STATUS:409

# 3. Consulta de sessão autenticada
$ curl -sS -b part_new.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/auth/me
{"user":{"id":"usr_981f0dc9-1481-4faf-90f2-762ebd3cf919","name":"Participante Eval","email":"novo.part.eval@catraca.local","role":"participant"}}
HTTP_STATUS:200

# 4. Logout
$ curl -sS -D logout_headers.txt -b part_new.cookies -c part_new.cookies -w "\nHTTP_STATUS:%{http_code}\n" \
  -X POST http://localhost:3001/api/auth/logout
HTTP_STATUS:204

# Header Set-Cookie de limpeza:
set-cookie: catraca_session=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax

# 5. Consulta de sessão após logout (cookie jar limpo)
$ curl -sS -b part_new.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/auth/me
{"user":null}
HTTP_STATUS:200

# 6. Consulta reenviando manualmente o token de cookie antigo (prova de revogação no banco)
$ curl -sS -H "Cookie: catraca_session=96a51bea06a2514761ace6464884bdd0d5b448bfa0874116452de5d6899fb0b0" \
  -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/auth/me
{"user":null}
HTTP_STATUS:200

# 7. Login subsequente com a conta recém-criada
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" \
  -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"novo.part.eval@catraca.local","password":"SenhaSegura!2026"}'
{"user":{"id":"usr_981f0dc9-1481-4faf-90f2-762ebd3cf919","name":"Participante Eval","email":"novo.part.eval@catraca.local","role":"participant"}}
HTTP_STATUS:200
```

**Análise:** O cadastro ignorou `"role":"organizer"` e retornou `201` com `role: "participant"`, criou sessão via cookie `HttpOnly`, retornou o usuário autenticado em `/api/auth/me`, invalidou a sessão no servidor e limpou o cookie no `/api/auth/logout`, e `/api/auth/me` passou a retornar `{"user":null}`. A UI (`web/src/pages/RegisterPage.tsx`) expõe apenas cadastro de participante (nome, e-mail, senha), sem seleção de papel.

---

### `F01-C3` — Bloqueio da área de organizador para visitante e participante (R13) (`PASS`)

**Comandos e saídas brutas:**
```text
# Visitante (sem cookie)
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/ping
{"error":"unauthorized","message":"Autenticação obrigatória."}
HTTP_STATUS:401

$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/me
{"error":"unauthorized","message":"Autenticação obrigatória."}
HTTP_STATUS:401

# Participante (cookie de participante@catraca.local)
$ curl -sS -b part.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/ping
{"error":"forbidden","message":"Acesso negado."}
HTTP_STATUS:403

$ curl -sS -b part.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/me
{"error":"forbidden","message":"Acesso negado."}
HTTP_STATUS:403

# Controle positivo: Organizador A (cookie de organizador.a@catraca.local)
$ curl -sS -b org.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/ping
{"ok":true,"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP_STATUS:200

$ curl -sS -b org.cookies -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/organizer/me
{"user":{"id":"usr_org_a","name":"Organizador A","email":"organizador.a@catraca.local","role":"organizer"}}
HTTP_STATUS:200

# UI /organizer e subrota /organizer/events/123 (SPA shell sem exposição de dados de organizador)
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/organizer
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Catraca — Ingressos para Eventos</title>
    <script type="module" crossorigin src="/assets/index-BIlWax-K.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-C2EO8rXp.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
HTTP_STATUS:200

$ curl -sS -o /dev/null -w "GET /organizer/events/123 -> HTTP %{http_code}\n" http://localhost:3001/organizer/events/123
GET /organizer/events/123 -> HTTP 200

# Verificação do guarda no bundle servido
$ curl -sS http://localhost:3001/assets/index-BIlWax-K.js | grep -o "Esta área é restrita a organizadores" | head -n 1
Esta área é restrita a organizadores
$ curl -sS http://localhost:3001/assets/index-BIlWax-K.js | grep -o "Sua conta não possui permissão para acessar a área do organizador" | head -n 1
Sua conta não possui permissão para acessar a área do organizador
```

**Análise:** Visitante recebe `401` e Participante recebe `403` nas rotas `/api/organizer/*`; `/organizer` e `/organizer/*` servem apenas o shell HTML estático sem dados sensíveis, e `App.tsx` envolve ambas com `OrganizerGuard` (`web/src/components/OrganizerGuard.tsx`), bloqueando visitantes e participantes antes de renderizar `OrganizerPage`.

---

### `F01-C4` — Guarda `requirePartnerApiKey` rejeita chave ausente/inválida (`PASS`)

**Comandos e saídas brutas:**
```text
# Sem cabeçalho X-Api-Key
$ curl -sS -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/partner/ping
{"error":"unauthorized"}
HTTP_STATUS:401

# Com X-Api-Key inválida
$ curl -sS -H "X-Api-Key: invalida" -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/partner/ping
{"error":"unauthorized"}
HTTP_STATUS:401

# Com X-Api-Key vazia
$ curl -sS -H "X-Api-Key: " -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/partner/ping
{"error":"unauthorized"}
HTTP_STATUS:401

# Controle positivo: com X-Api-Key válida
$ curl -sS -H "X-Api-Key: catraca-partner-key-dev-2026" -w "\nHTTP_STATUS:%{http_code}\n" http://localhost:3001/api/partner/ping
{"ok":true}
HTTP_STATUS:200
```

**Análise:** Tanto a ausência quanto chave inválida/vazia retornam exatamente HTTP `401` e o corpo exato `{"error":"unauthorized"}` (sem campos extras), usando comparação em tempo constante (`crypto.timingSafeEqual` sobre digest SHA-256).

---

### `F01-C5` — Gates automatizados da feature passando (`PASS`)

**Comando e saída bruta (`./scripts/gates.sh`):**
```text
$ ./scripts/gates.sh
[gates] 1/4 Typecheck...
> @catraca/server@1.0.0 typecheck -> tsc -p tsconfig.test.json --noEmit
> @catraca/web@1.0.0 typecheck -> tsc --noEmit

[gates] 2/4 Lint...
> @catraca/server@1.0.0 lint -> eslint src tests
> @catraca/web@1.0.0 lint -> eslint src

[gates] 3/4 Build...
> @catraca/web@1.0.0 build -> vite build (✓ 50 modules transformed, ✓ built in 434ms)
> @catraca/server@1.0.0 build -> tsc -p tsconfig.json

[gates] 4/4 Testes automatizados contra PostgreSQL...
 RUN  v3.2.7 /Users/wilson/Projects/fullcycle/pos-IA/desafios-wilson/mba-ia-desafio-catraca/server

 ✓ tests/f01-auth.test.ts (10 tests) 658ms
 ✓ tests/health.test.ts (1 test) 128ms

 Test Files  2 passed (2)
      Tests  11 passed (11)
   Start at  18:54:34
   Duration  1.17s

[gates] Todos os gates passaram!
Command exited with code 0.
```

---

## 4. Verificação de Cobertura PRD → Contrato

| Critério no PRD (`docs/PRD.md`) | Descrição no PRD | Itens do Contrato | Status |
| :--- | :--- | :--- | :---: |
| `F01-AC1` | Seed cria Organizador A, Organizador B e Participante e executa múltiplas vezes de forma idempotente sem erro. | `F01-C1`, `F01-C5` | **COBERTO & PASS** |
| `F01-AC2` | Participante consegue criar conta (nome, e-mail, senha), fazer login, consultar sessão atual e fazer logout; não existe cadastro de organizador pela interface. | `F01-C2`, `F01-C5` | **COBERTO & PASS** |
| `F01-AC3` (R13) | Visitante e Participante não acessam rotas `/api/organizer/*` nem páginas `/organizer/*`. | `F01-C3`, `F01-C5` | **COBERTO & PASS** |
| `F01-AC4` | `requirePartnerApiKey` rejeita requisições sem `X-Api-Key` ou com chave inválida com `401 {"error":"unauthorized"}`. | `F01-C4`, `F01-C5` | **COBERTO & PASS** |

Todos os 4 critérios de aceite do PRD (`F01-AC1`–`F01-AC4`) estão integralmente mapeados e verificados pelos itens `F01-C1`–`F01-C5`.
