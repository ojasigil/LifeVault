import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, Network, Search } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge } from '../components/Badge';

const CATEGORY_COLORS = {
  Academic: '#38bdf8',
  Technology: '#6366f1',
  Finance: '#10b981',
  Personal: '#f59e0b',
  Research: '#a855f7',
  Productivity: '#06b6d4',
  General: '#71717a',
};

function computeLayout(nodes, edges, width = 760, height = 480) {
  if (!nodes.length) return {};
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.36;

  // Deterministic circular initialization
  const pos = {};
  nodes.forEach((node, i) => {
    const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
    pos[node.id] = {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    };
  });

  if (nodes.length === 1) {
    pos[nodes[0].id] = { x: cx, y: cy };
    return pos;
  }

  // Lightweight deterministic spring-repulsion relaxation
  for (let iter = 0; iter < 65; iter++) {
    const disp = {};
    nodes.forEach((n) => {
      disp[n.id] = { dx: 0, dy: 0 };
    });

    // Repulsion between all pairs
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i].id;
        const b = nodes[j].id;
        const dx = pos[a].x - pos[b].x;
        const dy = pos[a].y - pos[b].y;
        const dist = Math.max(24, Math.hypot(dx, dy));
        const force = 3200 / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        disp[a].dx += fx;
        disp[a].dy += fy;
        disp[b].dx -= fx;
        disp[b].dy -= fy;
      }
    }

    // Spring attraction along similarity edges
    edges.forEach((edge) => {
      const a = pos[edge.source];
      const b = pos[edge.target];
      if (!a || !b) return;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const targetDist = 180 - edge.similarity * 70;
      const force = (dist - targetDist) * 0.04;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      disp[edge.source].dx += fx;
      disp[edge.source].dy += fy;
      disp[edge.target].dx -= fx;
      disp[edge.target].dy -= fy;
    });

    // Gentle centering & clamping
    nodes.forEach((n) => {
      disp[n.id].dx += (cx - pos[n.id].x) * 0.015;
      disp[n.id].dy += (cy - pos[n.id].y) * 0.015;
      pos[n.id].x = Math.max(64, Math.min(width - 64, pos[n.id].x + Math.max(-18, Math.min(18, disp[n.id].dx))));
      pos[n.id].y = Math.max(48, Math.min(height - 48, pos[n.id].y + Math.max(-18, Math.min(18, disp[n.id].dy))));
    });
  }

  return pos;
}

export function KnowledgeMapPage() {
  const { vaultRefreshKey, openDocument, notify } = useApp();
  const [threshold, setThreshold] = useState(0.3);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [nodeFilter, setNodeFilter] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getKnowledgeMap(threshold)
      .then((res) => {
        if (!cancelled) {
          setGraph(res);
          if (res.nodes.length > 0 && !res.nodes.some((n) => n.id === selectedNodeId)) {
            setSelectedNodeId(res.nodes[0].id);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) notify('error', 'Failed to build knowledge map', err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threshold, vaultRefreshKey]);

  const positions = useMemo(
    () => computeLayout(graph.nodes, graph.edges, 760, 480),
    [graph.nodes, graph.edges]
  );

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) || null;
  const connectedEdges = graph.edges
    .filter((e) => e.source === selectedNodeId || e.target === selectedNodeId)
    .map((e) => {
      const otherId = e.source === selectedNodeId ? e.target : e.source;
      const otherNode = graph.nodes.find((n) => n.id === otherId);
      return { otherNode, similarity: e.similarity };
    })
    .filter((item) => item.otherNode);

  return (
    <div className="space-y-4">
      <div className="vault-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="text-sm font-semibold">Embedding-Based Knowledge Map</h2>
          <p className="text-xs text-zinc-500">
            Visualizes real document relationships derived from pairwise cosine similarity of Sentence Transformer embeddings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              placeholder="Highlight node..."
              className="vault-input w-48 py-1.5 pl-9 text-xs"
              value={nodeFilter}
              onChange={(e) => setNodeFilter(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-3 text-xs text-zinc-400">
            <span>Edge Threshold: {Math.round(threshold * 100)}%</span>
            <input
              type="range"
              min="0.15"
              max="0.80"
              step="0.05"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="accent-indigo-500"
            />
          </label>
        </div>
      </div>

      {loading && graph.nodes.length === 0 ? (
        <div className="flex h-72 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
        </div>
      ) : graph.nodes.length === 0 ? (
        <div className="vault-card flex flex-col items-center justify-center px-6 py-16 text-center">
          <Network className="h-8 w-8 text-indigo-400" />
          <h3 className="mt-3 text-sm font-semibold">No Indexed Documents to Graph</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Upload documents or load sample data to inspect semantic connections between notes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="vault-card overflow-hidden p-2 lg:col-span-8">
            <svg viewBox="0 0 760 480" className="h-[480px] w-full rounded-lg bg-[#090a0f]">
              {graph.edges.map((edge, idx) => {
                const a = positions[edge.source];
                const b = positions[edge.target];
                if (!a || !b) return null;
                const focusId = hoveredNodeId || selectedNodeId;
                const isHighlighted = edge.source === focusId || edge.target === focusId;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                  <g key={idx}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isHighlighted ? '#818cf8' : '#3f3f46'}
                      strokeOpacity={isHighlighted ? 0.9 : 0.45}
                      strokeWidth={isHighlighted ? 2.5 : 1.2 + edge.similarity * 2}
                    />
                    {isHighlighted && (
                      <text
                        x={mx}
                        y={my - 4}
                        textAnchor="middle"
                        fill="#a5b4fc"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        {Math.round(edge.similarity * 100)}%
                      </text>
                    )}
                  </g>
                );
              })}

              {graph.nodes.map((node) => {
                const p = positions[node.id];
                if (!p) return null;
                const isSelected = node.id === selectedNodeId;
                const isHovered = node.id === hoveredNodeId;
                const matchesSearch =
                  nodeFilter.trim() &&
                  node.label.toLowerCase().includes(nodeFilter.trim().toLowerCase());
                const dimmed = nodeFilter.trim() && !matchesSearch;
                const color = CATEGORY_COLORS[node.category] || '#6366f1';
                const baseR = Math.min(16, Math.max(9, 8 + node.chunk_count));
                const shortLabel =
                  node.label.length > 22 ? `${node.label.slice(0, 20)}…` : node.label;
                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedNodeId(node.id)}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                    opacity={dimmed ? 0.28 : 1}
                    className="cursor-pointer"
                  >
                    {(isSelected || isHovered || matchesSearch) && (
                      <circle cx={p.x} cy={p.y} r={baseR + 9} fill={color} fillOpacity={0.22} />
                    )}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSelected ? baseR + 2 : baseR}
                      fill={color}
                      stroke={isSelected ? '#ffffff' : '#090a0f'}
                      strokeWidth={2}
                    />
                    <text
                      x={p.x}
                      y={p.y + baseR + 14}
                      textAnchor="middle"
                      fill={isSelected || isHovered ? '#e4e4e7' : '#a1a1aa'}
                      fontSize="11"
                      fontWeight={isSelected ? '600' : '400'}
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-[11px] text-zinc-400">
              {Object.entries(CATEGORY_COLORS).map(([cat, col]) => (
                <span key={cat} className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: col }} />
                  {cat}
                </span>
              ))}
            </div>
          </div>

          <div className="vault-card p-5 lg:col-span-4">
            {selectedNode ? (
              <div className="space-y-4">
                <div>
                  <CategoryBadge category={selectedNode.category} />
                  <h3 className="mt-2 text-base font-semibold">{selectedNode.label}</h3>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {selectedNode.chunk_count} indexed chunks · {connectedEdges.length} connections ≥{' '}
                    {Math.round(threshold * 100)}%
                  </p>
                </div>

                <button
                  onClick={() => openDocument(selectedNode.id)}
                  className="vault-btn-primary w-full py-2 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Full Document
                </button>

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Connected Nodes
                  </h4>
                  {connectedEdges.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No links above {Math.round(threshold * 100)}% similarity. Lower the threshold slider to reveal weaker semantic bridges.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {connectedEdges.map(({ otherNode, similarity }) => (
                        <button
                          key={otherNode.id}
                          onClick={() => setSelectedNodeId(otherNode.id)}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-[#0c0e14] px-3 py-2 text-left text-xs hover:border-indigo-500/50"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="truncate font-medium">{otherNode.label}</p>
                            <p className="text-[11px] text-zinc-500">{otherNode.category}</p>
                          </div>
                          <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">
                            {Math.round(similarity * 100)}%
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Click any node in the graph to inspect connections.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
