/** Anything HeroUI accepts in `className` / `classNames` slots (tailwind-merge's ClassNameValue). */
type ClassPart = string | number | bigint | boolean | null | undefined | readonly ClassPart[];

/** Joins class names, skipping falsy parts and flattening arrays. No merging: pass conflicting utilities deliberately. */
export function cx(...parts: ClassPart[]): string {
  const out: string[] = [];
  const walk = (part: ClassPart) => {
    if (Array.isArray(part)) part.forEach(walk);
    else if (typeof part === 'string' && part) out.push(part);
  };
  parts.forEach(walk);
  return out.join(' ');
}
