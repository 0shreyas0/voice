'use client';

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { api, type ProtectionStatus } from '@/api';

const POLL_MS = 10000;

interface ProtectionStatusValue {
  status: ProtectionStatus | null;
  /** The last poll failed and there is no status to show yet. */
  failed: boolean;
  busy: boolean;
  refresh: () => Promise<void>;
  startProtection: () => Promise<void>;
  stopProtection: () => Promise<void>;
  toggleProtection: () => Promise<void>;
  cancelPendingAlert: () => Promise<void>;
  confirmPendingAlert: () => Promise<void>;
}

const ProtectionStatusContext = createContext<ProtectionStatusValue>({
  status: null,
  failed: false,
  busy: false,
  refresh: async () => {},
  startProtection: async () => {},
  stopProtection: async () => {},
  toggleProtection: async () => {},
  cancelPendingAlert: async () => {},
  confirmPendingAlert: async () => {},
});

/** Polls GET /api/status and provides full start/stop protection and alert resolution across web UI. */
export function ProtectionStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ProtectionStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api.getStatus();
      setStatus(s);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    load();
    const timer = window.setInterval(() => {
      if (!cancelled) load();
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load]);

  const startProtection = useCallback(async () => {
    setBusy(true);
    try {
      await api.startProtection();
      await load();
    } finally {
      setBusy(false);
    }
  }, [load]);

  const stopProtection = useCallback(async () => {
    setBusy(true);
    try {
      await api.stopProtection();
      await load();
    } finally {
      setBusy(false);
    }
  }, [load]);

  const toggleProtection = useCallback(async () => {
    if (status?.protection_active) {
      await stopProtection();
    } else {
      await startProtection();
    }
  }, [status?.protection_active, startProtection, stopProtection]);

  const cancelPendingAlert = useCallback(async () => {
    const alertId = status?.pending_alert?.alert_event_id;
    if (!alertId) return;
    setBusy(true);
    try {
      await api.resolveAlert(alertId, 'cancelled', 'manual_web_cancel');
      await load();
    } finally {
      setBusy(false);
    }
  }, [status?.pending_alert?.alert_event_id, load]);

  const confirmPendingAlert = useCallback(async () => {
    const alertId = status?.pending_alert?.alert_event_id;
    if (!alertId) return;
    setBusy(true);
    try {
      await api.resolveAlert(alertId, 'confirmed', 'manual_web_confirm');
      await load();
    } finally {
      setBusy(false);
    }
  }, [status?.pending_alert?.alert_event_id, load]);

  return (
    <ProtectionStatusContext.Provider
      value={{
        status,
        failed,
        busy,
        refresh: load,
        startProtection,
        stopProtection,
        toggleProtection,
        cancelPendingAlert,
        confirmPendingAlert,
      }}
    >
      {children}
    </ProtectionStatusContext.Provider>
  );
}

export function useProtectionStatus(): ProtectionStatusValue {
  return useContext(ProtectionStatusContext);
}
