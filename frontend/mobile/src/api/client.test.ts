// Verifies the HTTP calls the app makes match CONTRACTS.md (paths, methods, auth header, bodies)
// and that API errors surface the backend `detail` verbatim. Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, createApiClient, isUnavailable } from './client';

type Seen = { url: string; method: string; headers: Record<string, string>; body: unknown };

function setup(respond: (s: Seen) => { status: number; body?: unknown } | 'network-error' = () => ({ status: 200, body: {} })) {
  const seen: Seen[] = [];
  let unauthorized = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const s: Seen = {
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    };
    seen.push(s);
    const r = respond(s);
    if (r === 'network-error') throw new TypeError('Network request failed');
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  const api = createApiClient({
    apiUrl: 'http://api.test',
    agentsUrl: 'http://agents.test',
    getToken: () => 'tok-123',
    onUnauthorized: () => unauthorized++,
    fetchImpl,
  });
  return { api, seen, unauthorized: () => unauthorized };
}

describe('api client', () => {
  it('posts evaluate with the bearer token and the loop payload', async () => {
    const { api, seen } = setup();
    await api.evaluate({ amplitude_db: [-30, -60], frame_ms: 100, silence_seconds: 0.1, transcript: 'hello' });
    assert.equal(seen[0].url, 'http://api.test/api/detection/evaluate');
    assert.equal(seen[0].method, 'POST');
    assert.equal(seen[0].headers.Authorization, 'Bearer tok-123');
    assert.equal(seen[0].headers['Content-Type'], 'application/json');
    assert.deepEqual(seen[0].body, { amplitude_db: [-30, -60], frame_ms: 100, silence_seconds: 0.1, transcript: 'hello' });
  });

  it('sends the manual trigger (hold to notify) with location on evaluate', async () => {
    const { api, seen } = setup(() => ({
      status: 200,
      body: { trigger: true, confidence_breakdown: { reason: 'manual' }, alert_event_id: 'a-9', pending_alert_id: null },
    }));
    const res = await api.evaluate({ manual_trigger: true, location_lat: 40.75, location_lng: -73.98 });
    assert.equal(seen[0].url, 'http://api.test/api/detection/evaluate');
    assert.equal(seen[0].method, 'POST');
    assert.equal(seen[0].headers.Authorization, 'Bearer tok-123');
    assert.deepEqual(seen[0].body, { manual_trigger: true, location_lat: 40.75, location_lng: -73.98 });
    assert.equal(res.alert_event_id, 'a-9');

    await api.evaluate({ manual_trigger: true });
    assert.deepEqual(seen[1].body, { manual_trigger: true }, 'no location keys when location is unknown');
  });

  it('cancel and confirm resolve the alert as specified', async () => {
    const { api, seen } = setup();
    await api.cancelAlert('a-1');
    await api.confirmAlert('a-2');
    assert.equal(seen[0].url, 'http://api.test/api/alerts/a-1/resolve');
    assert.deepEqual(seen[0].body, { resolution: 'cancelled', resolution_method: 'app_cancel' });
    assert.equal(seen[1].url, 'http://api.test/api/alerts/a-2/resolve');
    assert.deepEqual(seen[1].body, { resolution: 'confirmed' });
  });

  it('session start/stop, status and agents endpoints', async () => {
    const { api, seen } = setup();
    await api.startSession();
    await api.stopSession();
    await api.getStatus();
    await api.onboardingChat([{ role: 'user', content: 'hi' }]);
    assert.deepEqual(
      seen.map((s) => `${s.method} ${s.url}`),
      [
        'POST http://api.test/api/detection/session/start',
        'POST http://api.test/api/detection/session/stop',
        'GET http://api.test/api/status',
        'POST http://agents.test/agents/onboarding/chat',
      ],
    );
    assert.deepEqual(seen[3].body, { messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(seen[3].headers.Authorization, 'Bearer tok-123');
    assert.equal(seen[0].body, undefined, 'session start without a calibration sends no body');
    assert.equal(seen[0].headers['Content-Type'], undefined);
  });

  it('session start sends the calm-voice calibration when there is one', async () => {
    const { api, seen } = setup();
    await api.startSession({ calibration_db: [-30, -31], calibration_f0_hz: [180, 0] });
    assert.equal(seen[0].url, 'http://api.test/api/detection/session/start');
    assert.deepEqual(seen[0].body, { calibration_db: [-30, -31], calibration_f0_hz: [180, 0] });
  });

  it('login does not send a token', async () => {
    const { api, seen } = setup(() => ({ status: 200, body: { access_token: 't', token_type: 'bearer', user: {} } }));
    await api.login('demo@silentsignal.dev', 'demo-password-123');
    assert.equal(seen[0].headers.Authorization, undefined);
    assert.deepEqual(seen[0].body, { email: 'demo@silentsignal.dev', password: 'demo-password-123' });
  });

  it('surfaces the collision-check detail verbatim', async () => {
    const detail = "'is dinner ready' and 'not right now' sound too similar";
    const { api } = setup(() => ({ status: 400, body: { detail } }));
    await assert.rejects(api.setCodeword('is dinner ready'), (e: unknown) => e instanceof ApiError && e.status === 400 && e.detail === detail);
  });

  it('joins pydantic 422 messages', async () => {
    const { api } = setup(() => ({ status: 422, body: { detail: [{ loc: ['body', 'phone'], msg: 'invalid phone', type: 'value_error' }] } }));
    await assert.rejects(api.addContact({ name: 'x', phone: 'abc' }), (e: unknown) => e instanceof ApiError && e.detail === 'invalid phone');
  });

  it('401 triggers onUnauthorized; network errors and 503 count as unavailable', async () => {
    const a = setup(() => ({ status: 401, body: { detail: 'invalid token' } }));
    await assert.rejects(a.api.getStatus());
    assert.equal(a.unauthorized(), 1);

    const b = setup(() => 'network-error');
    const netErr = await b.api.onboardingChat([]).catch((e) => e);
    assert.ok(netErr instanceof ApiError && netErr.status === 0 && isUnavailable(netErr));

    const c = setup(() => ({ status: 503, body: { detail: 'agents disabled' } }));
    assert.ok(isUnavailable(await c.api.onboardingChat([]).catch((e) => e)));

    const d = setup(() => ({ status: 400, body: { detail: 'bad' } }));
    assert.ok(!isUnavailable(await d.api.onboardingChat([]).catch((e) => e)));
  });
});
