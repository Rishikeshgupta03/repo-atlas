import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { connectDb, isDbConnected } from './config/db.js';
import reposRouter from './routes/repos.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    db: isDbConnected() ? 'connected' : 'disconnected',
    githubToken: process.env.GITHUB_TOKEN ? 'set' : 'missing',
    geminiKey: process.env.GEMINI_API_KEY ? 'set' : 'missing',
  });
});

app.use('/api/repos', reposRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found.' }));

// Production: the same service serves the built React app, so one host runs frontend and API.
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
} else {
  app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
}

app.use((err, req, res, next) => {
  console.error('[api]', err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error.' });
});

const PORT = Number(process.env.PORT) || 5000;

connectDb()
  .catch((err) => console.error('[db] connection failed:', err.message))
  .finally(() => {
    app.listen(PORT, '0.0.0.0', () => console.log(`[api] listening on http://0.0.0.0:${PORT}`));
  });
