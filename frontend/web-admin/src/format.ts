import type { AlertStatus, ConfidenceBreakdown, Resolution, RuleType } from './api';

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
});
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const longDayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(iso: string | null | undefined): string {
  const d = parse(iso);
  return d ? dateTimeFormat.format(d) : '—';
}

export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  const d = parse(iso);
  if (!d) return '—';
  const s = Math.round((now - d.getTime()) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  const days = Math.round(h / 24);
  return days <= 7 ? `${days} days ago` : shortDateFormat.format(d);
}

/** Rollup `day` is a calendar date (YYYY-MM-DD); parse as local midnight so it never shifts a day. */
function parseDay(day: string): Date | null {
  const d = new Date(`${day.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDay(day: string): string {
  const d = parseDay(day);
  return d ? dayFormat.format(d) : day;
}

export function formatLongDay(day: string): string {
  const d = parseDay(day);
  return d ? longDayFormat.format(d) : day;
}

export function formatSeconds(totalSeconds: number | null): string {
  if (totalSeconds === null) return '—';
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} min ${rest} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortId(value: string | null | undefined): string {
  return value ? value.slice(0, 8) : '—';
}

export function mapsLink(lat: number | null, lng: number | null): string | null {
  if (lat === null || lng === null || lat === undefined || lng === undefined) return null;
  return `https://maps.google.com/?q=${lat},${lng}`;
}

export const STATUS_LABELS: Record<AlertStatus, string> = {
  new: 'New',
  assigned: 'Assigned',
  acknowledged: 'Acknowledged',
  escalated: 'Escalated',
  closed: 'Closed',
};

export const RESOLUTION_LABELS: Record<Resolution, string> = {
  cancelled: 'Cancelled by user',
  confirmed: 'Confirmed',
  contact_acknowledged: 'Contact acknowledged',
  timed_out: 'Timed out',
};

export const RULE_TYPE_LABELS: Record<RuleType, string> = {
  assign_available_operator: 'Assign available operator',
  escalate_unacknowledged: 'Escalate if unacknowledged',
  route_by_location: 'Route by location',
  route_by_severity: 'Route by severity',
};

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const formatPercent = (fraction: number) => `${Math.round(fraction * 100)}%`;

export interface SignalPart {
  label: string;
  /** Numeric reading, rendered in mono. */
  value?: string;
}

/** Signals in a breakdown for one-line summaries, e.g. Code word · stress 82% · silence 14 s. */
export function signalParts(b: ConfidenceBreakdown | null): SignalPart[] {
  if (!b) return [];
  const parts: SignalPart[] = [];
  if (b.codeword_used === true) parts.push({ label: 'Code word' });
  if (b.manual_trigger === true) parts.push({ label: 'Manual hold' });
  if (isNum(b.stress)) parts.push({ label: 'stress', value: formatPercent(b.stress) });
  if (isNum(b.breathing)) parts.push({ label: 'breathing', value: formatPercent(b.breathing) });
  if (isNum(b.silence_seconds) && b.silence_seconds > 0) parts.push({ label: 'silence', value: formatSeconds(b.silence_seconds) });
  return parts;
}

export function formatDetails(details: Record<string, unknown> | null): string {
  if (!details || Object.keys(details).length === 0) return '';
  return Object.entries(details)
    .map(([k, v]) => `${k}: ${v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(', ');
}
