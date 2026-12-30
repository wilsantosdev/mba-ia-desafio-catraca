import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ApiError,
  cancelOrganizerEvent,
  checkInOrganizerEventTicket,
  getOrganizerEvent,
  getOrganizerEventDashboard,
  publishOrganizerEvent,
  updateOrganizerEvent,
  type CheckInResponse,
  type EventDashboard,
  type OrganizerEvent
} from '../api/client';
import {
  dateTimeLocalToIso,
  eventStatusLabel,
  formatCentsForInput,
  formatDateTimeBR,
  formatPriceBRL,
  isoToDateTimeLocal,
  parsePriceReaisToCents
} from '../utils/format';

export function OrganizerEventManagePage() {
  const { eventId } = useParams<{ eventId: string }>();

  const [event, setEvent] = useState<OrganizerEvent | null>(null);
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');

  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [checkInCode, setCheckInCode] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInResult, setCheckInResult] = useState<CheckInResponse | null>(
    null
  );
  const [checkInError, setCheckInError] = useState<string | null>(null);

  const syncForm = useCallback((ev: OrganizerEvent) => {
    setName(ev.name);
    setStartsAt(isoToDateTimeLocal(ev.startsAt));
    setLocation(ev.location);
    setCapacity(String(ev.capacity));
    setPrice(formatCentsForInput(ev.priceCents));
  }, []);

  const refreshDashboard = useCallback(async (targetEventId: string) => {
    setRefreshingDashboard(true);
    setDashboardError(null);
    try {
      const nextDashboard = await getOrganizerEventDashboard(targetEventId);
      setDashboard(nextDashboard);
      setEvent((prev) =>
        prev
          ? { ...prev, availableSeats: nextDashboard.availableSeats }
          : prev
      );
    } catch (err) {
      setDashboardError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o painel do evento.'
      );
    } finally {
      setRefreshingDashboard(false);
    }
  }, []);

  const loadEvent = useCallback(async () => {
    if (!eventId) {
      setAccessDenied(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setAccessDenied(false);
    setLoadError(null);
    setEvent(null);
    setDashboard(null);
    setDashboardError(null);
    setCheckInResult(null);
    setCheckInError(null);

    try {
      const [data, dashboardData] = await Promise.all([
        getOrganizerEvent(eventId),
        getOrganizerEventDashboard(eventId)
      ]);
      setEvent(data);
      setDashboard(dashboardData);
      syncForm(data);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403 || err.status === 401)) {
        setAccessDenied(true);
      } else {
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar o evento.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [eventId, syncForm]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent]);

  const handlePublish = async () => {
    if (!event) return;
    setActionError(null);
    setActionSuccess(null);
    setPublishing(true);
    try {
      const updated = await publishOrganizerEvent(event.id);
      setEvent(updated);
      syncForm(updated);
      setActionSuccess('Evento publicado com sucesso.');
      await refreshDashboard(event.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível publicar o evento.'
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleCancel = async () => {
    if (!event) return;
    setActionError(null);
    setActionSuccess(null);
    setCancelling(true);
    try {
      const result = await cancelOrganizerEvent(event.id);
      const reloaded = await getOrganizerEvent(event.id);
      setEvent(reloaded);
      syncForm(reloaded);
      setConfirmingCancel(false);
      setActionSuccess(
        `Evento cancelado com sucesso. Ingressos estornados: ${result.refundedCount} | Ingressos cancelados: ${result.cancelledCount}.`
      );
      await refreshDashboard(event.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível cancelar o evento.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;

    setActionError(null);
    setActionSuccess(null);

    const startsAtIso = dateTimeLocalToIso(startsAt);
    if (!startsAtIso) {
      setActionError('Informe uma data e hora de início válidas.');
      return;
    }

    const parsedCapacity = Number(capacity);
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setActionError('A lotação deve ser um número inteiro maior ou igual a 1.');
      return;
    }

    const priceCents = parsePriceReaisToCents(price);
    if (priceCents === null) {
      setActionError('Informe um preço válido maior que zero (ex.: 100,00).');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateOrganizerEvent(event.id, {
        name: name.trim(),
        startsAt: startsAtIso,
        location: location.trim(),
        capacity: parsedCapacity,
        priceCents
      });
      setEvent(updated);
      syncForm(updated);
      setActionSuccess('Alterações salvas com sucesso.');
      await refreshDashboard(event.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar as alterações.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCheckIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!event) return;

    setCheckingIn(true);
    setCheckInError(null);
    setCheckInResult(null);

    try {
      const result = await checkInOrganizerEventTicket(
        event.id,
        checkInCode.trim()
      );
      setCheckInResult(result);
      await refreshDashboard(event.id);
    } catch (err) {
      setCheckInError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível validar o ingresso.'
      );
    } finally {
      setCheckingIn(false);
    }
  };

  if (loading) {
    return (
      <section className="card">
        <p>Carregando evento...</p>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="card" role="alert">
        <h2>Erro ao carregar evento</h2>
        <p>{loadError}</p>
        <p>
          <Link to="/organizer">Voltar para meus eventos</Link>
        </p>
      </section>
    );
  }

  if (accessDenied || !event) {
    return (
      <section className="card" role="alert">
        <h2>Acesso negado</h2>
        <p>
          Evento não encontrado ou você não tem permissão para gerenciar este
          evento.
        </p>
        <p>
          <Link to="/organizer">Voltar para meus eventos</Link>
        </p>
      </section>
    );
  }

  return (
    <section>
      <p style={{ marginTop: 0 }}>
        <Link to="/organizer">← Voltar para meus eventos</Link>
      </p>

      <section className="card">
        <div className="event-header-row">
          <div>
            <h2 style={{ margin: 0 }}>{event.name}</h2>
            <small style={{ color: '#52525b' }}>ID: {event.id}</small>
          </div>
          <span className={`badge badge-${event.status}`}>
            {eventStatusLabel(event.status)}
          </span>
        </div>

        <p>
          <strong>Data:</strong> {formatDateTimeBR(event.startsAt)}
        </p>
        <p>
          <strong>Local:</strong> {event.location}
        </p>
        <p>
          <strong>Preço atual:</strong> {formatPriceBRL(event.priceCents)}
        </p>
        <p>
          <strong>Lotação:</strong> {event.capacity} |{' '}
          <strong>Vagas disponíveis:</strong> {event.availableSeats}
        </p>

        {event.status === 'cancelled' && (
          <div className="error" role="status">
            <strong>Evento cancelado</strong> — este evento não está mais
            disponível na vitrine nem na API e não pode ser editado ou
            republicado.
          </div>
        )}

        {actionError && (
          <div className="error" role="alert">
            {actionError}
          </div>
        )}
        {actionSuccess && (
          <div className="success" role="status">
            {actionSuccess}
          </div>
        )}

        {event.status === 'draft' && (
          <div className="event-actions">
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
            >
              {publishing ? 'Publicando...' : 'Publicar evento'}
            </button>
          </div>
        )}
      </section>

      <section className="card" data-section="edit-event">
        <h3 style={{ marginTop: 0 }}>Editar evento</h3>
        {event.status === 'cancelled' ? (
          <p style={{ marginBottom: 0, color: '#52525b' }}>
            Este evento está cancelado e não pode ser editado nem republicado.
          </p>
        ) : (
          <form onSubmit={handleUpdate}>
            <label>
              Nome do evento
              <input
                type="text"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <div className="form-row">
              <label>
                Data e hora de início
                <input
                  type="datetime-local"
                  name="startsAt"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  required
                />
              </label>
              <label>
                Local
                <input
                  type="text"
                  name="location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  required
                />
              </label>
            </div>
            <div className="form-row">
              <label>
                Lotação
                <input
                  type="number"
                  name="capacity"
                  min={1}
                  step={1}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  required
                />
              </label>
              <label>
                Preço (R$)
                <input
                  type="text"
                  name="price"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
              </label>
            </div>
            <button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </form>
        )}
      </section>

      <section className="card" data-section="dashboard">
        <div className="event-header-row">
          <h3 style={{ margin: 0 }}>Painel do Evento</h3>
          <button
            type="button"
            className="secondary"
            onClick={() => void refreshDashboard(event.id)}
            disabled={refreshingDashboard}
          >
            {refreshingDashboard ? 'Atualizando...' : 'Atualizar painel'}
          </button>
        </div>

        {dashboardError && (
          <div className="error" role="alert">
            {dashboardError}
          </div>
        )}

        <div className="metrics-grid">
          <div className="metric-box" data-metric="confirmed">
            <div className="metric-label">Confirmados</div>
            <div className="metric-value">{dashboard?.confirmed ?? 0}</div>
          </div>
          <div className="metric-box" data-metric="pending">
            <div className="metric-label">Pendentes</div>
            <div className="metric-value">{dashboard?.pending ?? 0}</div>
          </div>
          <div className="metric-box" data-metric="checkedIn">
            <div className="metric-label">Check-ins</div>
            <div className="metric-value">{dashboard?.checkedIn ?? 0}</div>
          </div>
          <div className="metric-box" data-metric="availableSeats">
            <div className="metric-label">Vagas disponíveis</div>
            <div className="metric-value">
              {dashboard?.availableSeats ?? event.availableSeats}
            </div>
          </div>
          <div className="metric-box" data-metric="revenue">
            <div className="metric-label">Receita</div>
            <div className="metric-value">
              {formatPriceBRL(dashboard?.revenueCents ?? 0)}
            </div>
          </div>
          <div className="metric-box" data-metric="refunded">
            <div className="metric-label">Estornados</div>
            <div className="metric-value">{dashboard?.refunded ?? 0}</div>
          </div>
        </div>
      </section>

      <section className="card" data-section="checkin">
        <h3 style={{ marginTop: 0 }}>Check-in</h3>
        <form onSubmit={handleCheckIn}>
          <label>
            Código do ingresso
            <input
              type="text"
              name="ticketCode"
              value={checkInCode}
              onChange={(e) => setCheckInCode(e.target.value)}
              placeholder="Digite o código do ingresso"
              autoComplete="off"
            />
          </label>
          <button type="submit" disabled={checkingIn}>
            {checkingIn ? 'Validando...' : 'Validar entrada'}
          </button>
        </form>

        {checkInResult && (
          <div
            className={checkInResult.allowed ? 'success' : 'error'}
            role={checkInResult.allowed ? 'status' : 'alert'}
            data-checkin-result={checkInResult.allowed ? 'allowed' : 'denied'}
          >
            {checkInResult.message}
          </div>
        )}

        {checkInError && (
          <div className="error" role="alert">
            {checkInError}
          </div>
        )}
      </section>

      <section className="card" data-section="cancellation">
        <h3 style={{ marginTop: 0 }}>Cancelamento do Evento</h3>
        {event.status === 'published' && (
          <>
            <p style={{ color: '#52525b' }}>
              Esta ação é <strong>irreversível</strong>. Ao cancelar o evento,
              ele será removido da vitrine e da API de parceiros, não poderá ser
              editado nem republicado, todos os ingressos confirmados serão
              estornados e os ingressos pendentes serão cancelados.
            </p>
            {confirmingCancel ? (
              <div className="error" role="alert">
                <p style={{ marginTop: 0 }}>
                  Tem certeza que deseja cancelar este evento permanentemente?
                </p>
                <div className="event-actions" style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    className="danger"
                    onClick={handleCancel}
                    disabled={cancelling}
                  >
                    {cancelling ? 'Cancelando...' : 'Confirmar cancelamento'}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setConfirmingCancel(false)}
                    disabled={cancelling}
                  >
                    Voltar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="danger"
                onClick={() => setConfirmingCancel(true)}
                disabled={cancelling}
              >
                Cancelar evento
              </button>
            )}
          </>
        )}
        {event.status === 'draft' && (
          <p style={{ marginBottom: 0, color: '#52525b' }}>
            Apenas eventos publicados podem ser cancelados.
          </p>
        )}
        {event.status === 'cancelled' && (
          <p style={{ marginBottom: 0, color: '#991b1b', fontWeight: 500 }}>
            Evento cancelado
            {event.cancelledAt
              ? ` em ${formatDateTimeBR(event.cancelledAt)}`
              : ''}
            . Esta ação é irreversível: vendas, edição e republicação estão
            bloqueadas.
          </p>
        )}
      </section>
    </section>
  );
}
