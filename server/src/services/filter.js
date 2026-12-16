// Strict .gitignore-style filter. Keeps only small source text files.
import { LIMITS } from '../config/limits.js';

// Bump when the file pick order changes so cached capped repos are rebuilt.
export const FILE_PICK_VERSION = 1;

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'output', '.next', '.nuxt',
  'coverage', '.nyc_output', 'vendor', '__pycache__', '.venv', 'venv', 'env', 'target',
  '.idea', '.vscode', '.cache', '.turbo', '.parcel-cache', '.svelte-kit', '.angular',
  'tmp', 'temp', '.pytest_cache', '.mypy_cache', 'storybook-static', '.github', '.husky',
  'bin', 'obj', 'pods', 'deriveddata', '.terraform', 'migrations_lock',
]);

const IGNORED_EXTS = new Set([
  // images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff', 'ico', 'svg', 'psd', 'ai', 'eps',
  // media
  'mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'm4v', 'wmv',
  // fonts
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  // archives and binaries
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'jar', 'war', 'class', 'exe', 'dll',
  'so', 'dylib', 'o', 'a', 'lib', 'wasm', 'pyc', 'pyo', 'pyd', 'bin', 'dat', 'pack', 'idx',
  // documents and data dumps
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'db', 'sqlite', 'sqlite3', 'ipynb',
  'csv', 'tsv', 'parquet', 'avro', 'map',
]);

const ALLOWED_EXTS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'json', 'json5', 'md', 'mdx', 'txt', 'rst',
  'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env',
  'css', 'scss', 'sass', 'less', 'styl', 'html', 'htm', 'vue', 'svelte', 'astro',
  'py', 'java', 'kt', 'kts', 'groovy', 'go', 'rs', 'rb', 'php', 'cs', 'fs', 'cpp', 'cc',
  'c', 'h', 'hpp', 'swift', 'scala', 'dart', 'lua', 'pl', 'r', 'jl', 'ex', 'exs', 'erl',
  'sh', 'bash', 'zsh', 'ps1', 'sql', 'graphql', 'gql', 'prisma', 'proto', 'tf', 'gradle',
]);

// Source code gets the file cap before docs and config.
const DOC_EXTS = new Set(['md', 'mdx', 'txt', 'rst']);
const DATA_EXTS = new Set(['json', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env']);
const CODE_EXTS = new Set([...ALLOWED_EXTS].filter((ext) => !DOC_EXTS.has(ext) && !DATA_EXTS.has(ext)));
const DOC_NAMES = new Set(['readme', 'changelog', 'contributing', 'license', 'licence', 'notice']);
const SOURCE_DIRS = new Set(['src', 'lib', 'source', 'sources', 'app']);

// Extensionless files that are usually useful config or docs.
const ALLOWED_NAMES = new Set([
  'dockerfile', 'makefile', 'procfile', 'gemfile', 'rakefile', 'vagrantfile', 'brewfile',
  'jenkinsfile', 'license', 'licence', 'notice', 'readme', 'changelog', 'contributing',
  '.env.example', '.env.sample', '.gitignore', '.dockerignore', '.npmrc', '.nvmrc',
  '.editorconfig', '.eslintrc', '.prettierrc', '.babelrc', '.browserslistrc',
]);

const IGNORED_NAMES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'composer.lock', 'cargo.lock',
  'poetry.lock', 'gemfile.lock', 'go.sum', '.ds_store', 'bun.lockb',
]);

function extOf(filePath) {
  const name = filePath.split('/').pop().toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return '';
  return name.slice(dot + 1);
}

/**
 * Decides if a tree entry is worth ingesting.
 * Returns { keep, reason } so the UI can show why files were skipped.
 */
export function shouldKeepFile(entry, seenBytes) {
  const filePath = entry.path;
  const segments = filePath.toLowerCase().split('/');

  if (segments.slice(0, -1).some((dir) => IGNORED_DIRS.has(dir))) {
    return { keep: false, reason: 'ignored directory' };
  }

  const name = segments[segments.length - 1];
  if (IGNORED_NAMES.has(name)) return { keep: false, reason: 'lock file' };
  if (name.endsWith('.min.js') || name.endsWith('.min.css') || name.endsWith('.bundle.js')) {
    return { keep: false, reason: 'minified' };
  }

  const size = entry.size || 0;
  if (size === 0) return { keep: false, reason: 'empty file' };
  if (size > LIMITS.MAX_FILE_BYTES) return { keep: false, reason: 'file too large' };

  const ext = extOf(filePath);
  if (ext && IGNORED_EXTS.has(ext)) return { keep: false, reason: 'binary or media' };
  if (ext && !ALLOWED_EXTS.has(ext)) return { keep: false, reason: 'unsupported type' };
  if (!ext && !ALLOWED_NAMES.has(name) && !ALLOWED_NAMES.has(name.replace(/^\./, ''))) {
    return { keep: false, reason: 'unsupported type' };
  }

  if (seenBytes + size > LIMITS.MAX_TOTAL_BYTES) {
    return { keep: false, reason: 'size cap reached' };
  }

  return { keep: true, reason: '' };
}

/**
 * Lower number = kept earlier when the file cap applies.
 * 0 root manifests and config, 1 code in src/lib/app, 2 other code,
 * 3 docs, 4 other config and data.
 */
export function filePriority(filePath) {
  const segments = filePath.toLowerCase().split('/');
  const name = segments[segments.length - 1];
  const ext = extOf(filePath);
  if (CODE_EXTS.has(ext)) {
    const inSource = segments.slice(0, -1).some((dir) => SOURCE_DIRS.has(dir));
    return inSource || segments.length === 1 ? 1 : 2;
  }
  const stem = name.replace(/\.[^.]+$/, '');
  if (DOC_EXTS.has(ext) || DOC_NAMES.has(stem)) return 3;
  if (segments.length === 1) return 0; // package.json, go.mod, Dockerfile
  return 4;
}

/** Sort order shared by ingestion and the Q&A chunk cap. */
export function compareByPriority(a, b) {
  return (
    filePriority(a.path) - filePriority(b.path) ||
    a.path.split('/').length - b.path.split('/').length ||
    a.path.localeCompare(b.path)
  );
}

/** Keeps at most MAX_FILES entries and never exceeds MAX_TOTAL_BYTES. */
export function filterTree(entries) {
  const kept = [];
  const skipped = [];
  let totalBytes = 0;
  let capped = false;

  // Code first, docs and config last, so the file cap does not keep only docs.
  const sorted = [...entries].sort(compareByPriority);

  for (const entry of sorted) {
    if (kept.length >= LIMITS.MAX_FILES) {
      capped = true;
      break;
    }
    const verdict = shouldKeepFile(entry, totalBytes);
    if (!verdict.keep) {
      skipped.push({ path: entry.path, reason: verdict.reason });
      continue;
    }
    totalBytes += entry.size || 0;
    kept.push(entry);
  }

  const reasons = {};
  for (const item of skipped) reasons[item.reason] = (reasons[item.reason] || 0) + 1;

  return { kept, skippedCount: skipped.length, skippedReasons: reasons, totalBytes, capped };
}

export { extOf };
