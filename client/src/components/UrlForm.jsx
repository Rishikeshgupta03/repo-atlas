import { useState } from 'react';

const EXAMPLES = ['https://github.com/expressjs/express', 'https://github.com/facebook/react'];

export default function UrlForm({ onSubmit, busy }) {
  const [url, setUrl] = useState('');

  function submit(event) {
    event.preventDefault();
    if (!url.trim() || busy) return;
    onSubmit(url.trim());
  }

  return (
    <form onSubmit={submit} className="card p-4 sm:p-5">
      <label htmlFor="repo-url" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
        Public GitHub repository URL
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="repo-url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://github.com/owner/repo"
          spellCheck={false}
          className="w-full rounded-xl border border-white/10 bg-ink-950/70 px-4 py-3 font-mono text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
        />
        <button type="submit" disabled={busy || !url.trim()} className="btn-primary sm:w-40">
          {busy ? 'Starting…' : 'Analyze repo'}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>Try:</span>
        {EXAMPLES.map((example) => (
          <button
            type="button"
            key={example}
            onClick={() => setUrl(example)}
            className="rounded-md border border-white/10 px-2 py-1 font-mono text-slate-400 transition hover:border-indigo-400/40 hover:text-indigo-200"
          >
            {example.replace('https://github.com/', '')}
          </button>
        ))}
      </div>
    </form>
  );
}
