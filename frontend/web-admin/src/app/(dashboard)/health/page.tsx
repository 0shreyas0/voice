'use client';

import { DependencyGrid } from '../../../components/domain/Health';
import { PageHeader } from '../../../components/ui/Text';

export default function HealthPage() {
  return (
    <>
      <PageHeader
        eyebrow="Platform"
        title="System health"
        description="One signal per dependency of the admin backend (GET /health), refreshed every 10 seconds. The user-side alert path does not depend on any of these."
      />
      <DependencyGrid />
    </>
  );
}
