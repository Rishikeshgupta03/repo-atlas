import { formatBytes } from '../api.js';

const STAGES = [
  { key: 'fetching', label: 'Fetching tree' },
  { key: 'filtering', label: 'Filtering files' },
  { key: 'storing', label: 'Storing in MongoDB' },
  { key: 'ready', label: 'Ready' },
];

function stageIndex(stage) {
  if (stage === 'failed') return -1;
  const index = STAGES.findIndex((item) => item.key === stage);
  return index === -1 ? 0 : index;
}

export default function ProgressStages({ repo }) {
  const progress = repo.progress || {};
  const current = stageIndex(progress.stage);
  const failed = repo.status === 'failed';
  const total = progress.filesKept || 0;
  const fetched = progress.filesFetched || 0;
  const percent = total ? Math.min(100, Math.round((fetched / total) * 100)) : repo.status === 'ready' ? 100 : 0;

  return (
    <div className="mt-5">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STAGES.map((stage, index) => {
          const done = !failed && current > index;
          const active = !failed && current === index;
          return (
            <li
              key={stage.key}
              className={`rounded-xl border px-3 py-2 text-xs ${
                done
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                  : active
                    ? 'border-indigo-400/40 bg-indigo-500/10 text-indigo-100'
                    : failed
                      ? 'border-rose-400/20 bg-rose-500/5 text-rose-200/70'
                      : 'border-white/10 bg-white/5 text-slate-500'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    done ? 'bg-emerald-400' : active ? 'animate-pulse bg-indigo-400' : 'bg-slate-600'
                  }`}
                />
                <span className="font-medium">{stage.label}</span>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            failed ? 'bg-rose-500' : 'bg-gradient-to-r from-indigo-500 to-sky-400'
          }`}
          style={{ width: `${failed ? 100 : percent}%` }}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span className={failed ? 'text-rose-300' : ''}>{failed ? repo.error || progress.message : progress.message || 'Working…'}</span>
        <span className="font-mono text-slate-500">
          {progress.filesFound ? `${progress.filesFound} found · ` : ''}
          {progress.filesKept ? `${progress.filesKept} kept · ` : ''}
          {progress.filesSkipped ? `${progress.filesSkipped} skipped · ` : ''}
          {formatBytes(progress.bytesFetched || 0)} stored
        </span>
      </div>
    </div>
  );
}
