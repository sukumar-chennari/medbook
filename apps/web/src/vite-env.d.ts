/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Where the API lives, as seen from the BROWSER (not from inside Docker).
  readonly VITE_API_URL?: string;
}
