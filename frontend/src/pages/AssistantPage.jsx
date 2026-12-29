import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Loader2,
  MessageSquarePlus,
  Send,
  Settings as SettingsIcon,
  Trash2,
  User,
} from 'lucide-react';
import { api, formatRelativeTime } from '../services/api';
import { useApp } from '../context/AppContext';
import { MarkdownView } from '../components/MarkdownView';

const STARTER_PROMPTS = [
  'Summarize everything I have saved about machine learning.',
  'Compare neural networks and classical machine learning from my notes.',
  'What did I save regarding Linux troubleshooting and security?',
  'Find my notes related to database management and ACID transactions.',
];

export function AssistantPage() {
  const {
    systemStatus,
    openDocument,
    setActivePage,
    pendingAssistantQuery,
    setPendingAssistantQuery,
    pendingCollectionId,
    setPendingCollectionId,
    notify,
  } = useApp();

  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [collections, setCollections] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);

  // RAG knobs
  const [topK, setTopK] = useState(5);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [expandedMetaId, setExpandedMetaId] = useState(null);

  const bottomRef = useRef(null);

  const loadSessions = useCallback(async () => {
    try {
      const [sessList, cols] = await Promise.all([api.listSessions(), api.listCollections()]);
      setSessions(sessList);
      setCollections(cols);
    } catch {
      // handled silently
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const selectSession = useCallback(
    async (sessionId) => {
      setActiveSessionId(sessionId);
      setLoadingSession(true);
      try {
        const detail = await api.getSession(sessionId);
        setMessages(detail.messages || []);
      } catch (err) {
        notify('error', 'Failed to load conversation', err.message);
      } finally {
        setLoadingSession(false);
      }
    },
    [notify]
  );

  const sendMessage = useCallback(
    async (textToSend) => {
      const q = (textToSend ?? input).trim();
      if (!q || sending) return;
      setInput('');
      setSending(true);

      const optimisticUser = {
        id: `tmp-${Date.now()}`,
        role: 'user',
        message: q,
        timestamp: new Date().toISOString(),
        sources: [],
      };
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const res = await api.chat({
          message: q,
          session_id: activeSessionId,
          top_k: Number(topK),
          category: categoryFilter || null,
          collection_id: collectionFilter ? Number(collectionFilter) : null,
        });
        setActiveSessionId(res.session_id);
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimisticUser.id),
          res.user_message,
          res.assistant_message,
        ]);
        loadSessions();
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
        notify('error', 'Assistant request failed', err.message);
      } finally {
        setSending(false);
      }
    },
    [input, sending, activeSessionId, topK, categoryFilter, collectionFilter, loadSessions, notify]
  );

  // Handle prompt or collection scope routed from Dashboard / Collections
  useEffect(() => {
    if (pendingCollectionId) {
      setCollectionFilter(pendingCollectionId);
      setPendingCollectionId('');
      setActiveSessionId(null);
      setMessages([]);
    }
  }, [pendingCollectionId, setPendingCollectionId]);

  useEffect(() => {
    if (pendingAssistantQuery) {
      const q = pendingAssistantQuery;
      setPendingAssistantQuery('');
      setActiveSessionId(null);
      setMessages([]);
      sendMessage(q);
    }
  }, [pendingAssistantQuery, setPendingAssistantQuery, sendMessage]);

  const handleExportMarkdown = () => {
    if (!messages.length) return;
    const lines = ['# LifeVault RAG Conversation\n'];
    messages.forEach((m) => {
      lines.push(`## ${m.role === 'user' ? 'User' : 'LifeVault Assistant'}\n`);
      lines.push(`${m.message}\n`);
      if (m.sources?.length) {
        lines.push('**Sources:**');
        m.sources.forEach((s) => {
          lines.push(`- ${s.filename} (Page ${s.page_number}, ${Math.round(s.similarity * 100)}% similarity)`);
        });
        lines.push('');
      }
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifevault-chat-${activeSessionId || 'export'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleDeleteSession = async (e, id) => {
    e.stopPropagation();
    try {
      await api.deleteSession(id);
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setMessages([]);
      }
      loadSessions();
    } catch (err) {
      notify('error', 'Could not delete session', err.message);
    }
  };

  const categories = systemStatus?.supported_categories || [];

  return (
    <div className="grid h-[calc(100vh-7.5rem)] grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Sessions Sidebar */}
      <div className="vault-card flex flex-col overflow-hidden lg:col-span-3">
        <div className="border-b border-zinc-200 p-3 dark:border-zinc-800">
          <button
            onClick={() => {
              setActiveSessionId(null);
              setMessages([]);
            }}
            className="vault-btn-primary w-full py-2 text-xs"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Conversation
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {sessions.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-zinc-500">
              No saved chat sessions yet.
            </p>
          ) : (
            sessions.map((s) => {
              const active = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  onClick={() => selectSession(s.id)}
                  className={`group flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-xs transition-colors ${
                    active
                      ? 'bg-indigo-600/15 text-indigo-300'
                      : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-medium">{s.title}</p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">
                      {s.message_count} msgs · {formatRelativeTime(s.updated_at)}
                    </p>
                  </div>
                  <button
                    onClick={(e) => handleDeleteSession(e, s.id)}
                    className="rounded p-1 opacity-0 hover:bg-rose-500/10 hover:text-rose-400 group-hover:opacity-100"
                    title="Delete session"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className="vault-card flex flex-col overflow-hidden lg:col-span-9">
        {/* RAG Controls Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
          <span className="text-xs font-medium text-zinc-400">RAG Scope:</span>
          <select
            className="vault-input w-auto py-1 text-xs"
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
            className="vault-input w-auto py-1 text-xs"
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
          >
            <option value="">All Collections</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            className="vault-input w-auto py-1 text-xs"
            value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
          >
            <option value={3}>Top-3 Chunks</option>
            <option value={5}>Top-5 Chunks</option>
            <option value={8}>Top-8 Chunks</option>
            <option value={10}>Top-10 Chunks</option>
          </select>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="vault-btn-secondary ml-auto py-1 text-xs"
              title="Export conversation to Markdown"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
          )}
        </div>

        {systemStatus && !systemStatus.llm_configured && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                No LLM API key configured yet. Semantic chunk retrieval works right now, and adding a Gemini or Groq key enables full generative synthesis.
              </span>
            </div>
            <button
              onClick={() => setActivePage('settings')}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/30"
            >
              <SettingsIcon className="h-3.5 w-3.5" />
              Configure API Key
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {loadingSession ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="rounded-2xl bg-indigo-500/10 p-4 text-indigo-400">
                <Bot className="h-8 w-8" />
              </div>
              <h3 className="mt-4 text-base font-semibold">LifeVault RAG Assistant</h3>
              <p className="mt-1 max-w-lg text-xs text-zinc-500">
                Ask questions grounded strictly in your uploaded documents, notes, and web clips. Every answer includes verifiable document and page citations.
              </p>
              <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left text-xs text-zinc-700 hover:border-indigo-500/50 dark:border-zinc-800 dark:bg-[#0c0e14] dark:text-zinc-300"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const metaOpen = expandedMetaId === msg.id;
              return (
                <div key={msg.id} className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
                  {!isUser && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}

                  <div className={`max-w-3xl space-y-2.5 ${isUser ? 'items-end' : 'flex-1'}`}>
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser
                          ? 'bg-indigo-600 text-white'
                          : 'border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-[#0c0e14] dark:text-zinc-200'
                      }`}
                    >
                      {isUser ? (
                        <div className="whitespace-pre-wrap">{msg.message}</div>
                      ) : (
                        <MarkdownView
                          text={msg.message}
                          sources={msg.sources || []}
                          onOpenDoc={openDocument}
                        />
                      )}
                    </div>

                    {/* Source Citations */}
                    {!isUser && msg.sources?.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                          Retrieved Sources ({msg.sources.length})
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {msg.sources.map((src, i) => (
                            <button
                              key={`${src.document_id}-${src.chunk_index}-${i}`}
                              onClick={() => openDocument(src.document_id)}
                              className="rounded-xl border border-zinc-200/80 bg-white p-2.5 text-left hover:border-indigo-500/50 dark:border-zinc-800 dark:bg-[#0c0e14]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 truncate text-xs font-medium text-indigo-400">
                                  <FileText className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{src.filename}</span>
                                </span>
                                <span className="shrink-0 rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                  p.{src.page_number} · {Math.round(src.similarity * 100)}%
                                </span>
                              </div>
                              <p className="mt-1 line-clamp-2 text-[11px] text-zinc-500">
                                {src.snippet}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* RAG Telemetry */}
                    {!isUser && msg.rag_metadata && (
                      <div>
                        <button
                          onClick={() => setExpandedMetaId(metaOpen ? null : msg.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300"
                        >
                          {metaOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          RAG Telemetry ({msg.rag_metadata.retrieval_latency_ms}ms retrieval · {msg.rag_metadata.provider})
                        </button>
                        {metaOpen && (
                          <div className="mt-1.5 rounded-lg border border-zinc-800 bg-[#090a0f] p-2.5 font-mono text-[11px] text-zinc-400">
                            provider={msg.rag_metadata.provider} | model={msg.rag_metadata.model} | retrieved={msg.rag_metadata.retrieved_count} | retrieval_ms={msg.rag_metadata.retrieval_latency_ms} | total_ms={msg.rag_metadata.latency_ms} | grounded={String(msg.rag_metadata.grounded)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {isUser && (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-zinc-300">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
              <div className="rounded-xl border border-zinc-800 bg-[#0c0e14] px-4 py-2.5 text-xs text-zinc-400">
                Retrieving relevant passages from ChromaDB and synthesizing answer...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800"
        >
          <input
            type="text"
            placeholder="Ask a question or follow-up about your saved documents..."
            className="vault-input flex-1"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
          />
          <button type="submit" disabled={sending || !input.trim()} className="vault-btn-primary">
            <Send className="h-4 w-4" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
