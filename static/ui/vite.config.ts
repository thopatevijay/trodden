import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Emits the @atlaskit/tokens theme CSS (light, dark, spacing, typography, shape) as a real bundled
 * stylesheet. The token packages ship themes as CSS strings that `setGlobalTheme` would inject as
 * inline <style> tags, which the Forge Custom UI CSP does not allow by default.
 */
function tokensCss(): Plugin {
  const id = '\0trodden-tokens.css';
  const themes = ['atlassian-light', 'atlassian-dark', 'atlassian-spacing', 'atlassian-typography', 'atlassian-shape'];
  return {
    name: 'trodden-tokens-css',
    resolveId: (source) => (source === 'virtual:trodden-tokens.css' ? id : null),
    async load(source) {
      if (source !== id) return null;
      const parts = await Promise.all(
        themes.map(async (t) => ((await import(`@atlaskit/tokens/dist/esm/artifacts/themes/${t}.js`)) as { default: string }).default),
      );
      return parts.join('\n');
    },
  };
}

// Custom UI static build (ADR-0010): relative asset paths, output served by manifest resource `main`.
export default defineConfig({
  base: './',
  plugins: [react(), tokensCss()],
  build: { outDir: 'build', emptyOutDir: true },
});
