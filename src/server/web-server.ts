import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import type { ComfyClient } from './comfy.js';
import { resolveSafeImagePath } from './composition.js';
import type { StateStore } from './state.js';
import { ThumbCache } from './thumbs.js';

export interface AppToolEntry {
  schema: z.ZodRawShape;
  handler: (args: any) => Promise<any>;
}

export interface WebServerOptions {
  host: string;
  port: number;
  pluginRoot: string;
  version: string;
  appTools: Map<string, AppToolEntry>;
  store: StateStore;
  comfy: ComfyClient;
  thumbCache: ThumbCache;
  readAppHtml: () => string;
  logToStdout?: boolean;
}

export interface StartedWebServer {
  server: http.Server;
  host: string;
  port: number;
  url: string;
}

const MAX_BODY_BYTES = 40 * 1024 * 1024;

function guessMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function buildDownloadHeader(filename: string): string {
  const base = path.basename(filename || 'image.png') || 'image.png';
  const asciiFallback = base.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(base)}`;
}

function sendBytes(
  res: http.ServerResponse,
  status: number,
  mimeType: string,
  buf: Buffer,
  cacheControl: string,
  extraHeaders?: Record<string, string>,
): void {
  res.writeHead(status, {
    'Content-Type': mimeType,
    'Content-Length': String(buf.length),
    'Cache-Control': cacheControl,
    ...extraHeaders,
  });
  res.end(buf);
}

function readJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function injectWebMeta(html: string): string {
  const snippet = [
    '<link rel="manifest" href="/manifest.webmanifest" />',
    '<link rel="icon" type="image/svg+xml" href="/icon.svg" />',
    '<link rel="apple-touch-icon" href="/icon.svg" />',
    '<meta name="theme-color" content="#161616" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    '<meta name="apple-mobile-web-app-title" content="STRATA" />',
    '<script>window.__STRATA_WEB__ = true;</script>',
    '</head>',
  ].join('\n  ');
  return html.replace('</head>', snippet);
}

function parseDataUri(dataUri: string): { mimeType: string; buffer: Buffer } | null {
  const m = dataUri.match(/^data:([^;]+);base64,(.+)$/s);
  if (!m) return null;
  return {
    mimeType: m[1],
    buffer: Buffer.from(m[2], 'base64'),
  };
}

export async function startWebServer(opts: WebServerOptions): Promise<StartedWebServer | null> {
  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      // 1. Health check
      if (method === 'GET' && pathname === '/api/health') {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
        sendJson(res, 200, {
          ok: true,
          mode: 'web',
          version: opts.version,
          host: opts.host,
          port: actualPort,
        });
        return;
      }

      // 2. PWA Manifest
      if (method === 'GET' && pathname === '/manifest.webmanifest') {
        res.writeHead(200, {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        });
        res.end(
          JSON.stringify({
            name: 'STRATA Studio',
            short_name: 'STRATA',
            start_url: '/',
            display: 'standalone',
            background_color: '#161616',
            theme_color: '#161616',
            icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
          }),
        );
        return;
      }

      // 3. App Icon
      if (method === 'GET' && pathname === '/icon.svg') {
        const iconPath = path.join(opts.pluginRoot, 'assets', 'logo.svg');
        if (fs.existsSync(iconPath)) {
          sendBytes(res, 200, 'image/svg+xml', fs.readFileSync(iconPath), 'public, max-age=86400');
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 4. Web UI Entry
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = injectWebMeta(opts.readAppHtml());
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      // 5. Shared App-Tool RPC endpoint
      if (method === 'POST' && pathname.startsWith('/api/tool/')) {
        const toolName = pathname.slice('/api/tool/'.length).trim();
        const entry = opts.appTools.get(toolName);
        if (!entry) {
          sendJson(res, 404, {
            isError: true,
            content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
          });
          return;
        }
        let rawArgs: any;
        try {
          rawArgs = await readJsonBody(req);
        } catch (err: any) {
          const code = err?.statusCode === 413 ? 413 : 400;
          sendJson(res, code, {
            isError: true,
            content: [{ type: 'text', text: err?.message || 'Invalid request body' }],
          });
          return;
        }
        const parsed = z.object(entry.schema).safeParse(rawArgs ?? {});
        if (!parsed.success) {
          const msg = parsed.error.issues.map((i) => `${i.path.join('.') || 'arg'}: ${i.message}`).join('; ');
          sendJson(res, 400, {
            isError: true,
            content: [{ type: 'text', text: msg }],
          });
          return;
        }
        const result = await entry.handler(parsed.data);
        sendJson(res, 200, {
          isError: Boolean(result?.isError),
          content: Array.isArray(result?.content) ? result.content : [],
          structuredContent: result?.structuredContent ?? {},
        });
        return;
      }

      // 6. Native Cached Image Routes
      if (method === 'GET' && pathname.startsWith('/api/image/run/')) {
        const runId = pathname.slice('/api/image/run/'.length).trim();
        const thumbW = ThumbCache.clampWidth(urlObj.searchParams.get('w'));
        const run = opts.store.state.runs.find((r) => r.id === runId);
        if (!run) {
          sendJson(res, 404, { error: 'Run not found' });
          return;
        }
        if (run.localOutputPath && fs.existsSync(run.localOutputPath)) {
          if (thumbW) {
            const thumb = await opts.thumbCache.getFileThumb(run.localOutputPath, thumbW);
            if (thumb) {
              sendBytes(res, 200, thumb.mimeType, thumb.buffer, 'public, max-age=86400');
              return;
            }
          }
          sendBytes(
            res,
            200,
            guessMime(run.localOutputPath),
            fs.readFileSync(run.localOutputPath),
            'public, max-age=86400',
          );
          return;
        }
        if (run.comfyImage) {
          const fetched = await opts.comfy.fetchImageBuffer(opts.store.state.comfyUrl, run.comfyImage);
          if (fetched) {
            if (thumbW) {
              const thumb = await opts.thumbCache.getBufferThumb(fetched.buffer, thumbW);
              if (thumb) {
                sendBytes(res, 200, thumb.mimeType, thumb.buffer, 'public, max-age=86400');
                return;
              }
            }
            sendBytes(res, 200, fetched.mimeType, fetched.buffer, 'public, max-age=3600');
            return;
          }
        }
        sendJson(res, 404, { error: 'Image not available' });
        return;
      }

      if (method === 'GET' && pathname === '/api/image/comfy') {
        const cleanFile = (urlObj.searchParams.get('filename') || '').trim();
        const cleanSub = (urlObj.searchParams.get('subfolder') || '').trim();
        const cleanType = (urlObj.searchParams.get('type') || 'output').trim();
        const isDownload = urlObj.searchParams.get('download') === '1';
        const thumbW = isDownload ? null : ThumbCache.clampWidth(urlObj.searchParams.get('w'));
        if (
          !cleanFile ||
          cleanFile.includes('..') ||
          cleanFile.includes('\\') ||
          cleanFile.includes('/') ||
          cleanSub.includes('..') ||
          cleanSub.includes('\\') ||
          cleanSub.startsWith('/') ||
          !['output', 'temp', 'input'].includes(cleanType)
        ) {
          sendJson(res, 400, { error: 'Invalid image reference' });
          return;
        }
        const fetched = await opts.comfy.fetchImageBuffer(opts.store.state.comfyUrl, {
          filename: cleanFile,
          subfolder: cleanSub,
          type: cleanType,
        });
        if (!fetched) {
          sendJson(res, 404, { error: 'ComfyUI image not found' });
          return;
        }
        if (thumbW) {
          const thumb = await opts.thumbCache.getBufferThumb(fetched.buffer, thumbW);
          if (thumb) {
            sendBytes(res, 200, thumb.mimeType, thumb.buffer, 'public, max-age=86400');
            return;
          }
        }
        sendBytes(
          res,
          200,
          fetched.mimeType,
          fetched.buffer,
          'public, max-age=3600',
          isDownload ? { 'Content-Disposition': buildDownloadHeader(cleanFile) } : undefined,
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/image/atlas') {
        const targetPath = (urlObj.searchParams.get('path') || '').trim();
        const isDownload = urlObj.searchParams.get('download') === '1';
        const thumbW = isDownload ? null : ThumbCache.clampWidth(urlObj.searchParams.get('w'));
        if (!targetPath) {
          sendJson(res, 400, { error: 'Missing path' });
          return;
        }
        const safe = resolveSafeImagePath(opts.store.state.workspaceDir, opts.store.state.outputDir, targetPath);
        if (!safe || !fs.existsSync(safe)) {
          sendJson(res, 404, { error: 'Atlas image not found' });
          return;
        }
        if (thumbW) {
          const thumb = await opts.thumbCache.getFileThumb(safe, thumbW);
          if (thumb) {
            sendBytes(res, 200, thumb.mimeType, thumb.buffer, 'public, max-age=86400');
            return;
          }
        }
        sendBytes(
          res,
          200,
          guessMime(safe),
          fs.readFileSync(safe),
          'public, max-age=86400',
          isDownload ? { 'Content-Disposition': buildDownloadHeader(path.basename(safe)) } : undefined,
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/image/lora') {
        const id = (urlObj.searchParams.get('id') || '').trim();
        if (!id) {
          sendJson(res, 400, { error: 'Missing id' });
          return;
        }
        const dataUri = await opts.comfy.getLoraPreviewDataUri(opts.store.state.comfyUrl, id);
        const parsed = dataUri ? parseDataUri(dataUri) : null;
        if (!parsed) {
          sendJson(res, 404, { error: 'Preview not found' });
          return;
        }
        sendBytes(res, 200, parsed.mimeType, parsed.buffer, 'public, max-age=86400');
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err: any) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || 'Internal server error' });
      } else {
        res.end();
      }
    }
  });

  return await new Promise<StartedWebServer | null>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE' && !opts.logToStdout) {
        process.stderr.write(`[strata-studio] web port ${opts.port} already in use; continuing in MCP-only mode\n`);
        resolve(null);
        return;
      }
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
      const displayHost = opts.host === '0.0.0.0' || opts.host === '::' ? '127.0.0.1' : opts.host;
      const url = `http://${displayHost}:${actualPort}`;
      const line = `[strata-studio] STRATA_WEB_READY=${url}\n`;
      if (opts.logToStdout) process.stdout.write(line);
      else process.stderr.write(line);
      resolve({ server, host: opts.host, port: actualPort, url });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(opts.port, opts.host);
  });
}
