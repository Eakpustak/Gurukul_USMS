import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-app/**',
      'apps/web/android/**',
      '**/node_modules/**',
      '**/generated/**',
      '**/.turbo/**',
      'packages/api-client/src/schema.d.ts',
      'prisma/migrations/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  // The same screens run in the phone app (ADR-030), which has no tabs, downloads or print window
  // and isn't at the API's address. The console is website only.
  {
    files: ['apps/web/src/app/**/*.{ts,tsx}', 'apps/web/src/modules/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'print', message: 'Use printPage() from lib/documents.' },
        {
          object: 'window',
          property: 'open',
          message: 'Use openPage() or openPdf() from lib/documents.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='origin'][object.property.name='location']",
          message: 'Use publicUrl() from lib/address.',
        },
        {
          selector: "CallExpression[callee.name='fetch'][arguments.0.type=/Literal/]",
          message: 'Use api, apiFetch() or apiUrl(): the API may be at another address.',
        },
        {
          selector: 'JSXAttribute[name.name=/^(href|src)$/] Literal[value=/^\\u002Fapi\\u002F/]',
          message: 'Use apiUrl() from lib/address.',
        },
        {
          selector: "JSXOpeningElement[name.name='select']",
          message: 'Use Select from @usms/ui.',
        },
        {
          selector: "JSXAttribute[name.name='type'][value.value='date']",
          message: 'Use DateInput from @usms/ui.',
        },
      ],
    },
  },
  // Module boundaries (MODULES.md §5) are enforced by tools/check-boundaries.ts,
  // which resolves real paths and manifest dependsOn — see `pnpm boundaries`.
  {
    files: ['tools/**/*.ts', 'prisma/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
);
