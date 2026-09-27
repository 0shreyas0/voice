// Safe Havens plugin: small hand-drawn category glyphs (24px grid, 1.75 stroke, round caps, same
// language as the host's stroked icon set) and display helpers. Used both as React elements and as
// SVG markup inside Leaflet divIcons, so each glyph is plain path data.
import type { SafeHavenCategory } from './types';

const GLYPH_PATHS: Record<SafeHavenCategory, string[]> = {
  // Shield with a check.
  police: ['M12 3.5 18.5 6v5.2c0 4.1-2.7 7.4-6.5 9.3-3.8-1.9-6.5-5.2-6.5-9.3V6L12 3.5Z', 'm9.25 12 1.9 1.9 3.6-3.9'],
  // Rounded square with a cross.
  hospital: ['M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', 'M12 8.5v7', 'M8.5 12h7'],
  // Tram front.
  transit: [
    'M9 3.5h6a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z',
    'M6 10.5h12',
    'M9.5 13.75h.01',
    'M14.5 13.75h.01',
    'm9 20.5 1.25-2.5',
    'm15 20.5-1.25-2.5',
  ],
  // House with a door.
  shelter: ['M4 10.5 12 4l8 6.5', 'M6 9.25V19.5h12V9.25', 'M10 19.5v-5h4v5'],
};

export const CATEGORY_LABELS: Record<SafeHavenCategory, string> = {
  police: 'Police station',
  hospital: 'Hospital',
  transit: 'Transit station',
  shelter: 'Fire station',
};

export function CategoryGlyph({ category, className }: { category: SafeHavenCategory; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {GLYPH_PATHS[category].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** Same glyph as SVG markup, for Leaflet divIcon HTML. Path data is static (never user input). */
export function categoryGlyphSvg(category: SafeHavenCategory, sizePx: number): string {
  const paths = GLYPH_PATHS[category].map((d) => `<path d="${d}"/>`).join('');
  return `<svg viewBox="0 0 24 24" width="${sizePx}" height="${sizePx}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

/** "0.3 mi" (or "0.31 mi" with digits = 2), feet under a tenth of a mile. */
export function formatMiles(miles: number, digits = 1): string {
  if (miles < 0.1) return `${Math.max(10, Math.round((miles * 5280) / 10) * 10)} ft`;
  return `${miles.toFixed(miles < 10 ? digits : 0)} mi`;
}

export function formatMinutes(minutes: number): string {
  return `${minutes} min`;
}
