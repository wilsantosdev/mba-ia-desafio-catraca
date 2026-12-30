# Spec — F04: API de Parceiros

## 1. Objetivo
Expor o contrato fixo da API de Parceiros (`/api/partner/*`) reutilizando a autenticação por chave (`F01`), catálogo de eventos (`F02`) e motor transacional de compras/ingressos (`F03`).

## 2. Decisões Técnicas
- **Autenticação obrigatória (`F01`):** Hook `preHandler: requirePartnerApiKey` em todo o prefixo `/api/partner`. Sem `X-Api-Key` ou com chave inválida retorna `401 {"error":"unauthorized"}` ANTES de qualquer validação de payload ou consulta ao banco.
- **Formato de resposta:** Campos exatos em `camelCase` conforme brief, sem campos extras conflitantes.
- **Ordem de erro em `POST /api/partner/events/:eventId/purchases`:**
  1. `X-Api-Key` ausente ou inválida → `401 {"error":"unauthorized"}`
  2. Corpo inválido (JSON malformado, `buyerEmail` ausente ou formato de e-mail inválido, `cardNumber` ausente ou diferente de 16 dígitos `/^\d{16}$/`) → `422 {"error":"invalid_request"}`
  3. Evento inexistente, em `draft` ou `cancelled` → `404 {"error":"event_not_available"}`
  4. Sem vagas disponíveis → `409 {"error":"sold_out"}`
  5. Sucesso → `202 {"ticketId":"...","code":"...","status":"pending"}`
- **Desvinculação de conta:** Compras pela API gravam `user_id = NULL` e `channel = 'partner'`, mas participam integralmente de lotação, painel, check-in e cancelamento.

## 3. Endpoints (Contrato Fixo)

### `GET /api/partner/events`
- Resposta `200`:
  ```json
  [
    {
      "id": "evt_...",
      "name": "...",
      "startsAt": "2026-12-05T21:00:00.000Z",
      "priceCents": 10000,
      "availableSeats": 2
    }
  ]
  ```
- Lista apenas eventos com `status = 'published'` (nunca `draft` nem `cancelled`).

### `POST /api/partner/events/:eventId/purchases`
- Entrada: `{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }`
- Resposta `202`: `{ "ticketId": "tkt_...", "code": "K7Q2M9XA", "status": "pending" }`

### `GET /api/partner/tickets/:ticketId`
- Consulta ingresso de **qualquer canal** (`web` ou `partner`).
- Resposta `200`: `{ "ticketId": "tkt_...", "code": "K7Q2M9XA", "eventId": "evt_...", "status": "confirmed", "checkedIn": false }`
- Não encontrado → `404 {"error":"ticket_not_found"}`.
