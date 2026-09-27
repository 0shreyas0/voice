/**
 * HeroUI theme, loaded by Tailwind v4 via `@plugin "../hero.mts"` in app/globals.css.
 *
 * HeroUI components reference steps 50–700 of every semantic colour, so each ramp is given in full:
 * any step left out would fall back to HeroUI's defaults (blue / purple / green / yellow / red).
 *  - default + foreground: the slate family every shared surface/ink token already comes from
 *    (#E2E8F0 is the only step with no token of its own; HeroUI uses it for neutral fills only).
 *  - primary = teal accent (the dark accent #14B8A6 is teal-500 of this ramp; light DEFAULT is #0D7377).
 *  - secondary = cobalt route/info (#2563EB / #3B82F6 are its 600 / 500 steps).
 *  - success = emerald (live dot #10B981 is its 500).
 *  - warning + danger = the sand scale, so "invalid" and "destructive" never render in a panic hue.
 * Dark ramps are reversed (50 = darkest), matching HeroUI's own convention.
 *
 * Note: HeroUI bakes a colour's alpha into one shared utility, so `divider` uses a single alpha for both
 * themes. Visible hairlines in this app use the `hairline` tokens from globals.css instead.
 */
import { heroui } from '@heroui/react';

type Ramp = Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>;

const slate: Ramp = {
  50: '#F8FAFC', 100: '#F1F5F9', 200: '#E2E8F0', 300: '#CBD5E1', 400: '#94A3B8',
  500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A',
};
const teal: Ramp = {
  50: '#F0FDFA', 100: '#CCFBF1', 200: '#99F6E4', 300: '#5EEAD4', 400: '#2DD4BF',
  500: '#14B8A6', 600: '#0D9488', 700: '#0F766E', 800: '#115E59', 900: '#134E4A',
};
const cobalt: Ramp = {
  50: '#EFF6FF', 100: '#DBEAFE', 200: '#BFDBFE', 300: '#93C5FD', 400: '#60A5FA',
  500: '#3B82F6', 600: '#2563EB', 700: '#1D4ED8', 800: '#1E40AF', 900: '#1E3A8A',
};
const emerald: Ramp = {
  50: '#ECFDF5', 100: '#D1FAE5', 200: '#A7F3D0', 300: '#6EE7B7', 400: '#34D399',
  500: '#10B981', 600: '#059669', 700: '#047857', 800: '#065F46', 900: '#064E3B',
};
const sand: Ramp = {
  50: '#FAF7F0', 100: '#F3EDE0', 200: '#E6DAC2', 300: '#D4C29D', 400: '#BDA577',
  500: '#A08756', 600: '#85703F', 700: '#6A5832', 800: '#4F4226', 900: '#352C19',
};

const reverse = (r: Ramp): Ramp => ({
  50: r[900], 100: r[800], 200: r[700], 300: r[600], 400: r[500],
  500: r[400], 600: r[300], 700: r[200], 800: r[100], 900: r[50],
});

export default heroui({
  layout: {
    fontSize: { tiny: '11px', small: '13px', medium: '14px', large: '15px' },
    lineHeight: { tiny: '16px', small: '20px', medium: '20px', large: '24px' },
    radius: { small: '6px', medium: '8px', large: '12px' },
    borderWidth: { small: '1px', medium: '1px', large: '2px' },
    dividerWeight: '1px',
    disabledOpacity: 0.5,
    hoverOpacity: 0.9,
  },
  themes: {
    light: {
      layout: {
        boxShadow: {
          small: '0 1px 2px rgba(15, 23, 42, 0.04)',
          medium: '0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 16px rgba(15, 23, 42, 0.06)',
          large: '0 2px 4px rgba(15, 23, 42, 0.04), 0 16px 40px rgba(15, 23, 42, 0.12)',
        },
      },
      colors: {
        background: '#F8FAFC',
        foreground: { ...slate, DEFAULT: '#0F172A' },
        divider: 'rgba(15, 23, 42, 0.07)',
        focus: '#2563EB',
        overlay: '#0F172A',
        content1: { DEFAULT: '#FFFFFF', foreground: '#0F172A' },
        content2: { DEFAULT: '#F1F5F9', foreground: '#475569' },
        content3: { DEFAULT: '#E2E8F0', foreground: '#334155' },
        content4: { DEFAULT: '#CBD5E1', foreground: '#1E293B' },
        default: { ...slate, DEFAULT: '#E2E8F0', foreground: '#0F172A' },
        primary: { ...teal, DEFAULT: '#0D7377', foreground: '#FFFFFF' },
        secondary: { ...cobalt, DEFAULT: '#2563EB', foreground: '#FFFFFF' },
        success: { ...emerald, DEFAULT: '#10B981', foreground: '#0F172A' },
        warning: { ...sand, DEFAULT: '#85703F', foreground: '#FFFFFF' },
        danger: { ...sand, DEFAULT: '#6A5832', foreground: '#FFFFFF' },
      },
    },
    dark: {
      layout: {
        boxShadow: {
          small: '0 1px 2px rgba(0, 0, 0, 0.24)',
          medium: '0 1px 2px rgba(0, 0, 0, 0.24), 0 4px 16px rgba(0, 0, 0, 0.28)',
          large: '0 2px 4px rgba(0, 0, 0, 0.24), 0 16px 40px rgba(0, 0, 0, 0.44)',
        },
      },
      colors: {
        background: '#0F172A',
        foreground: { ...reverse(slate), DEFAULT: '#F1F5F9' },
        divider: 'rgba(255, 255, 255, 0.09)',
        focus: '#3B82F6',
        overlay: '#0F172A',
        content1: { DEFAULT: '#1E293B', foreground: '#F1F5F9' },
        content2: { DEFAULT: '#172033', foreground: '#CBD5E1' },
        content3: { DEFAULT: '#334155', foreground: '#E2E8F0' },
        content4: { DEFAULT: '#475569', foreground: '#F1F5F9' },
        // 100 is the dark surface-muted token (#172033) so HeroUI's table stripes match it.
        default: { ...reverse(slate), 100: '#172033', DEFAULT: '#334155', foreground: '#F1F5F9' },
        primary: { ...reverse(teal), DEFAULT: '#14B8A6', foreground: '#0F172A' },
        secondary: { ...reverse(cobalt), DEFAULT: '#3B82F6', foreground: '#0F172A' },
        success: { ...reverse(emerald), DEFAULT: '#10B981', foreground: '#0F172A' },
        warning: { ...reverse(sand), DEFAULT: '#BDA577', foreground: '#352C19' },
        danger: { ...reverse(sand), DEFAULT: '#D4C29D', foreground: '#352C19' },
      },
    },
  },
});
