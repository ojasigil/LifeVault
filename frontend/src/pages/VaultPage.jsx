import { useEffect, useState } from 'react';
import {
  FileText,
  Grid,
  List,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { api, formatBytes, formatRelativeTime } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge, FileTypeBadge, StatusBadge } from '../components/Badge';

export function VaultPage({ openUploadModal }) {
  const { vaultRefreshKey, bumpRefresh, openDocument, notify, systemStatus, refreshSystemStatus } =
    useApp();

  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fileTypeFilter, setFileTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [datasetFilter, setDatasetFilter] = useState('all'); // all | user | sample
  const [sortBy, setSortBy] = useState('upload_date');
  const [sortOrder, setSortOrder] = useState('desc');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = {
      q: debouncedSearch.trim(),
      file_type: fileTypeFilter,
      category: categoryFilter,
      sort_by: sortBy,
      sort_order: sortOrder,
      include_sample: datasetFilter !== 'user',
      only_sample: datasetFilter === 'sample',
    };
    api
      .listDocuments(params)
      .then((res) => {
        if (!cancelled) setDocs(res);
      })
      .catch((err) => {
        if (!cancelled) notify('error', 'Failed to load vault', err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    vaultRefreshKey,
    debouncedSearch,
    fileTypeFilter,
    categoryFilter,
    datasetFilter,
    sortBy,
    sortOrder,
    notify,
  ]);

  const handleDelete = async (e, doc) => {
    e.stopPropagation();
    setBusyId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      notify('success', 'Document removed', doc.filename);
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Delete failed', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReprocess = async (e, doc) => {
    e.stopPropagation();
    setBusyId(doc.id);
    try {
      await api.reprocessDocument(doc.id);
      notify('success', 'Reprocessed document', doc.filename);
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Reprocess failed', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleLoadSamples = async () => {
    try {
      const res = await api.loadSamples();
      notify('success', 'Sample documents loaded', `Added ${res.loaded} demo documents.`);
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Failed to load samples', err.message);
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

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="vault-card flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              placeholder="Filter documents by name, summary, or text..."
              className="vault-input pl-10"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => openUploadModal('files')} className="vault-btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" />
              Upload / Add
            </button>
            <div className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-800">
              <button
                onClick={() => setViewMode('grid')}
                className={`rounded-md p-1.5 ${viewMode === 'grid' ? 'bg-indigo-600 text-white' : 'text-zinc-500'}`}
                title="Grid view"
              >
                <Grid className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`rounded-md p-1.5 ${viewMode === 'list' ? 'bg-indigo-600 text-white' : 'text-zinc-500'}`}
                title="List view"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className="vault-input w-auto py-1.5 text-xs"
            value={fileTypeFilter}
            onChange={(e) => setFileTypeFilter(e.target.value)}
          >
            <option value="">All Types</option>
            <option value="pdf">PDF</option>
            <option value="docx">DOCX</option>
            <option value="md">Markdown</option>
            <option value="txt">Text</option>
            <option value="url">Web URL</option>
            <option value="image">Image (OCR)</option>
          </select>

          <select
            className="vault-input w-auto py-1.5 text-xs"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            className="vault-input w-auto py-1.5 text-xs"
            value={datasetFilter}
            onChange={(e) => setDatasetFilter(e.target.value)}
          >
            <option value="all">Personal + Sample</option>
            <option value="user">Personal Only</option>
            <option value="sample">Sample Demo Only</option>
          </select>

          <select
            className="vault-input w-auto py-1.5 text-xs"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, ord] = e.target.value.split(':');
              setSortBy(field);
              setSortOrder(ord);
            }}
          >
            <option value="upload_date:desc">Newest First</option>
            <option value="upload_date:asc">Oldest First</option>
            <option value="filename:asc">Name (A–Z)</option>
            <option value="access_count:desc">Most Opened</option>
            <option value="file_size:desc">Largest Size</option>
          </select>

          <span className="ml-auto text-xs text-zinc-500">
            {docs.length} {docs.length === 1 ? 'document' : 'documents'}
          </span>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex h-52 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
        </div>
      ) : docs.length === 0 ? (
        <div className="vault-card flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="rounded-2xl bg-indigo-500/10 p-4 text-indigo-400">
            <FileText className="h-8 w-8" />
          </div>
          <h3 className="mt-4 text-base font-semibold">Your Vault is Empty</h3>
          <p className="mt-1 max-w-md text-xs text-zinc-500">
            Upload PDFs, DOCX files, Markdown notes, or web articles — or load the curated sample dataset to explore RAG and clustering immediately.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button onClick={() => openUploadModal('files')} className="vault-btn-primary text-xs">
              Upload Documents
            </button>
            <button onClick={handleLoadSamples} className="vault-btn-secondary text-xs">
              Load Sample Dataset
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {docs.map((doc) => (
            <div
              key={doc.id}
              onClick={() => openDocument(doc.id)}
              className="vault-card group flex cursor-pointer flex-col justify-between p-4 hover:border-indigo-500/50"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <FileTypeBadge fileType={doc.file_type} />
                    <StatusBadge status={doc.processing_status} />
                    {doc.is_sample && (
                      <span className="rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-400">
                        Sample
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                    {doc.processing_status === 'failed' && (
                      <button
                        onClick={(e) => handleReprocess(e, doc)}
                        disabled={busyId === doc.id}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-indigo-400"
                        title="Retry processing"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      onClick={(e) => handleDelete(e, doc)}
                      disabled={busyId === doc.id}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400"
                      title="Delete document"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <h3 className="mt-3 line-clamp-1 text-sm font-semibold group-hover:text-indigo-400">
                  {doc.filename}
                </h3>
                <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {doc.summary || doc.error_message || 'Pending summary...'}
                </p>
              </div>

              <div className="mt-4 space-y-2.5 border-t border-zinc-200/70 pt-3 dark:border-zinc-800/80">
                <div className="flex items-center justify-between">
                  <CategoryBadge category={doc.category} />
                  <span className="text-[11px] text-zinc-500">
                    {doc.chunk_count} chunks · {formatBytes(doc.file_size)}
                  </span>
                </div>
                {doc.tags?.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {doc.tags.slice(0, 4).map((t) => (
                      <span
                        key={t.id}
                        className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800/80 dark:text-zinc-400"
                      >
                        #{t.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="vault-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500 dark:border-zinc-800">
              <tr>
                <th className="px-4 py-3 font-medium">Document</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Chunks</th>
                <th className="px-4 py-3 font-medium">Size</th>
                <th className="px-4 py-3 font-medium">Uploaded</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {docs.map((doc) => (
                <tr
                  key={doc.id}
                  onClick={() => openDocument(doc.id)}
                  className="cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <FileTypeBadge fileType={doc.file_type} />
                      <span className="font-medium">{doc.filename}</span>
                      {doc.is_sample && (
                        <span className="rounded bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-400">
                          Sample
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <CategoryBadge category={doc.category} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={doc.processing_status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-400">{doc.chunk_count}</td>
                  <td className="px-4 py-3 text-xs text-zinc-400">{formatBytes(doc.file_size)}</td>
                  <td className="px-4 py-3 text-xs text-zinc-500">
                    {formatRelativeTime(doc.upload_date)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={(e) => handleDelete(e, doc)}
                      disabled={busyId === doc.id}
                      className="rounded p-1.5 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
