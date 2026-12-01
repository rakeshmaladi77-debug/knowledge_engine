import { useEffect, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Send,
  Plus,
  Trash2,
  Copy,
  Check,
  RotateCcw,
  FileText,
  ExternalLink,
  AlertCircle,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import { api } from '../services/api';
import type { ChatMessage, ConversationSummary } from '../types/knowledge';

interface ChatViewProps {
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onInspectDocument: (documentId: string, pageNumber?: number | null, chunkId?: string | null) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onActivity: () => void;
}

export function ChatView({
  activeConversationId,
  onSelectConversation,
  onInspectDocument,
  onNotify,
  onActivity,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loadingConvos, setLoadingConvos] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async () => {
    try {
      const res = await api.listConversations();
      setConversations(res.conversations);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load conversations.');
    } finally {
      setLoadingConvos(false);
    }
  };

  useEffect(() => {
    void loadConversations();
  }, []);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    setChatError(null);
    api
      .getConversation(activeConversationId)
      .then((detail) => {
        if (!cancelled) setMessages(detail.messages);
      })
      .catch((err) => {
        if (!cancelled) {
          setChatError(err instanceof Error ? err.message : 'Unable to load conversation.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeConversationId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const handleNewConversation = () => {
    onSelectConversation(null);
    setMessages([]);
    setChatError(null);
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await api.deleteConversation(id);
      if (activeConversationId === id) {
        onSelectConversation(null);
        setMessages([]);
      }
      await loadConversations();
      onActivity();
      onNotify('success', 'Conversation removed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete conversation.');
    }
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      onNotify('error', 'Clipboard copy failed.');
    }
  };

  const submitQuestion = async (questionText: string, regenerate: boolean = false) => {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setChatError(null);
    setStreamingText('');

    const optimisticId = `temp-${Date.now()}`;
    if (!regenerate) {
      setInput('');
      setMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          conversation_id: activeConversationId || 'pending',
          role: 'user',
          content: trimmed,
          citations: [],
          model_used: null,
          created_at: new Date().toISOString(),
        },
      ]);
    }

    let resolvedConvId = activeConversationId;

    try {
      await api.askQuestionStream(
        {
          question: trimmed,
          conversationId: activeConversationId || undefined,
          regenerate,
        },
        {
          onMeta: (meta) => {
            resolvedConvId = meta.conversationId;
            if (!activeConversationId) {
              onSelectConversation(meta.conversationId);
            }
            if (meta.userMessage) {
              setMessages((prev) =>
                prev.map((m) => (m.id === optimisticId ? meta.userMessage! : m))
              );
            }
          },
          onToken: (delta) => {
            setStreamingText((prev) => prev + delta);
          },
          onDone: (done) => {
            setStreamingText('');
            setMessages((prev) => [...prev, done.assistantMessage]);
            void loadConversations();
            onActivity();
          },
          onError: (msg) => {
            setStreamingText('');
            setChatError(msg);
          },
        }
      );
    } catch (err) {
      setStreamingText('');
      const msg = err instanceof Error ? err.message : 'Unable to generate answer.';
      setChatError(msg);
    } finally {
      setSending(false);
      if (resolvedConvId && !activeConversationId) {
        onSelectConversation(resolvedConvId);
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(input, false);
  };

  const handleRegenerate = (assistantIndex: number) => {
    // Find nearest preceding user message
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        void submitQuestion(messages[i].content, true);
        return;
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-8.5rem)] min-h-[560px]">
      {/* Conversation History Rail */}
      <aside className="lg:col-span-3 flex flex-col rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="border-b border-slate-800 p-3.5 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">Conversations</h2>
          <button
            type="button"
            onClick={handleNewConversation}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
          {loadingConvos ? (
            <div className="p-3 space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 rounded bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              No saved conversations yet. Ask a question to start.
            </div>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-2 px-3.5 py-3 transition-colors ${
                    active ? 'bg-indigo-600/15' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p
                      className={`text-xs font-medium truncate ${
                        active ? 'text-indigo-200' : 'text-slate-200'
                      }`}
                    >
                      {conv.title}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      {conv.message_count} msgs · {new Date(conv.updated_at).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(conv.id)}
                    className="rounded p-1 text-slate-500 hover:text-red-300 hover:bg-red-500/10 opacity-70 group-hover:opacity-100 transition-colors shrink-0"
                    aria-label={`Delete conversation ${conv.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main RAG Chat Viewport */}
      <section className="lg:col-span-9 flex flex-col rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h1 className="text-base font-semibold text-slate-100">
              Grounded Knowledge Assistant
            </h1>
            <p className="text-xs text-slate-400">
              Hybrid BM25 + vector retrieval with source-verified Google Gemini responses.
            </p>
          </div>
          {activeConversationId && (
            <button
              type="button"
              onClick={() => void handleDeleteConversation(activeConversationId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Conversation
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loadingMessages ? (
            <div className="space-y-4">
              <div className="h-16 rounded-lg bg-slate-800/60 animate-pulse" />
              <div className="h-28 rounded-lg bg-slate-800/60 animate-pulse" />
            </div>
          ) : messages.length === 0 && !streamingText ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-12">
              <MessageSquare className="h-9 w-9 text-indigo-400" />
              <h3 className="mt-3 text-base font-semibold text-slate-100">
                Ask a question about your uploaded documents
              </h3>
              <p className="mt-1.5 text-sm text-slate-400 max-w-lg">
                Answers are grounded strictly in retrieved document chunks and include document names and page references. If an answer is not in your documents, the engine will state so explicitly.
              </p>
            </div>
          ) : (
            <>
              {messages.map((msg, idx) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-3xl rounded-xl border px-4 py-3.5 ${
                      msg.role === 'user'
                        ? 'border-indigo-500/40 bg-indigo-600/20 text-slate-100'
                        : 'border-slate-800 bg-slate-950/60 text-slate-100 w-full'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 mb-2 text-[11px] text-slate-400 font-mono">
                      <span>
                        {msg.role === 'user'
                          ? 'You'
                          : `Assistant${msg.model_used ? ` · ${msg.model_used}` : ''}`}
                      </span>
                      <span className="tabular-nums">
                        {new Date(msg.created_at).toLocaleTimeString()}
                      </span>
                    </div>

                    {msg.role === 'user' ? (
                      <p className="text-sm text-slate-100 whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <>
                        <div className="rag-prose">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                        </div>

                        {/* Message Actions */}
                        <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                Copy answer
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleRegenerate(idx)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 disabled:opacity-40 transition-colors"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Regenerate
                          </button>
                        </div>

                        {/* Verified Source Citations */}
                        {msg.citations && msg.citations.length > 0 && (
                          <div className="mt-4 pt-3 border-t border-slate-800">
                            <p className="text-xs font-semibold text-slate-300 mb-2.5">
                              Sources ({msg.citations.length})
                            </p>
                            <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0B1120]">
                              {msg.citations.map((cit) => (
                                <div
                                  key={`${msg.id}-${cit.chunk_id}`}
                                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 text-xs">
                                      <span className="font-mono tabular-nums text-indigo-300">
                                        [{cit.index}]
                                      </span>
                                      <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                      <span className="font-medium text-slate-200 truncate">
                                        {cit.filename}
                                      </span>
                                      <span className="text-slate-500 font-mono tabular-nums shrink-0">
                                        {cit.page_number != null
                                          ? `Page ${cit.page_number}`
                                          : cit.section_title || 'Section'}
                                      </span>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                                      {cit.snippet}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onInspectDocument(
                                        cit.document_id,
                                        cit.page_number,
                                        cit.chunk_id
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300 whitespace-nowrap shrink-0"
                                  >
                                    Open source
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="max-w-3xl w-full rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3.5">
                  <div className="flex items-center gap-2 text-xs text-indigo-300 font-mono mb-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Retrieving context & generating grounded response...</span>
                  </div>
                  {streamingText && (
                    <div className="rag-prose">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          <div ref={endRef} />
        </div>

        {chatError && (
          <div className="mx-5 mb-3 flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <span>{chatError}</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-800 p-4 flex items-center gap-3 bg-slate-950/40"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder="Ask a question grounded in your uploaded documents..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Ask
          </button>
        </form>
      </section>
    </div>
  );
}
