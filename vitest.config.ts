import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // localStorage, window e document para os módulos que usam o navegador.
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
  },
});
