# Plano — F01: Identidade, Sessões, Seed & Guardas de Acesso

1. Criar migração SQL `server/src/db/migrations/001_auth.sql` com tabelas `users` e `sessions`.
2. Implementar utilitário de hash/verificação de senha (`server/src/modules/auth/password.ts`) com `scryptSync` e `timingSafeEqual`.
3. Implementar `server/src/db/seed.ts` idempotente criando Organizador A, Organizador B e Participante da seed e integrá-lo à inicialização da aplicação.
4. Implementar serviço e rotas de autenticação (`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`) com cookie `HttpOnly` (`@fastify/cookie`).
5. Implementar e exportar guardas reutilizáveis (`requireAuth`, `requireParticipant`, `requireOrganizer`, `requirePartnerApiKey`) + rota protegida base `GET /api/organizer/ping` (ou `GET /api/organizer/events` vazio inicial) e verificação de `requirePartnerApiKey`.
6. Implementar contexto de autenticação e telas `/login`, `/register` e proteção de rota `/organizer/*` no frontend React (`web/src/`).
7. Escrever testes automatizados (`server/tests/f01-auth.test.ts`) cobrindo idempotência da seed, cadastro/login/logout, bloqueio R13 para visitante/participante e `401 unauthorized` em `requirePartnerApiKey`.
8. Rodar `./scripts/gates.sh` e validar subida limpa com `./scripts/up.sh`.
