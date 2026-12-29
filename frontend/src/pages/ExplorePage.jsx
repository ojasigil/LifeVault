import { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  Layers,
  Loader2,
  Play,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge, FileTypeBadge } from '../components/Badge';

const CLUSTER_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#f43f5e'];

export function ExplorePage() {
  const {
    openDocument,
    pendingExploreQuery,
    setPendingExploreQuery,
    vaultRefreshKey,
    notify,
  } = useApp();

  const [activeTab, setActiveTab] = useState('search');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [fileType, setFileType] = useState('');
  const [minScore, setMinScore] = useState(0.2);
  const [facets, setFacets] = useState(null);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);

  // Clustering state
  const [clusterK, setClusterK] = useState('auto');
  const [clustering, setClustering] = useState(false);
  const [clusterData, setClusterData] = useState(null);

  const loadFacets = useCallback(() => {
    api
      .getSearchFilters()
      .then(setFacets)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadFacets();
  }, [loadFacets, vaultRefreshKey]);

  const runSearch = useCallback(
    async (overrideQuery) => {
      const q = (overrideQuery ?? query).trim();
      if (!q) return;
      setQuery(q);
      setSearching(true);
      try {
        const res = await api.semanticSearch({
          query: q,
          top_k: 10,
          category: category || null,
          file_type: fileType || null,
          min_score: Number(minScore),
        });
        setResults(res);
        loadFacets();
      } catch (err) {
        notify('error', 'Semantic search failed', err.message);
      } finally {
        setSearching(false);
      }
    },
    [query, category, fileType, minScore, loadFacets, notify]
  );

  useEffect(() => {
    if (pendingExploreQuery) {
      const q = pendingExploreQuery;
      setPendingExploreQuery('');
      setActiveTab('search');
      runSearch(q);
    }
  }, [pendingExploreQuery, setPendingExploreQuery, runSearch]);

  const runClustering = async () => {
    setClustering(true);
    try {
      const kParam = clusterK === 'auto' ? null : Number(clusterK);
      const res = await api.getClusters(kParam);
      setClusterData(res);
    } catch (err) {
      notify('error', 'Clustering failed', err.message);
    } finally {
      setClustering(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'clusters' && !clusterData) {
      runClustering();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  return (
    <div className="space-y-5">
      {/* Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[#10121a]">
          <button
            onClick={() => setActiveTab('search')}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'search'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            Semantic Search
          </button>
          <button
            onClick={() => setActiveTab('clusters')}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'clusters'
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            K-Means Topic Clusters
          </button>
        </div>
      </div>

      {activeTab === 'search' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Search & Results */}
          <div className="space-y-4 lg:col-span-8">
            <div className="vault-card p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-400" />
                  <input
                    type="text"
                    placeholder='Search by meaning... e.g., "computer security" matches cybersecurity & network hardening'
                    className="vault-input pl-10"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <button type="submit" disabled={searching || !query.trim()} className="vault-btn-primary">
                  {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
                </button>
              </form>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select
                  className="vault-input w-auto py-1 text-xs"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">All Categories</option>
                  {(facets?.supported_categories || []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  className="vault-input w-auto py-1 text-xs"
                  value={fileType}
                  onChange={(e) => setFileType(e.target.value)}
                >
                  <option value="">All File Types</option>
                  <option value="pdf">PDF</option>
                  <option value="docx">DOCX</option>
                  <option value="md">Markdown</option>
                  <option value="txt">Text</option>
                  <option value="url">Web URL</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-zinc-400">
                  <span>Min Similarity: {Math.round(minScore * 100)}%</span>
                  <input
                    type="range"
                    min="0.05"
                    max="0.7"
                    step="0.05"
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value))}
                    className="accent-indigo-500"
                  />
                </label>
              </div>
            </div>

            {results ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>
                    Found <strong className="text-zinc-200">{results.documents.length}</strong> matching documents across{' '}
                    {results.total_chunks_searched} indexed chunks
                  </span>
                  <span className="font-mono">{results.latency_ms} ms</span>
                </div>

                {results.documents.length === 0 ? (
                  <div className="vault-card p-8 text-center text-xs text-zinc-500">
                    No documents matched above {Math.round(minScore * 100)}% cosine similarity. Try lowering the similarity slider or broadening your query.
                  </div>
                ) : (
                  results.documents.map((hit) => (
                    <div
                      key={hit.document.id}
                      onClick={() => openDocument(hit.document.id)}
                      className="vault-card cursor-pointer p-4 hover:border-indigo-500/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileTypeBadge fileType={hit.document.file_type} />
                          <h3 className="text-sm font-semibold text-indigo-300">
                            {hit.document.filename}
                          </h3>
                          <CategoryBadge category={hit.document.category} />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800 sm:block">
                            <div
                              className="h-full rounded-full bg-indigo-500"
                              style={{ width: `${Math.round(hit.best_score * 100)}%` }}
                            />
                          </div>
                          <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-xs font-medium text-indigo-300">
                            {Math.round(hit.best_score * 100)}% cosine sim
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 space-y-2">
                        {hit.matching_chunks.map((chunk) => (
                          <div
                            key={`${chunk.document_id}-${chunk.chunk_index}`}
                            className="rounded-lg border border-zinc-200/70 bg-zinc-50 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800/80 dark:bg-[#0c0e14] dark:text-zinc-300"
                          >
                            <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                              <span>
                                Page {chunk.page_number} · Chunk #{chunk.chunk_index}
                              </span>
                              <span>{Math.round(chunk.similarity * 100)}%</span>
                            </div>
                            <p className="leading-relaxed">{chunk.snippet}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="vault-card flex flex-col items-center justify-center px-6 py-12 text-center">
                <Sparkles className="h-7 w-7 text-indigo-400" />
                <h3 className="mt-3 text-sm font-semibold">Conceptual & Semantic Retrieval</h3>
                <p className="mt-1 max-w-md text-xs text-zinc-500">
                  Unlike Ctrl+F keyword matching, semantic search converts your query into a 384-D Sentence Transformer vector and finds related concepts even when wording differs.
                </p>
              </div>
            )}
          </div>

          {/* Facets Sidebar */}
          <div className="space-y-4 lg:col-span-4">
            <div className="vault-card p-4">
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Tag className="h-3.5 w-3.5 text-indigo-400" />
                Auto-Extracted Topics
              </h3>
              {!facets?.tags?.length ? (
                <p className="text-xs text-zinc-500">No tags extracted yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {facets.tags.map((t) => (
                    <button
                      key={t.name}
                      onClick={() => runSearch(t.name)}
                      className="rounded-full border border-zinc-700/80 bg-zinc-900/50 px-2.5 py-1 text-xs text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-300"
                    >
                      #{t.name} <span className="text-zinc-500">({t.count})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="vault-card p-4">
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Explore by Category
              </h3>
              {!facets?.categories?.length ? (
                <p className="text-xs text-zinc-500">No indexed categories yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {facets.categories.map((c) => (
                    <button
                      key={c.name}
                      onClick={() => {
                        setCategory(c.name);
                        runSearch(c.name);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-zinc-800/60"
                    >
                      <span>{c.name}</span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
                        {c.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {facets?.recent_searches?.length > 0 && (
              <div className="vault-card p-4">
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Recent Searches
                </h3>
                <div className="space-y-1">
                  {facets.recent_searches.map((rs) => (
                    <button
                      key={rs.id}
                      onClick={() => runSearch(rs.query)}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-xs text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                    >
                      <span className="truncate pr-2">{rs.query}</span>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        {rs.result_count} hits
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Clustering Controls */}
          <div className="vault-card flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <h3 className="text-sm font-semibold">Unsupervised K-Means Document Clustering</h3>
              <p className="text-xs text-zinc-500">
                Groups document embeddings automatically using K-Means, evaluated via Cosine Silhouette Score and projected with 2D PCA.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                className="vault-input w-auto py-1.5 text-xs"
                value={clusterK}
                onChange={(e) => setClusterK(e.target.value)}
              >
                <option value="auto">Auto K (Max Silhouette)</option>
                <option value="2">k = 2</option>
                <option value="3">k = 3</option>
                <option value="4">k = 4</option>
                <option value="5">k = 5</option>
                <option value="6">k = 6</option>
              </select>
              <button onClick={runClustering} disabled={clustering} className="vault-btn-primary text-xs">
                {clustering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Clustering
              </button>
            </div>
          </div>

          {clusterData && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="vault-card p-4">
                  <p className="text-xs text-zinc-500">Clusters Discovered</p>
                  <p className="mt-1 text-2xl font-semibold">{clusterData.n_clusters}</p>
                </div>
                <div className="vault-card p-4">
                  <p className="text-xs text-zinc-500">Cosine Silhouette Score</p>
                  <p className="mt-1 text-2xl font-semibold">
                    {clusterData.silhouette_score !== null ? clusterData.silhouette_score : 'N/A'}
                  </p>
                </div>
                <div className="vault-card p-4">
                  <p className="text-xs text-zinc-500">Clustered Documents</p>
                  <p className="mt-1 text-2xl font-semibold">{clusterData.total_documents}</p>
                </div>
              </div>

              {clusterData.note && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                  {clusterData.note}
                </div>
              )}

              {clusterData.points?.length > 0 && (
                <div className="vault-card p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-semibold">2D PCA Projection of Document Embeddings</h4>
                    <div className="flex flex-wrap items-center gap-3">
                      {clusterData.clusters.map((cl) => (
                        <span key={cl.cluster_id} className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: CLUSTER_COLORS[cl.cluster_id % CLUSTER_COLORS.length] }}
                          />
                          {cl.label} ({cl.document_count})
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                        <XAxis type="number" dataKey="x" name="PCA-1" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                        <YAxis type="number" dataKey="y" name="PCA-2" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                        <ZAxis range={[90, 90]} />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3' }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0].payload;
                            return (
                              <div className="rounded-lg border border-zinc-700 bg-[#10121a] p-2.5 text-xs shadow-lg">
                                <p className="font-semibold text-zinc-100">{pt.filename}</p>
                                <p className="text-zinc-400">
                                  Cluster #{pt.cluster_id + 1} · {pt.category}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Scatter
                          data={clusterData.points}
                          onClick={(pt) => pt?.document_id && openDocument(pt.document_id)}
                          className="cursor-pointer"
                        >
                          {clusterData.points.map((pt, idx) => (
                            <Cell
                              key={idx}
                              fill={CLUSTER_COLORS[pt.cluster_id % CLUSTER_COLORS.length]}
                            />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {clusterData.clusters.map((cl) => (
                  <div key={cl.cluster_id} className="vault-card p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: CLUSTER_COLORS[cl.cluster_id % CLUSTER_COLORS.length] }}
                        />
                        <h4 className="text-sm font-semibold">{cl.label}</h4>
                      </div>
                      <span className="text-xs text-zinc-500">{cl.document_count} docs</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {cl.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {cl.documents.map((doc) => (
                        <button
                          key={doc.id}
                          onClick={() => openDocument(doc.id)}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-800/80 bg-[#0c0e14] px-3 py-2 text-left text-xs hover:border-indigo-500/50"
                        >
                          <span className="truncate font-medium">{doc.filename}</span>
                          <CategoryBadge category={doc.category} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
