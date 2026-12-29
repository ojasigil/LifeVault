import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Database,
  Loader2,
  Moon,
  Save,
  Sparkles,
  Sun,
  Trash2,
  Webhook,
  XCircle,
} from 'lucide-react';
import { api, formatBytes } from '../services/api';
import { useApp } from '../context/AppContext';

export function SettingsPage() {
  const { systemStatus, refreshSystemStatus, bumpRefresh, notify, theme, applyTheme } = useApp();

  const [provider, setProvider] = useState('gemini');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [groqModel, setGroqModel] = useState('llama-3.3-70b-versatile');
  const [geminiKey, setGeminiKey] = useState('');
  const [groqKey, setGroqKey] = useState('');
  const [topK, setTopK] = useState(5);
  const [nearDupThreshold, setNearDupThreshold] = useState(0.82);
  const [n8nUrl, setN8nUrl] = useState('');
  const [scheduledDigest, setScheduledDigest] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!systemStatus) return;
    setProvider(systemStatus.llm_provider);
    setGeminiModel(systemStatus.gemini_model);
    setGroqModel(systemStatus.groq_model);
    setTopK(systemStatus.default_top_k);
    setNearDupThreshold(systemStatus.near_duplicate_threshold);
    setScheduledDigest(systemStatus.enable_scheduled_digest);
  }, [systemStatus]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        llm_provider: provider,
        gemini_model: geminiModel,
        groq_model: groqModel,
        default_top_k: Number(topK),
        near_duplicate_threshold: Number(nearDupThreshold),
        enable_scheduled_digest: scheduledDigest,
      };
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (groqKey.trim()) payload.groq_api_key = groqKey.trim();
      if (n8nUrl.trim()) payload.n8n_webhook_url = n8nUrl.trim();

      await api.updateSettings(payload);
      setGeminiKey('');
      setGroqKey('');
      await refreshSystemStatus();
      notify('success', 'Settings saved', 'Configuration persisted safely in backend/.env');
    } catch (err) {
      notify('error', 'Failed to save settings', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testLlm();
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: err.message });
    } finally {
      setTesting(false);
    }
  };

  const handleLoadSamples = async () => {
    setSampleBusy(true);
    try {
      const res = await api.loadSamples();
      notify(
        'success',
        'Sample dataset ready',
        `Loaded ${res.loaded} new sample documents (${res.skipped} already present).`
      );
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Failed to load samples', err.message);
    } finally {
      setSampleBusy(false);
    }
  };

  const handleClearSamples = async () => {
    setSampleBusy(true);
    try {
      const res = await api.clearSamples();
      notify('info', 'Sample documents removed', `Removed ${res.removed} sample documents.`);
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Failed to remove samples', err.message);
    } finally {
      setSampleBusy(false);
    }
  };

  const handleClearVault = async () => {
    setSampleBusy(true);
    try {
      await api.clearVault();
      setConfirmClear(false);
      notify('info', 'Knowledge base cleared', 'All documents, vectors, collections, and chats were deleted.');
      bumpRefresh();
      refreshSystemStatus();
    } catch (err) {
      notify('error', 'Failed to clear vault', err.message);
    } finally {
      setSampleBusy(false);
    }
  };

  const handleThemeToggle = async (nextTheme) => {
    applyTheme(nextTheme);
    try {
      await api.updateSettings({ theme: nextTheme });
    } catch {
      // UI theme already applied
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* LLM Provider Configuration */}
      <form onSubmit={handleSave} className="vault-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4.5 w-4.5 text-indigo-400" />
            <div>
              <h2 className="text-base font-semibold">Generative AI / LLM Provider</h2>
              <p className="text-xs text-zinc-500">
                API keys are written directly to <code className="font-mono">backend/.env</code> and never returned in API responses.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="vault-btn-secondary text-xs"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Test Active Provider
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Active Provider</label>
            <select
              className="vault-input"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="gemini">Google Gemini API</option>
              <option value="groq">Groq API (Open-Source LLMs)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              {provider === 'gemini' ? 'Gemini Model' : 'Groq Model'}
            </label>
            {provider === 'gemini' ? (
              <select
                className="vault-input"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
              >
                {(systemStatus?.gemini_models || ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash']).map(
                  (m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  )
                )}
              </select>
            ) : (
              <select
                className="vault-input"
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
              >
                {(
                  systemStatus?.groq_models || [
                    'openai/gpt-oss-120b',
                    'openai/gpt-oss-20b',
                    'qwen/qwen3.8-27b',
                    'llama-3.3-70b-versatile',
                    'llama-3.1-8b-instant',
                  ]
                ).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-400">
              <span>Google Gemini API Key</span>
              <span className={systemStatus?.gemini_configured ? 'text-emerald-400' : 'text-zinc-500'}>
                {systemStatus?.gemini_configured
                  ? `Configured (${systemStatus.gemini_key_masked})`
                  : 'Not set'}
              </span>
            </label>
            <input
              type="password"
              placeholder={systemStatus?.gemini_configured ? 'Enter new key to replace...' : 'AIza...'}
              className="vault-input"
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-400">
              <span>Groq API Key</span>
              <span className={systemStatus?.groq_configured ? 'text-emerald-400' : 'text-zinc-500'}>
                {systemStatus?.groq_configured
                  ? `Configured (${systemStatus.groq_key_masked})`
                  : 'Not set'}
              </span>
            </label>
            <input
              type="password"
              placeholder={systemStatus?.groq_configured ? 'Enter new key to replace...' : 'gsk_...'}
              className="vault-input"
              value={groqKey}
              onChange={(e) => setGroqKey(e.target.value)}
            />
          </div>
        </div>

        {testResult && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
              testResult.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
            <span>{testResult.message}</span>
          </div>
        )}

        <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <h3 className="mb-3 text-sm font-semibold">RAG, Deduplication & Automation</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Default Top-K Chunks
              </label>
              <input
                type="number"
                min={1}
                max={15}
                className="vault-input"
                value={topK}
                onChange={(e) => setTopK(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Near-Duplicate Threshold
              </label>
              <input
                type="number"
                min={0.5}
                max={0.99}
                step={0.01}
                className="vault-input"
                value={nearDupThreshold}
                onChange={(e) => setNearDupThreshold(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Webhook className="h-3.5 w-3.5" />
                n8n Webhook URL (optional)
              </label>
              <input
                type="url"
                placeholder={
                  systemStatus?.n8n_webhook_configured
                    ? 'Webhook configured (enter to update)'
                    : 'http://localhost:5678/webhook/...'
                }
                className="vault-input"
                value={n8nUrl}
                onChange={(e) => setN8nUrl(e.target.value)}
              />
            </div>
          </div>

          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={scheduledDigest}
              onChange={(e) => setScheduledDigest(e.target.checked)}
              className="rounded accent-indigo-500"
            />
            Enable periodic Python background digest generation (weekly)
          </label>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="vault-btn-primary">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Save Configuration
          </button>
        </div>
      </form>

      {/* Model & Infrastructure Specs */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="vault-card space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold">ML & Embedding Engine</h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-zinc-500">Model</dt>
              <dd className="font-mono text-zinc-200">{systemStatus?.embedding_model || 'all-MiniLM-L6-v2'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Runtime Status</dt>
              <dd className={systemStatus?.embedding_loaded ? 'text-emerald-400' : 'text-zinc-400'}>
                {systemStatus?.embedding_loaded ? 'Loaded (In Memory)' : 'Standby (Lazy Load)'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Vector Dimension</dt>
              <dd className="font-mono">{systemStatus?.embedding_dimension || 384}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Compute Device</dt>
              <dd className="font-mono uppercase">{systemStatus?.embedding_device || 'cpu'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Tesseract OCR</dt>
              <dd>{systemStatus?.ocr_available ? 'Available' : 'Unavailable'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Chunking</dt>
              <dd className="font-mono">
                {systemStatus?.chunk_size || 800} chars / {systemStatus?.chunk_overlap || 150} overlap
              </dd>
            </div>
          </dl>
        </div>

        <div className="vault-card space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold">Storage & Databases</h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-zinc-500">Relational DB</dt>
              <dd className="font-mono uppercase">{systemStatus?.database_backend || 'sqlite'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Vector Store</dt>
              <dd>ChromaDB ({systemStatus?.vector_chunk_count || 0} chunks)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">Uploaded Files</dt>
              <dd className="font-mono">{formatBytes(systemStatus?.storage_bytes?.uploads || 0)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">ChromaDB Disk</dt>
              <dd className="font-mono">{formatBytes(systemStatus?.storage_bytes?.vector_store || 0)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-500">SQLite Disk</dt>
              <dd className="font-mono">{formatBytes(systemStatus?.storage_bytes?.database || 0)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Dataset, Theme, Danger Zone */}
      <div className="vault-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold">Interface Theme & Version</h3>
            <p className="text-xs text-zinc-500">
              LifeVault v{systemStatus?.app_version || '1.0.0'} · Dark-first UI with optional light mode
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-zinc-300 p-0.5 dark:border-zinc-800">
            <button
              onClick={() => handleThemeToggle('dark')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs ${
                theme === 'dark' ? 'bg-indigo-600 text-white' : 'text-zinc-400'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
            <button
              onClick={() => handleThemeToggle('light')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs ${
                theme === 'light' ? 'bg-indigo-600 text-white' : 'text-zinc-400'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold">Sample Demonstration Dataset</h3>
            <p className="text-xs text-zinc-500">
              Load curated study notes & technical guides marked clearly as Sample Data.
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={handleLoadSamples} disabled={sampleBusy} className="vault-btn-primary text-xs">
              {sampleBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Load Sample Docs
            </button>
            <button onClick={handleClearSamples} disabled={sampleBusy} className="vault-btn-secondary text-xs">
              Remove Samples Only
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-rose-400">Clear Entire Knowledge Base</h3>
            <p className="text-xs text-zinc-500">
              Permanently deletes all documents, embeddings, collections, tags, and chat history.
            </p>
          </div>
          {confirmClear ? (
            <div className="flex items-center gap-2">
              <button onClick={() => setConfirmClear(false)} className="vault-btn-secondary text-xs">
                Cancel
              </button>
              <button
                onClick={handleClearVault}
                disabled={sampleBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-500"
              >
                Confirm Clear All
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3.5 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Knowledge Base
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
