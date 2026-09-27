// The hold-to-notify flow against a fake API. Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, type EvaluateRequest, type EvaluateResponse } from './client';
import { notifyCircle } from './notifyCircle';

const base: EvaluateResponse = {
  trigger: true,
  confidence_breakdown: { reason: 'manual', manual_trigger: true, indicators: ['manual'] },
  alert_event_id: null,
  cancel_window_seconds: 30,
  dispatch_at: '2026-09-27T21:00:30+00:00',
  cancelled_alert_id: null,
  pending_alert_id: null,
};

function fakeApi(opts: { evaluate?: Partial<EvaluateResponse>; confirm?: 'ok' | ApiError } = {}) {
  const calls: string[] = [];
  const bodies: EvaluateRequest[] = [];
  return {
    calls,
    bodies,
    api: {
      startSession: async () => {
        calls.push('start');
        return {
          protection_active: true as const,
          protection_started_at: '2026-09-27T21:00:00+00:00',
          baseline: null,
          keywords: { codeword: null, cancelword: null },
        };
      },
      evaluate: async (b: EvaluateRequest) => {
        calls.push('evaluate');
        bodies.push(b);
        return { ...base, alert_event_id: 'a-1', ...opts.evaluate };
      },
      confirmAlert: async (id: string) => {
        calls.push(`confirm ${id}`);
        if (opts.confirm instanceof ApiError) throw opts.confirm;
        return {} as never;
      },
    },
  };
}

describe('notifyCircle (press & hold)', () => {
  it('starts the session, sends the manual trigger with location, then confirms', async () => {
    const f = fakeApi();
    const res = await notifyCircle(f.api, { location: { lat: 40.75, lng: -73.98 } });
    assert.deepEqual(f.calls, ['start', 'evaluate', 'confirm a-1']);
    assert.deepEqual(f.bodies[0], { manual_trigger: true, location_lat: 40.75, location_lng: -73.98 });
    assert.deepEqual(res, { kind: 'notified', alertId: 'a-1' });
  });

  it('omits an unknown location', async () => {
    const f = fakeApi();
    await notifyCircle(f.api, { location: null });
    assert.deepEqual(f.calls, ['start', 'evaluate', 'confirm a-1']);
    assert.deepEqual(f.bodies[0], { manual_trigger: true });
  });

  it('confirms the already pending alert when evaluate returns pending_alert_id', async () => {
    const f = fakeApi({ evaluate: { alert_event_id: null, pending_alert_id: 'p-7', dispatch_at: null } });
    const res = await notifyCircle(f.api, { location: null });
    assert.deepEqual(f.calls, ['start', 'evaluate', 'confirm p-7']);
    assert.deepEqual(res, { kind: 'notified', alertId: 'p-7' });
  });

  it('treats 409 on confirm as already notified', async () => {
    const f = fakeApi({ confirm: new ApiError(409, 'alert already resolved') });
    const res = await notifyCircle(f.api, { location: null });
    assert.deepEqual(res, { kind: 'notified', alertId: 'a-1' });
  });

  it('falls back to the countdown when confirm fails otherwise', async () => {
    const f = fakeApi({ confirm: new ApiError(0, "Can't reach the server") });
    const res = await notifyCircle(f.api, { location: null });
    assert.equal(res.kind, 'countdown');
    assert.equal(res.kind === 'countdown' && res.alertId, 'a-1');
    assert.equal(res.kind === 'countdown' && res.dispatchAt, base.dispatch_at);
  });

  it('throws when the backend returns no alert id (nothing to confirm)', async () => {
    const f = fakeApi({ evaluate: { trigger: false, alert_event_id: null, pending_alert_id: null } });
    await assert.rejects(notifyCircle(f.api, { location: null }));
    assert.deepEqual(f.calls, ['start', 'evaluate']);
  });
});
