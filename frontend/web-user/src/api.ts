/**
 * Typed client for the SilentSignal user backend.
 * Every request/response shape mirrors CONTRACTS.md §2 / §2.1 (auth, contacts, config, alerts, status).
 */

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/+$/, '');

// ---------- Types (CONTRACTS.md §2) ----------

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: 'bearer';
  user: User;
}

export interface SignupRequest {
  email: string;
  password: string;
  name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export type ContactRole = 'primary' | 'secondary' | 'workplace' | 'other';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  role: ContactRole | null;
  priority_order: number;
  is_verified?: boolean;
  verified_at?: string | null;
  created_at: string;
  otp_sent?: boolean;
  debug_otp?: string | null;
}

export interface NewContact {
  name: string;
  phone: string;
  role?: ContactRole;
  priority_order?: number;
}

export type SensitivityLevel = 'low' | 'medium' | 'high';

export interface SafetyConfig {
  codeword_set: boolean;
  cancelword_set: boolean;
  codeword_masked: string | null;
  cancelword_masked: string | null;
  sensitivity_level: SensitivityLevel;
}

export type Resolution = 'cancelled' | 'confirmed' | 'contact_acknowledged' | 'timed_out';

/** Fusion-engine output (CONTRACTS.md §3 `fuse`). Only the listed keys are relied on. */
export interface ConfidenceBreakdown {
  stress?: number;
  breathing?: number;
  silence_seconds?: number;
  codeword_used?: boolean;
  /** You held the phone app's "notify circle" control. */
  manual_trigger?: boolean;
  score?: number;
  threshold?: number;
  sensitivity_level?: string;
  indicators?: string[];
  source?: string;
  beacon?: BeaconInfo;
  [key: string]: unknown;
}

export interface Alert {
  id: string;
  triggered_at: string;
  resolved_at: string | null;
  resolution: Resolution | null;
  resolution_method: string | null;
  confidence_breakdown: ConfidenceBreakdown | null;
  location_lat: number | null;
  location_lng: number | null;
  is_test: boolean;
  summary_text: string | null;
  queue_published_at: string | null;
}

export type DeliveryStatus = 'sent' | 'delivered' | 'failed' | 'unknown';

export interface Dispatch {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  message_sent: string;
  sent_via: 'sms' | 'push' | 'call' | null;
  sent_at: string;
  used_fallback_template: boolean;
  contact_reply: string | null;
  delivery_status: DeliveryStatus;
}

export interface AlertDetail extends Alert {
  dispatches: Dispatch[];
}

export interface AlertPage {
  items: Alert[];
  next_before: string | null;
}

export interface PendingAlert {
  alert_event_id: string;
  dispatch_at: string;
}

export interface ProtectionStatus {
  protection_active: boolean;
  protection_started_at: string | null;
  sensitivity_level: SensitivityLevel;
  pending_alert: PendingAlert | null;
  active_alert_id: string | null;
}

export interface BeaconRelayHop {
  relay: string;
  seen_at: string | null;
  lat: number | null;
  lng: number | null;
}

export interface BeaconInfo {
  hop_count: number;
  relay_path: BeaconRelayHop[];
  packet_created_at: string;
  received_at: string;
  battery?: number | null;
}

export interface BeaconRelayResponse {
  accepted: boolean;
  duplicate: boolean;
  reason: string;
  alert_event_id: string | null;
}

export interface BeaconDelivery {
  msg_id: string;
  packet_type: 'sos' | 'cancel';
  hop_count: number;
  relay_path: BeaconRelayHop[];
  packet_created_at: string;
  received_at: string;
}

// ---------- Session (token kept in localStorage) ----------

const SESSION_KEY = 'silentsignal.user.session';

export interface Session {
  token: string;
  user: User;
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed && typeof parsed.token === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

// ---------- Transport ----------

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** Called whenever an authenticated request comes back 401 (session is cleared first). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** FastAPI errors are `{"detail": "..."}`; 422s carry a list of `{loc, msg}` items. */
function detailMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          if (!item || typeof item !== 'object') return String(item);
          const { loc, msg } = item as { loc?: unknown; msg?: unknown };
          const field = Array.isArray(loc) ? loc.filter((part) => part !== 'body').join('.') : '';
          const text = typeof msg === 'string' ? msg.replace(/^Value error, /, '') : JSON.stringify(item);
          return field ? `${field}: ${text}` : text;
        })
        .join('; ');
    }
  }
  return `Request failed (HTTP ${status}).`;
}

type Query = Record<string, string | number | boolean | null | undefined>;

async function request<T>(
  method: string,
  path: string,
  options: { body?: unknown; query?: Query; auth?: boolean } = {},
): Promise<T> {
  const { body, query, auth = true } = options;
  const url = new URL(API_URL + path, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = loadSession()?.token;
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, `Can't reach the SilentSignal server (${API_URL}). Check your connection and try again.`);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && auth) {
      clearSession();
      unauthorizedHandler?.();
    }
    throw new ApiError(res.status, detailMessage(data, res.status));
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

// ---------- Endpoints (M5 auth, M6 contacts/config, M8 alerts, status) ----------

const id = (value: string) => encodeURIComponent(value);

export interface EvaluateRequest {
  stress?: number;
  breathing?: number;
  silence_seconds?: number;
  amplitude_db?: number[];
  frame_ms?: number;
  transcript?: string;
  location_lat?: number;
  location_lng?: number;
  manual_trigger?: boolean;
}

export interface EvaluateResponse {
  trigger: boolean;
  confidence_breakdown?: ConfidenceBreakdown;
  alert_event_id?: string;
  cancel_window_seconds?: number;
  dispatch_at?: string;
  cancelled_alert_id?: string;
  pending_alert_id?: string;
}

export interface TestAlertResponse {
  alert_event_id: string;
  dispatch_id: string;
  message_sent: string;
  delivery_status: string;
}

export const api = {
  signup: (body: SignupRequest) => request<AuthResponse>('POST', '/api/auth/signup', { body, auth: false }),
  login: (body: LoginRequest) => request<AuthResponse>('POST', '/api/auth/login', { body, auth: false }),
  me: () => request<User>('GET', '/api/auth/me'),

  listContacts: () => request<Contact[]>('GET', '/api/contacts'),
  addContact: (body: NewContact) => request<Contact>('POST', '/api/contacts', { body }),
  updateContact: (contactId: string, body: { name?: string; role?: ContactRole; priority_order?: number }) =>
    request<Contact>('PATCH', `/api/contacts/${id(contactId)}`, { body }),
  deleteContact: (contactId: string) => request<void>('DELETE', `/api/contacts/${id(contactId)}`),
  sendContactOtp: (contactId: string) =>
    request<{ otp_sent: boolean; debug_otp?: string | null }>('POST', `/api/contacts/${id(contactId)}/send-otp`),
  verifyContactOtp: (contactId: string, otp: string) =>
    request<{ verified: boolean; contact: Contact }>('POST', `/api/contacts/${id(contactId)}/verify-otp`, { body: { otp } }),

  getConfig: () => request<SafetyConfig>('GET', '/api/config'),
  setCodeword: (phrase: string) => request<SafetyConfig>('PUT', '/api/config/codeword', { body: { phrase } }),
  setCancelword: (phrase: string) => request<SafetyConfig>('PUT', '/api/config/cancelword', { body: { phrase } }),
  setSensitivity: (level: SensitivityLevel) =>
    request<SafetyConfig>('PUT', '/api/config/sensitivity', { body: { level } }),

  listAlerts: (params: { since?: string; before?: string; limit?: number } = {}) =>
    request<AlertPage>('GET', '/api/alerts', { query: params }),
  getAlert: (alertId: string) => request<AlertDetail>('GET', `/api/alerts/${id(alertId)}`),

  getStatus: () => request<ProtectionStatus>('GET', '/api/status'),

  startProtection: () =>
    request<{ protection_active: boolean; protection_started_at: string }>('POST', '/api/detection/session/start'),
  stopProtection: () => request<{ protection_active: boolean }>('POST', '/api/detection/session/stop'),
  evaluate: (body: EvaluateRequest) => request<EvaluateResponse>('POST', '/api/detection/evaluate', { body }),
  resolveAlert: (alertId: string, resolution: 'cancelled' | 'confirmed', resolution_method?: string) =>
    request<Alert>('POST', `/api/alerts/${id(alertId)}/resolve`, { body: { resolution, resolution_method } }),
  sendTestAlert: (contactId: string) =>
    request<TestAlertResponse>('POST', '/api/test-alert', { body: { contact_id: contactId } }),

  beaconPublicKey: () => request<{ public_key: string; version: number }>('GET', '/api/beacon/public-key', { auth: false }),
  registerBeaconDevice: (deviceId: string, publicKey: string) =>
    request<{ device_id: string; public_key: string }>('POST', '/api/beacon/devices', {
      body: { device_id: deviceId, public_key: publicKey },
    }),
  relayBeacon: (packetB64: string, relayPath: BeaconRelayHop[]) =>
    request<BeaconRelayResponse>('POST', '/api/beacon/relay', { body: { packet_b64: packetB64, relay_path: relayPath } }),
  alertBeacon: (alertId: string) => request<BeaconDelivery[]>('GET', `/api/alerts/${id(alertId)}/beacon`),
};
