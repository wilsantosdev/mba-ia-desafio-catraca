# Contrato — F05: Check-in & Painel do Evento

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` (`http://localhost:3000/health` retornando `200`) com `F01`, `F02` e `F03` integradas.

## 2. Itens Verificáveis

### `F05-C1` — Todas as 5 mensagens exatas e precedência do check-in (R10, CF-08)
- **Verificação:** No evento `E1` do Organizador A, chamar `POST /api/organizer/events/$E1/check-in` com:
  1. Código `C1` (confirmado de `E1`) → `Entrada liberada`
  2. Código `C1` novamente → `Ingresso já utilizado`
  3. Código `C2` (não confirmado: `pending` ou `declined`) → `Ingresso não confirmado`
  4. Código `ZZZZZZZZ` (inexistente) → `Ingresso inválido para este evento`
  5. Código `C3` (confirmado, mas pertencente ao evento `E2` do Organizador B) → `Ingresso inválido para este evento`
  6. Em evento com `status = 'cancelled'`, código válido do próprio evento → `Evento cancelado` (e código inexistente → `Ingresso inválido para este evento`).
- **Esperado:** Cada chamada retorna exatamente a mensagem literal de R10.

### `F05-C2` — Painel R12 com receita histórica e vendas da Vitrine + API (R03, R05, R12, CF-09)
- **Verificação:** Em `E1` (lotação 2, preço inicial R$ 100,00): confirmar 2 ingressos (1 vitrine + 1 API), alterar preço para R$ 150,00 e lotação para 3, confirmar mais 1 ingresso, e fazer check-in de `C1`. Consultar `GET /api/organizer/events/$E1/dashboard` e checar UI `/organizer/events/$E1`.
- **Esperado:** `confirmed: 3`, `pending: 0`, `checkedIn: 1`, `availableSeats: 0`, `revenueCents: 35000` (`R$ 350,00`), `refunded: 0`; o ingresso `C1` aparece com `checkedIn: true` no banco/consulta.

### `F05-C3` — Isolamento de acesso no check-in e painel (R13, CF-07)
- **Verificação:** Como Organizador B, Participante e Visitante, chamar `GET /api/organizer/events/$E1/dashboard` e `POST /api/organizer/events/$E1/check-in`.
- **Esperado:** Todas bloqueadas (`401`/`403`/`404`) sem vazar métricas ou alterar estado do ingresso.

### `F05-C4` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo `f05-checkin-dashboard.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F05-AC1` (R10) | `F05-C1`, `F05-C4` |
| `F05-AC2` (R03, R05, R12) | `F05-C2`, `F05-C4` |
| `F05-AC3` (R04, R12, R13) | `F05-C2`, `F05-C3`, `F05-C4` |
| `CF-07` (`F01 → F05`) | `F05-C3`, `F05-C4` |
| `CF-08` (`F02 → F05`) | `F05-C1`, `F05-C4` |
| `CF-09` (`F03 → F05`) | `F05-C2`, `F05-C4` |
