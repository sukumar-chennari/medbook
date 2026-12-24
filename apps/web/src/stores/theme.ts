import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'device';

const STORAGE_KEY = 'medbook-theme';

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

// Which look the person chose. The colours themselves are plain CSS: `data-theme` on <html> decides
// whether index.css uses its light or its dark values. No attribute = follow the device.
// (localStorage is fine here: this is a preference, not a secret like the access token.)
export const useThemeStore = create<ThemeState>((set) => ({
  // public/theme.js has already read the saved choice, before the page was drawn.
  theme: (document.documentElement.dataset.theme as Theme | undefined) ?? 'device',
  setTheme: (theme) => {
    if (theme === 'device') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
      if (theme === 'device') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Storage is blocked: the choice still works until the page is closed.
    }
    set({ theme });
  },
}));
