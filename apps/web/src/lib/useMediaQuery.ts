import { useCallback, useSyncExternalStore } from 'react';

// Is this CSS media query true right now? The screen size lives outside React, so React needs to
// know two things: how to be told when it changes, and how to read its current value.
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

// Same widths as Tailwind's sm: and lg:, for the few places where the page is built differently
// on a small screen and not just styled differently.
export const useRoomForWeek = () => useMediaQuery('(min-width: 40rem)');
export const useRoomForTwoPanes = () => useMediaQuery('(min-width: 64rem)');
