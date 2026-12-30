# Plano — F05: Check-in & Painel do Evento

1. Criar `server/src/modules/checkin/service.ts` implementando `performCheckIn(organizerId, eventId, code)` (precedência exata R10 em transação) e `getEventDashboard(organizerId, eventId)` (métricas exatas R12).
2. Criar `server/src/modules/checkin/routes.ts` expondo `POST /api/organizer/events/:eventId/check-in` e `GET /api/organizer/events/:eventId/dashboard` protegidos por `requireOrganizer` e ownership (R13).
3. Registrar o plugin `checkinRoutes` em `server/src/app.ts`.
4. Atualizar a página de gestão do evento (`web/src/pages/OrganizerEventManagePage.tsx`) para renderizar o componente de Painel (`Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`) e o formulário de Check-in exibindo a mensagem exata de R10 e atualizando o painel após a validação.
5. Escrever testes automatizados (`server/tests/f05-checkin-dashboard.test.ts`) cobrindo todas as 5 situações de R10 (incluindo código de evento de outro organizador e evento cancelado), cálculo de receita com troca de preço R03, agregação Vitrine + API, atualização de `checkedIn`, isolamento R13 e `CF-07`, `CF-08`, `CF-09`.
6. Rodar `./scripts/gates.sh` e validar no ambiente rodando.
