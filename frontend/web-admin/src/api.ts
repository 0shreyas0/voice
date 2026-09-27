/**
 * Typed client for the SilentSignal admin backend (CONTRACTS.md §6).
 * Used endpoints: auth (M17), alerts (M19), routing rules (M20), analytics (M21), audit (M22), health (M23).
 */

export const ADMIN_API_URL = (process.env.NEXT_PUBLIC_ADMIN_API_URL || 'http://localhost:8001').replace(/\/+$/, '');

// ---------- Types (CONTRACTS.md §6) ----------

export type Role = 'super_admin' | 'admin' | 'operator';

export interface Admin {
  id: string;
  email: string;
  role: Role;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  admin: Admin;
}

export type AlertStatus = 'new' | 'assigned' | 'acknowledged' | 'escalated' | 'closed';
export type Severity = 'high' | 'medium' | 'low';
export type Resolution = 'cancelled' | 'confirmed' | 'contact_acknowledged' | 'timed_out';

export interface ConfidenceBreakdown {
  stress?: number;
  breathing?: number;
  silence_seconds?: number;
  codeword_used?: boolean;
  /** The user held the phone app's "notify circle" control. */
  manual_trigger?: boolean;
  score?: number;
  threshold?: number;
  sensitivity_level?: string;
  indicators?: string[];
  min_indicators?: number;
  reason?: string;
  [key: string]: unknown;
}

export interface AdminAlert {
  id: string;
  source_alert_event_id: string;
  user_id: string;
  triggered_at: string;
  confidence_breakdown: ConfidenceBreakdown | null;
  location_lat: number | null;
  location_lng: number | null;
  status: AlertStatus;
  assigned_operator_id: string | null;
  assigned_operator_email: string | null;
  received_at: string;
  resolution: Resolution | null;
  resolved_at: string | null;
  is_test: boolean;
  severity: Severity;
}

export interface AuditEntry {
  id: string;
  actor_id: string;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown> | null;
  occurred_at: string;
}

export interface AdminAlertDetail extends AdminAlert {
  audit: AuditEntry[];
}

/** GET /admin/operators (admin+): picker for PATCH /admin/alerts/{id}/assign. */
export interface Operator {
  id: string;
  email: string;
  active_assignments: number;
}

export type RuleType = 'assign_available_operator' | 'escalate_unacknowledged' | 'route_by_location' | 'route_by_severity';

export interface RoutingRule {
  id: string;
  name: string;
  rule_type: RuleType;
  config: Record<string, unknown>;
  priority: number;
  active: boolean;
}

export type RoutingRuleInput = Omit<RoutingRule, 'id'>;

export interface DailyRollup {
  day: string;
  total_alerts: number | null;
  alerts_cancelled: number | null;
  alerts_confirmed: number | null;
  alerts_escalated: number | null;
  avg_resolution_seconds: number | string | null; // Postgres NUMERIC
}

export type HealthState = 'healthy' | 'unhealthy' | 'unconfigured';

export interface ComponentHealth {
  status: HealthState;
  checked_at: string;
  detail: string | null;
}

export interface HealthReport {
  status: HealthState;
  components: Record<string, ComponentHealth>;
}

// ---------- Session ----------

const SESSION_KEY = 'silentsignal.admin.session';

export interface Session {
  token: string;
  admin: Admin;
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

const ROLE_RANK: Record<Role, number> = { operator: 1, admin: 2, super_admin: 3 };

export function hasRole(role: Role | undefined, min: Role): boolean {
  return !!role && (ROLE_RANK[role] ?? 0) >= ROLE_RANK[min];
}

export const ROLE_LABELS: Record<Role, string> = { super_admin: 'Super admin', admin: 'Admin', operator: 'Operator' };

// ---------- Transport ----------

export class ApiError extends Error {
  readonly status: number;
  /** Per-field messages from a FastAPI validation error (`detail[].loc` → msg), e.g. `{ name: '…' }`. */
  readonly fields: Record<string, string>;

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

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

function detailFields(body: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  const detail = body && typeof body === 'object' ? (body as { detail?: unknown }).detail : undefined;
  if (!Array.isArray(detail)) return fields;
  for (const item of detail) {
    if (!item || typeof item !== 'object') continue;
    const { loc, msg } = item as { loc?: unknown; msg?: unknown };
    if (!Array.isArray(loc) || typeof msg !== 'string') continue;
    const field = loc.filter((part) => part !== 'body').join('.');
    if (field && !fields[field]) fields[field] = msg.replace(/^Value error, /, '');
  }
  return fields;
}

type Query = Record<string, string | number | boolean | null | undefined>;

async function request<T>(
  method: string,
  path: string,
  options: { body?: unknown; query?: Query; auth?: boolean } = {},
): Promise<T> {
  const { body, query, auth = true } = options;
  const url = new URL(ADMIN_API_URL + path, window.location.origin);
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
    throw new ApiError(0, `Can't reach the admin backend (${ADMIN_API_URL}).`);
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
    throw new ApiError(res.status, detailMessage(data, res.status), detailFields(data));
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}

/** Error text for a mutating action; 403s explain the role gate. */
export function actionError(err: unknown, role: Role | undefined): string {
  if (err instanceof ApiError && err.status === 403) {
    return `Your role (${role ? ROLE_LABELS[role] : 'unknown'}) isn't allowed to do this. ${err.message}`;
  }
  return errorMessage(err);
}

// ---------- Endpoints ----------

const id = (value: string) => encodeURIComponent(value);

export const api = {
  login: (email: string, password: string) =>
    request<LoginResponse>('POST', '/admin/auth/login', { body: { email, password }, auth: false }),
  me: () => request<Admin>('GET', '/admin/auth/me'),

  listAlerts: (params: { status?: AlertStatus; limit?: number; include_test?: boolean } = {}) =>
    request<AdminAlert[]>('GET', '/admin/alerts', { query: params }),
  getAlert: (alertId: string) => request<AdminAlertDetail>('GET', `/admin/alerts/${id(alertId)}`),
  acknowledge: (alertId: string) => request<AdminAlert>('PATCH', `/admin/alerts/${id(alertId)}/acknowledge`),
  setStatus: (alertId: string, status: AlertStatus) =>
    request<AdminAlert>('PATCH', `/admin/alerts/${id(alertId)}/status`, { body: { status } }),
  assign: (alertId: string, operatorId: string) =>
    request<AdminAlert>('PATCH', `/admin/alerts/${id(alertId)}/assign`, { body: { operator_id: operatorId } }),
  listOperators: () => request<Operator[]>('GET', '/admin/operators'),

  listRules: () => request<RoutingRule[]>('GET', '/admin/routing-rules'),
  createRule: (rule: RoutingRuleInput) => request<RoutingRule>('POST', '/admin/routing-rules', { body: rule }),
  updateRule: (ruleId: string, rule: Partial<RoutingRuleInput>) =>
    request<RoutingRule>('PUT', `/admin/routing-rules/${id(ruleId)}`, { body: rule }),
  deleteRule: (ruleId: string) => request<void>('DELETE', `/admin/routing-rules/${id(ruleId)}`),

  analyticsDaily: (days: number) => request<DailyRollup[]>('GET', '/admin/analytics/daily', { query: { days } }),
  runRollup: (day?: string) => request<DailyRollup>('POST', '/admin/analytics/rollup', { body: day ? { day } : {} }),

  audit: (params: { limit?: number; target_type?: string; target_id?: string } = {}) =>
    request<AuditEntry[]>('GET', '/admin/audit', { query: params }),

  health: () => request<HealthReport>('GET', '/health', { auth: false }),
};
