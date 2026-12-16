import { useEffect, useRef, useState } from 'react';
import { explainFile, formatBytes } from '../api.js';

export default function FileViewer({ repoId, path, file, focus }) {
  const scrollerRef = useRef(null);
  const focusRowRef = useRef(null);
  const explainReqRef = useRef(0);
  const [explanation, setExplanation] = useState(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState('');

  // Clear the explanation when another file is opened.
  useEffect(() => {
    explainReqRef.current += 1;
    setExplanation(null);
    setExplainError('');
    setExplainLoading(false);
  }, [path]);

  async function handleExplain() {
    const reqId = ++explainReqRef.current;
    setExplainLoading(true);
    setExplainError('');
    try {
      const data = await explainFile(repoId, path);
      if (reqId === explainReqRef.current) setExplanation(data);
    } catch (err) {
      if (reqId === explainReqRef.current) setExplainError(err.message);
    } finally {
      if (reqId === explainReqRef.current) setExplainLoading(false);
    }
  }

  // Scroll the cited lines into view when a Q&A source opens.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const row = focusRowRef.current;
    if (!scroller || !row) return;
    scroller.scrollTop +=
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2;
  }, [focus, file]);

  if (!path) {
    return (
      <div className="card flex min-h-[420px] items-center justify-center p-6 text-sm text-slate-500">
        Select a file to read its contents.
      </div>
    );
  }

  return (
    <div className="card flex min-h-[420px] flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <span className="truncate font-mono text-sm text-white">{path}</span>
        <div className="flex items-center gap-3">
          {file && (
            <span className="text-xs text-slate-500">
              {focus && (
                <span className="mr-2 text-indigo-300">
                  cited lines {focus.startLine}–{focus.endLine}
                </span>
              )}
              {file.lines} lines · {formatBytes(file.size)}
            </span>
          )}
          <button
            type="button"
            onClick={handleExplain}
            disabled={explainLoading || !file}
            className="rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-100 transition hover:border-indigo-400/60 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {explainLoading ? 'Explaining…' : 'Explain this file'}
          </button>
        </div>
      </div>

      {(explainLoading || explainError || explanation) && (
        <div className="border-b border-white/10 bg-white/[0.03] px-4 py-3">
          {explainLoading && <p className="text-xs text-slate-500">Reading the file and writing a short explanation…</p>}
          {!explainLoading && explainError && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-rose-200">
              <span>{explainError}</span>
              <button
                type="button"
                onClick={handleExplain}
                className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-100 transition hover:bg-rose-500/20"
              >
                Try again
              </button>
            </div>
          )}
          {!explainLoading && explanation && (
            <>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{explanation.text}</p>
              <p className="mt-2 text-[11px] text-slate-500">
                {explanation.cached
                  ? 'Loaded from the saved explanation.'
                  : 'Generated now and saved for later visits.'}
              </p>
            </>
          )}
        </div>
      )}

      {!file ? (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">Loading file…</div>
      ) : (
        <div ref={scrollerRef} className="max-h-[560px] flex-1 overflow-auto">
          <table className="w-full border-collapse font-mono text-xs">
            <tbody>
              {file.content.split('\n').map((line, index) => {
                const lineNo = index + 1;
                const inFocus = Boolean(focus && lineNo >= focus.startLine && lineNo <= focus.endLine);
                return (
                  <tr
                    key={index}
                    ref={focus && lineNo === focus.startLine ? focusRowRef : undefined}
                    className={`align-top ${inFocus ? 'bg-indigo-500/15' : ''}`}
                  >
                    <td
                      className={`select-none border-r border-white/5 px-3 py-0.5 text-right ${
                        inFocus ? 'text-indigo-300' : 'text-slate-600'
                      }`}
                    >
                      {lineNo}
                    </td>
                    <td className="whitespace-pre-wrap break-words px-3 py-0.5 text-slate-200">{line || ' '}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
