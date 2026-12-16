import { useEffect, useState } from 'react';
import { analyzeRepo, getFile, getFiles, getGraph, getRecentRepos, subscribeToRepo } from './api.js';
import UrlForm from './components/UrlForm.jsx';
import ProgressStages from './components/ProgressStages.jsx';
import RepoSummary from './components/RepoSummary.jsx';
import FileList from './components/FileList.jsx';
import FileViewer from './components/FileViewer.jsx';
import DependencyGraph from './components/DependencyGraph.jsx';
import ArchitectureOverview from './components/ArchitectureOverview.jsx';
import AskPanel from './components/AskPanel.jsx';

export default function App() {
  const [repo, setRepo] = useState(null);
  const [files, setFiles] = useState([]);
  const [recent, setRecent] = useState([]);
  const [selectedPath, setSelectedPath] = useState(null);
  const [focusRange, setFocusRange] = useState(null);
  const [fileContent, setFileContent] = useState(null);
  const [graph, setGraph] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    getRecentRepos()
      .then((data) => setRecent(data.repos || []))
      .catch(() => setRecent([]));
  }, []);

  // Live progress stream while a job runs.
  useEffect(() => {
    if (!repo?.id) return undefined;
    if (repo.status === 'ready' || repo.status === 'failed') return undefined;
    return subscribeToRepo(repo.id, (payload) => {
      if (payload.repo) setRepo(payload.repo);
      if (payload.error) setError(payload.error);
    });
  }, [repo?.id, repo?.status]);

  // Load the file list once the repository is ready.
  // reloadToken covers a new analysis that returns a repo which is already ready (cache hit).
  useEffect(() => {
    if (repo?.status !== 'ready' || !repo.id) return;
    getFiles(repo.id)
      .then((data) => setFiles(data.files || []))
      .catch((err) => setError(err.message));
  }, [repo?.status, repo?.id, reloadToken]);

  // Import graph for the dependency map.
  useEffect(() => {
    if (repo?.status !== 'ready' || !repo.id) return;
    setGraph(null);
    getGraph(repo.id)
      .then(setGraph)
      .catch((err) => setError(err.message));
  }, [repo?.status, repo?.id, reloadToken]);

  async function handleAnalyze(url) {
    setBusy(true);
    setError('');
    setSelectedPath(null);
    setFocusRange(null);
    setFileContent(null);
    setFiles([]);
    setGraph(null);
    try {
      const data = await analyzeRepo(url);
      setRepo(data.repo);
      setReloadToken((value) => value + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectFile(path, focus = null) {
    setSelectedPath(path);
    setFocusRange(focus);
    setFileContent(null);
    try {
      const data = await getFile(repo.id, path);
      setFileContent(data.file);
    } catch (err) {
      setError(err.message);
    }
  }

  const isReady = repo?.status === 'ready';

  return (
    <div className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-8 px-5 py-8 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">Repo Atlas</p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
            Codebase Onboarding &amp; Architecture Explainer
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Paste a public GitHub repository. We read the tree through the GitHub API, keep only source
            files, and store the text in MongoDB. No git clone, no disk writes.
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-400">
          Phase 3 · RAG Q&amp;A
        </div>
      </header>

      <UrlForm onSubmit={handleAnalyze} busy={busy} />

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {repo && (
        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-mono text-lg font-semibold text-white">{repo.fullName}</h2>
              {repo.description && <p className="mt-1 text-sm text-slate-400">{repo.description}</p>}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="rounded-lg border border-white/10 px-2 py-1">branch: {repo.defaultBranch}</span>
              <span className="rounded-lg border border-white/10 px-2 py-1">★ {repo.stars ?? 0}</span>
            </div>
          </div>
          <ProgressStages repo={repo} />
        </section>
      )}

      {isReady && (
        <>
          <RepoSummary repo={repo} files={files} />

          <AskPanel
            key={repo.id}
            repo={repo}
            onOpenSource={(source) =>
              handleSelectFile(source.path, { startLine: source.startLine, endLine: source.endLine })
            }
          />

          <ArchitectureOverview key={repo.id} repo={repo} />

          <section className="card p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  Dependency map
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Arrow: file imports the other file. Click a file to see its links.
                </p>
              </div>
            </div>
            <div className="mt-4">
              <DependencyGraph graph={graph} selectedPath={selectedPath} onSelect={handleSelectFile} />
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
            <FileList
              files={files}
              selectedPath={selectedPath}
              onSelect={handleSelectFile}
              capped={repo.capped}
            />
            <FileViewer repoId={repo.id} path={selectedPath} file={fileContent} focus={focusRange} />
          </section>
        </>
      )}

      {recent.length > 0 && !repo && (
        <section className="card p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Recent analyses</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => handleAnalyze(item.fullName)}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left transition hover:border-indigo-400/40 hover:bg-indigo-500/10"
                >
                  <span className="font-mono text-sm text-white">{item.fullName}</span>
                  <span className="ml-2 text-xs text-slate-400">{item.stats?.totalFiles || 0} files</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
