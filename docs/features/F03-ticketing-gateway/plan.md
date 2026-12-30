# Plano — F03: Motor de Compras, Concorrência (R07), Gateway Assíncrono & "Meus Ingressos"

1. Criar migração SQL `server/src/db/migrations/003_tickets.sql` com tabelas `tickets` e `payment_jobs` e índices (`event_id, status`, `user_id`, `execute_at`).
2. Implementar `server/src/modules/tickets/service.ts` (`purchaseTicket`, `getTicketById`, `listUserTickets`, `countOccupiedSeats`) com lock `SELECT ... FOR UPDATE` na linha do evento, geração de código único e validação de cartão 16 dígitos.
3. Implementar `server/src/modules/tickets/gateway-worker.ts` com mapeamento de cartões (`0001`–`0004` + default), atrasos padrão do brief, atualização condicional segura e lifecycle start/stop limpo no Fastify.
4. Atualizar `server/src/modules/events/service.ts` (F02) para usar `countOccupiedSeats` real tanto no cálculo de `availableSeats` (R05) quanto na guarda de edição de lotação (R03).
5. Implementar rotas `POST /api/events/:eventId/purchases` e `GET /api/tickets/mine` protegidas por `requireParticipant`.
6. Atualizar a Vitrine (`web/src/pages/VitrinePage.tsx`) com fluxo de compra e exibição de `Ingressos esgotados` (R07) e criar a página "Meus ingressos" (`web/src/pages/MyTicketsPage.tsx`) com status em português e código (R09).
7. Escrever testes automatizados (`server/tests/f03-ticketing.test.ts`) incluindo: criação `pending`, aprovação `0001`, recusa `0002`/`0004` liberando vaga, snapshot de preço R03, bloqueio de redução de lotação R03, concorrência 30×5 (R07), `CF-02` e `CF-03`.
8. Rodar `./scripts/gates.sh` e validar subida e fluxo completo.
