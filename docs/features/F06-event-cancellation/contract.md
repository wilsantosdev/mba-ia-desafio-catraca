# Contrato — F06: Cancelamento Irreversível & Estorno/Cancelamento em Massa

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` (`http://localhost:3000/health` retornando `200`) com `F01`, `F02` e `F03` integradas.

## 2. Itens Verificáveis

### `F06-C1` — Cancelamento irreversível remove da vitrine/API e bloqueia edição, republicação e compras (R02, R11, CF-11)
- **Verificação:** Como Organizador A, publicar `E3`, cancelar via `POST /api/organizer/events/$E3/cancel`. Em seguida tentar:
  1. Listar `GET /api/events` (vitrine)
  2. Comprar via `POST /api/events/$E3/purchases`
  3. Editar via `PATCH /api/organizer/events/$E3`
  4. Republicar via `POST /api/organizer/events/$E3/publish`
- **Esperado:** `E3` ausente da vitrine; compra rejeitada com `404 {"error":"event_not_available"}`; edição e republicação rejeitadas com `409`; formulário de edição bloqueado na UI `/organizer/events/$E3`.

### `F06-C2` — Estorno de `confirmed`, cancelamento de `pending` em ≤10s e imunidade a callback tardio (R05, R11, CF-12)
- **Verificação:** Em `E3` publicado (lotação 5, R$ 50,00), comprar `$T5` com cartão `4000000000000003` (lento, 30–40s) e `$T6` com cartão `4000000000000001` (rápido, 2–5s). Aguardar `$T6` virar `confirmed` e, antes de 30s da compra de `$T5`, cancelar `E3`. Verificar os status imediatamente (≤10s) e novamente após o atraso do cartão lento (≥45s no modo padrão ou após o timer do gateway no teste).
- **Esperado:** Em ≤10s, `$T6` está `refunded`, `$T5` está `cancelled` e `availableSeats` é `0`; após a resposta tardia do gateway, `$T5` continua `cancelled` e `$T6` continua `refunded`.

### `F06-C3` — Apenas o organizador proprietário pode cancelar o evento (R13, CF-10)
- **Verificação:** Como Organizador B, Participante e Visitante, chamar `POST /api/organizer/events/$E3/cancel`.
- **Esperado:** Todas bloqueadas (`401`/`403`/`404`) e o evento permanece inalterado.

### `F06-C4` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo `f06-cancellation.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F06-AC1` (R02, R11) | `F06-C1`, `F06-C4` |
| `F06-AC2` (R05, R11) | `F06-C2`, `F06-C4` |
| `F06-AC3` (R11) | `F06-C2`, `F06-C4` |
| `CF-10` (`F01 → F06`) | `F06-C3`, `F06-C4` |
| `CF-11` (`F02 → F06`) | `F06-C1`, `F06-C4` |
| `CF-12` (`F03 → F06`) | `F06-C2`, `F06-C4` |
