import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built site also works when opened from a shared folder or any sub-path
export default defineConfig({
  base: './',
  plugins: [react()],
});
