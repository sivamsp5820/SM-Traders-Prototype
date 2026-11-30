import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createCoreRouter } from './src/server/routesCore';
import { createOpsRouter } from './src/server/routesOps';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'SM Traders ERP' });
  });

  app.use('/api', createCoreRouter());
  app.use('/api', createOpsRouter());

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Application not built');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SM Traders ERP listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
