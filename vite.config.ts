import { defineConfig, type Plugin } from 'vitest/config';

// Enforces the privacy promise in the README: the built page cannot contact any other host.
const contentSecurityPolicy = (): Plugin => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    },
  ],
});

export default defineConfig({
  // Relative paths let the same build run from GitHub Pages, any subfolder or a local server.
  base: './',
  plugins: [contentSecurityPolicy()],
  // Keep fonts as files: the security policy does not allow inline data.
  build: { assetsInlineLimit: 0 },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] },
});
