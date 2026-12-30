# Contrato — F01: Identidade, Sessões, Seed & Guardas de Acesso

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` respondendo `200` em `GET http://localhost:3000/health`.
- Banco PostgreSQL populado pela seed padrão.

## 2. Itens Verificáveis

### `F01-C1` — Seed idempotente com 2 organizadores e 1 participante
- **Verificação:** Executar o comando de seed duas vezes consecutivas (ou `down` + `up` e re-executar seed) e autenticar via `POST /api/auth/login` com Organizador A (`organizador.a@catraca.local`), Organizador B (`organizador.b@catraca.local`) e Participante (`participante@catraca.local`).
- **Esperado:** Zero erros na segunda execução da seed; todos os 3 logins retornam `200` com `role` correto (`organizer`, `organizer`, `participant`).

### `F01-C2` — Cadastro, login, sessão e logout de participante (sem cadastro de organizador)
- **Verificação:**
  1. `POST /api/auth/register` com novo e-mail, nome e senha (mesmo enviando `"role":"organizer"` no payload).
  2. `GET /api/auth/me` usando o cookie retornado.
  3. `POST /api/auth/logout` e novo `GET /api/auth/me`.
- **Esperado:** Registro retorna `201` com `role: "participant"` (ignorando qualquer tentativa de escalar papel); `me` retorna o usuário autenticado; após `logout`, `me` retorna `{ "user": null }`.

### `F01-C3` — Bloqueio da área de organizador para visitante e participante (R13)
- **Verificação:** Acessar rota protegida de organizador (`/api/organizer/...`) sem cookie (visitante) e com cookie de participante, além de navegar em `/organizer` na UI.
- **Esperado:** Visitante recebe `401`; Participante recebe `403`; UI não exibe dados da área de organizador.

### `F01-C4` — Guarda `requirePartnerApiKey` rejeita chave ausente/inválida
- **Verificação:** Executar testes unitários/integração da guarda `requirePartnerApiKey` (e endpoint de verificação) sem `X-Api-Key` e com `X-Api-Key: invalida`.
- **Esperado:** Ambas retornam HTTP `401` com corpo exato `{"error":"unauthorized"}`.

### `F01-C5` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo suíte `f01-auth.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F01-AC1` | `F01-C1`, `F01-C5` |
| `F01-AC2` | `F01-C2`, `F01-C5` |
| `F01-AC3` (R13) | `F01-C3`, `F01-C5` |
| `F01-AC4` | `F01-C4`, `F01-C5` |
