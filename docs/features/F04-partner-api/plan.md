# Plano — F04: API de Parceiros

1. Criar módulo `server/src/modules/partner/routes.ts` com `preHandler: requirePartnerApiKey` (de `F01`) e handler de erro JSON para garantir `422 {"error":"invalid_request"}` inclusive em payloads malformados.
2. Implementar `GET /api/partner/events` reutilizando o serviço de listagem de eventos publicados + `availableSeats` de `F02`/`F03`.
3. Implementar `POST /api/partner/events/:eventId/purchases` validando `buyerEmail` + `cardNumber` (16 dígitos) antes de invocar `purchaseTicket(..., channel: 'partner', userId: null)` de `F03`, mapeando `event_not_available` → `404` e `sold_out` → `409`.
4. Implementar `GET /api/partner/tickets/:ticketId` reutilizando `getTicketById` de `F03` para retornar ingressos de qualquer canal ou `404 {"error":"ticket_not_found"}`.
5. Registrar o plugin `partnerRoutes` em `server/src/app.ts`.
6. Escrever testes automatizados (`server/tests/f04-partner-api.test.ts`) cobrindo: `401` nas 3 rotas, ordem `422 → 404 → 409 → 202`, consulta de ingresso da vitrine e da API, `404 ticket_not_found` e teste de carga concorrente 30×5 em 2+ eventos novos (`CF-04`, `CF-05`, `CF-06`).
7. Rodar `./scripts/gates.sh` e validar com `curl` contra o servidor no ar.
