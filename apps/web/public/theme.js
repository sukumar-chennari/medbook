// Runs before the page is drawn, so someone who chose Dark never sees a white flash first.
// It is a separate file, not inline in index.html, so a strict Content-Security-Policy can allow it.
// The key is written by src/stores/theme.ts.
try {
  const theme = localStorage.getItem('medbook-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked in this browser: the page simply follows the device.
}
