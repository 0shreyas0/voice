// Category glyphs: the same lucide icons in the native list and (as SVG strings) inside the map page.
import type { LucideIcon, LucideIconData, LucideIconNode } from 'lucide-react-native';
import Building, { __iconData as buildingData } from 'lucide-react-native/icons/building';
import Hospital, { __iconData as hospitalData } from 'lucide-react-native/icons/hospital';
import ShieldCheck, { __iconData as shieldData } from 'lucide-react-native/icons/shield-check';
import TrainFront, { __iconData as trainData } from 'lucide-react-native/icons/train-front';
import type { SafeHavenCategory } from './types';

export const CATEGORY: Record<SafeHavenCategory, { icon: LucideIcon; data: LucideIconData; label: string }> = {
  police: { icon: ShieldCheck, data: shieldData, label: 'Police station' },
  hospital: { icon: Hospital, data: hospitalData, label: 'Hospital' },
  transit: { icon: TrainFront, data: trainData, label: 'Transit station' },
  shelter: { icon: Building, data: buildingData, label: 'Fire station' },
};

const escape = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function nodeSvg([tag, attrs, children]: LucideIconNode): string {
  const a = Object.entries(attrs)
    .filter(([k]) => k !== 'key')
    .map(([k, v]) => `${k}="${escape(v)}"`)
    .join(' ');
  return children?.length ? `<${tag} ${a}>${children.map(nodeSvg).join('')}</${tag}>` : `<${tag} ${a}/>`;
}

export function glyphSvg(category: SafeHavenCategory, color: string, size = 14): string {
  const inner = CATEGORY[category].data.node.map(nodeSvg).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${escape(color)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}
