# Spec — F01: Identidade, Sessões, Seed & Guardas de Acesso

## 1. Objetivo
Fornecer autenticação, controle de acesso por papel (`participant` e `organizer`), seed idempotente dos usuários iniciais e autenticação da API de parceiros via `X-Api-Key`.

## 2. Decisões Técnicas
- **Hash de senhas:** `crypto.scryptSync` com salt aleatório de 16 bytes + comparação em tempo constante (`crypto.timingSafeEqual`). Zero dependências nativas frágeis (como `bcrypt` compilado).
- **Sessões Web:** Tabela `sessions` no PostgreSQL com token aleatório de 32 bytes (`hex`) armazenado em cookie `HttpOnly`, `SameSite=Lax`, `Path=/` (`catraca_session`). Expiração de 7 dias.
- **Papéis:** `participant` (pode se cadastrar na UI) e `organizer` (criado apenas pela seed; rota de cadastro rejeita qualquer tentativa de definir papel).
- **Chave de Parceiro:** Variável `PARTNER_API_KEY` (padrão `catraca-partner-key-dev-2026`), validada por `requirePartnerApiKey` com comparação segura.

## 3. Modelo de Dados (`001_auth.sql`)
- `users (id TEXT PK, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('participant', 'organizer')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `sessions (id TEXT PK, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`

## 4. Seed Idempotente (`server/src/db/seed.ts`)
Usa `INSERT ... ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role`:
- Organizador A: `id = 'usr_org_a'`, `organizador.a@catraca.local` / `CatracaOrgA!2026`
- Organizador B: `id = 'usr_org_b'`, `organizador.b@catraca.local` / `CatracaOrgB!2026`
- Participante: `id = 'usr_part_1'`, `participante@catraca.local` / `CatracaPart!2026`

## 5. Endpoints
- `POST /api/auth/register` — `{ name, email, password }` → valida campos (email válido, senha ≥ 6 chars), cria usuário com `role = 'participant'`, inicia sessão, retorna `201 { user: { id, name, email, role } }`. E-mail duplicado → `409 { error: "email_in_use" }`.
- `POST /api/auth/login` — `{ email, password }` → valida credenciais, cria sessão, seta cookie `catraca_session`, retorna `200 { user }`. Inválido → `401 { error: "invalid_credentials" }`.
- `POST /api/auth/logout` — remove sessão do banco e limpa cookie → `204`.
- `GET /api/auth/me` — retorna `200 { user }` ou `200 { user: null }`.
- Guardas exportados (`server/src/modules/auth/guards.ts`):
  - `requireAuth(req, reply)` — exige usuário logado (`401`).
  - `requireParticipant(req, reply)` — exige `role === 'participant'` (`401`/`403`).
  - `requireOrganizer(req, reply)` — exige `role === 'organizer'` (`401`/`403`).
  - `requirePartnerApiKey(req, reply)` — exige cabeçalho `X-Api-Key` igual a `PARTNER_API_KEY`; ausente ou inválido retorna `401 {"error":"unauthorized"}`.

## 6. Interface Web
- Barra superior com navegação: Vitrine (`/`), Meus ingressos (`/my-tickets` para participante), Área do Organizador (`/organizer` para organizador), Entrar (`/login`), Cadastrar (`/register`), Sair.
- Tela `/register` cria exclusivamente conta de Participante.
- Rota `/organizer` (e subrotas `/organizer/*`) bloqueia visitante e participante exibindo mensagem de acesso restrito sem exibir dados de organizador (**R13**).
