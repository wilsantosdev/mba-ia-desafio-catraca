# Contrato — F03: Motor de Compras, Concorrência (R07), Gateway Assíncrono & "Meus Ingressos"

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` (`http://localhost:3000/health` retornando `200`) com `F01` e `F02` integradas.

## 2. Itens Verificáveis

### `F03-C1` — Compra pela vitrine nasce `pending`, ocupa vaga e confirma em ≤5s com cartão `0001` (R06, R08, R09, CF-02)
- **Verificação:** Criar participante via `POST /api/auth/register`, comprar ingresso em evento publicado de lotação 2 via `POST /api/events/:id/purchases` com cartão `4000000000000001`. Checar `GET /api/tickets/mine` e `GET /api/events` imediatamente e novamente após 5 segundos.
- **Esperado:** Resposta `202` imediata com `status: "pending"` e `code` único; `availableSeats` cai de `2` para `1` imediatamente; em ≤5s `GET /api/tickets/mine` mostra o ingresso como `confirmed` (`confirmado` na UI) com nome do evento e código.

### `F03-C2` — Validação de cartão 16 dígitos e liberação de vaga na recusa (R05, R06, R08)
- **Verificação:**
  1. Tentar comprar com cartão `"123"`.
  2. Comprar com cartão `4000000000000002` (recusado 2–5s) em evento com 1 vaga restante. Verificar `availableSeats` imediatamente (`0`) e após 6 segundos (`1`) com status `declined`.
- **Esperado:** Cartão inválido rejeitado com `422` sem criar ingresso; compra `0002` ocupa vaga enquanto `pending` e libera a vaga ao virar `declined`.

### `F03-C3` — Esgotamento (`Ingressos esgotados`) e concorrência sob 30 compras simultâneas (R07)
- **Verificação:**
  1. Com `availableSeats = 0`, verificar que nova compra retorna `409 {"error":"sold_out"}` e que a vitrine renderiza `Ingressos esgotados`.
  2. Disparar 30 compras simultâneas contra um evento novo de lotação 5 (2 rodadas).
- **Esperado:** Exatamente `5` respostas `202` e `25` respostas `409` em cada rodada; nunca mais que 5 ingressos ocupados.

### `F03-C4` — Integração com F02: rascunho recusado, redução de lotação bloqueada e snapshot de preço (R02, R03, CF-03)
- **Verificação:**
  1. Tentar comprar evento em `draft` → `404`.
  2. Com 2 vagas ocupadas em evento de lotação 2, tentar `PATCH /api/organizer/events/:id` com `capacity: 1`.
  3. Aumentar `capacity` para `3` e mudar `priceCents` de `10000` para `15000`; comprar um novo ingresso.
- **Esperado:** Compra em rascunho rejeitada; redução para `1` rejeitada; aumento para `3` e troca de preço aceitos; ingressos anteriores mantêm `priceCents: 10000` e novo ingresso grava `priceCents: 15000`.

### `F03-C5` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo `f03-ticketing.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F03-AC1` (R05, R06) | `F03-C1`, `F03-C2`, `F03-C5` |
| `F03-AC2` (R08) | `F03-C1`, `F03-C2`, `F03-C5` |
| `F03-AC3` (R07) | `F03-C3`, `F03-C5` |
| `F03-AC4` (R09) | `F03-C1`, `F03-C5` |
| `F03-AC5` (R03) | `F03-C4`, `F03-C5` |
| `CF-02` (`F01 → F03`) | `F03-C1`, `F03-C5` |
| `CF-03` (`F02 → F03`) | `F03-C4`, `F03-C5` |
