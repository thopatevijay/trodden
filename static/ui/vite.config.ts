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

/**
 * `@atlaskit/icon`'s glyph entry points (`core/*`, `utility/*`, `glyph/*`) are CommonJS with `exports.default`.
 * Vite 8's production bundler hands an ESM importer inside `node_modules` (e.g. `@atlaskit/toggle`) the whole
 * `module.exports` object as the default import, so `<CheckMarkIcon />` throws React error #130 and blanks the
 * page (found live in M4-11 on the procedure page's "Show people's names" toggle). Each glyph import gets a
 * one-line ESM shim that unwraps `default` once.
 */
function atlaskitIconInterop(): Plugin {
  const GLYPH = /^@atlaskit\/icon\/(core|utility|glyph)\//;
  const SHIM = '\0atlaskit-icon-shim:';
  const REAL = '?atlaskit-real';
  return {
    name: 'trodden-atlaskit-icon-interop',
    enforce: 'pre',
    async resolveId(source) {
      if (source.endsWith(REAL)) return this.resolve(source.slice(0, -REAL.length), undefined, { skipSelf: true });
      return GLYPH.test(source) ? SHIM + source : null;
    },
    load(id) {
      if (!id.startsWith(SHIM)) return null;
      const real = JSON.stringify(id.slice(SHIM.length) + REAL);
      return `import * as m from ${real};\nconst d = m.default;\nexport default d && typeof d === 'object' && 'default' in d ? d.default : d;\n`;
    },
  };
}

// Custom UI static build (ADR-0010): relative asset paths, output served by manifest resource `main`.
export default defineConfig({
  base: './',
  plugins: [atlaskitIconInterop(), react(), tokensCss()],
  build: { outDir: 'build', emptyOutDir: true },
});
