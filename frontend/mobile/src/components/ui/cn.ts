// className merge. Type sizes use Tailwind's standard names (text-sm, text-base, …) so tailwind-merge
// never confuses a size with a colour token (text-ink-2).
import { twMerge } from 'tailwind-merge';

export type ClassValue = string | false | null | undefined;

export const cn = (...classes: ClassValue[]) => twMerge(classes.filter(Boolean).join(' '));
