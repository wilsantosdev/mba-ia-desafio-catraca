# Spec — F02: Gestão de Eventos & Vitrine Pública

## 1. Objetivo
Permitir que cada organizador crie, edite, publique e acesse a página individual de gestão apenas dos seus próprios eventos, e expor a vitrine pública apenas com eventos publicados e não cancelados.

## 2. Decisões Técnicas
- **IDs legíveis:** `evt_<8 chars aleatórios>` (string).
- **Validação de data futura (R01):** Ao criar e editar, `startsAt` deve ser uma data ISO válida estritamente maior que `new Date()`. Datas no passado retornam `422 {"error":"starts_at_must_be_future"}`.
- **Preço em centavos (R01/R03):** Armazenado como inteiro `price_cents > 0`. Na interface, o organizador informa em reais (ex.: `100,00` ou `100.00` ou `150`), convertido para centavos inteiros (`Math.round(val * 100)`).
- **Lotação (R01/R03):** Inteiro `capacity >= 1`. Ao editar, consulta `countOccupiedSeats(eventId)` (por padrão `0` antes da F03, e contagem real de `pending + confirmed` após F03) sob `SELECT ... FOR UPDATE` na linha do evento; se `newCapacity < occupied`, retorna `422 {"error":"capacity_below_occupied"}`.
- **Status (R02):** Nasce como `draft`. Transição `draft → published` via `POST /api/organizer/events/:eventId/publish`. Evento `cancelled` não pode ser editado nem republicado (`409 {"error":"event_cancelled"}`).
- **Isolamento estrito (R13):** Todas as rotas `/api/organizer/events*` exigem `requireOrganizer` e filtram por `organizer_id = req.user.id`. Se o evento não existir ou pertencer a outro organizador, retorna `404 {"error":"event_not_found"}` (ou `403 {"error":"forbidden"}`) **sem retornar nenhum dado do evento**.

## 3. Modelo de Dados (`002_events.sql`)
- `events (id TEXT PK, organizer_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL, location TEXT NOT NULL, capacity INTEGER NOT NULL CHECK (capacity >= 1), price_cents INTEGER NOT NULL CHECK (price_cents > 0), status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')), cancelled_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`

## 4. Endpoints
- **Vitrine (pública):**
  - `GET /api/events` — retorna apenas eventos com `status = 'published'`, com `{ id, name, startsAt, location, capacity, priceCents, availableSeats }` (R02, R05).
  - `GET /api/events/:eventId` — detalhe de evento `published` na vitrine; rascunho/cancelado/inexistente → `404`.
- **Área do Organizador (`requireOrganizer`):**
  - `GET /api/organizer/events` — lista apenas eventos do organizador logado (`organizer_id = req.user.id`).
  - `POST /api/organizer/events` — cria evento como `draft` validando R01 → `201`.
  - `GET /api/organizer/events/:eventId` — retorna evento apenas se pertencer ao organizador logado; senão `403`/`404` sem dados do evento (R13).
  - `PATCH /api/organizer/events/:eventId` — edita nome, `startsAt` (futuro), local, `capacity` (≥ 1 e ≥ vagas ocupadas), `priceCents` (> 0). Bloqueado se `status === 'cancelled'`.
  - `POST /api/organizer/events/:eventId/publish` — publica evento `draft` → `published`. Bloqueado se `cancelled`.

## 5. Interface Web
- **`/` (Vitrine):** Lista eventos publicados com nome, data/hora, local, preço formatado (`R$ 100,00`) e vagas disponíveis.
- **`/organizer`:** Lista apenas eventos do organizador logado + formulário de criação de novo evento + link para `/organizer/events/:id`.
- **`/organizer/events/:eventId` (R04):** Página individual de gestão com:
  - Resumo e status do evento (`Rascunho`, `Publicado`, `Cancelado`)
  - Botão `Publicar evento` (quando `draft`)
  - Formulário de edição (habilitado para `draft` e `published`, oculto/desabilitado se `cancelled`)
  - Espaços estruturados para Painel (F05), Check-in (F05) e Cancelar Evento (F06).
  - Se acesso negado/não encontrado (Organizador B, Participante ou Visitante): exibe mensagem de acesso negado sem exibir nome, números ou ingressos do evento (R13).
