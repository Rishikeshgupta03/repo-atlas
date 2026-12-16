// Deterministic, cheap project analysis. No LLM calls, no guessing.
import { extOf } from './filter.js';

const DEP_LABELS = {
  react: 'React',
  'react-dom': 'React',
  next: 'Next.js',
  vue: 'Vue',
  nuxt: 'Nuxt',
  svelte: 'Svelte',
  '@sveltejs/kit': 'SvelteKit',
  '@angular/core': 'Angular',
  express: 'Express',
  fastify: 'Fastify',
  koa: 'Koa',
  '@nestjs/core': 'NestJS',
  mongoose: 'MongoDB / Mongoose',
  mongodb: 'MongoDB',
  sequelize: 'Sequelize',
  prisma: 'Prisma',
  '@prisma/client': 'Prisma',
  pg: 'PostgreSQL',
  mysql2: 'MySQL',
  redis: 'Redis',
  'socket.io': 'Socket.IO',
  graphql: 'GraphQL',
  '@apollo/server': 'Apollo GraphQL',
  redux: 'Redux',
  '@reduxjs/toolkit': 'Redux Toolkit',
  zustand: 'Zustand',
  tailwindcss: 'Tailwind CSS',
  typescript: 'TypeScript',
  jest: 'Jest',
  vitest: 'Vitest',
  mocha: 'Mocha',
  axios: 'Axios',
  stripe: 'Stripe',
  jsonwebtoken: 'JWT auth',
  passport: 'Passport auth',
};

const ENTRY_CANDIDATES = [
  'src/index.js', 'src/index.ts', 'src/server.js', 'src/server.ts', 'src/app.js',
  'src/app.ts', 'src/main.jsx', 'src/main.tsx', 'src/main.js', 'index.js', 'index.ts',
  'server.js', 'app.js', 'main.py', 'app.py', 'manage.py', 'wsgi.py', 'main.go',
  'cmd/main.go', 'main.rs', 'Program.cs', 'src/Program.cs', 'src/App.jsx', 'src/App.tsx',
];

function extCounts(paths) {
  const map = new Map();
  for (const p of paths) {
    const ext = extOf(p) || 'other';
    map.set(ext, (map.get(ext) || 0) + 1);
  }
  return map;
}

export function detectTechStack(paths, packageJsonText) {
  const labels = new Set();
  const exts = extCounts(paths);
  const has = (ext) => (exts.get(ext) || 0) > 0;

  if (has('ts') || has('tsx')) labels.add('TypeScript');
  if (has('js') || has('jsx') || has('mjs') || has('cjs')) labels.add('JavaScript');
  if (has('py')) labels.add('Python');
  if (has('go') || paths.includes('go.mod')) labels.add('Go');
  if (has('java') || paths.includes('pom.xml')) labels.add('Java');
  if (has('rs') || paths.includes('Cargo.toml')) labels.add('Rust');
  if (has('rb') || paths.includes('Gemfile')) labels.add('Ruby');
  if (has('php') || paths.includes('composer.json')) labels.add('PHP');
  if (has('cs')) labels.add('C# / .NET');
  if (has('css') || has('scss')) labels.add('CSS');

  if (packageJsonText) {
    try {
      const pkg = JSON.parse(packageJsonText);
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      for (const dep of Object.keys(deps)) {
        if (DEP_LABELS[dep]) labels.add(DEP_LABELS[dep]);
      }
    } catch {
      // broken package.json - stack detection from extensions only
    }
  }

  return [...labels];
}

export function detectEntryPoints(paths, packageJsonText) {
  const found = new Set();
  const pathSet = new Set(paths);

  if (packageJsonText) {
    try {
      const pkg = JSON.parse(packageJsonText);
      const main = typeof pkg.main === 'string' ? pkg.main.replace(/^\.\//, '') : null;
      if (main && pathSet.has(main)) found.add(main);
    } catch {
      // ignore broken package.json
    }
  }

  for (const candidate of ENTRY_CANDIDATES) {
    if (found.size >= 4) break;
    if (pathSet.has(candidate)) found.add(candidate);
  }

  return [...found];
}

export function buildStats(files) {
  const byExt = new Map();
  let totalBytes = 0;
  let totalLines = 0;

  for (const file of files) {
    totalBytes += file.size;
    totalLines += file.lines;
    const ext = file.ext || 'other';
    byExt.set(ext, (byExt.get(ext) || 0) + 1);
  }

  return {
    totalFiles: files.length,
    totalBytes,
    totalLines,
    byExtension: [...byExt.entries()]
      .map(([ext, count]) => ({ ext, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
  };
}
