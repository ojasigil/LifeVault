import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatBytes, formatRelativeTime } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge, FileTypeBadge, StatusBadge } from './Badge';

export function DocumentDrawer() {
  const {
    selectedDocumentId,
    closeDocument,
    openDocument,
    notify,
    bumpRefresh,
    refreshSystemStatus,
    systemStatus,
  } = useApp();

  const [doc, setDoc] = useState(null);
  const [similarDocs, setSimilarDocs] = useState([]);
  const [collections, setCollections] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [newTag, setNewTag] = useState('');
  const [refreshingSummary, setRefreshingSummary] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!selectedDocumentId) {
      setDoc(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setConfirmDelete(false);
    setActiveTab('overview');

    Promise.all([
      api.getDocument(selectedDocumentId, true),
      api.getSimilarDocuments(selectedDocumentId, 5).catch(() => []),
      api.listCollections().catch(() => []),
    ])
      .then(([docData, simData, colsData]) => {
        if (cancelled) return;
        setDoc(docData);
        setSimilarDocs(simData);
        setCollections(colsData);
      })
      .catch((err) => {
        if (!cancelled) notify('error', 'Failed to load document', err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDocumentId, notify]);

  if (!selectedDocumentId) return null;

  const handleCategoryChange = async (nextCategory) => {
    try {
      const updated = await api.updateDocumentCategory(doc.id, nextCategory);
      setDoc((prev) => ({ ...prev, ...updated }));
      notify('success', 'Category updated', nextCategory);
      bumpRefresh();
    } catch (err) {
      notify('error', 'Update failed', err.message);
    }
  };

  const handleAddTag = async (e) => {
    e.preventDefault();
    const cleaned = newTag.trim().toLowerCase();
    if (!cleaned) return;
    const existing = (doc.tags || []).map((t) => t.name);
    if (existing.includes(cleaned)) {
      setNewTag('');
      return;
    }
    try {
      const updated = await api.updateDocumentTags(doc.id, [...existing, cleaned]);
      setDoc((prev) => ({ ...prev, ...updated }));
      setNewTag('');
      bumpRefresh();
    } catch (err) {
      notify('error', 'Tag update failed', err.message);
    }
  };

  const handleRemoveTag = async (tagName) => {
    const next = (doc.tags || []).map((t) => t.name).filter((n) => n !== tagName);
    try {
      const updated = await api.updateDocumentTags(doc.id, next);
      setDoc((prev) => ({ ...prev, ...updated }));
      bumpRefresh();
    } catch (err) {
      notify('error', 'Tag update failed', err.message);
    }
  };

  const handleToggleCollection = async (colId, isMember) => {
    try {
      if (isMember) {
        await api.removeDocFromCollection(colId, doc.id);
      } else {
        await api.addDocToCollection(colId, doc.id);
      }
      const reloaded = await api.getDocument(doc.id, false);
      setDoc(reloaded);
      bumpRefresh();
    } catch (err) {
      notify('error', 'Collection update failed', err.message);
    }
  };

  const handleRefreshSummary = async () => {
    setRefreshingSummary(true);
    try {
      const res = await api.refreshSummary(doc.id);
      setDoc((prev) => ({
        ...prev,
        summary: res.summary,
        summary_source: res.summary_source,
      }));
      notify('success', 'Summary refreshed', `Source: ${res.summary_source}`);
      bumpRefresh();
    } catch (err) {
      notify('error', 'Could not refresh summary', err.message);
    } finally {
      setRefreshingSummary(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.deleteDocument(doc.id);
      notify('success', 'Document deleted', `${doc.filename} and its vectors were removed.`);
      closeDocument();
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Delete failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const categories = systemStatus?.supported_categories || [
    'Academic',
    'Technology',
    'Finance',
    'Personal',
    'Research',
    'Productivity',
    'General',
  ];

  const memberColIds = new Set((doc?.collections || []).map((c) => c.id));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#0c0e14]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="min-w-0 flex-1 pr-4">
            <div className="flex items-center gap-2">
              {doc && <FileTypeBadge fileType={doc.file_type} />}
              {doc && <StatusBadge status={doc.processing_status} />}
              {doc?.is_sample && (
                <span className="rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-medium text-violet-400">
                  Sample Data
                </span>
              )}
            </div>
            <h2 className="mt-1.5 truncate text-lg font-semibold">
              {loading ? 'Loading document...' : doc?.filename}
            </h2>
          </div>
          <button
            onClick={closeDocument}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading || !doc ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-zinc-200 px-6 dark:border-zinc-800">
              {[
                { id: 'overview', label: 'Overview & Related' },
                { id: 'text', label: 'Extracted Content' },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                    activeTab === t.id
                      ? 'border-indigo-500 text-indigo-500 dark:text-indigo-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {doc.duplicate_of_id && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">Near-Duplicate Content Detected</p>
                    <p className="mt-0.5 opacity-90">
                      Semantic similarity of {Math.round((doc.similarity_score || 0) * 100)}% with document ID #{doc.duplicate_of_id}.
                    </p>
                  </div>
                </div>
              )}

              {doc.error_message && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-300">
                  <p className="font-semibold">Processing Error</p>
                  <p className="mt-1">{doc.error_message}</p>
                </div>
              )}

              {activeTab === 'overview' ? (
                <>
                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="vault-card p-3">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">Size</p>
                      <p className="mt-1 text-sm font-semibold">{formatBytes(doc.file_size)}</p>
                    </div>
                    <div className="vault-card p-3">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">Pages / Chunks</p>
                      <p className="mt-1 text-sm font-semibold">
                        {doc.page_count}p · {doc.chunk_count}c
                      </p>
                    </div>
                    <div className="vault-card p-3">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">Uploaded</p>
                      <p className="mt-1 text-sm font-semibold">{formatRelativeTime(doc.upload_date)}</p>
                    </div>
                    <div className="vault-card p-3">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-500">Opens</p>
                      <p className="mt-1 text-sm font-semibold">{doc.access_count}</p>
                    </div>
                  </div>

                  {doc.source_url && (
                    <a
                      href={doc.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-2.5 text-xs text-indigo-400 hover:border-indigo-500/40"
                    >
                      <span className="truncate">{doc.source_url}</span>
                      <ExternalLink className="ml-2 h-3.5 w-3.5 shrink-0" />
                    </a>
                  )}

                  {/* Summary */}
                  <div className="vault-card p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-indigo-400" />
                        <h3 className="text-sm font-semibold">Summary</h3>
                        {doc.summary_source && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                            {doc.summary_source === 'llm' ? 'LLM Generated' : 'Extractive Preview'}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={handleRefreshSummary}
                        disabled={refreshingSummary}
                        className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
                      >
                        <RefreshCw className={`h-3 w-3 ${refreshingSummary ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>
                    <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
                      {doc.summary || 'No summary generated yet.'}
                    </p>
                  </div>

                  {/* Category & Tags */}
                  <div className="vault-card space-y-4 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-zinc-400">
                          Category (confidence: {Math.round((doc.category_confidence || 0) * 100)}%)
                        </p>
                        <div className="mt-1.5">
                          <CategoryBadge category={doc.category} />
                        </div>
                      </div>
                      <select
                        value={doc.category}
                        onChange={(e) => handleCategoryChange(e.target.value)}
                        className="vault-input w-44 py-1.5 text-xs"
                      >
                        {categories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                        <Tag className="h-3.5 w-3.5" />
                        Tags & Extracted Keywords
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(doc.tags || []).map((t) => (
                          <span
                            key={t.id}
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-300 bg-zinc-100 px-2.5 py-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-800/80"
                          >
                            <span>#{t.name}</span>
                            <button
                              onClick={() => handleRemoveTag(t.name)}
                              className="text-zinc-400 hover:text-rose-400"
                              title="Remove tag"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <form onSubmit={handleAddTag} className="mt-2.5 flex gap-2">
                        <input
                          type="text"
                          placeholder="Add custom tag..."
                          className="vault-input py-1.5 text-xs"
                          value={newTag}
                          onChange={(e) => setNewTag(e.target.value)}
                        />
                        <button type="submit" className="vault-btn-secondary py-1.5 text-xs">
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Collections */}
                  <div className="vault-card p-4">
                    <p className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                      <FolderPlus className="h-3.5 w-3.5" />
                      Collections
                    </p>
                    {collections.length === 0 ? (
                      <p className="text-xs text-zinc-500">
                        No collections created yet. Create collections in the Collections view.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {collections.map((col) => {
                          const active = memberColIds.has(col.id);
                          return (
                            <button
                              key={col.id}
                              onClick={() => handleToggleCollection(col.id, active)}
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                                active
                                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                                  : 'border-zinc-700/80 text-zinc-400 hover:border-zinc-600'
                              }`}
                            >
                              {active ? '✓ ' : '+ '}
                              {col.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Similar Documents */}
                  <div className="vault-card p-4">
                    <h3 className="mb-3 text-sm font-semibold">Semantically Similar Documents</h3>
                    {similarDocs.length === 0 ? (
                      <p className="text-xs text-zinc-500">
                        No similar documents found above threshold yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {similarDocs.map(({ document: simDoc, similarity }) => (
                          <button
                            key={simDoc.id}
                            onClick={() => openDocument(simDoc.id)}
                            className="flex w-full items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2 text-left hover:border-indigo-500/50 dark:border-zinc-800 dark:bg-zinc-900/40"
                          >
                            <div className="min-w-0 pr-3">
                              <p className="truncate text-sm font-medium">{simDoc.filename}</p>
                              <p className="text-xs text-zinc-500">{simDoc.category}</p>
                            </div>
                            <span className="shrink-0 rounded-md bg-indigo-500/10 px-2 py-0.5 font-mono text-xs text-indigo-400">
                              {Math.round(similarity * 100)}% match
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="vault-card p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-xs text-zinc-400">
                      Extracted & normalized text ({doc.extracted_text?.length || 0} characters)
                    </p>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(doc.extracted_text || '');
                        notify('success', 'Copied extracted text');
                      }}
                      className="vault-btn-secondary py-1 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </button>
                  </div>
                  <pre className="max-h-[65vh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-zinc-100 p-4 font-mono text-xs leading-relaxed text-zinc-800 dark:bg-[#08090d] dark:text-zinc-300">
                    {doc.extracted_text || 'No extracted text.'}
                  </pre>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-3.5 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <a
                  href={`/api/documents/${doc.id}/download`}
                  download={doc.filename}
                  className="vault-btn-secondary py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
                  SHA256: {doc.file_hash?.slice(0, 12)}...
                </span>
              </div>
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-rose-400">Delete file & vectors?</span>
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="vault-btn-secondary py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDelete}
                    disabled={deleting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
                  >
                    {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Confirm Delete
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Document
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
