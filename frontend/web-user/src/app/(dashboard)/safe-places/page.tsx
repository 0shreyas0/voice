'use client';

import { PageHeader } from '@/components/ui/page-header';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import { SafeHavenModule } from '@/plugins/safe_havens';

export default function SafePlacesPage() {
  const currentLocation = useCurrentLocation();
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        eyebrow="Safe havens"
        title="Safe places"
        description="Somewhere with people around to walk towards, and the way there."
      />
      <SafeHavenModule userLocation={currentLocation} />
    </div>
  );
}
