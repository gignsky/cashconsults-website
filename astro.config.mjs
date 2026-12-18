// @ts-check
import { defineConfig } from 'astro/config';

// Fully static, on the kottonmouth pattern (output: 'static', built into
// dist/). `site` only feeds canonical/OG tags. The two pages carry their
// <style> and <script> inline (is:inline) so the built HTML keeps the
// hand-authored look and behaviour byte for byte.
export default defineConfig({
  site: 'https://cashconsults.com',
  output: 'static',
  // /support, not /support/index.html, as the live site serves it.
  trailingSlash: 'ignore',
  // Keep the hand-authored whitespace; the page is served as written.
  compressHTML: false,
  build: { format: 'directory' },
});
