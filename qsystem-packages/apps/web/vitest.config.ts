import stylex from '@stylexjs/unplugin';
import { defineConfig } from 'vitest/config';

const baseStylexPlugin = stylex.vite({ useCSSLayers: false });

const stylexPlugin = {
  ...baseStylexPlugin,
  transform(this: unknown, code: string, id: string, options?: unknown) {
    if (/[\\/]node_modules[\\/]@astryxdesign[\\/]/.test(id)) {
      return null;
    }
    return baseStylexPlugin.transform?.call(this, code, id, options);
  },
};

export default defineConfig({
  plugins: [stylexPlugin],
  // Next's tsconfig keeps "jsx": "preserve"; tests need the automatic runtime.
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['test/**/*.spec.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
