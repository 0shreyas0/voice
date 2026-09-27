// HeroUI theme, loaded by Tailwind v4 through `@plugin './hero.mts'` in globals.css.
// HeroUI needs literal colours to build its HSL variables, so the shared SilentSignal tokens are
// repeated here. Keep them in sync with the `--ss-*` variables in globals.css.
// Zero panic colours: `danger` and `warning` are the sand scale; there is no red, orange, amber or pink.
import { heroui } from '@heroui/react';

const slate = {
  50: '#F8FAFC', 100: '#F1F5F9', 200: '#E2E8F0', 300: '#CBD5E1', 400: '#94A3B8',
  500: '#64748B', 600: '#475569', 700: '#334155', 800: '#1E293B', 900: '#0F172A',
};
const slateDark = {
  50: '#0F172A', 100: '#172033', 200: '#1E293B', 300: '#334155', 400: '#475569',
  500: '#64748B', 600: '#94A3B8', 700: '#CBD5E1', 800: '#E2E8F0', 900: '#F1F5F9',
};
const teal = {
  50: '#EAF4F4', 100: '#CFE7E8', 200: '#A3D1D3', 300: '#6FB6B9', 400: '#3A969A',
  500: '#0D7377', 600: '#0B6468', 700: '#095358', 800: '#074246', 900: '#053034',
};
const tealDark = {
  50: '#042F2E', 100: '#134E4A', 200: '#115E59', 300: '#0F766E', 400: '#0D9488',
  500: '#14B8A6', 600: '#2DD4BF', 700: '#5EEAD4', 800: '#99F6E4', 900: '#CCFBF1',
};
const cobalt = {
  50: '#EFF6FF', 100: '#DBEAFE', 200: '#BFDBFE', 300: '#93C5FD', 400: '#60A5FA',
  500: '#3B82F6', 600: '#2563EB', 700: '#1D4ED8', 800: '#1E40AF', 900: '#1E3A8A',
};
const cobaltDark = {
  50: '#172554', 100: '#1E3A8A', 200: '#1E40AF', 300: '#1D4ED8', 400: '#2563EB',
  500: '#3B82F6', 600: '#60A5FA', 700: '#93C5FD', 800: '#BFDBFE', 900: '#DBEAFE',
};
const emerald = {
  50: '#ECFDF5', 100: '#D1FAE5', 200: '#A7F3D0', 300: '#6EE7B7', 400: '#34D399',
  500: '#10B981', 600: '#059669', 700: '#047857', 800: '#065F46', 900: '#064E3B',
};
const emeraldDark = {
  50: '#022C22', 100: '#064E3B', 200: '#065F46', 300: '#047857', 400: '#059669',
  500: '#10B981', 600: '#34D399', 700: '#6EE7B7', 800: '#A7F3D0', 900: '#D1FAE5',
};
const sand = {
  50: '#FAF7F0', 100: '#F3EDE0', 200: '#E6DAC2', 300: '#D4C29D', 400: '#BDA577',
  500: '#A08756', 600: '#85703F', 700: '#6A5832', 800: '#4F4226', 900: '#352C19',
};
const sandDark = {
  50: '#352C19', 100: '#4F4226', 200: '#6A5832', 300: '#85703F', 400: '#A08756',
  500: '#BDA577', 600: '#D4C29D', 700: '#E6DAC2', 800: '#F3EDE0', 900: '#FAF7F0',
};

export default heroui({
  addCommonColors: false,
  layout: {
    fontSize: { tiny: '0.6875rem', small: '0.8125rem', medium: '0.9375rem', large: '1.125rem' },
    lineHeight: { tiny: '1rem', small: '1.25rem', medium: '1.5rem', large: '1.75rem' },
    radius: { small: '8px', medium: '12px', large: '16px' },
    borderWidth: { small: '1px', medium: '1px', large: '2px' },
    dividerWeight: '1px',
    disabledOpacity: '0.45',
    hoverOpacity: '0.9',
    boxShadow: {
      small: '0 1px 2px 0 rgb(15 23 42 / 0.06)',
      medium: '0 1px 2px 0 rgb(15 23 42 / 0.06), 0 8px 24px -12px rgb(15 23 42 / 0.16)',
      large: '0 2px 6px 0 rgb(15 23 42 / 0.06), 0 24px 48px -16px rgb(15 23 42 / 0.24)',
    },
  },
  themes: {
    light: {
      colors: {
        background: { DEFAULT: '#F8FAFC' },
        foreground: { ...slate, DEFAULT: '#0F172A' },
        divider: { DEFAULT: 'rgba(15, 23, 42, 0.07)' },
        overlay: { DEFAULT: '#0F172A' },
        focus: { DEFAULT: '#2563EB' },
        content1: { DEFAULT: '#FFFFFF', foreground: '#0F172A' },
        content2: { DEFAULT: '#F1F5F9', foreground: '#1E293B' },
        content3: { DEFAULT: '#E2E8F0', foreground: '#334155' },
        content4: { DEFAULT: '#CBD5E1', foreground: '#475569' },
        default: { ...slate, DEFAULT: '#E2E8F0', foreground: '#0F172A' },
        primary: { ...teal, DEFAULT: '#0D7377', foreground: '#FFFFFF' },
        secondary: { ...cobalt, DEFAULT: '#2563EB', foreground: '#FFFFFF' },
        success: { ...emerald, DEFAULT: '#10B981', foreground: '#0F172A' },
        warning: { ...sand, DEFAULT: '#A08756', foreground: '#FFFFFF' },
        danger: { ...sand, DEFAULT: '#6A5832', foreground: '#FAF7F0' },
      },
    },
    dark: {
      layout: {
        boxShadow: {
          small: '0 1px 2px 0 rgb(0 0 0 / 0.30)',
          medium: '0 1px 2px 0 rgb(0 0 0 / 0.30), 0 8px 24px -12px rgb(0 0 0 / 0.50)',
          large: '0 2px 6px 0 rgb(0 0 0 / 0.30), 0 24px 48px -16px rgb(0 0 0 / 0.60)',
        },
      },
      colors: {
        background: { DEFAULT: '#0F172A' },
        foreground: { ...slateDark, DEFAULT: '#F1F5F9' },
        divider: { DEFAULT: 'rgba(255, 255, 255, 0.09)' },
        overlay: { DEFAULT: '#000000' },
        focus: { DEFAULT: '#3B82F6' },
        content1: { DEFAULT: '#1E293B', foreground: '#F1F5F9' },
        content2: { DEFAULT: '#172033', foreground: '#E2E8F0' },
        content3: { DEFAULT: '#334155', foreground: '#CBD5E1' },
        content4: { DEFAULT: '#475569', foreground: '#E2E8F0' },
        default: { ...slateDark, DEFAULT: '#334155', foreground: '#F1F5F9' },
        primary: { ...tealDark, DEFAULT: '#14B8A6', foreground: '#0F172A' },
        secondary: { ...cobaltDark, DEFAULT: '#3B82F6', foreground: '#FFFFFF' },
        success: { ...emeraldDark, DEFAULT: '#10B981', foreground: '#0F172A' },
        warning: { ...sandDark, DEFAULT: '#BDA577', foreground: '#0F172A' },
        danger: { ...sandDark, DEFAULT: '#D4C29D', foreground: '#352C19' },
      },
    },
  },
});
