// Builds the dependency graph, and backfills old cached repos that were stored without edges.
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { extractDeps } from './imports.js';

const BACKFILL_BATCH = 50;

/** Older analyses have no stored deps. Parse their stored text once, then save it. */
export async function ensureGraph(repoId) {
  const repo = await Repository.findById(repoId).select('graphBuilt');
  if (!repo || repo.graphBuilt) return;

  const files = await RepoFile.find({ repoId }).select('path ext content').lean();
  const pathSet = new Set(files.map((file) => file.path));

  for (let i = 0; i < files.length; i += BACKFILL_BATCH) {
    const ops = files.slice(i, i + BACKFILL_BATCH).map((file) => {
      let deps = [];
      try {
        deps = extractDeps(file.content, file.path, file.ext, pathSet);
      } catch {
        deps = [];
      }
      return { updateOne: { filter: { _id: file._id }, update: { $set: { deps } } } };
    });
    if (ops.length) await RepoFile.bulkWrite(ops, { ordered: false });
  }

  await Repository.updateOne({ _id: repoId }, { $set: { graphBuilt: true } });
  console.log(`[graph] backfilled ${files.length} files for ${repoId}`);
}

/** Nodes, directed edges, and per-file in/out counts for the UI. */
export async function buildGraph(repoId, { maxNodes = 400, maxEdges = 2500 } = {}) {
  const files = await RepoFile.find({ repoId }).select('path ext size lines deps').sort({ path: 1 }).lean();
  const paths = new Set(files.map((file) => file.path));

  const degree = new Map();
  let truncated = false;

  for (const file of files) {
    for (const dep of file.deps || []) {
      if (!paths.has(dep)) continue;
      degree.set(file.path, (degree.get(file.path) || 0) + 1);
      degree.set(dep, (degree.get(dep) || 0) + 1);
    }
  }

  // Keep connected files first so the cap never hides the interesting part of the graph.
  const sorted = [...files].sort((a, b) => (degree.get(b.path) || 0) - (degree.get(a.path) || 0));
  const kept = sorted.slice(0, maxNodes);
  if (kept.length < files.length) truncated = true;
  const keptPaths = new Set(kept.map((file) => file.path));

  const nodes = kept.map((file) => {
    const segments = file.path.split('/');
    return {
      id: file.path,
      path: file.path,
      name: segments[segments.length - 1],
      folder: segments.length > 1 ? segments[0] : '(root)',
      ext: file.ext,
      size: file.size,
      lines: file.lines,
    };
  });

  const seen = new Set();
  const edges = [];
  for (const file of kept) {
    for (const dep of file.deps || []) {
      if (!keptPaths.has(dep) || dep === file.path) continue;
      const key = `${file.path}\u0000${dep}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (edges.length >= maxEdges) {
        truncated = true;
        break;
      }
      edges.push({ source: file.path, target: dep });
    }
    if (edges.length >= maxEdges) break;
  }

  return { nodes, edges, truncated, totalFiles: files.length };
}
