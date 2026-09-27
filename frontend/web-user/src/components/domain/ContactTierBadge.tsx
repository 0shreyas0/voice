'use client';

import type { ReactNode } from 'react';
import { Briefcase, Star, UserRound, Users } from 'lucide-react';
import type { ContactRole } from '@/api';
import { Chip, type ChipTone } from '@/components/ui/chip';

export const CONTACT_TIERS: { value: ContactRole; label: string; description: string }[] = [
  { value: 'primary', label: 'Primary', description: 'First person contacted in an alert' },
  { value: 'secondary', label: 'Secondary', description: 'Contacted after the primary contact' },
  { value: 'workplace', label: 'Workplace', description: 'Work-related emergency contact' },
  { value: 'other', label: 'Other', description: 'Another trusted person' },
];

const TIER_STYLE: Record<ContactRole, { tone: ChipTone; icon: ReactNode }> = {
  primary: { tone: 'accent', icon: <Star aria-hidden="true" /> },
  secondary: { tone: 'neutral', icon: <UserRound aria-hidden="true" /> },
  workplace: { tone: 'outline', icon: <Briefcase aria-hidden="true" /> },
  other: { tone: 'outline', icon: <Users aria-hidden="true" /> },
};

export function tierLabel(role: ContactRole): string {
  return CONTACT_TIERS.find((t) => t.value === role)?.label ?? role;
}

/** Tier pill for a trusted contact (Primary, Secondary, Workplace, Other). */
export default function ContactTierBadge({ role }: { role: ContactRole | null }) {
  if (!role) return <span className="text-small text-ink-3">No tier</span>;
  const style = TIER_STYLE[role] ?? { tone: 'neutral' as const, icon: null };
  return (
    <Chip tone={style.tone} icon={style.icon}>
      {tierLabel(role)}
    </Chip>
  );
}
