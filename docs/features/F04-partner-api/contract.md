# Contrato — F04: API de Parceiros

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` (`http://localhost:3000/health` retornando `200`) com `F01`, `F02` e `F03` integradas.
- `$KEY = catraca-partner-key-dev-2026`.

## 2. Itens Verificáveis

### `F04-C1` — Autenticação `X-Api-Key` obrigatória nas 3 rotas (CF-04)
- **Verificação:** Chamar `GET /api/partner/events`, `POST /api/partner/events/evt_any/purchases` e `GET /api/partner/tickets/tkt_any` sem cabeçalho `X-Api-Key` e com `X-Api-Key: errada`.
- **Esperado:** Todas as 6 chamadas respondem `401` com corpo exato `{"error":"unauthorized"}`.

### `F04-C2` — Listagem `GET /api/partner/events` respeita rascunho/publicado e `availableSeats` (R02, R05, CF-05)
- **Verificação:** Criar evento em rascunho, verificar ausência em `GET /api/partner/events`; publicar evento, verificar presença com `id`, `name`, `startsAt`, `priceCents`, `availableSeats`.
- **Esperado:** Rascunho ausente; publicado presente com campos exatos do contrato e `availableSeats` igual à lotação livre.

### `F04-C3` — Ordem exata de validação na compra (`422 → 404 → 409 → 202`) (R06, R07, CF-05)
- **Verificação:**
  1. `POST /api/partner/events/inexistente/purchases` com `{"buyerEmail":"a@b.com","cardNumber":"123"}` → deve dar `422 {"error":"invalid_request"}` (antes de checar existência do evento!).
  2. `POST /api/partner/events/inexistente/purchases` e em evento `draft` com corpo válido → `404 {"error":"event_not_available"}`.
  3. Esgotar vagas e enviar nova compra válida → `409 {"error":"sold_out"}`.
  4. Compra válida com vaga → `202` com `ticketId`, `code` e `status: "pending"`.
- **Esperado:** Todos os códigos HTTP e payloads batem exatamente com o contrato.

### `F04-C4` — Consulta de ingresso de qualquer canal e `404 ticket_not_found` (CF-06)
- **Verificação:** Consultar em `GET /api/partner/tickets/:id` um ingresso comprado pela API, um ingresso comprado pela Vitrine e um ID inexistente (`tkt_inexistente`).
- **Esperado:** Os dois existentes retornam `200` com `{ ticketId, code, eventId, status, checkedIn }`; o inexistente retorna `404 {"error":"ticket_not_found"}`.

### `F04-C5` — Concorrência 30 compras simultâneas em lotação 5 (2 rodadas) (R07, CF-06)
- **Verificação:** Criar 2 eventos novos publicados de lotação 5 (`E4` e `E5`) e disparar em cada um:
  `seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST ...`
- **Esperado:** Exatamente `5` respostas `202` e `25` respostas `409` nas duas rodadas; após confirmação, `availableSeats: 0` e 5 ingressos `confirmed`.

### `F04-C6` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo `f04-partner-api.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F04-AC1` | `F04-C1`, `F04-C2`, `F04-C6` |
| `F04-AC2` | `F04-C3`, `F04-C6` |
| `F04-AC3` (R07) | `F04-C5`, `F04-C6` |
| `F04-AC4` | `F04-C4`, `F04-C6` |
| `CF-04` (`F01 → F04`) | `F04-C1`, `F04-C6` |
| `CF-05` (`F02 → F04`) | `F04-C2`, `F04-C3`, `F04-C6` |
| `CF-06` (`F03 → F04`) | `F04-C4`, `F04-C5`, `F04-C6` |
