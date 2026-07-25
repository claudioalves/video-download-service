import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
    env: {
      DATABASE_URL: 'postgres://test:test@localhost:5432/test',
    },
  },
});
