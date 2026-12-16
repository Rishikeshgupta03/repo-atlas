// Architecture overview: one Gemini call per repository, then cached in MongoDB.
import { Repository } from '../models/Repository.js';
import { RepoFile } from '../models/RepoFile.js';
import { LIMITS } from '../config/limits.js';
import { generateAnswer, GeminiError, isGeminiConfigured } from './gemini.js';

const SOURCE_DIRS = new Set(['src', 'lib', 'source', 'sources', 'app']);

// Docs, config, styles and markup are not "modules" of the code.
const NON_CODE_EXTS = new Set([
  'md', 'mdx', 'txt', 'rst', 'json', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf',
  'properties', 'env', 'css', 'scss', 'sass', 'less', 'styl', 'html', 'htm', 'sql', 'prisma',
  'graphql', 'gql', 'proto', 'tf',
]);

const SYSTEM_PROMPT = [
  'You explain a codebase architecture to a new developer.',
  'Use ONLY the module outline and the code heads provided. Do not use outside knowledge about the project.',
  'Do not invent files, modules or features.',
  'Return valid JSON only, with no markdown, in this exact shape:',
  '{"summary":"3 to 5 short sentences about what the whole repository does and how its parts fit together","modules":[{"path":"exact module path from the outline","summary":"1 to 2 short sentences about what this module does"}]}',
  'Use the module path exactly as written in the outline, for example "server/src" or "(root)".',
  'Give one entry for each listed module, in the same order.',
  'Keep every summary short and concrete. Write in English.',
].join('\n');

function modulePathOf(filePath) {
  const segments = filePath.split('/');
  if (segments.length === 1) return '(root)';
  // server/src/index.js and src/components/App.jsx both group by their source folder.
  if (segments.length >= 3 && (SOURCE_DIRS.has(segments[0].toLowerCase()) || SOURCE_DIRS.has(segments[1].toLowerCase()))) {
    return `${segments[0]}/${segments[1]}`;
  }
  return segments[0];
}

/** Groups code files into modules, ranked by size (lines of code). */
function collectModules(files) {
  const inDegree = new Map();
  for (const file of files) {
    for (const dep of file.deps || []) inDegree.set(dep, (inDegree.get(dep) || 0) + 1);
  }

  const codeFiles = files.filter((file) => !NON_CODE_EXTS.has(file.ext));
  const useFiles = codeFiles.length ? codeFiles : files;

  const byModule = new Map();
  for (const file of useFiles) {
    const path = modulePathOf(file.path);
    if (!byModule.has(path)) byModule.set(path, { path, files: [], lines: 0 });
    const mod = byModule.get(path);
    mod.files.push(file);
    mod.lines += file.lines || 0;
  }

  const modules = [...byModule.values()].sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
  for (const mod of modules) {
    mod.files.sort(
      (a, b) =>
        (inDegree.get(b.path) || 0) - (inDegree.get(a.path) || 0) ||
        (b.lines || 0) - (a.lines || 0) ||
        a.path.localeCompare(b.path)
    );
  }
  return { modules: modules.slice(0, LIMITS.OVERVIEW_MAX_MODULES), inDegree };
}

function buildPrompt(repo, modules, files, inDegree) {
  const lines = [`Repository: ${repo.fullName}`];
  if (repo.description) lines.push(`Description: ${repo.description}`);
  if (repo.techStack?.length) lines.push(`Tech stack: ${repo.techStack.join(', ')}`);
  if (repo.entryPoints?.length) lines.push(`Entry points: ${repo.entryPoints.join(', ')}`);

  lines.push('', 'Main modules (largest code modules first):');
  for (const mod of modules) {
    const names = mod.files.slice(0, LIMITS.OVERVIEW_MAX_FILES_PER_MODULE).map((file) => file.path);
    lines.push(
      `- ${mod.path}: ${mod.files.length} files, ${mod.lines} lines. Example files: ${names.join(', ')}`
    );
  }

  const byPath = new Map(files.map((file) => [file.path, file]));
  const picked = [];
  const seen = new Set();
  const pick = (file) => {
    if (!file || seen.has(file.path) || picked.length >= LIMITS.OVERVIEW_MAX_FILES_EXCERPT) return;
    seen.add(file.path);
    picked.push(file);
  };
  for (const entry of repo.entryPoints || []) pick(byPath.get(entry));
  const ranked = [...files]
    .filter((file) => !NON_CODE_EXTS.has(file.ext))
    .sort(
      (a, b) =>
        (inDegree.get(b.path) || 0) - (inDegree.get(a.path) || 0) ||
        (b.lines || 0) - (a.lines || 0) ||
        a.path.localeCompare(b.path)
    );
  for (const file of ranked) pick(file);

  let used = 0;
  const excerpts = [];
  for (const file of picked) {
    const head = String(file.content || '')
      .split('\n')
      .slice(0, LIMITS.OVERVIEW_HEAD_LINES)
      .join('\n')
      .slice(0, 1200);
    if (!head.trim()) continue;
    const block = `--- ${file.path} (first ${LIMITS.OVERVIEW_HEAD_LINES} lines) ---\n${head}`;
    if (used + block.length > LIMITS.OVERVIEW_MAX_PROMPT_CHARS) break;
    used += block.length;
    excerpts.push(block);
  }
  if (excerpts.length) lines.push('', 'Code heads of the most important files:', '', excerpts.join('\n\n'));

  return lines.join('\n');
}

function validModuleMap(modules) {
  return new Map(modules.map((mod) => [mod.path.toLowerCase(), mod.path]));
}

function parseOverview(text, validPaths) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new GeminiError('Gemini gave the overview in an unexpected format. Try again.', 502);
  }
  let data;
  try {
    data = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new GeminiError('Gemini gave the overview in an unexpected format. Try again.', 502);
  }

  const summary = typeof data?.summary === 'string' ? data.summary.trim().slice(0, 2000) : '';
  if (!summary) {
    throw new GeminiError('Gemini returned an empty overview. Try again.', 502);
  }

  const modules = [];
  const seen = new Set();
  for (const item of Array.isArray(data?.modules) ? data.modules : []) {
    const rawPath = typeof item?.path === 'string' ? item.path.trim().replace(/\/+$/, '') : '';
    const moduleSummary = typeof item?.summary === 'string' ? item.summary.trim().slice(0, 600) : '';
    const path = validPaths.get(rawPath.toLowerCase());
    if (!path || seen.has(path) || !moduleSummary) continue;
    seen.add(path);
    modules.push({ path, summary: moduleSummary });
  }

  return { summary, modules };
}

async function buildOverview(repoId, repo) {
  if (!isGeminiConfigured()) {
    throw new GeminiError(
      'The architecture overview is not set up. Add a free GEMINI_API_KEY on the server to turn it on.',
      503
    );
  }

  const files = await RepoFile.find({ repoId }).select('path ext lines content deps').lean();
  if (!files.length) {
    throw new GeminiError('This repository has no stored files to summarize.', 422);
  }

  const { modules, inDegree } = collectModules(files);
  const prompt = buildPrompt(repo, modules, files, inDegree);
  const answer = await generateAnswer({ system: SYSTEM_PROMPT, user: prompt });
  const parsed = parseOverview(answer, validModuleMap(modules));
  const overview = {
    summary: parsed.summary,
    modules: parsed.modules,
    generatedAt: new Date(),
  };

  await Repository.updateOne({ _id: repoId }, { $set: { overview } });
  console.log(`[overview] generated for ${repo.fullName}: ${parsed.modules.length} modules`);
  return overview;
}

const inFlight = new Map();

/** Returns the cached overview, or generates it once with Gemini and saves it in MongoDB. */
export async function getOverview(repoId) {
  const repo = await Repository.findById(repoId)
    .select('fullName description techStack entryPoints status overview')
    .lean();
  if (!repo) throw new GeminiError('Repository not found.', 404);
  if (repo.status !== 'ready') throw new GeminiError('Repository is not ready yet.', 409);

  if (repo.overview?.summary) {
    return {
      summary: repo.overview.summary,
      modules: repo.overview.modules || [],
      generatedAt: repo.overview.generatedAt,
      cached: true,
    };
  }

  const key = String(repoId);
  let job = inFlight.get(key);
  const isNew = !job;
  if (isNew) {
    job = buildOverview(key, repo).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  const overview = await job;
  return {
    summary: overview.summary,
    modules: overview.modules || [],
    generatedAt: overview.generatedAt,
    cached: !isNew,
  };
}
