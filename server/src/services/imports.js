// Static import extraction with @babel/parser. No LLM, no guessing.
import path from 'node:path';
import { parse } from '@babel/parser';

const JS_EXTS = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx']);

// A relative import without extension may point at any of these.
const EXT_CANDIDATES = ['', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.vue', '.svelte', '.css', '.scss'];

const SKIP_KEYS = new Set(['loc', 'start', 'end', 'range', 'leadingComments', 'trailingComments', 'innerComments', 'extra']);

// Many .js repos (React) use Flow type comments and `import typeof`.
// Try Flow first for plain JS, then fall back to plain JSX for normal files.
function pluginVariants(ext) {
  if (ext === 'ts' || ext === 'tsx') return [['jsx', 'typescript'], ['jsx']];
  return [['jsx', 'flow'], ['jsx']];
}

function parseSource(code, ext) {
  for (const plugins of pluginVariants(ext)) {
    try {
      return parse(code, {
        sourceType: 'unambiguous',
        errorRecovery: true,
        allowReturnOutsideFunction: true,
        allowAwaitOutsideFunction: true,
        allowSuperOutsideMethod: true,
        plugins,
      });
    } catch {
      // try the next plugin set
    }
  }
  return null;
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
    return;
  }
  if (typeof node.type === 'string') visit(node);
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    walk(node[key], visit);
  }
}

/** Raw specifier strings: import, export ... from, require(), import(). */
export function extractModuleSpecifiers(code, ext) {
  if (!JS_EXTS.has(ext)) return [];
  if (!code || code.length > 400_000) return [];

  const ast = parseSource(code, ext);
  if (!ast) return [];

  const specs = new Set();
  walk(ast.program, (node) => {
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') {
      const source = node.source?.value;
      if (typeof source === 'string') specs.add(source);
      return;
    }
    if (node.type === 'ImportExpression' && typeof node.source?.value === 'string') {
      specs.add(node.source.value);
      return;
    }
    if (node.type === 'CallExpression' && node.callee?.name === 'require' && typeof node.arguments?.[0]?.value === 'string') {
      specs.add(node.arguments[0].value);
    }
  });

  return [...specs];
}

function withoutQuery(spec) {
  return spec.replace(/[?#].*$/, '');
}

/** Maps a relative specifier to a real repo path, or null for packages and aliases. */
export function resolveSpecifier(spec, fromPath, pathSet) {
  if (!spec) return null;
  const clean = withoutQuery(spec);
  if (!clean.startsWith('.') && !clean.startsWith('/')) return null;

  const base = clean.startsWith('/')
    ? clean.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), clean));

  const tries = [...EXT_CANDIDATES];
  // TS repos often write "./x.js" for a "./x.ts" file.
  if (/\.(js|jsx)$/.test(base)) {
    tries.push(base.replace(/\.(js|jsx)$/, '.ts'), base.replace(/\.(js|jsx)$/, '.tsx'));
  }

  for (const ext of tries) {
    const candidate = `${base}${ext}`;
    if (pathSet.has(candidate)) return candidate;
  }
  for (const ext of EXT_CANDIDATES.slice(1)) {
    const candidate = `${base}/index${ext}`;
    if (pathSet.has(candidate)) return candidate;
  }
  return null;
}

/** Resolved in-repo dependencies of one file, capped and deduplicated. */
export function extractDeps(code, filePath, ext, pathSet, limit = 40) {
  const found = new Set();
  for (const spec of extractModuleSpecifiers(code, ext)) {
    const resolved = resolveSpecifier(spec, filePath, pathSet);
    if (resolved && resolved !== filePath) found.add(resolved);
    if (found.size >= limit) break;
  }
  return [...found];
}
