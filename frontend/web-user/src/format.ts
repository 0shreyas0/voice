import type { DeliveryStatus, Resolution } from './api';

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const timeSecondsFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(iso: string | null | undefined): string {
  const d = parse(iso);
  return d ? dateTimeFormat.format(d) : '—';
}

export function formatRelative(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return '—';
  const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return formatDateTime(iso);
}

export function formatTime(iso: string | null | undefined, withSeconds = false): string {
  const d = parse(iso);
  if (!d) return '—';
  return (withSeconds ? timeSecondsFormat : timeFormat).format(d);
}

export function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} min ${rest} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

/** Human duration between two timestamps, e.g. "40 seconds" or "2 min 5 s". */
export function formatDuration(fromIso: string, toIso: string): string | null {
  const from = parse(fromIso);
  const to = parse(toIso);
  if (!from || !to) return null;
  const s = Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  return formatSeconds(s);
}

export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Same link format the backend uses in SMS messages (CONTRACTS.md §3 `location_link`). */
export function mapsLink(lat: number | null, lng: number | null): string | null {
  if (lat === null || lng === null || lat === undefined || lng === undefined) return null;
  return `https://maps.google.com/?q=${lat},${lng}`;
}

export const RESOLUTION_LABELS: Record<Resolution, string> = {
  cancelled: 'Cancelled',
  confirmed: 'Confirmed',
  contact_acknowledged: 'Acknowledged by a contact',
  timed_out: 'Timed out',
};

const RESOLUTION_METHOD_LABELS: Record<string, string> = {
  cancelword: 'Cancel word',
  codeword: 'Code word',
};

export function resolutionMethodLabel(method: string): string {
  return RESOLUTION_METHOD_LABELS[method] ?? humanize(method);
}

export const DELIVERY_LABELS: Record<DeliveryStatus, string> = {
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  unknown: 'Unconfirmed',
};

export const CHANNEL_LABELS: Record<string, string> = { sms: 'SMS', push: 'Push', call: 'Call' };

/** Formats Indian phone numbers cleanly as 10 digits without +91 clutter (e.g. 98765 43210). */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '—';
  const clean = phone.replace(/^\+91/, '').replace(/\s+/g, '');
  if (clean.length === 10) {
    return `${clean.slice(0, 5)} ${clean.slice(5)}`;
  }
  return clean;
}
