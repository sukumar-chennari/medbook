import type { CSSProperties } from 'react';

// Initials on a soft colour. The colour comes from `group`: doctors pass their speciality, so all
// cardiologists share one colour and a mixed list is quicker to scan.
const HUES = [35, 75, 125, 165, 205, 235, 265, 300, 340];

// Turns text into a number that is always the same for the same text.
function hash(text: string): number {
  let value = 0;
  for (const letter of text) value = (value * 65 + letter.charCodeAt(0)) >>> 0;
  return value;
}

function initials(name: string): string {
  const words = name.replace(/^dr\.?\s+/i, '').split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  return ((words[0]?.[0] ?? '') + (last[0] ?? '')).toUpperCase();
}

const sizes = {
  small: 'size-8 rounded-full text-xs',
  medium: 'size-10 rounded-xl text-sm',
  large: 'size-14 rounded-2xl text-lg sm:size-18 sm:text-2xl',
};

interface AvatarProps {
  name: string;
  group?: string;
  size?: keyof typeof sizes;
}

export function Avatar({ name, group = name, size = 'medium' }: AvatarProps) {
  const hue = HUES[hash(group) % HUES.length];
  return (
    <span
      aria-hidden="true"
      className={`tint grid shrink-0 place-items-center font-semibold ${sizes[size]}`}
      style={{ '--hue': hue } as CSSProperties}
    >
      {initials(name)}
    </span>
  );
}
