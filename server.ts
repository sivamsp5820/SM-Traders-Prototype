import 'dotenv/config';
import { spawn } from 'node:child_process';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDbReady } from './src/server/db';
import { createCoreRouter } from './src/server/routesCore';
import { createOpsRouter } from './src/server/routesOps';

const PORT = Number(process.env.PORT) || 3000;
const isStandaloneExe = !fs.existsSync(path.resolve(process.cwd(), 'vite.config.ts'));
const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true' || isStandaloneExe;

async function startServer() {
  await ensureDbReady();
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const corsOrigin = process.env.CORS_ORIGIN;
  if (corsOrigin) {
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'SM Traders ERP' });
  });

  app.use('/api', createCoreRouter());
  app.use('/api', createOpsRouter());

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const selfDir = path.dirname(fileURLToPath(import.meta.url));
    const embeddedDist = path.resolve(selfDir, 'dist');
    const distDir = fs.existsSync(embeddedDist) ? embeddedDist : path.resolve(process.cwd(), 'dist');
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

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SM Traders ERP listening on http://0.0.0.0:${PORT}`);
    if (isStandaloneExe && process.platform === 'win32' && process.env.ERP_NO_OPEN !== '1') {
      const url = `http://127.0.0.1:${PORT}`;
      try {
        const edge = spawn('msedge.exe', [`--app=${url}`], { detached: true, stdio: 'ignore' });
        edge.on('error', () => {
          spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
        });
        edge.unref();
      } catch {
        // ignore auto-launch errors
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start SM Traders ERP server:', err);
  process.exit(1);
});
