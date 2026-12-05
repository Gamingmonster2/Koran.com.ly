/**
 * خادم معاينة محلي بسيط لـ dist/
 * - يدعم المسارات العربية المرمّزة
 * - يحاكي تحويل /?sora_id=N إلى /surah/N/
 * - يعيد 404 الحقيقية من dist/404.html
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

function sendFile(res, filePath, status = 200) {
  return readFile(filePath).then((data) => {
    res.writeHead(status, {
      'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'content-length': data.length,
      'cache-control': 'no-store',
    });
    res.end(data);
  });
}

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

      if (url.pathname === '/') {
        const raw = url.searchParams.get('sora_id');
        if (raw && /^\d{1,3}$/.test(raw)) {
          const n = Number(raw);
          if (n >= 1 && n <= 114) {
            res.writeHead(301, { location: `/surah/${n}/` });
            res.end();
            return;
          }
        }
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400).end('400 Bad Request');
        return;
      }

      if (pathname.includes('\0')) {
        res.writeHead(400).end('400 Bad Request');
        return;
      }

      let filePath = path.resolve(ROOT, pathname.replace(/^\/+/, ''));
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403).end('403 Forbidden');
        return;
      }

      let info = await stat(filePath).catch(() => null);

      if (info?.isDirectory()) {
        if (!pathname.endsWith('/')) {
          res.writeHead(301, { location: pathname + '/' + url.search });
          res.end();
          return;
        }
        filePath = path.join(filePath, 'index.html');
        info = await stat(filePath).catch(() => null);
      }

      if (info?.isFile()) {
        await sendFile(res, filePath);
        return;
      }

      await sendFile(res, path.join(ROOT, '404.html'), 404);
    } catch (error) {
      console.error('serve error:', error.message);
      res.writeHead(500).end('500 Internal Server Error');
    }
  })
  .listen(PORT, () => {
    console.log('preview: http://localhost:' + PORT + '/');
  });
