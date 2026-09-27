'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type ProtectionStatus } from '@/api';

const POLL_MS = 15000;

interface ProtectionStatusValue {
  status: ProtectionStatus | null;
  /** The last poll failed and there is no status to show yet. */
  failed: boolean;
}

const ProtectionStatusContext = createContext<ProtectionStatusValue>({ status: null, failed: false });

/** Polls GET /api/status every 15 s for the whole signed-in shell (header + dashboard share one poll). */
export function ProtectionStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ProtectionStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getStatus()
        .then((s) => {
          if (cancelled) return;
          setStatus(s);
          setFailed(false);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return <ProtectionStatusContext.Provider value={{ status, failed }}>{children}</ProtectionStatusContext.Provider>;
}

export function useProtectionStatus(): ProtectionStatusValue {
  return useContext(ProtectionStatusContext);
}
