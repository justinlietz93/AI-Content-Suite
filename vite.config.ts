import path from 'path';
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
    // API keys are entered at runtime in AI Settings and kept in localStorage. Nothing is
    // injected at build time, so no key can end up embedded in the shipped bundle.
    return {
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      test: {
        environment: 'jsdom',
        // library/ is content (prompt corpus), not app code.
        exclude: [...configDefaults.exclude, 'library/**'],
        setupFiles: ['./tests/setupTests.ts'],
        alias: [
          {
            find: /^@mui\/icons-material\/(.*)$/i,
            replacement: `${path.resolve(__dirname, 'tests/__mocks__/mui-icons')}/$1.ts`,
          },
        ],
        coverage: {
          reporter: ['text', 'lcov'],
          include: [
            'hooks/useChatSubmission.ts',
            'services/providerRegistry.ts',
            'utils/deepClone.ts',
          ],
          thresholds: {
            lines: 95,
            functions: 95,
            branches: 95,
            statements: 95,
          },
        },
      },
    };
});
