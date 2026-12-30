import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, listMyTickets, type MyTicket } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  formatDateTimeBR,
  formatPriceBRL,
  ticketStatusLabel
} from '../utils/format';

export function MyTicketsPage() {
  const { user, loading } = useAuth();
  const [tickets, setTickets] = useState<MyTicket[]>([]);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setFetching(true);
    setError(null);
    try {
      const data = await listMyTickets();
      setTickets(data);
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar seus ingressos.'
      );
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (!loading && user?.role === 'participant') {
      void loadTickets();
    }
  }, [loading, user, loadTickets]);

  if (loading) {
    return (
      <section className="card">
        <p>Carregando...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="card" role="alert">
        <h2>Meus ingressos</h2>
        <p>Faça login como participante para visualizar seus ingressos.</p>
        <p>
          <Link to="/login">Entrar</Link>
        </p>
      </section>
    );
  }

  if (user.role !== 'participant') {
    return (
      <section className="card" role="alert">
        <h2>Acesso restrito</h2>
        <p>A página Meus ingressos é exclusiva para participantes.</p>
      </section>
    );
  }

  return (
    <section>
      <div className="card">
        <div className="event-header-row" style={{ marginBottom: 0 }}>
          <h2 style={{ margin: 0 }}>Meus ingressos</h2>
          <button
            type="button"
            className="secondary"
            onClick={() => void loadTickets()}
            disabled={fetching}
          >
            {fetching ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {fetching && tickets.length === 0 && (
        <section className="card">
          <p>Carregando seus ingressos...</p>
        </section>
      )}

      {!fetching && !error && tickets.length === 0 && (
        <section className="card">
          <p>Você ainda não possui ingressos.</p>
          <p style={{ marginBottom: 0 }}>
            <Link to="/">Explorar vitrine de eventos</Link>
          </p>
        </section>
      )}

      {tickets.length > 0 && (
        <div className="grid">
          {tickets.map((ticket) => (
            <article
              key={ticket.ticketId}
              className="card"
              data-ticket-id={ticket.ticketId}
            >
              <div className="event-header-row">
                <h3 style={{ margin: 0 }}>{ticket.eventName}</h3>
                <span className={`badge badge-ticket-${ticket.status}`}>
                  {ticketStatusLabel(ticket.status)}
                </span>
              </div>
              <p>
                <strong>Código:</strong>{' '}
                <span className="ticket-code" data-ticket-code={ticket.code}>
                  {ticket.code}
                </span>
              </p>
              <p>
                <strong>Data:</strong> {formatDateTimeBR(ticket.eventStartsAt)}
              </p>
              <p>
                <strong>Local:</strong> {ticket.eventLocation}
              </p>
              <p>
                <strong>Valor pago:</strong> {formatPriceBRL(ticket.priceCents)}
              </p>
              {ticket.checkedIn && (
                <p style={{ marginBottom: 0, color: '#166534', fontWeight: 600 }}>
                  Check-in realizado
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
