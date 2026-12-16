import { useCallback, useEffect, useState } from 'react';
import { getOverview } from '../api.js';

export default function ArchitectureOverview({ repo }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    let alive = true;
    setLoading(true);
    setError('');
    getOverview(repo.id)
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [repo.id]);

  useEffect(() => load(), [load]);

  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Architecture overview</h2>
      <p className="mt-1 text-xs text-slate-500">
        A short summary of the main modules. It is made once with Gemini and saved, so later visits do not call
        the model again.
      </p>

      {loading && (
        <p className="mt-4 text-sm text-slate-500">Reading the main modules and writing the overview…</p>
      )}

      {!loading && error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <p>{error}</p>
          <button type="button" onClick={load} className="btn-primary mt-3">
            Try again
          </button>
        </div>
      )}

      {!loading && data && (
        <>
          <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{data.summary}</p>

          {data.modules?.length > 0 && (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {data.modules.map((mod) => (
                <li key={mod.path} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="font-mono text-xs font-semibold text-indigo-200">{mod.path}</p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">{mod.summary}</p>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-3 text-[11px] text-slate-500">
            {data.cached ? 'Loaded from the saved overview.' : 'Generated now and saved for later visits.'}
          </p>
        </>
      )}
    </section>
  );
}
