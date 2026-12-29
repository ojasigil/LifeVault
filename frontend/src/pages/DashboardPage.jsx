import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  Database,
  FileText,
  HardDrive,
  Loader2,
  Search,
  Sparkles,
  StickyNote,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatBytes, formatRelativeTime } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge, FileTypeBadge } from '../components/Badge';
import { MarkdownView } from '../components/MarkdownView';

export function DashboardPage({ openUploadModal }) {
  const {
    vaultRefreshKey,
    openDocument,
    launchAssistantWithQuery,
    launchExploreWithQuery,
    setActivePage,
    notify,
  } = useApp();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [digest, setDigest] = useState(null);
  const [digestLoading, setDigestLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getDashboard()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultRefreshKey]);

  const handleQuickAsk = (e) => {
    e.preventDefault();
    if (!quickPrompt.trim()) return;
    launchAssistantWithQuery(quickPrompt.trim());
    setQuickPrompt('');
  };

  const handleGenerateDigest = async () => {
    setDigestLoading(true);
    try {
      const res = await api.generateDigest();
      setDigest(res);
      notify('success', 'Knowledge digest generated', `Synthesized ${res.document_count} recent documents.`);
    } catch (err) {
      notify('error', 'Digest failed', err.message);
    } finally {
      setDigestLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
      </div>
    );
  }

  const stats = data || {
    total_documents: 0,
    user_documents: 0,
    sample_documents: 0,
    indexed_documents: 0,
    notes_and_urls: 0,
    total_chunks: 0,
    storage_bytes: { total: 0 },
    categories: [],
    recent_documents: [],
    frequently_accessed: [],
    recent_searches: [],
    recent_activity: [],
  };

  return (
    <div className="space-y-6">
      {/* Quick AI Command & Actions */}
      <div className="vault-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold">Ask Your Second Brain</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Query your personal knowledge repository using semantic retrieval and source-cited RAG.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => openUploadModal('files')} className="vault-btn-primary text-xs">
              <Upload className="h-3.5 w-3.5" />
              Upload Document
            </button>
            <button onClick={() => openUploadModal('url')} className="vault-btn-secondary text-xs">
              Save Website
            </button>
            <button onClick={() => setActivePage('settings')} className="vault-btn-secondary text-xs">
              Sample Data & Settings
            </button>
          </div>
        </div>

        <form onSubmit={handleQuickAsk} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Bot className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-400" />
            <input
              type="text"
              placeholder='Ask anything... e.g., "Summarize what I saved about neural networks and RAG"'
              className="vault-input pl-10"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
            />
          </div>
          <button type="submit" className="vault-btn-primary">
            Ask AI
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="vault-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Total Documents</span>
            <FileText className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{stats.total_documents}</p>
          <p className="mt-1 text-xs text-zinc-500">
            {stats.user_documents} personal · {stats.sample_documents} sample
          </p>
        </div>

        <div className="vault-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Indexed Documents & Chunks</span>
            <Database className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{stats.indexed_documents}</p>
          <p className="mt-1 text-xs text-zinc-500">{stats.total_chunks} vector chunks in ChromaDB</p>
        </div>

        <div className="vault-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Notes & Web Articles</span>
            <StickyNote className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{stats.notes_and_urls}</p>
          <p className="mt-1 text-xs text-zinc-500">{stats.total_collections || 0} collections</p>
        </div>

        <div className="vault-card p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Vault Storage</span>
            <HardDrive className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{formatBytes(stats.storage_bytes?.total || 0)}</p>
          <p className="mt-1 text-xs text-zinc-500">
            Uploads {formatBytes(stats.storage_bytes?.uploads || 0)} · Vectors {formatBytes(stats.storage_bytes?.vector_store || 0)}
          </p>
        </div>
      </div>

      {/* Category Distribution + Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="vault-card p-5 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Documents by AI Category</h3>
              <p className="text-xs text-zinc-500">Live counts from SQLite metadata</p>
            </div>
            <button
              onClick={() => setActivePage('explore')}
              className="text-xs text-indigo-400 hover:underline"
            >
              Explore Clusters →
            </button>
          </div>
          {stats.categories.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-zinc-500">
              No documents indexed yet. Upload files or load sample data to see category analytics.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.categories} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis dataKey="category" tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#a1a1aa', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#10121a',
                      borderColor: '#27272a',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill="#6366f1" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="vault-card flex flex-col p-5 lg:col-span-2">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold">Recent AI & Vault Activity</h3>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto">
            {stats.recent_activity.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">No activity recorded yet.</p>
            ) : (
              stats.recent_activity.map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200/70 px-3 py-2 text-xs dark:border-zinc-800/80 dark:bg-[#0c0e14]"
                >
                  <p className="line-clamp-2 text-zinc-600 dark:text-zinc-300">{act.description}</p>
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    {formatRelativeTime(act.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Docs, Frequently Accessed, Recent Searches */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="vault-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recently Added</h3>
            <button onClick={() => setActivePage('vault')} className="text-xs text-indigo-400 hover:underline">
              View Vault
            </button>
          </div>
          {stats.recent_documents.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-2">
              {stats.recent_documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => openDocument(doc.id)}
                  className="flex w-full items-center justify-between rounded-lg border border-zinc-200/70 px-3 py-2.5 text-left hover:border-indigo-500/40 dark:border-zinc-800/80 dark:bg-[#0c0e14]"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-medium">{doc.filename}</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <FileTypeBadge fileType={doc.file_type} />
                      <CategoryBadge category={doc.category} />
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    {formatRelativeTime(doc.upload_date)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="vault-card p-5">
          <h3 className="mb-3 text-sm font-semibold">Frequently Accessed</h3>
          {stats.frequently_accessed.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              Open documents in your vault to track most referenced items.
            </p>
          ) : (
            <div className="space-y-2">
              {stats.frequently_accessed.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => openDocument(doc.id)}
                  className="flex w-full items-center justify-between rounded-lg border border-zinc-200/70 px-3 py-2.5 text-left hover:border-indigo-500/40 dark:border-zinc-800/80 dark:bg-[#0c0e14]"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-medium">{doc.filename}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">{doc.category}</p>
                  </div>
                  <span className="shrink-0 rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
                    {doc.access_count} opens
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="vault-card flex flex-col justify-between p-5">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <Search className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-semibold">Recent Semantic Searches</h3>
            </div>
            {stats.recent_searches.length === 0 ? (
              <p className="py-4 text-xs text-zinc-500">No semantic searches executed yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {stats.recent_searches.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => launchExploreWithQuery(s.query)}
                    className="rounded-full border border-zinc-700/80 bg-zinc-900/50 px-2.5 py-1 text-xs text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-300"
                  >
                    {s.query}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 border-t border-zinc-800 pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold">Knowledge Digest</p>
                <p className="text-[11px] text-zinc-500">Summarize recent vault additions</p>
              </div>
              <button
                onClick={handleGenerateDigest}
                disabled={digestLoading || stats.indexed_documents === 0}
                className="vault-btn-secondary py-1.5 text-xs"
              >
                {digestLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-indigo-400" />}
                Generate
              </button>
            </div>
          </div>
        </div>
      </div>

      {digest && (
        <div className="vault-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Generated Knowledge Digest ({digest.source})</h3>
            <span className="text-xs text-zinc-500">
              {digest.document_count} documents · {digest.webhook_dispatched ? 'n8n webhook sent' : 'Local digest'}
            </span>
          </div>
          <MarkdownView text={digest.summary} />
        </div>
      )}
    </div>
  );
}
