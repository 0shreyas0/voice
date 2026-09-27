'use client';

import { Building2, Eye, Hospital, PhoneCall, Shield, ShieldCheck } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import { SafeHavenModule } from '@/plugins/safe_havens';

export default function SafePlacesPage() {
  const currentLocation = useCurrentLocation();

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Interactive Route Navigator"
          title="Safe Places & Safe Havens"
          description="Pre-verified public sanctuaries with active personnel, lit perimeters, and direct walking waypoints."
        />
      </div>

      {/* Main Panoramic Safe Haven Module */}
      <SafeHavenModule userLocation={currentLocation} />

      {/* Desktop Safe Haven Category Guide & Commute Protocol */}
      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader
            eyebrow="Sanctuary Tier 1"
            title="Police & Security Precincts"
          />
          <CardBody className="flex flex-col gap-2 text-small text-ink-2">
            <div className="flex items-center gap-2 font-medium text-ink">
              <Shield className="size-4 text-route" />
              <span>24/7 Guaranteed Protection</span>
            </div>
            <p>
              Always staffed with emergency communication systems and illuminated exterior waiting foyers.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Sanctuary Tier 2"
            title="Hospitals & Emergency Rooms"
          />
          <CardBody className="flex flex-col gap-2 text-small text-ink-2">
            <div className="flex items-center gap-2 font-medium text-ink">
              <Hospital className="size-4 text-accent" />
              <span>Round-the-clock Active Staff</span>
            </div>
            <p>
              Open triage areas with active security staff, cameras, and public waiting rooms.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Sanctuary Tier 3"
            title="Transit & 24/7 Venues"
          />
          <CardBody className="flex flex-col gap-2 text-small text-ink-2">
            <div className="flex items-center gap-2 font-medium text-ink">
              <Building2 className="size-4 text-sand-500" />
              <span>Populated Public Foot Traffic</span>
            </div>
            <p>
              High-visibility hubs with bystanders and active illumination that discourage pursuit.
            </p>
          </CardBody>
        </Card>
      </div>

      {/* Commuter Safety Protocol */}
      <div className="flex flex-col gap-4 rounded-large border border-hairline bg-surface p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
            <ShieldCheck className="size-5" />
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-medium font-semibold text-ink">Commute Safety Protocol</span>
            <p className="text-small text-ink-2 max-w-2xl">
              When heading to a safe place, do not stare at your phone screen. Keep your phone in your pocket or talk naturally on headphones. Say your secret code word if you feel cornered — your contacts will be sent your coordinates silently.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
