import { useMemo, useState } from 'react';
import { formatBytes } from '../api.js';

// Build a folder tree from flat paths: client/name/a.js -> client -> name -> a.js
function buildTree(files) {
  const root = { children: new Map() };
  for (const file of files) {
    const parts = file.path.split('/');
    let node = root;
    parts.forEach((part, index) => {
      const isLeaf = index === parts.length - 1;
      if (!node.children.has(part)) {
        node.children.set(part, isLeaf ? { file } : { children: new Map() });
      }
      node = node.children.get(part);
    });
  }
  return root;
}

// Folders first, then files, both alphabetical.
function sortedChildren(node) {
  return [...node.children.entries()].sort(([aName, a], [bName, b]) => {
    const aIsFile = Boolean(a.file);
    const bIsFile = Boolean(b.file);
    if (aIsFile !== bIsFile) return aIsFile ? 1 : -1;
    return aName.localeCompare(bName);
  });
}

function countFiles(node) {
  if (node.file) return 1;
  let total = 0;
  for (const child of node.children.values()) total += countFiles(child);
  return total;
}

function TreeRows({ node, depth, prefix, collapsed, onToggle, selectedPath, onSelect }) {
  return (
    <ul className="space-y-0.5">
      {sortedChildren(node).map(([name, child]) => {
        const path = prefix ? `${prefix}/${name}` : name;

        if (child.file) {
          const active = path === selectedPath;
          return (
            <li key={path}>
              <button
                onClick={() => onSelect(path)}
                title={path}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition ${
                  active ? 'bg-indigo-500/20 text-indigo-100' : 'text-slate-300 hover:bg-white/5'
                }`}
                style={{ paddingLeft: `${8 + depth * 12}px` }}
              >
                <span className="truncate font-mono text-xs">{name}</span>
                <span className="shrink-0 text-[10px] text-slate-500">{formatBytes(child.file.size)}</span>
              </button>
            </li>
          );
        }

        const open = !collapsed.has(path);
        return (
          <li key={path}>
            <button
              onClick={() => onToggle(path)}
              title={path}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-slate-200 transition hover:bg-white/5"
              style={{ paddingLeft: `${8 + depth * 12}px` }}
            >
              <span className="truncate font-mono text-xs">
                <span className="mr-1 text-indigo-400">{open ? '▾' : '▸'}</span>
                {name}/
              </span>
              <span className="shrink-0 text-[10px] text-slate-500">{countFiles(child)}</span>
            </button>
            {open && (
              <div className="border-l border-white/10" style={{ marginLeft: `${12 + depth * 12}px` }}>
                <TreeRows
                  node={child}
                  depth={depth + 1}
                  prefix={path}
                  collapsed={collapsed}
                  onToggle={onToggle}
                  selectedPath={selectedPath}
                  onSelect={onSelect}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function FileList({ files, selectedPath, onSelect, capped }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(() => new Set());

  const tree = useMemo(() => buildTree(files), [files]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return files.filter((file) => file.path.toLowerCase().includes(needle)).slice(0, 400);
  }, [files, query]);

  function toggle(path) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function expandAll() {
    setCollapsed(new Set());
  }

  function collapseAll() {
    const all = new Set();
    for (const [name, child] of tree.children.entries()) {
      if (!child.file) all.add(name);
    }
    setCollapsed(all);
  }

  const hasFolders = [...tree.children.values()].some((child) => !child.file);

  return (
    <div className="card flex min-h-[420px] flex-col p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          File tree <span className="text-slate-600">({files.length})</span>
        </h2>
        {capped && <span className="text-xs text-amber-300">capped</span>}
      </div>

      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search a path…"
        className="mt-3 w-full rounded-lg border border-white/10 bg-ink-950/60 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-400/50"
      />

      <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500">
        <button onClick={expandAll} className="hover:text-indigo-300">
          Expand all
        </button>
        <button onClick={collapseAll} className="hover:text-indigo-300">
          Collapse all
        </button>
        <span>·</span>
        <span>{hasFolders ? 'Click a folder to open it' : 'Flat repository'}</span>
      </div>

      <div className="mt-3 max-h-[520px] flex-1 overflow-y-auto pr-1">
        {matches ? (
          <ul className="space-y-0.5">
            {matches.map((file) => {
              const active = file.path === selectedPath;
              return (
                <li key={file.path}>
                  <button
                    onClick={() => onSelect(file.path)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                      active ? 'bg-indigo-500/20 text-indigo-100' : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate font-mono text-xs">{file.path}</span>
                    <span className="shrink-0 text-[10px] text-slate-500">{formatBytes(file.size)}</span>
                  </button>
                </li>
              );
            })}
            {!matches.length && (
              <li className="px-2 py-6 text-center text-sm text-slate-500">No files match.</li>
            )}
          </ul>
        ) : (
          <TreeRows
            node={tree}
            depth={0}
            prefix=""
            collapsed={collapsed}
            onToggle={toggle}
            selectedPath={selectedPath}
            onSelect={onSelect}
          />
        )}
      </div>

      {matches && matches.length === 400 && (
        <p className="mt-2 text-[11px] text-slate-500">Showing first 400 matches. Add more text to narrow.</p>
      )}
    </div>
  );
}
