# Contrato — F02: Gestão de Eventos & Vitrine Pública

## 1. Pré-requisitos de Ambiente
- Ambiente subido com `./scripts/up.sh` (`http://localhost:3000/health` retornando `200`) e `F01` integrada.

## 2. Itens Verificáveis

### `F02-C1` — Validação de campos e data de início no futuro (R01)
- **Verificação:** Como Organizador A, chamar `POST /api/organizer/events` com data de ontem, depois com lotação `0` e com preço `0`; repetir tentativa de data no passado via `PATCH /api/organizer/events/:id`.
- **Esperado:** Todas as tentativas inválidas são rejeitadas com `422` (ou `400`). Criação com data futura, lotação ≥ 1 e preço > 0 retorna `201`.

### `F02-C2` — Rascunho fora da vitrine e publicado visível na vitrine (R02)
- **Verificação:**
  1. Como Organizador A, criar evento `E1` (lotação 2, preço 10000 centavos, data futura).
  2. Como visitante (sem cookie), chamar `GET /api/events`.
  3. Como Organizador A, chamar `POST /api/organizer/events/$E1/publish`.
  4. Como visitante, chamar `GET /api/events` novamente.
- **Esperado:** Evento nasce `draft` e não aparece em `GET /api/events`; após publicar, aparece com `availableSeats: 2` e `priceCents: 10000`.

### `F02-C3` — Página de gestão individual `/organizer/events/:id` com edição e publicação (R04, R03)
- **Verificação:** Como Organizador A, acessar `/organizer/events/$E1`, editar preço e aumentar lotação via `PATCH /api/organizer/events/$E1`.
- **Esperado:** Página acessível por URL própria; edição de preço e aumento de lotação aceitos com `200`.

### `F02-C4` — Isolamento de organizador e bloqueio de acesso (R13, CF-01)
- **Verificação:**
  1. Como Organizador B, listar `GET /api/organizer/events` e acessar diretamente `GET /api/organizer/events/$E1` e `PATCH /api/organizer/events/$E1`.
  2. Como Participante e como Visitante, acessar `GET /api/organizer/events/$E1` e a URL `/organizer/events/$E1`.
- **Esperado:** Lista de Organizador B não contém `E1`; acesso direto por Organizador B, Participante e Visitante é bloqueado (`401`/`403`/`404`) sem retornar nome, lotação, preço ou qualquer dado de `E1`.

### `F02-C5` — Gates automatizados da feature passando
- **Verificação:** Executar `./scripts/gates.sh`.
- **Esperado:** Exit code `0`, incluindo suíte `f02-events.test.ts` verde.

## 3. Mapeamento PRD → Contrato

| Critério no PRD | Itens do Contrato |
| :--- | :--- |
| `F02-AC1` (R01) | `F02-C1`, `F02-C5` |
| `F02-AC2` (R02) | `F02-C2`, `F02-C5` |
| `F02-AC3` (R04) | `F02-C3`, `F02-C5` |
| `F02-AC4` (R13) | `F02-C4`, `F02-C5` |
| `F02-AC5` (R01, R03) | `F02-C1`, `F02-C3`, `F02-C5` |
| `CF-01` (`F01 → F02`) | `F02-C4`, `F02-C5` |
