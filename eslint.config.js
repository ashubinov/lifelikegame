import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { reactRefresh } from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Import-path rules that enforce the layer boundaries of docs/01-architecture.md §2. */
const restrict = (patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});

const tauriPattern = {
  group: ['@tauri-apps/*'],
  message: 'Call Tauri through a wrapper in src/services (UI and domain stay platform-free).',
};
const dbPattern = {
  group: ['@/db', '@/db/*', '**/db/*'],
  message: 'Components never touch the database. Go through hooks/actions that use repositories.',
};
const reactPattern = {
  group: ['react', 'react-dom', 'react-dom/*', 'react/*', '@tanstack/*', 'zustand', 'zustand/*'],
  message: 'This layer must stay free of React and UI state libraries.',
};

export default defineConfig(
  globalIgnores([
    'dist',
    'coverage',
    'node_modules',
    'src-tauri/target',
    'src-tauri/gen',
    'src-tauri/icons',
  ]),

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  reactHooks.configs.flat.recommended,
  reactRefresh.configs.vite(),

  {
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  // Plain JS config files are not part of the TypeScript project.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },

  // ---- Layer: domain (pure TypeScript, no React/Tauri/DB, no ambient clock) ----
  {
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.test.ts'],
    rules: {
      ...restrict([
        reactPattern,
        tauriPattern,
        dbPattern,
        {
          group: [
            '@/services',
            '@/services/*',
            '@/features',
            '@/features/*',
            '@/ui',
            '@/ui/*',
            '@/app',
            '@/app/*',
            'i18next',
            'react-i18next',
          ],
          message: 'Domain code may only import other domain modules, zod and date-fns.',
        },
      ]),
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Domain code must not read the clock. Take `now: Date` or a `Clock` instead.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Domain code must not read the clock. Take `now: Date` or a `Clock` instead.',
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message: 'Domain code must be deterministic. Inject randomness.',
        },
      ],
    },
  },

  // ---- Layer: UI (components never call Tauri or SQL directly) ----
  {
    files: ['src/ui/**/*.{ts,tsx}', 'src/features/**/components/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: restrict([tauriPattern, dbPattern]),
  },

  // ---- Layer: repositories / DB client (no React, no UI, no feature code) ----
  {
    files: ['src/db/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: restrict([
      reactPattern,
      {
        group: ['@/features', '@/features/*', '@/ui', '@/ui/*', '@/app', '@/app/*', '@/services/*'],
        message: 'Repositories sit below services and UI. Keep them free of upward imports.',
      },
    ]),
  },

  // ---- Tests: relaxed ----
  {
    files: ['**/*.test.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unnecessary-condition': 'off',
      'react-refresh/only-export-components': 'off',
    },
  },

  prettier,
);
