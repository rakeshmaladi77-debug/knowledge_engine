export type ProcessingStatus = 'uploaded' | 'processing' | 'completed' | 'failed';

export type SearchMode = 'keyword' | 'semantic' | 'hybrid';

export interface DocumentRecord {
  id: string;
  filename: string;
  original_name: string;
  file_type: 'pdf' | 'docx' | 'txt' | 'md';
  file_size: number;
  category: string;
  page_count: number;
  upload_date: string;
  processing_status: ProcessingStatus;
  total_chunks: number;
  error_message: string | null;
}

export interface ChunkRecord {
  id: string;
  document_id: string;
  filename: string;
  page_number: number | null;
  section_title: string | null;
  chunk_index: number;
  token_count: number;
  text: string;
  embedding_model: string;
}

export interface DocumentDetail extends DocumentRecord {
  extracted_text: string | null;
  chunks: ChunkRecord[];
}

export interface SearchResultItem {
  chunk_id: string;
  document_id: string;
  filename: string;
  page_number: number | null;
  section_title: string | null;
  chunk_index: number;
  snippet: string;
  text: string;
  score: number;
  bm25_score?: number;
  semantic_score?: number;
  method: SearchMode;
}

export interface Citation {
  index: number;
  chunk_id: string;
  document_id: string;
  filename: string;
  page_number: number | null;
  section_title: string | null;
  snippet: string;
  score: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  model_used: string | null;
  created_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessage[];
}

export interface DashboardStats {
  totalDocuments: number;
  completedDocuments: number;
  processingDocuments: number;
  failedDocuments: number;
  totalChunks: number;
  totalSearches: number;
  totalConversations: number;
  recentDocuments: DocumentRecord[];
  recentQuestions: Array<{
    id: string;
    conversation_id: string;
    content: string;
    created_at: string;
  }>;
  categoryBreakdown: Array<{
    category: string;
    count: number;
    chunks: number;
  }>;
  searchModeBreakdown: Array<{
    mode: string;
    count: number;
  }>;
}

export interface EngineSettings {
  model: string;
  chunkSize: number;
  chunkOverlap: number;
  searchLimit: number;
  similarityThreshold: number;
}

export interface AIStatus {
  configured: boolean;
  provider: string;
  activeModel: string;
  embeddingModel: string;
  message: string;
}

export interface SettingsResponse {
  settings: EngineSettings;
  aiStatus: AIStatus;
  database: {
    engine: string;
    vectorStore: string;
    totalDocuments: number;
    totalChunks: number;
    totalConversations: number;
  };
  health: {
    status: 'healthy';
    uptimeSeconds: number;
    timestamp: string;
  };
}
