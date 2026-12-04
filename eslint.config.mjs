import turntable from './packages/eslint-config/index.mjs';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/next-env.d.ts',
      '**/coverage/**',
      '**/node_modules/**',
      '**/src/generated/**',
      'apps/api/api/**',
      'apps/web/public/**',
      'TurnTable_Coding_Handoff_Package/**',
    ],
  },
  ...turntable,
];
