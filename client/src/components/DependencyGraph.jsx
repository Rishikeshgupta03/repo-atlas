import { useMemo, useState } from 'react';
import ReactFlow, { Background, Controls, MarkerType, MiniMap } from 'reactflow';
import 'reactflow/dist/style.css';

const NODE_W = 190;
const NODE_H = 36;
const GAP_X = 70;
const GAP_Y = 8;

const EXT_COLORS = {
  js: '#818cf8',
  jsx: '#818cf8',
  mjs: '#818cf8',
  cjs: '#818cf8',
  ts: '#60a5fa',
  tsx: '#60a5fa',
  css: '#38bdf8',
  scss: '#38bdf8',
  json: '#94a3b8',
  md: '#34d399',
};

function folderColor(ext) {
  return EXT_COLORS[ext] || '#64748b';
}

const MAX_ROWS = 20;
const MAX_DEPTH = 12;

// Layered left-to-right layout: a file sits one column right of the files it imports.
function layoutPositions(nodes, edges) {
  const ids = new Set(nodes.map((node) => node.id));
  const out = new Map();
  const indegree = new Map();
  for (const node of nodes) {
    out.set(node.id, []);
    indegree.set(node.id, 0);
  }
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
    out.get(edge.source).push(edge.target);
    indegree.set(edge.target, indegree.get(edge.target) + 1);
  }

  const depth = new Map();
  const queue = nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
  for (const id of queue) depth.set(id, 0);

  let guard = 0;
  while (queue.length && guard < 20000) {
    guard += 1;
    const id = queue.shift();
    const current = depth.get(id) || 0;
    for (const next of out.get(id)) {
      const candidate = Math.min(current + 1, MAX_DEPTH);
      if (candidate > (depth.get(next) ?? -1)) {
        depth.set(next, candidate);
        queue.push(next);
      }
    }
  }

  // Files only reachable through a cycle keep depth 0.
  for (const node of nodes) if (!depth.has(node.id)) depth.set(node.id, 0);

  const byDepth = new Map();
  for (const node of nodes) {
    const level = depth.get(node.id);
    if (!byDepth.has(level)) byDepth.set(level, []);
    byDepth.get(level).push(node);
  }

  const positions = new Map();
  let column = 0;
  for (const level of [...byDepth.keys()].sort((a, b) => a - b)) {
    const list = byDepth.get(level).sort((a, b) => a.path.localeCompare(b.path));
    for (let i = 0; i < list.length; i += MAX_ROWS) {
      list.slice(i, i + MAX_ROWS).forEach((node, row) => {
        positions.set(node.id, { x: column * (NODE_W + GAP_X), y: row * (NODE_H + GAP_Y) });
      });
      column += 1;
    }
  }
  return positions;
}

function DepList({ title, hint, items, onSelect }) {
  return (
    <div className="mt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
        {title} <span className="text-slate-600">({items.length})</span>
      </h4>
      {items.length ? (
        <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
          {items.map((item) => (
            <li key={item}>
              <button
                onClick={() => onSelect(item)}
                title={item}
                className="w-full truncate rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-left font-mono text-xs text-slate-300 transition hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-white"
              >
                {item}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-slate-500">{hint}</p>
      )}
    </div>
  );
}

export default function DependencyGraph({ graph, selectedPath, onSelect }) {
  const [showIsolated, setShowIsolated] = useState(false);

  const { nodes, edges, incoming, outgoing, isolatedCount } = useMemo(() => {
    if (!graph) return { nodes: [], edges: [], incoming: [], outgoing: [], isolatedCount: 0 };

    const inMap = new Map();
    const outMap = new Map();
    for (const edge of graph.edges) {
      if (!outMap.has(edge.source)) outMap.set(edge.source, []);
      outMap.get(edge.source).push(edge.target);
      if (!inMap.has(edge.target)) inMap.set(edge.target, []);
      inMap.get(edge.target).push(edge.source);
    }

    const connected = new Set([...inMap.keys(), ...outMap.keys()]);
    const visible = showIsolated ? graph.nodes : graph.nodes.filter((node) => connected.has(node.id));
    const positions = layoutPositions(visible, graph.edges);

    const rfNodes = visible.map((node) => {
      const active = node.id === selectedPath;
      const accent = folderColor(node.ext);
      return {
        id: node.id,
        type: 'default',
        position: positions.get(node.id),
        data: { label: node.path },
        style: {
          width: NODE_W,
          height: NODE_H,
          borderRadius: 10,
          border: `1px solid ${active ? '#a5b4fc' : 'rgba(148,163,184,0.25)'}`,
          background: active ? 'rgba(99,102,241,0.28)' : 'rgba(15,23,42,0.92)',
          color: active ? '#eef2ff' : '#cbd5e1',
          fontSize: 11,
          fontFamily: 'JetBrains Mono, ui-monospace, monospace',
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          boxShadow: active ? '0 0 0 3px rgba(99,102,241,0.25)' : 'none',
          borderLeft: `3px solid ${accent}`,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        },
        title: node.path,
      };
    });

    const visibleIds = new Set(visible.map((node) => node.id));
    const rfEdges = graph.edges
      .filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target))
      .map((edge) => {
        const active = edge.source === selectedPath || edge.target === selectedPath;
        return {
          id: `${edge.source}->${edge.target}`,
          source: edge.source,
          target: edge.target,
          type: 'smoothstep',
          style: { stroke: active ? '#818cf8' : 'rgba(129,140,248,0.28)', strokeWidth: active ? 2 : 1 },
          markerEnd: { type: MarkerType.ArrowClosed, color: active ? '#818cf8' : 'rgba(129,140,248,0.45)' },
        };
      });

    return {
      nodes: rfNodes,
      edges: rfEdges,
      incoming: [...(inMap.get(selectedPath) || [])].sort(),
      outgoing: [...(outMap.get(selectedPath) || [])].sort(),
      isolatedCount: graph.nodes.length - connected.size,
    };
  }, [graph, selectedPath, showIsolated]);

  if (!graph) {
    return <div className="flex h-[320px] items-center justify-center text-sm text-slate-500">Building the map…</div>;
  }

  if (!graph.edges.length) {
    return (
      <div className="flex h-[200px] items-center justify-center px-6 text-center text-sm text-slate-500">
        No internal imports found. Static parsing found no relative import that points to a stored file.
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>
          {graph.nodes.length} files · {graph.edges.length} import links
          {graph.truncated ? ' · capped' : ''}
        </span>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={showIsolated}
            onChange={(event) => setShowIsolated(event.target.checked)}
            className="h-3.5 w-3.5 accent-indigo-500"
          />
          Show files with no links ({isolatedCount})
        </label>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="h-[520px] overflow-hidden rounded-xl border border-white/10 bg-ink-950/70">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            fitView
            fitViewOptions={{ padding: 0.15, minZoom: 0.6, maxZoom: 1 }}
            minZoom={0.1}
            maxZoom={1.6}
            onNodeClick={(_, node) => onSelect(node.id)}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#1e293b" gap={18} />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              style={{ background: '#0b1220', width: 140, height: 96, borderRadius: 8 }}
              nodeColor={(node) => (node.id === selectedPath ? '#a5b4fc' : '#475569')}
              maskColor="rgba(2,6,23,0.55)"
            />
          </ReactFlow>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          {selectedPath ? (
            <>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Selected file</p>
              <p className="mt-1 break-words font-mono text-xs text-white">{selectedPath}</p>
              <DepList
                title="Imports"
                hint="This file imports nothing from the repo."
                items={outgoing}
                onSelect={onSelect}
              />
              <DepList
                title="Imported by"
                hint="No other file imports this one. Safe to change alone."
                items={incoming}
                onSelect={onSelect}
              />
            </>
          ) : (
            <p className="text-sm text-slate-500">Click a file in the map to see what it imports and what imports it.</p>
          )}
        </div>
      </div>
    </div>
  );
}
