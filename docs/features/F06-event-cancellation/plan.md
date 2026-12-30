# Plano — F06: Cancelamento Irreversível & Estorno/Cancelamento em Massa

1. Criar `server/src/modules/cancellation/service.ts` com `cancelEvent(organizerId, eventId)` executando a transição atômica sob `SELECT ... FOR UPDATE` (`events.status = 'cancelled'`, `confirmed → refunded`, `pending → cancelled`, fechamento de `payment_jobs`).
2. Criar `server/src/modules/cancellation/routes.ts` expondo `POST /api/organizer/events/:eventId/cancel` com `requireOrganizer` e ownership (R13).
3. Registrar o plugin `cancellationRoutes` em `server/src/app.ts`.
4. Atualizar a página de gestão (`web/src/pages/OrganizerEventManagePage.tsx`) adicionando o botão de cancelamento para eventos publicados e garantindo que, quando `cancelled`, a edição e republicação estejam bloqueadas na UI.
5. Garantir e testar a guarda dupla contra respostas tardias do gateway (cartão `0003`/`0004`) e os impactos no painel (`Receita: 0`, `Estornados: N`, `Vagas disponíveis: 0`) e check-in (`Evento cancelado`).
6. Escrever testes automatizados (`server/tests/f06-cancellation.test.ts`) cobrindo R11, R02, R05, R10, R12, R13 e `CF-10`, `CF-11`, `CF-12`.
7. Rodar `./scripts/gates.sh` e validar no ambiente rodando.
