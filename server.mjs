import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, 'dist');
const indexPath = path.join(distDir, 'index.html');

export function createApp() {
  const app = express();
  app.set('trust proxy', true);

  // Serve static assets (JS, CSS, og-santa-v3.jpg) except index.html so we can inject live origin
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '1h',
    }),
  );

  app.use((req, res) => {
    if (!fs.existsSync(indexPath)) {
      res.status(500).send('Build output missing. Run npm run build.');
      return;
    }

    const rawHost = String(req.get('x-forwarded-host') || req.get('host') || '')
      .split(',')[0]
      .trim();
    const isLocal = rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
    const origin = rawHost ? `${isLocal ? 'http' : 'https'}://${rawHost}` : '';

    const params = new URLSearchParams();
    const rawCountry = String(req.query?.country || '').toUpperCase();
    if (/^[A-Z]{2}$/.test(rawCountry)) {
      params.set('country', rawCountry);
    }
    const rawV = String(req.query?.v || '');
    params.set('v', /^[a-zA-Z0-9_-]{1,12}$/.test(rawV) ? rawV : '4');
    const querySuffix = `?${params.toString()}`;

    let html = fs.readFileSync(indexPath, 'utf8');
    if (origin) {
      const imageUrl = `${origin}/og-santa-v4.jpg?v=4`;
      const pageUrl = `${origin}/${querySuffix}`;
      html = html
        .replace(/__OG_IMAGE_URL__/g, imageUrl)
        .replace(/__OG_PAGE_URL__/g, pageUrl);
    } else {
      html = html
        .replace(/__OG_IMAGE_URL__/g, '/og-santa-v4.jpg?v=4')
        .replace(/__OG_PAGE_URL__/g, `/${querySuffix}`);
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(html);
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`xClaus server listening on port ${port}`);
  });
}
