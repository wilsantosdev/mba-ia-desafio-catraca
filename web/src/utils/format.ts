import type { EventStatus, TicketStatus } from '../api/client';

export function formatPriceBRL(priceCents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  })
    .format(priceCents / 100)
    .replace(/\u00a0/g, ' ');
}

export function formatCentsForInput(priceCents: number): string {
  return (priceCents / 100).toFixed(2).replace('.', ',');
}

export function parsePriceReaisToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!cleaned) {
    return null;
  }

  let normalized = cleaned;
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }

  const cents = Math.round(value * 100);
  return cents > 0 ? cents : null;
}

export function formatDateTimeBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(date);
}

export function isoToDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function dateTimeLocalToIso(value: string): string | null {
  if (!value.trim()) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

export function eventStatusLabel(status: EventStatus): string {
  switch (status) {
    case 'draft':
      return 'Rascunho';
    case 'published':
      return 'Publicado';
    case 'cancelled':
      return 'Cancelado';
  }
}

export function ticketStatusLabel(status: TicketStatus): string {
  switch (status) {
    case 'pending':
      return 'pendente';
    case 'confirmed':
      return 'confirmado';
    case 'declined':
      return 'recusado';
    case 'cancelled':
      return 'cancelado';
    case 'refunded':
      return 'estornado';
  }
}
