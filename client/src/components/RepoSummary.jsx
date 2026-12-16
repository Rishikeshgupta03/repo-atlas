import { useMemo } from 'react';
import { formatBytes } from '../api.js';

export default function RepoSummary({ repo, files }) {
  const topFolders = useMemo(() => {
    const map = new Map();
    for (const file of files) {
      const parts = file.path.split('/');
      const folder = parts.length > 1 ? `${parts[0]}/` : '(root)';
      map.set(folder, (map.get(folder) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [files]);

  const maxFolder = topFolders[0]?.[1] || 1;
  const stats = repo.stats || {};

  return (
    <section className="grid gap-5 lg:grid-cols-3">
      <div className="card p-5 lg:col-span-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Detected stack</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {(repo.techStack?.length ? repo.techStack : ['No stack detected']).map((tech) => (
            <span key={tech} className="chip">
              {tech}
            </span>
          ))}
        </div>

        <h3 className="mt-6 text-sm font-semibold uppercase tracking-wider text-slate-400">Start reading here</h3>
        {repo.entryPoints?.length ? (
          <ul className="mt-2 space-y-1.5">
            {repo.entryPoints.map((entry) => (
              <li key={entry} className="flex items-center gap-2 font-mono text-sm text-slate-200">
                <span className="text-indigo-400">▸</span>
                {entry}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">No common entry point found in this repository.</p>
        )}

        {(repo.capped || repo.treeTruncated) && (
          <p className="mt-4 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {repo.treeTruncated
              ? 'GitHub truncated the tree (very large repo). Only the returned files were read. '
              : ''}
            {repo.capped ? 'Hard cap hit: analysis stopped at the file or size limit.' : ''}
          </p>
        )}
      </div>

      <div className="card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Size</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-400">Files stored</dt>
            <dd className="font-mono text-white">{stats.totalFiles ?? files.length}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Source size</dt>
            <dd className="font-mono text-white">{formatBytes(stats.totalBytes)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Lines</dt>
            <dd className="font-mono text-white">{(stats.totalLines ?? 0).toLocaleString()}</dd>
          </div>
        </dl>

        <h2 className="mt-5 text-sm font-semibold uppercase tracking-wider text-slate-400">Top folders</h2>
        <ul className="mt-3 space-y-2">
          {topFolders.map(([folder, count]) => (
            <li key={folder}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-slate-300">{folder}</span>
                <span className="text-slate-500">{count}</span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-indigo-400/70"
                  style={{ width: `${Math.max(4, (count / maxFolder) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
