import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError,
  listPublicEvents,
  purchaseEventTicket,
  type PublicEvent,
  type PurchaseTicketResponse
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatDateTimeBR, formatPriceBRL } from '../utils/format';

export function HomePage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cardNumbers, setCardNumbers] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [purchaseErrors, setPurchaseErrors] = useState<Record<string, string>>(
    {}
  );
  const [purchaseSuccesses, setPurchaseSuccesses] = useState<
    Record<string, PurchaseTicketResponse>
  >({});
  const [soldOutIds, setSoldOutIds] = useState<Record<string, boolean>>({});

  const refreshEvents = useCallback(async () => {
    const data = await listPublicEvents();
    setEvents(data);
    setSoldOutIds((prev) => {
      const next = { ...prev };
      for (const evt of data) {
        if (evt.availableSeats > 0 && next[evt.id]) {
          delete next[evt.id];
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    listPublicEvents()
      .then((data) => {
        if (active) {
          setEvents(data);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar os eventos.'
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handlePurchase(e: FormEvent, eventId: string) {
    e.preventDefault();
    const rawCard = (cardNumbers[eventId] ?? '').trim();

    setSubmittingId(eventId);
    setPurchaseErrors((prev) => {
      const next = { ...prev };
      delete next[eventId];
      return next;
    });

    try {
      const ticket = await purchaseEventTicket(eventId, rawCard);
      setPurchaseSuccesses((prev) => ({ ...prev, [eventId]: ticket }));
      setCardNumbers((prev) => ({ ...prev, [eventId]: '' }));
      await refreshEvents();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'sold_out') {
        setSoldOutIds((prev) => ({ ...prev, [eventId]: true }));
        setPurchaseErrors((prev) => ({
          ...prev,
          [eventId]: 'Ingressos esgotados'
        }));
        try {
          await refreshEvents();
        } catch {
          // ignore refresh failure after sold_out
        }
      } else {
        setPurchaseErrors((prev) => ({
          ...prev,
          [eventId]:
            err instanceof ApiError
              ? err.message
              : 'Não foi possível concluir a compra.'
        }));
      }
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <section>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Vitrine de Eventos</h2>
        <p style={{ marginBottom: 0, color: '#52525b' }}>
          Eventos publicados e disponíveis para compra.
        </p>
      </div>

      {loading && (
        <section className="card">
          <p>Carregando eventos...</p>
        </section>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {!loading && !error && events.length === 0 && (
        <section className="card">
          <p>Nenhum evento publicado no momento.</p>
        </section>
      )}

      {!loading && !error && events.length > 0 && (
        <div className="grid">
          {events.map((event) => {
            const isSoldOut =
              event.availableSeats === 0 || Boolean(soldOutIds[event.id]);
            const successTicket = purchaseSuccesses[event.id];
            const eventError = purchaseErrors[event.id];
            const isSubmitting = submittingId === event.id;

            return (
              <article key={event.id} className="card" data-event-id={event.id}>
                <h3 style={{ marginTop: 0 }}>{event.name}</h3>
                <p>
                  <strong>Data:</strong> {formatDateTimeBR(event.startsAt)}
                </p>
                <p>
                  <strong>Local:</strong> {event.location}
                </p>
                <p>
                  <strong>Preço:</strong> {formatPriceBRL(event.priceCents)}
                </p>
                <p>
                  <strong>Vagas disponíveis:</strong> {event.availableSeats}
                </p>

                {successTicket && (
                  <div className="success" role="status">
                    <p style={{ margin: '0 0 0.4rem' }}>
                      Pedido recebido (status: <strong>pendente</strong>).
                      Código do ingresso:{' '}
                      <span className="ticket-code">{successTicket.code}</span>
                    </p>
                    <Link to="/my-tickets">Ver em Meus ingressos</Link>
                  </div>
                )}

                {eventError && !isSoldOut && (
                  <div className="error" role="alert">
                    {eventError}
                  </div>
                )}

                {isSoldOut ? (
                  <p>
                    <span className="sold-out">Ingressos esgotados</span>
                  </p>
                ) : user?.role === 'participant' ? (
                  <form
                    className="purchase-form"
                    onSubmit={(e) => handlePurchase(e, event.id)}
                  >
                    <label>
                      Número do cartão (16 dígitos)
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={16}
                        placeholder="4000000000000001"
                        value={cardNumbers[event.id] ?? ''}
                        onChange={(e) =>
                          setCardNumbers((prev) => ({
                            ...prev,
                            [event.id]: e.target.value
                          }))
                        }
                        disabled={isSubmitting}
                      />
                    </label>
                    <button type="submit" disabled={isSubmitting}>
                      {isSubmitting ? 'Processando...' : 'Comprar ingresso'}
                    </button>
                  </form>
                ) : !user ? (
                  <p className="purchase-form" style={{ marginBottom: 0 }}>
                    <Link to="/login">Entrar</Link> ou{' '}
                    <Link to="/register">criar conta</Link> para comprar
                    ingresso.
                  </p>
                ) : (
                  <p
                    className="purchase-form"
                    style={{ marginBottom: 0, color: '#52525b' }}
                  >
                    Use uma conta de participante para comprar ingressos.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
