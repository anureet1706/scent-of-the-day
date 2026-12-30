import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/data.js', ['data.js', 'text/javascript; charset=utf-8']],
  ['/picks.js', ['picks.js', 'text/javascript; charset=utf-8']],
  ['/search-intent.js', ['search-intent.js', 'text/javascript; charset=utf-8']],
  ['/weather.js', ['weather.js', 'text/javascript; charset=utf-8']],
  ['/insights.js', ['insights.js', 'text/javascript; charset=utf-8']],
  ['/data/collection.json', ['data/collection.json', 'application/json']],
  ['/assets/amber.jpg', ['assets/amber.jpg', 'image/jpeg']],
  ['/assets/vanille-havane.jpg', ['assets/vanille-havane.jpg', 'image/jpeg']],
  ['/assets/ombre-leather.png', ['assets/ombre-leather.png', 'image/png']],
]);

createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const releaseModule = /^\/releases\/[0-9a-f]{16}\/(?:app|data|picks|search-intent|weather|insights)\.js$/.test(pathname);
  const resource = staticFiles.get(pathname) ??
    (releaseModule ? [pathname.slice(1), 'text/javascript; charset=utf-8'] : null);
  if (!resource || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }

  try {
    const [file, contentType] = resource;
    const body = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end('Could not read the app file.');
  }
}).listen(port, host, () => console.log(`Scent of the Day · http://${host}:${port}`));
