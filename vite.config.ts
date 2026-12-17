import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Fixed port for dev and preview: IndexedDB is tied to the address and port.
const server = { host: 'localhost', port: 5173, strictPort: true };

export default defineConfig({
  plugins: [svelte()],
  server,
  preview: server,
  test: { include: ['tests/**/*.test.ts'] },
});
