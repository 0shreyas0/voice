'use client';

import HealthPanel from '../../../components/HealthPanel';

export default function HealthPage() {
  return (
    <>
      <h1>System health</h1>
      <p className="lede">
        One signal per dependency of the admin backend, refreshed every 10 seconds. The user-side alert path does not
        depend on any of these.
      </p>
      <HealthPanel />
    </>
  );
}
