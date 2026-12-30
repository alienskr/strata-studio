import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const appVersion = String(pkg.version || '0.0.0');

fs.mkdirSync(DIST, { recursive: true });

// 1. Bundle MCP server
await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'server', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: path.join(DIST, 'server.mjs'),
  external: ['@modelcontextprotocol/sdk', 'zod'],
  sourcemap: false,
  logLevel: 'info',
});

// 2. Bundle MCP App UI JS (includes @modelcontextprotocol/ext-apps + gsap)
const uiResult = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'ui', 'app.ts')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  write: false,
  minify: true,
  logLevel: 'info',
});
const inlineJs = uiResult.outputFiles[0].text;

// 3. Inline Saira font as base64 @font-face
const fontPath = path.join(ROOT, 'assets', 'fonts', 'Saira.ttf');
let fontFaceCss = '';
if (fs.existsSync(fontPath)) {
  const b64 = fs.readFileSync(fontPath).toString('base64');
  fontFaceCss = `@font-face {
  font-family: "Saira";
  src: url("data:font/ttf;base64,${b64}") format("truetype");
  font-weight: 100 900;
  font-stretch: 50% 125%;
  font-style: normal;
  font-display: swap;
}`;
}

// 3b. Inline Endfield contour SVGs as base64 data URIs
function readContourDataUri(name) {
  const p = path.join(ROOT, 'assets', 'contours', name);
  if (!fs.existsSync(p)) {
    throw new Error(`Missing contour SVG asset: ${p}`);
  }
  const b64 = fs.readFileSync(p).toString('base64');
  return `data:image/svg+xml;base64,${b64}`;
}
const contourADataUri = readContourDataUri('contour-a.svg');
const contourBDataUri = readContourDataUri('contour-b.svg');

// 4. Assemble single-file dist/app.html
const rawCss = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'styles.css'), 'utf-8');
const fullCss = rawCss
  .replace('/*__FONT_FACE__*/', () => fontFaceCss)
  .replace('/*__CONTOUR_A__*/', () => contourADataUri)
  .replace('/*__CONTOUR_B__*/', () => contourBDataUri);
const template = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'template.html'), 'utf-8');
const safeJs = inlineJs.replace(/<\/script>/gi, '<\\/script>');
const buildId = crypto
  .createHash('sha256')
  .update(fullCss)
  .update(template)
  .update(safeJs)
  .digest('hex')
  .slice(0, 8);
const html = template
  .replaceAll('__APP_VERSION__', appVersion)
  .replaceAll('__BUILD_ID__', buildId)
  .replace('/*__INLINE_CSS__*/', () => fullCss)
  .replace('/*__INLINE_JS__*/', () => safeJs);

if (/<script[^>]+src=/i.test(html) || /<link[^>]+rel=["']stylesheet["']/i.test(html)) {
  throw new Error('dist/app.html must be self-contained with no external script or stylesheet tags.');
}

const outHtml = path.join(DIST, 'app.html');
fs.writeFileSync(outHtml, html, 'utf-8');

const serverBytes = fs.statSync(path.join(DIST, 'server.mjs')).size;
const htmlBytes = fs.statSync(outHtml).size;
console.log(`Built dist/server.mjs (${(serverBytes / 1024).toFixed(1)} KiB)`);
console.log(`Built dist/app.html   (${(htmlBytes / 1024).toFixed(1)} KiB)`);
if (htmlBytes > 5 * 1024 * 1024) {
  throw new Error(`dist/app.html exceeded 5 MiB limit: ${htmlBytes}`);
}
