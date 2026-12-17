import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { storagePlugin } from './server/storage.ts';

// Fixed port for dev and preview: IndexedDB is tied to the address and port.
const server = { host: 'localhost', port: 5173, strictPort: true };

export default defineConfig({
  plugins: [svelte(), storagePlugin()],
  server,
  preview: server,
  test: { include: ['tests/**/*.test.ts'] },
});
