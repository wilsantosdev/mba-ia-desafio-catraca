import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError,
  createOrganizerEvent,
  listOrganizerEvents,
  type OrganizerEvent
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  dateTimeLocalToIso,
  eventStatusLabel,
  formatDateTimeBR,
  formatPriceBRL,
  parsePriceReaisToCents
} from '../utils/format';

export function OrganizerPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<OrganizerEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdEvent, setCreatedEvent] = useState<OrganizerEvent | null>(null);

  const fetchEvents = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await listOrganizerEvents();
      setEvents(data);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar seus eventos.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchEvents();
  }, [fetchEvents]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedEvent(null);

    const startsAtIso = dateTimeLocalToIso(startsAt);
    if (!startsAtIso) {
      setFormError('Informe uma data e hora de início válidas.');
      return;
    }

    const parsedCapacity = Number(capacity);
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setFormError('A lotação deve ser um número inteiro maior ou igual a 1.');
      return;
    }

    const priceCents = parsePriceReaisToCents(price);
    if (priceCents === null) {
      setFormError('Informe um preço válido maior que zero (ex.: 100,00).');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createOrganizerEvent({
        name: name.trim(),
        startsAt: startsAtIso,
        location: location.trim(),
        capacity: parsedCapacity,
        priceCents
      });
      setCreatedEvent(created);
      setName('');
      setStartsAt('');
      setLocation('');
      setCapacity('');
      setPrice('');
      await fetchEvents();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError('Não foi possível criar o evento.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Área do Organizador</h2>
        <p style={{ marginBottom: 0 }}>
          Bem-vindo(a), <strong>{user?.name}</strong>. Crie e gerencie apenas
          os seus eventos.
        </p>
      </div>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Criar novo evento</h3>
        {formError && (
          <div className="error" role="alert">
            {formError}
          </div>
        )}
        {createdEvent && (
          <div className="success" role="status">
            Evento <strong>{createdEvent.name}</strong> criado como rascunho.{' '}
            <Link to={`/organizer/events/${createdEvent.id}`}>
              Gerenciar evento
            </Link>
          </div>
        )}
        <form onSubmit={handleCreate}>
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
                placeholder="100,00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
            </label>
          </div>
          <button type="submit" disabled={submitting}>
            {submitting ? 'Criando...' : 'Criar evento'}
          </button>
        </form>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Meus eventos</h3>
        {loading && <p>Carregando eventos...</p>}
        {loadError && (
          <div className="error" role="alert">
            {loadError}
          </div>
        )}
        {!loading && !loadError && events.length === 0 && (
          <p>Você ainda não criou nenhum evento.</p>
        )}
        {!loading && !loadError && events.length > 0 && (
          <div className="grid">
            {events.map((event) => (
              <article
                key={event.id}
                className="card"
                style={{ marginBottom: 0 }}
                data-event-id={event.id}
              >
                <div className="event-header-row">
                  <h4 style={{ margin: 0 }}>{event.name}</h4>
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
                  <strong>Preço:</strong> {formatPriceBRL(event.priceCents)}
                </p>
                <p>
                  <strong>Lotação:</strong> {event.capacity} ({event.availableSeats}{' '}
                  disponíveis)
                </p>
                <p style={{ marginBottom: 0 }}>
                  <Link to={`/organizer/events/${event.id}`}>
                    Gerenciar evento
                  </Link>
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
