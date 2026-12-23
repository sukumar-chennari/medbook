// Looks used in more than one place, so they stay identical. Every control is at least 44px tall,
// which is a comfortable size for a thumb.
const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45';

export const primaryButton = `${button} bg-enamel text-white hover:bg-enamel-deep`;
export const secondaryButton = `${button} border border-line bg-white text-enamel hover:border-enamel`;
export const quietButton = `${button} text-enamel hover:bg-enamel-tint`;
export const dangerButton = `${button} bg-alert text-white hover:brightness-90`;

export const input =
  'block w-full rounded-md border border-line bg-white px-3.5 text-base placeholder:text-ink-soft/80 hover:border-enamel/50 aria-invalid:border-alert';

export const errorBox = 'rounded-md bg-alert-tint px-4 py-3 text-alert';
export const pageTitle = 'lettering text-3xl sm:text-4xl';
export const textLink = 'font-semibold text-enamel underline-offset-4 hover:underline';
