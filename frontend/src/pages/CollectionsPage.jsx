import { useCallback, useEffect, useState } from 'react';
import { Bot, Folder, FolderPlus, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';
import { CategoryBadge, FileTypeBadge } from '../components/Badge';

export function CollectionsPage() {
  const { vaultRefreshKey, bumpRefresh, openDocument, launchAssistantForCollection, notify } = useApp();

  const [collections, setCollections] = useState([]);
  const [allDocs, setAllDocs] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [docToAdd, setDocToAdd] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cols, docs] = await Promise.all([api.listCollections(), api.listDocuments()]);
      setCollections(cols);
      setAllDocs(docs);
      if (cols.length > 0 && !cols.some((c) => c.id === selectedId)) {
        setSelectedId(cols[0].id);
      }
    } catch (err) {
      notify('error', 'Failed to load collections', err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedId, notify]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultRefreshKey]);

  const activeCollection = collections.find((c) => c.id === selectedId) || null;

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const created = await api.createCollection({
        name: name.trim(),
        description: description.trim(),
        color: 'indigo',
      });
      setName('');
      setDescription('');
      setShowCreate(false);
      setSelectedId(created.id);
      notify('success', 'Collection created', created.name);
      bumpRefresh();
    } catch (err) {
      notify('error', 'Could not create collection', err.message);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!activeCollection || !editName.trim()) return;
    try {
      await api.updateCollection(activeCollection.id, {
        name: editName.trim(),
        description: editDesc.trim(),
      });
      setEditing(false);
      notify('success', 'Collection updated');
      bumpRefresh();
    } catch (err) {
      notify('error', 'Update failed', err.message);
    }
  };

  const handleDelete = async (col) => {
    try {
      await api.deleteCollection(col.id);
      if (selectedId === col.id) setSelectedId(null);
      notify('success', 'Collection deleted', col.name);
      bumpRefresh();
    } catch (err) {
      notify('error', 'Delete failed', err.message);
    }
  };

  const handleAddDocument = async () => {
    if (!activeCollection || !docToAdd) return;
    try {
      await api.addDocToCollection(activeCollection.id, Number(docToAdd));
      setDocToAdd('');
      notify('success', 'Added document to collection');
      bumpRefresh();
    } catch (err) {
      notify('error', 'Failed to add document', err.message);
    }
  };

  const handleRemoveDocument = async (docId) => {
    if (!activeCollection) return;
    try {
      await api.removeDocFromCollection(activeCollection.id, docId);
      notify('info', 'Removed from collection');
      bumpRefresh();
    } catch (err) {
      notify('error', 'Failed to remove document', err.message);
    }
  };

  const memberIds = new Set((activeCollection?.documents || []).map((d) => d.id));
  const availableDocs = allDocs.filter((d) => !memberIds.has(d.id));

  if (loading && collections.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Collections List */}
      <div className="vault-card p-4 lg:col-span-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Manual Collections</h2>
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="vault-btn-primary py-1.5 text-xs"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        {showCreate && (
          <form onSubmit={handleCreate} className="mb-4 space-y-2.5 rounded-xl border border-zinc-800 bg-[#0c0e14] p-3">
            <input
              type="text"
              required
              placeholder="Collection name (e.g., Semester 6 Exams)"
              className="vault-input text-xs"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              type="text"
              placeholder="Short description (optional)"
              className="vault-input text-xs"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="vault-btn-secondary py-1 text-xs">
                Cancel
              </button>
              <button type="submit" className="vault-btn-primary py-1 text-xs">
                Create
              </button>
            </div>
          </form>
        )}

        {collections.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">
            Create collections to group documents manually across categories.
          </p>
        ) : (
          <div className="space-y-1.5">
            {collections.map((col) => {
              const active = col.id === activeCollection?.id;
              return (
                <button
                  key={col.id}
                  onClick={() => {
                    setSelectedId(col.id);
                    setEditing(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-300'
                      : 'border-transparent hover:bg-zinc-800/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5 pr-2">
                    <Folder className="h-4 w-4 shrink-0 text-indigo-400" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{col.name}</p>
                      {col.description && (
                        <p className="truncate text-[11px] text-zinc-500">{col.description}</p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-400">
                    {col.document_count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Collection Detail */}
      <div className="vault-card p-5 lg:col-span-8">
        {!activeCollection ? (
          <div className="flex h-64 flex-col items-center justify-center text-center">
            <Folder className="h-8 w-8 text-zinc-600" />
            <p className="mt-3 text-sm font-medium text-zinc-400">Select or create a collection</p>
            <p className="mt-1 text-xs text-zinc-500">
              Collections stay independent of AI-assigned categories and tags.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
              {editing ? (
                <form onSubmit={handleSaveEdit} className="flex flex-1 flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    className="vault-input max-w-xs text-sm"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Description"
                    className="vault-input flex-1 text-sm"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                  <button type="submit" className="vault-btn-primary text-xs">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="vault-btn-secondary text-xs">
                    Cancel
                  </button>
                </form>
              ) : (
                <div>
                  <h3 className="text-lg font-semibold">{activeCollection.name}</h3>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {activeCollection.description || 'No description'} · {activeCollection.document_count} documents
                  </p>
                </div>
              )}

              {!editing && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => launchAssistantForCollection(activeCollection.id)}
                    disabled={activeCollection.document_count === 0}
                    className="vault-btn-primary py-1.5 text-xs"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    Ask AI
                  </button>
                  <button
                    onClick={() => {
                      setEditName(activeCollection.name);
                      setEditDesc(activeCollection.description || '');
                      setEditing(true);
                    }}
                    className="vault-btn-secondary py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Rename
                  </button>
                  <button
                    onClick={() => handleDelete(activeCollection)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              )}
            </div>

            {/* Add Document Bar */}
            <div className="flex flex-wrap gap-2">
              <select
                className="vault-input flex-1 text-xs"
                value={docToAdd}
                onChange={(e) => setDocToAdd(e.target.value)}
              >
                <option value="">Select a vault document to add...</option>
                {availableDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.filename} ({d.category})
                  </option>
                ))}
              </select>
              <button
                onClick={handleAddDocument}
                disabled={!docToAdd}
                className="vault-btn-primary text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to Collection
              </button>
            </div>

            {/* Member Documents */}
            {activeCollection.documents.length === 0 ? (
              <p className="py-10 text-center text-xs text-zinc-500">
                No documents added to this collection yet.
              </p>
            ) : (
              <div className="space-y-2">
                {activeCollection.documents.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => openDocument(doc.id)}
                    className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200/80 px-4 py-3 hover:border-indigo-500/50 dark:border-zinc-800 dark:bg-[#0c0e14]"
                  >
                    <div className="flex min-w-0 items-center gap-3 pr-3">
                      <FileTypeBadge fileType={doc.file_type} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{doc.filename}</p>
                        <p className="truncate text-xs text-zinc-500">{doc.summary}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <CategoryBadge category={doc.category} />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveDocument(doc.id);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400"
                        title="Remove from collection"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
