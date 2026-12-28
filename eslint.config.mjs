import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig } from 'eslint/config';

export default defineConfig(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { languageOptions: { globals: globals.node } },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/web/public/*.js'],
    languageOptions: { globals: globals.browser },
  },
  // Runs inside MongoDB, which gives it `db`.
  { files: ['infra/mongo/*.js'], languageOptions: { globals: { db: 'readonly' } } },
);
