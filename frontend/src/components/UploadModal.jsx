import { useEffect, useRef, useState } from 'react';
import { FileUp, Globe, Loader2, StickyNote, Upload, X } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../context/AppContext';

export function UploadModal({ isOpen, onClose, defaultTab = 'files' }) {
  const { notify, bumpRefresh, refreshSystemStatus, systemStatus } = useApp();
  const [tab, setTab] = useState(defaultTab);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(defaultTab);
      setUploadResults([]);
    }
  }, [isOpen, defaultTab]);
  const [busy, setBusy] = useState(false);
  const [uploadResults, setUploadResults] = useState([]);

  // URL state
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');

  // Note state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteCategory, setNoteCategory] = useState('');
  const [noteTags, setNoteTags] = useState('');

  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setBusy(true);
    const results = [];
    for (const file of files) {
      try {
        const res = await api.uploadDocument(file);
        results.push({ ok: true, filename: file.name, res });
        if (res.duplicate_detected) {
          notify(
            'info',
            `Duplicate detected: ${file.name}`,
            res.duplicate_type === 'exact'
              ? `Exact match with '${res.duplicate_of_filename}' (skipped re-indexing).`
              : `Near-duplicate of '${res.duplicate_of_filename}' (${Math.round((res.document.similarity_score || 0) * 100)}% similar).`
          );
        } else {
          notify('success', `Indexed ${file.name}`, `Category: ${res.document.category} · ${res.document.chunk_count} chunks`);
        }
      } catch (err) {
        results.push({ ok: false, filename: file.name, error: err.message });
        notify('error', `Failed to process ${file.name}`, err.message);
      }
    }
    setUploadResults(results);
    setBusy(false);
    bumpRefresh();
    refreshSystemStatus();
  };

  const handleUrlSubmit = async (e) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setBusy(true);
    try {
      const res = await api.ingestUrl(urlInput.trim(), urlTitle.trim());
      notify('success', 'Web article indexed', res.document.filename);
      setUrlInput('');
      setUrlTitle('');
      bumpRefresh();
      refreshSystemStatus();
      onClose();
    } catch (err) {
      notify('error', 'URL ingestion failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleNoteSubmit = async (e) => {
    e.preventDefault();
    if (!noteTitle.trim() || noteContent.trim().length < 10) {
      notify('error', 'Note incomplete', 'Please enter a title and at least 10 characters of content.');
      return;
    }
    setBusy(true);
    try {
      const tags = noteTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const doc = await api.createNote({
        title: noteTitle.trim(),
        content: noteContent.trim(),
        category: noteCategory || null,
        tags,
      });
      notify('success', 'Quick note saved & indexed', `${doc.filename} (${doc.chunk_count} chunks)`);
      setNoteTitle('');
      setNoteContent('');
      setNoteCategory('');
      setNoteTags('');
      bumpRefresh();
      refreshSystemStatus();
      onClose();
    } catch (err) {
      notify('error', 'Could not create note', err.message);
    } finally {
      setBusy(false);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#10121a]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <h2 className="text-base font-semibold">Add Knowledge to LifeVault</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-zinc-200 px-5 pt-3 dark:border-zinc-800">
          {[
            { id: 'files', label: 'Upload Files', icon: FileUp },
            { id: 'url', label: 'Save Website URL', icon: Globe },
            { id: 'note', label: 'Quick Note', icon: StickyNote },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'border-indigo-500 text-indigo-500 dark:text-indigo-400'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-5">
          {tab === 'files' && (
            <div>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => !busy && fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                  dragging
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-zinc-300 hover:border-indigo-400/60 dark:border-zinc-700 dark:hover:bg-zinc-900/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
                {busy ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
                    <p className="mt-3 text-sm font-medium">Extracting text, generating embeddings & indexing...</p>
                  </>
                ) : (
                  <>
                    <div className="rounded-xl bg-indigo-500/10 p-3 text-indigo-400">
                      <Upload className="h-6 w-6" />
                    </div>
                    <p className="mt-3 text-sm font-medium">
                      Drop files here or <span className="text-indigo-400">browse</span>
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Supports PDF, DOCX, TXT, MD, CSV, JSON, and PNG/JPG screenshots (Tesseract OCR)
                    </p>
                  </>
                )}
              </div>

              {uploadResults.length > 0 && (
                <div className="mt-4 max-h-40 space-y-2 overflow-y-auto">
                  {uploadResults.map((item, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                        item.ok
                          ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300'
                          : 'border-rose-500/30 bg-rose-500/5 text-rose-300'
                      }`}
                    >
                      <span className="truncate font-medium">{item.filename}</span>
                      <span>
                        {item.ok
                          ? item.res.duplicate_detected
                            ? `Duplicate (${item.res.duplicate_type})`
                            : `${item.res.document.chunk_count} chunks · ${item.res.document.category}`
                          : item.error}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'url' && (
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Website Article URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://example.com/article"
                  className="vault-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">Custom Title (optional)</label>
                <input
                  type="text"
                  placeholder="e.g., Transformer Attention Notes"
                  className="vault-input"
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="vault-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="vault-btn-primary">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Fetch & Index URL
                </button>
              </div>
            </form>
          )}

          {tab === 'note' && (
            <form onSubmit={handleNoteSubmit} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Note Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Operating Systems Deadlock Summary"
                  className="vault-input"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">Category (auto if blank)</label>
                  <select
                    className="vault-input"
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value)}
                  >
                    <option value="">Auto-classify with ML</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-400">Tags (comma-separated)</label>
                  <input
                    type="text"
                    placeholder="os, concurrency, exam"
                    className="vault-input"
                    value={noteTags}
                    onChange={(e) => setNoteTags(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Note Content (Markdown supported)</label>
                <textarea
                  rows={6}
                  required
                  placeholder="Write your personal notes, commands, research thoughts, or references..."
                  className="vault-input resize-y font-mono text-xs"
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={onClose} className="vault-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="vault-btn-primary">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save & Index Note
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
