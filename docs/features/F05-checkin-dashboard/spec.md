# Spec — F05: Check-in & Painel do Evento

## 1. Objetivo
Implementar o fluxo de check-in com a precedência exata de mensagens de **R10** e o painel de métricas consolidadas de **R12** (unindo vendas da vitrine e da API de parceiros com preço histórico de compra **R03**) na página de gestão do evento (`/organizer/events/:eventId`).

## 2. Decisões Técnicas

### Check-in (`POST /api/organizer/events/:eventId/check-in`)
- Protegido por `requireOrganizer` + verificação de ownership (`event.organizer_id === req.user.id`, R13).
- Recebe `{ code: string }` (faz `trim()`).
- Executa em transação avaliando estritamente na ordem de **R10**:
  1. Busca o ingresso `SELECT * FROM tickets WHERE code = $1 AND event_id = $2 FOR UPDATE`. Se não encontrado (código não existe OU pertence a outro evento) → `{ allowed: false, message: "Ingresso inválido para este evento" }`.
  2. Verifica o status do evento: se `event.status === 'cancelled'` → `{ allowed: false, message: "Evento cancelado" }`.
  3. Se `ticket.status !== 'confirmed'` (`pending`, `declined`, `cancelled`, `refunded`) → `{ allowed: false, message: "Ingresso não confirmado" }`.
  4. Se `ticket.checked_in === true` → `{ allowed: false, message: "Ingresso já utilizado" }`.
  5. Atualiza `UPDATE tickets SET checked_in = true, checked_in_at = NOW(), updated_at = NOW() WHERE id = $1` e retorna `{ allowed: true, message: "Entrada liberada" }`.
- Retorna HTTP `200` com `{ allowed, message }` para a UI exibir a mensagem exata ao organizador (e `401`/`403`/`404` se não for o organizador dono).

### Painel (`GET /api/organizer/events/:eventId/dashboard`)
- Protegido por `requireOrganizer` + ownership (`event.organizer_id === req.user.id`, R13).
- Agrega **todos** os ingressos do evento (`channel IN ('web', 'partner')`) em consulta SQL única:
  - `confirmed`: `COUNT(*) FILTER (WHERE status = 'confirmed')` (inclui `checked_in = true`)
  - `pending`: `COUNT(*) FILTER (WHERE status = 'pending')`
  - `checkedIn`: `COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in = true)`
  - `availableSeats`: `event.status === 'cancelled' ? 0 : Math.max(0, event.capacity - confirmed - pending)` (R05)
  - `revenueCents`: `COALESCE(SUM(price_cents) FILTER (WHERE status = 'confirmed'), 0)` (usa `tickets.price_cents` da compra — R03, R12; nunca soma `refunded`, `cancelled`, `declined` ou `pending`)
  - `refunded`: `COUNT(*) FILTER (WHERE status = 'refunded')`

## 3. Interface Web (`/organizer/events/:eventId`)
- **Seção Painel do Evento:** exibe claramente com rótulos exatos:
  - `Confirmados`
  - `Pendentes`
  - `Check-ins`
  - `Vagas disponíveis`
  - `Receita` (formatado como `R$ 350,00` / `R$ 0,00`)
  - `Estornados`
- **Seção Check-in:** campo de código do ingresso + botão `Validar entrada`. Exibe a mensagem exata retornada pelo backend (`Entrada liberada`, `Ingresso já utilizado`, `Ingresso não confirmado`, `Ingresso inválido para este evento`, `Evento cancelado`) e recarrega os números do painel imediatamente após o check-in.
