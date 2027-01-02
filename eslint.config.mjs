// @ts-check
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const angularApps = [
  'apps/shell/**/*.ts',
  'apps/mfe-dashboard/**/*.ts',
  'apps/mfe-movimientos/**/*.ts',
  'apps/mfe-equipo/**/*.ts',
];
const angularTemplates = [
  'apps/shell/**/*.html',
  'apps/mfe-dashboard/**/*.html',
  'apps/mfe-movimientos/**/*.html',
  'apps/mfe-equipo/**/*.html',
];
const backend = ['apps/api/**/*.ts', 'packages/**/*.ts'];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.angular/**',
      '**/.wrangler/**',
      '**/coverage/**',
      '**/*.d.ts',
    ],
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended],
  },
  {
    files: angularApps,
    extends: [...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
    },
  },
  {
    files: angularTemplates,
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
  },
  {
    files: backend,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    extends: [...tseslint.configs.recommendedTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // ADR-005 / US-1.5: el cliente con service role solo puede usarse dentro
    // del módulo del cron. El resto de la API consulta con el JWT del usuario.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/cron/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/cron/**', '**/cron', './cron/**', '../cron/**'],
              message:
                'El cliente con service role solo puede importarse desde apps/api/src/cron (ADR-005).',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "Identifier[name='SUPABASE_SERVICE_ROLE_KEY']",
          message: 'La clave de service role no puede usarse fuera del módulo del cron (ADR-005).',
        },
        {
          selector: 'Literal[value=/service[_-]role/i]',
          message: 'La clave de service role no puede usarse fuera del módulo del cron (ADR-005).',
        },
      ],
    },
  },
  {
    // El punto de entrada del Worker registra el evento `scheduled` (US-1.18),
    // pero sigue sin poder importar el cliente privilegiado ni la clave.
    files: ['apps/api/src/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/cron/service-role-client',
                '**/cron/service-role-client.ts',
                './cron/service-role-client',
                '../cron/service-role-client',
              ],
              message:
                'El cliente con service role solo puede importarse desde apps/api/src/cron (ADR-005).',
            },
          ],
        },
      ],
    },
  },
);
