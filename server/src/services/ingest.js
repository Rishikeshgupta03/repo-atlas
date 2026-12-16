// The Phase 1 ingestion pipeline: tree -> filter -> raw text -> MongoDB.
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { RepoChunk } from '../models/RepoChunk.js';
import { getRepoMeta, getTree, getRawFile } from './github.js';
import { filterTree, extOf, FILE_PICK_VERSION } from './filter.js';
import { detectTechStack, detectEntryPoints, buildStats } from './analyze.js';
import { extractDeps } from './imports.js';
import { ensureIndex } from './rag.js';
import { isGeminiConfigured } from './gemini.js';
import { LIMITS } from '../config/limits.js';
import { registerJob } from './jobState.js';

async function runPool(items, worker, concurrency) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

export async function runIngest(repoId) {
  const repo = await Repository.findById(repoId);
  if (!repo) return;

  let lastWrite = 0;
  const setProgress = async (patch, force = false) => {
    Object.assign(repo.progress, patch, { updatedAt: new Date() });
    const now = Date.now();
    if (!force && now - lastWrite < 700) return;
    lastWrite = now;
    repo.markModified('progress');
    await repo.save();
  };

  try {
    repo.status = 'running';
    repo.error = '';
    // A re-run picks new files and rebuilds the Q&A index from scratch.
    repo.ragBuilt = false;
    repo.ragModel = '';
    repo.ragDims = 0;
    repo.overview = null;
    await repo.save();

    // 1. Fetch: metadata + whole tree in two requests.
    await setProgress({ stage: 'fetching', message: 'Reading repository metadata…' }, true);
    const meta = await getRepoMeta(repo.owner, repo.repo);
    repo.defaultBranch = meta.default_branch || 'main';
    repo.description = meta.description || '';
    repo.stars = meta.stargazers_count || 0;
    repo.fullName = meta.full_name || repo.fullName;
    await repo.save();

    await setProgress({ message: `Reading file tree of ${repo.fullName} (${repo.defaultBranch})…` }, true);
    const tree = await getTree(repo.owner, repo.repo, repo.defaultBranch);
    repo.treeTruncated = tree.truncated;

    // 2. Filter: strict whitelist plus hard caps.
    await setProgress(
      { stage: 'filtering', message: `Filtering ${tree.entries.length} files…`, filesFound: tree.entries.length },
      true
    );
    const filtered = filterTree(tree.entries);
    repo.capped = filtered.capped;
    await setProgress(
      {
        filesKept: filtered.kept.length,
        filesSkipped: filtered.skippedCount,
        message: `Keeping ${filtered.kept.length} source files, skipping ${filtered.skippedCount}.`,
      },
      true
    );

    // 3. Store: stream raw text and write in batches.
    await RepoFile.deleteMany({ repoId: repo._id });
    await RepoChunk.deleteMany({ repoId: repo._id });
    await setProgress({ stage: 'storing', message: 'Downloading file content…', filesFetched: 0, bytesFetched: 0 }, true);

    const pathSet = new Set(filtered.kept.map((entry) => entry.path));
    const stored = [];
    let buffer = [];
    let bytesFetched = 0;
    let packageJsonText = null;

    const flush = async () => {
      if (!buffer.length) return;
      const batch = buffer;
      buffer = [];
      try {
        await RepoFile.insertMany(batch, { ordered: false });
      } catch (err) {
        // duplicate keys can happen on a retried job - keep going
        if (err.code !== 11000) throw err;
      }
    };

    await runPool(
      filtered.kept,
      async (entry) => {
        let content;
        try {
          content = await getRawFile(repo.owner, repo.repo, repo.defaultBranch, entry.path);
        } catch {
          return; // one bad file must not fail the whole job
        }
        if (!content) return;

        const lines = content.split('\n').length;
        const ext = extOf(entry.path);
        const record = {
          repoId: repo._id,
          path: entry.path,
          sha: entry.sha,
          ext,
          size: content.length,
          lines,
          content,
          deps: extractDeps(content, entry.path, ext, pathSet),
        };

        if (entry.path === 'package.json' && !packageJsonText) packageJsonText = content;
        stored.push({ path: entry.path, size: content.length, lines, ext });
        bytesFetched += content.length;
        buffer.push(record);
        if (buffer.length >= LIMITS.INSERT_BATCH) await flush();

        if (stored.length % 20 === 0 || stored.length === filtered.kept.length) {
          await setProgress({
            filesFetched: stored.length,
            bytesFetched,
            message: `Downloaded ${stored.length} / ${filtered.kept.length} files…`,
          });
        }
      },
      LIMITS.FETCH_CONCURRENCY
    );
    await flush();

    // 4. Ready: deterministic analysis and stats.
    const paths = stored.map((f) => f.path);
    repo.techStack = detectTechStack(paths, packageJsonText);
    repo.entryPoints = detectEntryPoints(paths, packageJsonText);
    repo.stats = buildStats(stored);
    repo.graphBuilt = true;
    repo.pickVersion = FILE_PICK_VERSION;
    repo.status = 'ready';
    await setProgress(
      {
        stage: 'ready',
        filesFetched: stored.length,
        bytesFetched,
        message: `${stored.length} files ready.`,
      },
      true
    );
    console.log(`[ingest] ${repo.fullName}: ${stored.length} files, ${bytesFetched} bytes`);

    // Phase 3: build the Q&A index in the background so the first question is fast.
    if (isGeminiConfigured()) {
      ensureIndex(repo._id).catch((err) => console.error(`[rag] index failed for ${repo.fullName}:`, err.message));
    }
  } catch (err) {
    console.error(`[ingest] failed for ${repo.fullName}:`, err.message);
    repo.status = 'failed';
    repo.error = err.message || 'Ingestion failed.';
    await setProgress({ stage: 'failed', message: repo.error }, true);
  } finally {
    registerJob(String(repo._id), false);
  }
}
