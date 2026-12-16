import { useState } from 'react';
import { askRepo } from '../api.js';

// Colour the citation numbers, for example [1], inside the answer text.
function AnswerText({ text }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
      {parts.map((part, index) =>
        /^\[\d+\]$/.test(part) ? (
          <span
            key={index}
            className="mx-0.5 rounded bg-indigo-500/20 px-1 font-mono text-xs text-indigo-200"
          >
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </div>
  );
}

export default function AskPanel({ repo, onOpenSource }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || loading) return;
    setLoading(true);
    setError('');
    try {
      const data = await askRepo(repo.id, text);
      setResult({ question: text, answer: data.answer, sources: data.sources || [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Ask the codebase</h2>
      <p className="mt-1 text-xs text-slate-500">
        Answers use only the stored files. The first question can take a few seconds while the code index is
        built. Click a source to open that file at the cited lines.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={500}
          placeholder="For example: how are requests routed?"
          className="flex-1 rounded-xl border border-white/10 bg-ink-950/60 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-400/50"
        />
        <button type="submit" disabled={loading || !question.trim()} className="btn-primary">
          {loading ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      {loading && (
        <p className="mt-3 text-xs text-slate-500">Searching the code and writing an answer…</p>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
          <p className="text-xs text-slate-500">Question</p>
          <p className="mt-0.5 text-sm font-medium text-white">{result.question}</p>

          <div className="mt-3">
            <AnswerText text={result.answer} />
          </div>

          {result.sources.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Sources ({result.sources.length})
              </p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {result.sources.map((source) => (
                  <li key={source.index}>
                    <button
                      type="button"
                      onClick={() => onOpenSource(source)}
                      title={`Open ${source.path} at line ${source.startLine}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-100 transition hover:border-indigo-400/60 hover:bg-indigo-500/20"
                    >
                      <span className="font-mono text-indigo-300">[{source.index}]</span>
                      <span className="max-w-[320px] truncate font-mono">{source.path}</span>
                      <span className="text-slate-400">
                        L{source.startLine}–{source.endLine}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
