import { useEffect, useState } from 'react';
import { ApiError, listPublicEvents, type PublicEvent } from '../api/client';
import { formatDateTimeBR, formatPriceBRL } from '../utils/format';

export function HomePage() {
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
          {events.map((event) => (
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
              {event.availableSeats === 0 && (
                <p>
                  <span className="sold-out">Ingressos esgotados</span>
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
