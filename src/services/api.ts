import type {
  AIStatus,
  ChatMessage,
  ConversationDetail,
  ConversationSummary,
  DashboardStats,
  DocumentDetail,
  DocumentRecord,
  EngineSettings,
  SearchMode,
  SearchResultItem,
  SettingsResponse,
} from '../types/knowledge';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export const api = {
  getDashboard(): Promise<DashboardStats> {
    return requestJson<DashboardStats>('/api/dashboard');
  },

  listDocuments(): Promise<{ documents: DocumentRecord[] }> {
    return requestJson<{ documents: DocumentRecord[] }>('/api/documents');
  },

  getDocument(documentId: string): Promise<DocumentDetail> {
    return requestJson<DocumentDetail>(`/api/documents/${encodeURIComponent(documentId)}`);
  },

  uploadDocuments(
    files: File[],
    category: string,
    onProgress?: (percent: number) => void
  ): Promise<{
    documents: DocumentRecord[];
    errors: Array<{ filename: string; error: string }>;
  }> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('category', category || 'General');
      for (const file of files) {
        formData.append('files', file);
      }

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/documents/upload');

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(parsed);
          } else {
            reject(new Error(parsed?.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid response from upload server.'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading files.'));
      xhr.send(formData);
    });
  },

  deleteDocument(documentId: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
    });
  },

  reprocessDocument(documentId: string): Promise<{ document: DocumentRecord }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/reprocess`, {
      method: 'POST',
    });
  },

  search(
    mode: SearchMode,
    query: string,
    limit: number,
    threshold: number
  ): Promise<{
    query: string;
    mode: SearchMode;
    total: number;
    results: SearchResultItem[];
  }> {
    return requestJson(`/api/search/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, limit, threshold }),
    });
  },

  listConversations(): Promise<{ conversations: ConversationSummary[] }> {
    return requestJson('/api/conversations');
  },

  createConversation(title?: string): Promise<ConversationSummary> {
    return requestJson('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title || 'New Conversation' }),
    });
  },

  getConversation(conversationId: string): Promise<ConversationDetail> {
    return requestJson(`/api/conversations/${encodeURIComponent(conversationId)}`);
  },

  deleteConversation(conversationId: string): Promise<{ deleted: boolean; id: string }> {
    return requestJson(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    });
  },

  async askQuestionStream(
    payload: {
      question: string;
      conversationId?: string;
      regenerate?: boolean;
    },
    handlers: {
      onMeta?: (meta: { conversationId: string; userMessage: ChatMessage | null }) => void;
      onToken?: (delta: string) => void;
      onDone?: (data: {
        conversationId: string;
        userMessage: ChatMessage | null;
        assistantMessage: ChatMessage;
      }) => void;
      onError?: (errorMessage: string) => void;
    }
  ): Promise<void> {
    const res = await fetch('/api/chat/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, stream: true }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error || `Request failed (${res.status})`);
    }

    if (!res.body) {
      throw new Error('Streaming response body unavailable.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice(5).trim();
          }
        }
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);
        if (eventName === 'meta') handlers.onMeta?.(parsed);
        else if (eventName === 'token') handlers.onToken?.(parsed.delta || '');
        else if (eventName === 'done') handlers.onDone?.(parsed);
        else if (eventName === 'error') {
          handlers.onError?.(parsed.error || 'AI generation failed.');
        }
      }
    }
  },

  getSettings(): Promise<SettingsResponse> {
    return requestJson('/api/settings');
  },

  updateSettings(settings: Partial<EngineSettings>): Promise<{ settings: EngineSettings }> {
    return requestJson('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
  },

  getAiStatus(): Promise<AIStatus> {
    return requestJson('/api/settings/ai-status');
  },
};
