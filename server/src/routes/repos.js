import { Router } from 'express';
import mongoose from 'mongoose';
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { parseRepoUrl, GithubError } from '../services/github.js';
import { runIngest } from '../services/ingest.js';
import { FILE_PICK_VERSION } from '../services/filter.js';
import { registerJob, isJobRunning } from '../services/jobState.js';
import { buildGraph, ensureGraph } from '../services/graph.js';
import { answerRepoQuestion } from '../services/rag.js';
import { getOverview } from '../services/overview.js';
import { getFileExplanation } from '../services/explain.js';
import { GeminiError, isGeminiConfigured } from '../services/gemini.js';
import { isDbConnected } from '../config/db.js';

const router = Router();

function requireDb(req, res, next) {
  if (!isDbConnected()) {
    return res.status(503).json({
      error: 'Database is not connected. Set MONGO_URI in server/.env and restart the server.',
    });
  }
  next();
}

function publicRepo(repo) {
  return {
    id: String(repo._id),
    sourceUrl: repo.sourceUrl,
    owner: repo.owner,
    repo: repo.repo,
    fullName: repo.fullName,
    description: repo.description,
    defaultBranch: repo.defaultBranch,
    stars: repo.stars,
    status: repo.status,
    progress: repo.progress,
    capped: repo.capped,
    treeTruncated: repo.treeTruncated,
    techStack: repo.techStack,
    entryPoints: repo.entryPoints,
    stats: repo.stats,
    error: repo.error,
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
  };
}

async function startJob(repo) {
  registerJob(String(repo._id), true);
  runIngest(repo._id).catch((err) => console.error('[ingest] unhandled:', err));
}

// Analyze a repo. Returns the cache hit instantly when it already exists.
router.post('/', requireDb, async (req, res, next) => {
  try {
    const parsed = parseRepoUrl(req.body?.url);
    if (!parsed) {
      return res.status(400).json({
        error: 'Enter a public GitHub repository URL, for example https://github.com/owner/repo',
      });
    }

    const fullNameLower = `${parsed.owner}/${parsed.repo}`.toLowerCase();
    const existing = await Repository.findOne({ fullNameLower });

    if (existing && existing.status === 'ready') {
      // Old capped analyses kept the wrong files (docs and config). Rebuild them once.
      const stalePick = existing.capped && existing.pickVersion !== FILE_PICK_VERSION;
      if (!stalePick) return res.json({ cached: true, repo: publicRepo(existing) });
      existing.status = 'queued';
      existing.progress = { stage: 'queued', message: 'File selection changed. Re-analyzing…', updatedAt: new Date() };
      existing.error = '';
      await existing.save();
      await startJob(existing);
      return res.status(202).json({ cached: false, repo: publicRepo(existing) });
    }
    if (existing && (existing.status === 'running' || existing.status === 'queued')) {
      if (!isJobRunning(String(existing._id))) await startJob(existing);
      return res.json({ cached: true, repo: publicRepo(existing) });
    }
    if (existing && existing.status === 'failed') {
      // retry a failed repo on the same document so the cache key stays unique
      existing.status = 'queued';
      existing.progress = { stage: 'queued', message: 'Queued…', updatedAt: new Date() };
      existing.error = '';
      await existing.save();
      await startJob(existing);
      return res.status(202).json({ cached: false, repo: publicRepo(existing) });
    }

    const repo = await Repository.create({
      sourceUrl: `https://github.com/${parsed.owner}/${parsed.repo}`,
      owner: parsed.owner,
      repo: parsed.repo,
      fullNameLower,
      fullName: `${parsed.owner}/${parsed.repo}`,
      status: 'queued',
      progress: { stage: 'queued', message: 'Queued…', updatedAt: new Date() },
    });
    await startJob(repo);
    return res.status(202).json({ cached: false, repo: publicRepo(repo) });
  } catch (err) {
    if (err instanceof GithubError) return res.status(err.status || 502).json({ error: err.message });
    next(err);
  }
});

// Recent analyses for the dashboard.
router.get('/', requireDb, async (req, res, next) => {
  try {
    const repos = await Repository.find({ status: 'ready' })
      .sort({ updatedAt: -1 })
      .limit(8)
      .lean();
    res.json({
      repos: repos.map((repo) => ({
        id: String(repo._id),
        fullName: repo.fullName,
        description: repo.description,
        techStack: repo.techStack,
        stats: repo.stats,
        updatedAt: repo.updatedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const repo = await Repository.findById(req.params.id);
    if (!repo) return res.status(404).json({ error: 'Repository not found.' });
    res.json({ repo: publicRepo(repo) });
  } catch (err) {
    next(err);
  }
});

// File list without content (keeps the payload small).
router.get('/:id/files', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const files = await RepoFile.find({ repoId: req.params.id })
      .select('path ext size lines')
      .sort({ path: 1 })
      .lean();
    res.json({
      files: files.map((f) => ({ path: f.path, ext: f.ext, size: f.size, lines: f.lines })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/file', requireDb, async (req, res, next) => {
  try {
    const { path } = req.query;
    if (!path || typeof path !== 'string') return res.status(400).json({ error: 'path query is required.' });
    const file = await RepoFile.findOne({ repoId: req.params.id, path }).lean();
    if (!file) return res.status(404).json({ error: 'File not found in this repository.' });
    res.json({ file: { path: file.path, content: file.content, lines: file.lines, size: file.size } });
  } catch (err) {
    next(err);
  }
});

// Dependency graph: nodes are files, edges are resolved imports.
router.get('/:id/graph', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const repo = await Repository.findById(req.params.id).select('status').lean();
    if (!repo) return res.status(404).json({ error: 'Repository not found.' });
    if (repo.status !== 'ready') return res.status(409).json({ error: 'Repository is not ready yet.' });

    await ensureGraph(req.params.id);
    const graph = await buildGraph(req.params.id);
    res.json(graph);
  } catch (err) {
    next(err);
  }
});

// Phase 3 Q&A: answer a question from the stored code and return the source excerpts.
router.post('/:id/ask', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 3) return res.status(400).json({ error: 'Ask a question with at least 3 characters.' });
    if (question.length > 500) return res.status(400).json({ error: 'Keep the question under 500 characters.' });
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error: 'Q&A is not set up. Add a free GEMINI_API_KEY on the server to turn it on.',
      });
    }
    const result = await answerRepoQuestion(req.params.id, question);
    res.json(result);
  } catch (err) {
    if (err instanceof GeminiError) return res.status(err.status || 502).json({ error: err.message });
    next(err);
  }
});

// Architecture overview: one cached Gemini call with the main modules of the repo.
router.get('/:id/overview', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const overview = await getOverview(req.params.id);
    res.json(overview);
  } catch (err) {
    if (err instanceof GeminiError) return res.status(err.status || 502).json({ error: err.message });
    next(err);
  }
});

// File explanation: one cached Gemini call for the selected file.
router.get('/:id/explain', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });
    const { path } = req.query;
    if (!path || typeof path !== 'string') return res.status(400).json({ error: 'path query is required.' });
    const explanation = await getFileExplanation(req.params.id, path);
    res.json(explanation);
  } catch (err) {
    if (err instanceof GeminiError) return res.status(err.status || 502).json({ error: err.message });
    next(err);
  }
});

// Server-sent events: polls the job document and pushes progress to the browser.
router.get('/:id/events', requireDb, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid id.' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    const send = (payload) => {
      if (!closed) res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const tick = async () => {
      const repo = await Repository.findById(req.params.id).lean();
      if (!repo) {
        send({ error: 'Repository not found.' });
        return true;
      }
      send({ repo: publicRepo(repo) });
      return repo.status === 'ready' || repo.status === 'failed';
    };

    const finished = await tick();
    if (finished) {
      res.end();
      return;
    }

    const interval = setInterval(async () => {
      try {
        const done = await tick();
        if (done) {
          clearInterval(interval);
          res.end();
        }
      } catch {
        clearInterval(interval);
        res.end();
      }
    }, 1000);

    req.on('close', () => {
      closed = true;
      clearInterval(interval);
    });
  } catch (err) {
    next(err);
  }
});

export default router;
