# Spec — F03: Motor de Compras, Concorrência (R07), Gateway Assíncrono & "Meus Ingressos"

## 1. Objetivo
Implementar o núcleo transacional de compra de ingressos (com garantia de lotação sob concorrência R07), o gateway de pagamento simulado assíncrono (R06, R08), o snapshot histórico de preço (R03), a validação real de redução de lotação na edição de eventos (R03), a compra pela vitrine (R07) e a tela "Meus ingressos" (R09).

## 2. Decisões Técnicas
- **Transação e Lock Pessimista (R07):**
  `purchaseTicket({ eventId, userId, buyerEmail, cardNumber, channel })`:
  1. Valida `cardNumber` (`/^\d{16}$/`) antes de abrir transação ou criar ingresso (`422 invalid_request`).
  2. Abre transação `BEGIN` e executa `SELECT id, capacity, price_cents, status FROM events WHERE id = $1 FOR UPDATE`.
  3. Se não existe ou `status !== 'published'` → `ROLLBACK` + erro `event_not_available`.
  4. Conta `SELECT COUNT(*)::int AS occupied FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`.
  5. Se `occupied >= event.capacity` → `ROLLBACK` + erro `sold_out`.
  6. Gera `ticketId = 'tkt_' + random` e `code` único (8 caracteres alfanuméricos maiúsculos sem ambiguidade, ex. `K7Q2M9XA`).
  7. Insere em `tickets` com `status = 'pending'`, `price_cents = event.price_cents`, `checked_in = false`.
  8. Insere job em `payment_jobs` com `desired_outcome` e `execute_at` conforme os últimos 4 dígitos do cartão.
  9. `COMMIT` e retorna imediatamente `{ ticketId, code, status: 'pending' }` sem esperar o gateway (R06).
- **Gateway Simulado Assíncrono (R08):**
  - Final `0001`: `confirmed`, atraso padrão `2200–3500ms` (dentro de 2–5s).
  - Final `0002`: `declined`, atraso padrão `2200–3500ms` (dentro de 2–5s).
  - Final `0003`: `confirmed`, atraso padrão `31000–37000ms` (dentro de 30–40s).
  - Final `0004`: `declined`, atraso padrão `31000–37000ms` (dentro de 30–40s).
  - Qualquer outro final (16 dígitos): `declined`, atraso padrão `2200–3500ms` (dentro de 2–5s).
  - Variáveis opcionais de teste (`GATEWAY_FAST_MIN_MS`, `GATEWAY_FAST_MAX_MS`, `GATEWAY_SLOW_MIN_MS`, `GATEWAY_SLOW_MAX_MS`) apenas para testes automatizados rápidos; padrão em produção/Docker segue rigorosamente o brief.
  - Worker assíncrono (`server/src/modules/tickets/gateway-worker.ts`) varre `payment_jobs WHERE processed_at IS NULL AND execute_at <= NOW()` a cada 250ms (e aceita disparo por timer), executando:
    ```sql
    UPDATE tickets t
    SET status = $2, updated_at = NOW()
    FROM events e
    WHERE t.id = $1 AND t.event_id = e.id AND t.status = 'pending' AND e.status = 'published'
    ```
    garantindo que recusa libera a vaga (R05/R08) e que evento cancelado jamais tem status sobrescrito (R11).
- **Integração com F02 (R03/R05):**
  - `countOccupiedSeats(client, eventId)` passa a contar `tickets WHERE status IN ('pending', 'confirmed')`.
  - `availableSeats` = `status === 'cancelled' ? 0 : Math.max(0, capacity - occupied)`.
  - Edição de lotação em `F02` rejeita `capacity < occupied` sob lock `FOR UPDATE` (R03).

## 3. Modelo de Dados (`003_tickets.sql`)
- `tickets (id TEXT PK, event_id TEXT NOT NULL REFERENCES events(id), user_id TEXT REFERENCES users(id), buyer_email TEXT NOT NULL, channel TEXT NOT NULL CHECK (channel IN ('web', 'partner')), code TEXT NOT NULL UNIQUE, price_cents INTEGER NOT NULL CHECK (price_cents > 0), status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')), checked_in BOOLEAN NOT NULL DEFAULT FALSE, checked_in_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
- `payment_jobs (ticket_id TEXT PK REFERENCES tickets(id) ON DELETE CASCADE, card_last4 TEXT NOT NULL, desired_outcome TEXT NOT NULL CHECK (desired_outcome IN ('confirmed', 'declined')), execute_at TIMESTAMPTZ NOT NULL, processed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`

## 4. Endpoints
- `POST /api/events/:eventId/purchases` (`requireParticipant`) — `{ cardNumber }` → chama `purchaseTicket` com `channel: 'web'`, `userId: req.user.id`, `buyerEmail: req.user.email` → `202 { ticketId, code, status: 'pending' }`; `422` se cartão inválido; `404` se evento indisponível; `409 { error: 'sold_out' }` se esgotado.
- `GET /api/tickets/mine` (`requireParticipant`) — retorna lista dos ingressos comprados pelo participante logado com `{ ticketId, eventId, eventName, eventStartsAt, eventLocation, status, code, priceCents, checkedIn, createdAt }`.

## 5. Interface Web
- **Vitrine (`/`):**
  - Se `availableSeats === 0`, exibe o texto exato **`Ingressos esgotados`** no lugar do botão/formulário de compra (e também se a submissão receber `409 sold_out`).
  - Se participante logado e há vaga, permite informar o número do cartão (16 dígitos) e clicar em Comprar, redirecionando ou mostrando link para "Meus ingressos".
- **"Meus ingressos" (`/my-tickets`):**
  - Exibe tabela/cards com nome do evento, rótulo de status em português (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e o código único do ingresso (`code`). Recarregar a página atualiza o status.
