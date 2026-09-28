// Typed client for the SilentSignal user backend (CONTRACTS.md §2.1/§2.2) and agents service (§7).
// Platform-independent: uses global fetch only, so it runs in React Native, the browser and Node tests.

export type Sensitivity = 'low' | 'medium' | 'high';
export type ContactRole = 'primary' | 'secondary' | 'workplace' | 'other';

export interface User { id: string; email: string; name: string }
export interface AuthResponse { access_token: string; token_type: string; user: User }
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
export interface Config {
  codeword_set: boolean;
  cancelword_set: boolean;
  codeword_masked: string | null;
  cancelword_masked: string | null;
  sensitivity_level: Sensitivity;
}
export interface Status {
  protection_active: boolean;
  protection_started_at: string | null;
  sensitivity_level: Sensitivity;
  pending_alert: { alert_event_id: string; dispatch_at: string } | null;
  active_alert_id: string | null;
}
export interface Alert {
  id: string;
  triggered_at: string;
  resolved_at: string | null;
  resolution: string | null;
  resolution_method: string | null;
  confidence_breakdown: Record<string, unknown> | null;
  location_lat: number | null;
  location_lng: number | null;
  is_test: boolean;
  summary_text: string | null;
  queue_published_at: string | null;
}
export interface EvaluateRequest {
  amplitude_db?: number[];
  frame_ms?: number;
  silence_seconds?: number;
  stress?: number;
  breathing?: number;
  transcript?: string;
  location_lat?: number;
  location_lng?: number;
  /** "Press & hold to notify circle": the backend treats this as a trigger (reason 'manual'). */
  manual_trigger?: boolean;
  /** Background level (dBFS) measured on-device from quiet, speech-free windows. */
  ambient_floor_db?: number;
  /** Pitch per frame in Hz, same length as amplitude_db; 0 = unvoiced. */
  f0_hz?: number[];
}
export interface EvaluateResponse {
  trigger: boolean;
  confidence_breakdown: Record<string, unknown> | null;
  alert_event_id: string | null;
  cancel_window_seconds: number | null;
  dispatch_at: string | null;
  cancelled_alert_id: string | null;
  pending_alert_id: string | null;
  transcript?: string | null;
}
/** Calm-voice baseline the server computes from the setup-screen calibration (cached for the walk). */
export interface Baseline {
  voiced_db: number;
  breath_db_low: number;
  breath_db_high: number;
  level_calm_db: number;
  level_loud_db: number;
  baseline_f0_hz: number;
  jitter_baseline_hz: number;
}
export interface SessionStart {
  protection_active: true;
  protection_started_at: string;
  baseline: Baseline | null;
  /** Plaintext phrases so the phone can spot the code word on-device while offline. */
  keywords: { codeword: string | null; cancelword: string | null };
}
export interface BeaconRelayHop { relay: string; seen_at: string | null; lat: number | null; lng: number | null }
export interface BeaconRelayResponse { accepted: boolean; duplicate: boolean; reason: string; alert_event_id: string | null }
/** Opaque conversation history owned by the onboarding agent; sent back verbatim. */
export interface ChatMessage { role: string; content: unknown }

/** HTTP or network failure. `status` 0 = the server could not be reached. */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly detail: string) {
    super(detail);
    this.name = 'ApiError';
  }
}

/** True when a service is down/unreachable (used to fall back from the agents service). */
export function isUnavailable(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504);
}

function detailOf(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  // Pydantic 422: [{loc, msg, type}, ...]
  if (Array.isArray(detail)) {
    return detail.map((d) => (d && typeof d.msg === 'string' ? d.msg : JSON.stringify(d))).join('; ');
  }
  return `Request failed (${status})`;
}

export interface ClientOptions {
  apiUrl: string;
  agentsUrl: string;
  getToken: () => string | null;
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

export function createApiClient(opts: ClientOptions) {
  const doFetch = opts.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  async function request<T>(base: string, method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = auth ? opts.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;

    let res: Response;
    try {
      res = await doFetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new ApiError(0, `Can't reach ${base}. Check your connection.`);
    }
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!res.ok) {
      if (res.status === 401 && token) opts.onUnauthorized?.();
      throw new ApiError(res.status, detailOf(parsed, res.status));
    }
    return parsed as T;
  }

  const api = (method: string, path: string, body?: unknown) => request<any>(opts.apiUrl, method, path, body);
  const agents = (method: string, path: string, body?: unknown) => request<any>(opts.agentsUrl, method, path, body);

  return {
    // §2.1 auth
    signup: (email: string, password: string, name: string): Promise<AuthResponse> =>
      request(opts.apiUrl, 'POST', '/api/auth/signup', { email, password, name }, false),
    login: (email: string, password: string): Promise<AuthResponse> =>
      request(opts.apiUrl, 'POST', '/api/auth/login', { email, password }, false),

    // §2.1 contacts / config / status
    listContacts: (): Promise<Contact[]> => api('GET', '/api/contacts'),
    addContact: (c: { name: string; phone: string; role?: ContactRole }): Promise<Contact> => api('POST', '/api/contacts', c),
    updateContact: (id: string, patch: { name?: string; role?: ContactRole }): Promise<Contact> =>
      api('PATCH', `/api/contacts/${encodeURIComponent(id)}`, patch),
    deleteContact: (id: string): Promise<null> => api('DELETE', `/api/contacts/${encodeURIComponent(id)}`),
    sendContactOtp: (id: string): Promise<{ otp_sent: boolean; debug_otp?: string | null }> =>
      api('POST', `/api/contacts/${encodeURIComponent(id)}/send-otp`),
    verifyContactOtp: (id: string, otp: string): Promise<{ verified: boolean; contact: Contact }> =>
      api('POST', `/api/contacts/${encodeURIComponent(id)}/verify-otp`, { otp }),
    getConfig: (): Promise<Config> => api('GET', '/api/config'),
    setCodeword: (phrase: string): Promise<Config> => api('PUT', '/api/config/codeword', { phrase }),
    setCancelword: (phrase: string): Promise<Config> => api('PUT', '/api/config/cancelword', { phrase }),
    setSensitivity: (level: Sensitivity): Promise<Config> => api('PUT', '/api/config/sensitivity', { level }),
    getStatus: (): Promise<Status> => api('GET', '/api/status'),
    listAlerts: (params?: { limit?: number; before?: string }): Promise<{ items: Alert[]; next_before: string | null }> =>
      api('GET', '/api/alerts' + (params ? '?' + new URLSearchParams(Object.entries(params ?? {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString() : '')),

    // §2.2 detection + resolve
    startSession: (calibration?: { calibration_db: number[]; calibration_f0_hz?: number[] }): Promise<SessionStart> =>
      api('POST', '/api/detection/session/start', calibration),
    stopSession: (): Promise<{ protection_active: false }> => api('POST', '/api/detection/session/stop'),
    evaluate: (body: EvaluateRequest): Promise<EvaluateResponse> => api('POST', '/api/detection/evaluate', body),
    cancelAlert: (id: string): Promise<Alert> =>
      api('POST', `/api/alerts/${encodeURIComponent(id)}/resolve`, { resolution: 'cancelled', resolution_method: 'app_cancel' }),
    confirmAlert: (id: string): Promise<Alert> =>
      api('POST', `/api/alerts/${encodeURIComponent(id)}/resolve`, { resolution: 'confirmed' }),
    sendTestAlert: (contact_id: string): Promise<{ alert_event_id: string; dispatch_id: string; message_sent: string; delivery_status: string }> =>
      api('POST', '/api/test-alert', { contact_id }),

    beaconPublicKey: (): Promise<{ public_key: string; version: number }> =>
      request(opts.apiUrl, 'GET', '/api/beacon/public-key', undefined, false),
    registerBeaconDevice: (deviceId: string, publicKey: string): Promise<{ device_id: string; public_key: string }> =>
      api('POST', '/api/beacon/devices', { device_id: deviceId, public_key: publicKey }),
    relayBeacon: (packetB64: string, relayPath: BeaconRelayHop[]): Promise<BeaconRelayResponse> =>
      api('POST', '/api/beacon/relay', { packet_b64: packetB64, relay_path: relayPath }),

    // §7 agents service
    onboardingChat: (messages: ChatMessage[]): Promise<{ reply: string; messages: ChatMessage[] }> =>
      agents('POST', '/agents/onboarding/chat', { messages }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
