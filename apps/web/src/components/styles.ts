// Looks used in more than one place, so they stay identical. Every control is at least 40px tall,
// which is a comfortable size for a thumb.
const button =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40';

export const primaryButton = `${button} bg-ink text-page enabled:hover:bg-ink/85 [a&]:hover:bg-ink/85`;
export const secondaryButton = `${button} border border-edge bg-page enabled:hover:bg-mist`;
export const quietButton = `${button} text-ink-soft enabled:hover:bg-mist enabled:hover:text-ink`;
export const dangerButton = `${button} bg-alert text-page enabled:hover:bg-alert/85`;
// The same two jobs on an ink panel (see `on-ink` in index.css).
export const inkPrimaryButton = `${button} bg-page text-ink enabled:hover:bg-page/85 [a&]:hover:bg-page/85`;
export const inkSecondaryButton = `${button} bg-page/12 text-page enabled:hover:bg-page/22`;

export const input =
  'block w-full rounded-lg border border-edge bg-page px-3 text-base placeholder:text-ink-soft hover:border-ink-soft aria-invalid:border-alert';

// The two-pane workspace: a list on the left that stays in view, one item on the right.
export const workspace = 'lg:grid lg:grid-cols-[19rem_1fr] xl:grid-cols-[22rem_1fr]';
export const listPane =
  'px-4 py-6 lg:sticky lg:top-15 lg:h-[calc(100dvh-3.75rem)] lg:overflow-y-auto lg:border-r lg:border-line lg:px-3.5 lg:py-4';
export const detailPane = 'min-w-0 px-4 py-6 sm:px-6 lg:py-9 xl:px-10';

export const errorBox = 'rounded-lg bg-alert-tint px-4 py-3 text-alert';
export const page = 'mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:py-10';
export const pageTitle = 'title text-3xl';
export const textLink =
  'font-medium underline decoration-edge underline-offset-4 hover:decoration-ink';
