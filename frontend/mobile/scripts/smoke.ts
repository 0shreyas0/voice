/// <reference types="node" />
// Live smoke test: the app's real detection loop + fixture sources + API client against a running
// user backend. Each scenario uses a fresh user. Start the backend with a short countdown, e.g.
//   CANCEL_WINDOW_SECONDS=5 LIAISON_ENABLED=false REVIEW_ENABLED=false \
//     .venv/Scripts/python -m uvicorn user_backend.main:app --port 8050
// then:  SMOKE_API_URL=http://localhost:8050 npm run smoke
import { randomUUID } from 'node:crypto';
import { ApiError, createApiClient, type ApiClient, type Status } from '../src/api/client';
import { createFixtureSource, DEFAULT_MOCK_PHRASES } from '../src/detection/fixtureSource';
import { FIXTURES } from '../src/detection/fixtures';
import { createDetectionLoop, type LoopEvent } from '../src/detection/loop';

const API = process.env.SMOKE_API_URL || process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freshUser(): Promise<{ api: ApiClient; token: string }> {
  let token = '';
  const api = createApiClient({ apiUrl: API, agentsUrl: 'http://unused', getToken: () => token || null });
  const res = await api.signup(`mobile-smoke-${randomUUID()}@test.dev`, 'smoke-password-123', 'Mobile Smoke');
  token = res.access_token;
  await api.setCodeword(DEFAULT_MOCK_PHRASES.codeword);
  await api.setCancelword(DEFAULT_MOCK_PHRASES.cancelword);
  await api.setSensitivity('medium');
  await api.addContact({ name: 'Smoke Contact', phone: '+15555550199', role: 'primary' });
  return { api, token };
}

async function replay(api: ApiClient, name: string) {
  const fixture = FIXTURES.find((f) => f.fixture.name === name)!.fixture;
  const events: LoopEvent[] = [];
  let calls = 0;
  await createDetectionLoop({
    source: createFixtureSource(fixture),
    evaluate: (body) => {
      calls++;
      return api.evaluate(body);
    },
    location: { current: () => ({ lat: 42.3398, lng: -71.0892 }) },
    onEvent: (e) => events.push(e),
    sleep: async () => {},
  }).start();
  const errors = events.filter((e) => e.type === 'error');
  if (errors.length) throw new Error(`loop errors: ${errors.map((e) => String((e as { error: unknown }).error)).join('; ')}`);
  const triggers = events.filter((e) => e.type === 'trigger') as Extract<LoopEvent, { type: 'trigger' }>[];
  const cancels = events.filter((e) => e.type === 'cancelled') as Extract<LoopEvent, { type: 'cancelled' }>[];
  const evaluated = events.filter((e) => e.type === 'evaluated') as Extract<LoopEvent, { type: 'evaluated' }>[];
  return { calls, triggers, cancels, evaluated };
}

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// GET /api/alerts/{id} (AlertDetail with dispatches) is not used by the app, so it isn't in the client.
async function alertDetail(token: string, id: string) {
  const res = await fetch(`${API}/api/alerts/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  check(res.ok, `GET /api/alerts/${id} -> ${res.status}`);
  return (await res.json()) as { resolution: string | null; dispatches: { sent_via: string; used_fallback_template: boolean; delivery_status: string }[] };
}

const scenarios: [string, () => Promise<string>][] = [
  [
    'calm_call -> no trigger',
    async () => {
      const { api } = await freshUser();
      await api.startSession();
      const r = await replay(api, 'calm_call');
      check(r.calls === 15, `expected 15 evaluate calls, got ${r.calls}`);
      check(r.triggers.length === 0, 'calm call triggered');
      const maxScore = Math.max(...r.evaluated.map((e) => Number(e.response.confidence_breakdown?.score ?? 0)));
      await api.stopSession();
      return `15 evaluate calls, no trigger (max score ${maxScore})`;
    },
  ],
  [
    'agitated_then_silence -> multi-signal trigger, app cancel',
    async () => {
      const { api } = await freshUser();
      await api.startSession();
      const r = await replay(api, 'agitated_then_silence');
      check(r.triggers.length === 1, `expected 1 trigger, got ${r.triggers.length}`);
      const t = r.triggers[0];
      const at = r.evaluated.findIndex((e) => e.response.alert_event_id === t.alertId);
      const b = r.evaluated[at].response.confidence_breakdown as { indicators: string[]; score: number; reason: string };
      const status = await api.getStatus();
      check(status.pending_alert?.alert_event_id === t.alertId, 'status.pending_alert does not show the alert');
      const resolved = await api.cancelAlert(t.alertId);
      check(resolved.resolution === 'cancelled' && resolved.resolution_method === 'app_cancel', `resolve returned ${JSON.stringify(resolved)}`);
      const again = await api.cancelAlert(t.alertId).then(() => 200, (e) => (e instanceof ApiError ? e.status : -1));
      check(again === 409, `second cancel should be 409, got ${again}`);
      const after = await api.getStatus();
      check(!after.pending_alert, 'pending alert still shown after cancel');
      await api.stopSession();
      return `trigger at t=${(at + 1) * 2}s (${b.reason}, indicators ${b.indicators.join('+')}, score ${b.score}); app cancel 200, repeat 409`;
    },
  ],
  [
    'cancel_during_countdown -> codeword trigger, cancel word cancels',
    async () => {
      const { api, token } = await freshUser();
      await api.startSession();
      const r = await replay(api, 'cancel_during_countdown');
      check(r.triggers.length === 1, `expected 1 trigger, got ${r.triggers.length}`);
      check(r.cancels.length === 1 && r.cancels[0].alertId === r.triggers[0].alertId, 'cancel word did not cancel the alert');
      const status = await api.getStatus();
      check(!status.pending_alert && !status.active_alert_id, 'alert still pending/active after cancel word');
      const detail = await alertDetail(token, r.triggers[0].alertId);
      check(detail.resolution === 'cancelled', `stored resolution ${detail.resolution}`);
      await api.stopSession();
      return `trigger ${r.triggers[0].alertId.slice(0, 8)}, cancelled by cancel word in next window (stored resolution=cancelled, dispatches=${detail.dispatches.length})`;
    },
  ],
  [
    'codeword_spoken -> trigger, user confirms',
    async () => {
      const { api, token } = await freshUser();
      await api.startSession();
      const r = await replay(api, 'codeword_spoken');
      check(r.triggers.length === 1, `expected 1 trigger, got ${r.triggers.length}`);
      const resolved = await api.confirmAlert(r.triggers[0].alertId);
      check(resolved.resolution === 'confirmed', `confirm returned ${JSON.stringify(resolved)}`);
      await sleep(Math.max(0, Date.parse(r.triggers[0].dispatchAt ?? '') - Date.now()) + 5000);
      const status = await api.getStatus();
      const detail = await alertDetail(token, r.triggers[0].alertId);
      await api.stopSession();
      return `confirm 200 (resolution=confirmed); after the countdown: dispatches=${detail.dispatches.length}, active_alert_id=${status.active_alert_id ?? 'null'}`;
    },
  ],
  [
    'codeword_spoken -> countdown expires -> backend dispatches',
    async () => {
      const { api, token } = await freshUser();
      await api.startSession();
      const r = await replay(api, 'codeword_spoken');
      check(r.triggers.length === 1, `expected 1 trigger, got ${r.triggers.length}`);
      const t = r.triggers[0];
      const waitMs = Math.max(0, Date.parse(t.dispatchAt ?? '') - Date.now()) + 8000;
      let status: Status | null = null;
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        status = await api.getStatus();
        if (status.active_alert_id === t.alertId) break;
        await sleep(1000);
      }
      check(status?.active_alert_id === t.alertId, `no active alert after countdown (status ${JSON.stringify(status)})`);
      const detail = await alertDetail(token, t.alertId);
      check(detail.dispatches.length >= 1, 'no dispatch rows after countdown');
      await api.stopSession();
      const after = await api.evaluate({ amplitude_db: [-30], frame_ms: 100 }).then(
        () => 200,
        (e) => (e instanceof ApiError ? e.status : -1),
      );
      check(after === 409, `evaluate after stop should be 409, got ${after}`);
      const d = detail.dispatches[0];
      return `cancel window ${t.cancelWindowSeconds}s; active_alert_id set; ${detail.dispatches.length} dispatch(es) [${d.sent_via}, fallback=${d.used_fallback_template}, ${d.delivery_status}]; evaluate after stop -> 409`;
    },
  ],
];

async function main() {
  console.log(`SilentSignal mobile smoke test against ${API}`);
  let failed = 0;
  for (const [name, fn] of scenarios) {
    try {
      console.log(`PASS  ${name}: ${await fn()}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}: ${e instanceof ApiError ? `${e.status} ${e.detail}` : e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log(failed ? `${failed} scenario(s) failed` : 'all scenarios passed');
  process.exit(failed ? 1 : 0);
}

main();
