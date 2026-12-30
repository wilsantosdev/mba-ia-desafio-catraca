# Plano — F02: Gestão de Eventos & Vitrine Pública

1. Criar migração SQL `server/src/db/migrations/002_events.sql` com a tabela `events` e índices (`organizer_id`, `status`).
2. Implementar serviço `server/src/modules/events/service.ts` com validação R01, publicação R02, cálculo extensível de vagas ocupadas/disponíveis (R05) e validação transacional de redução de lotação (R03).
3. Implementar rotas públicas `GET /api/events` e `GET /api/events/:eventId` (apenas publicados).
4. Implementar rotas autenticadas de organizador (`/api/organizer/events`, `POST`, `GET /:id`, `PATCH /:id`, `POST /:id/publish`) aplicando `requireOrganizer` e isolamento por `organizer_id` (R13).
5. Implementar páginas React: Vitrine (`/`), Lista & Criação do Organizador (`/organizer`) e Página de Gestão Individual (`/organizer/events/:eventId` — R04) com bloqueio R13.
6. Escrever testes automatizados (`server/tests/f02-events.test.ts`) cobrindo R01, R02, R03, R04, R05, R13 e `CF-01`.
7. Rodar `./scripts/gates.sh` e verificar fluxo HTTP + UI.
