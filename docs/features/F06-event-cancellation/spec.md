# Spec — F06: Cancelamento Irreversível & Estorno/Cancelamento em Massa

## 1. Objetivo
Permitir que o organizador proprietário cancele um evento publicado de forma irreversível (**R11**), removendo-o da vitrine e da API, bloqueando edição/republicação/compras, zerando `availableSeats` (**R05**), convertendo ingressos `confirmed → refunded` e `pending → cancelled` em menos de 10 segundos e impedindo que callbacks tardios do gateway alterem qualquer ingresso.

## 2. Decisões Técnicas
- **Endpoint:** `POST /api/organizer/events/:eventId/cancel` (`requireOrganizer` + ownership `organizer_id = req.user.id`, R13).
- **Transação Atômica (`server/src/modules/cancellation/service.ts`):**
  1. `BEGIN`
  2. `SELECT id, organizer_id, status FROM events WHERE id = $1 FOR UPDATE`
  3. Se não existe ou `organizer_id !== req.user.id` → `ROLLBACK` + `404 {"error":"event_not_found"}`.
  4. Se `status !== 'published'` → `ROLLBACK` + `409 {"error":"cannot_cancel_event"}` (apenas eventos publicados podem ser cancelados; cancelamento é irreversível).
  5. `UPDATE events SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`.
  6. `UPDATE tickets SET status = 'refunded', updated_at = NOW() WHERE event_id = $1 AND status = 'confirmed'`.
  7. `UPDATE tickets SET status = 'cancelled', updated_at = NOW() WHERE event_id = $1 AND status = 'pending'`.
  8. `UPDATE payment_jobs SET processed_at = NOW() WHERE processed_at IS NULL AND ticket_id IN (SELECT id FROM tickets WHERE event_id = $1)` (além da guarda condicional permanente no worker de `F03` que exige `t.status = 'pending' AND e.status = 'published'`, garantindo defesa em profundidade contra callbacks tardios!).
  9. `COMMIT` (concluído em milissegundos, muito abaixo do teto de 10s).
- **Efeitos integrados:**
  - `GET /api/events` e `GET /api/partner/events` já filtram `status = 'published'`, removendo automaticamente o evento.
  - `POST /api/events/:id/purchases` e `POST /api/partner/events/:id/purchases` retornam `404 {"error":"event_not_available"}`.
  - `PATCH /api/organizer/events/:id` e `POST /api/organizer/events/:id/publish` rejeitam eventos `cancelled` com `409 {"error":"event_cancelled"}`.
  - `availableSeats` retorna `0` (R05).
  - Na UI `/organizer/events/:eventId`: exibe botão `Cancelar evento` quando `status === 'published'`; após cancelado, oculta/desabilita o formulário de edição e o botão de publicar, exibindo o estado `Cancelado`.

## 3. Endpoints
- `POST /api/organizer/events/:eventId/cancel` → `200 { id, status: "cancelled", refundedCount, cancelledCount }`.
