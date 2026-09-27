// "Press & hold to notify circle" — a real manual trigger. Platform-independent (tested with npm test).
//   1. Start the session — always: it's idempotent (keeps the original start) and the polled status
//      may be stale, so skipping it could make evaluate 409. No microphone involved.
//   2. POST /api/detection/evaluate {manual_trigger: true, location?} → the backend creates the alert
//      (reason 'manual'), or returns the already pending/active one as pending_alert_id.
//   3. Resolve it as confirmed so the backend dispatches now instead of after the countdown.
//      409 = already resolved/dispatched: the circle has been notified. Any other failure: the
//      countdown still dispatches at dispatch_at, so the caller shows the check-in countdown.
import { ApiError, type ApiClient, type EvaluateRequest } from './client';

export type NotifyResult =
  | { kind: 'notified'; alertId: string }
  | { kind: 'countdown'; alertId: string; dispatchAt: string | null; error: unknown };

export async function notifyCircle(
  api: Pick<ApiClient, 'startSession' | 'evaluate' | 'confirmAlert'>,
  opts: { location: { lat: number; lng: number } | null },
): Promise<NotifyResult> {
  await api.startSession();

  const body: EvaluateRequest = { manual_trigger: true };
  if (opts.location) {
    body.location_lat = opts.location.lat;
    body.location_lng = opts.location.lng;
  }
  const res = await api.evaluate(body);
  const alertId = res.alert_event_id ?? res.pending_alert_id;
  if (!alertId) throw new Error("Couldn't reach your circle just now. Hold again to retry.");

  try {
    await api.confirmAlert(alertId);
    return { kind: 'notified', alertId };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return { kind: 'notified', alertId };
    return { kind: 'countdown', alertId, dispatchAt: res.dispatch_at, error };
  }
}
