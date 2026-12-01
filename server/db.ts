import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import path from 'node:path';
import type {
  ChatMessage,
  Citation,
  ConversationDetail,
  ConversationSummary,
  DashboardStats,
  DocumentDetail,
  DocumentRecord,
  EngineSettings,
  ProcessingStatus,
  SearchMode,
} from '../src/types/knowledge.ts';

export interface ChunkRow {
  id: string;
  document_id: string;
  filename: string;
  page_number: number | null;
  section_title: string | null;
  chunk_index: number;
  token_count: number;
  text: string;
  embedding_model: string;
  embedding: Buffer;
  created_at: string;
}

export class KnowledgeDatabase {
  public readonly db: Database.Database;

  constructor(dbPath: string = process.env.DATABASE_URL || './enterprise_knowledge.db') {
    const normalizedPath = dbPath.startsWith('sqlite:///')
      ? dbPath.replace('sqlite:///', '')
      : dbPath;

    const resolvedPath =
      normalizedPath === ':memory:' ? ':memory:' : path.resolve(process.cwd(), normalizedPath);

    this.db = new Database(resolvedPath);
    if (resolvedPath !== ':memory:') {
      this.db.pragma('journal_mode = WAL');
    }
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        original_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        content_hash TEXT NOT NULL,
        page_count INTEGER NOT NULL DEFAULT 1,
        upload_date TEXT NOT NULL,
        processing_status TEXT NOT NULL,
        total_chunks INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        extracted_text TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(content_hash);
      CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(processing_status);

      CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        page_number INTEGER,
        section_title TEXT,
        chunk_index INTEGER NOT NULL,
        token_count INTEGER NOT NULL,
        text TEXT NOT NULL,
        embedding_model TEXT NOT NULL,
        embedding BLOB NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(document_id);

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        citations TEXT NOT NULL DEFAULT '[]',
        model_used TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);

      CREATE TABLE IF NOT EXISTS search_logs (
        id TEXT PRIMARY KEY,
        query TEXT NOT NULL,
        mode TEXT NOT NULL,
        result_count INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    const defaults: Record<string, string> = {
      model: 'gemini-4-hydrogen',
      chunkSize: '800',
      chunkOverlap: '120',
      searchLimit: '8',
      similarityThreshold: '0.25',
    };

    const insertSetting = this.db.prepare(
      'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
    );
    for (const [k, v] of Object.entries(defaults)) {
      insertSetting.run(k, v);
    }
  }

  public getSettings(): EngineSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      model: map.get('model') || 'gemini-4-hydrogen',
      chunkSize: Number(map.get('chunkSize') || 800),
      chunkOverlap: Number(map.get('chunkOverlap') || 120),
      searchLimit: Number(map.get('searchLimit') || 8),
      similarityThreshold: Number(map.get('similarityThreshold') || 0.25),
    };
  }

  public updateSettings(partial: Partial<EngineSettings>): EngineSettings {
    const allowedModels = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );

    if (partial.model && allowedModels.has(partial.model)) {
      upsert.run('model', partial.model);
    }
    if (typeof partial.chunkSize === 'number' && partial.chunkSize >= 100 && partial.chunkSize <= 4000) {
      upsert.run('chunkSize', String(Math.round(partial.chunkSize)));
    }
    if (
      typeof partial.chunkOverlap === 'number' &&
      partial.chunkOverlap >= 0 &&
      partial.chunkOverlap < (partial.chunkSize ?? this.getSettings().chunkSize)
    ) {
      upsert.run('chunkOverlap', String(Math.round(partial.chunkOverlap)));
    }
    if (typeof partial.searchLimit === 'number' && partial.searchLimit >= 1 && partial.searchLimit <= 30) {
      upsert.run('searchLimit', String(Math.round(partial.searchLimit)));
    }
    if (
      typeof partial.similarityThreshold === 'number' &&
      partial.similarityThreshold >= 0 &&
      partial.similarityThreshold <= 1
    ) {
      upsert.run('similarityThreshold', String(Number(partial.similarityThreshold.toFixed(2))));
    }

    return this.getSettings();
  }

  public findDocumentByHash(contentHash: string): DocumentRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, filename, original_name, file_type, file_size, category, page_count,
                upload_date, processing_status, total_chunks, error_message
         FROM documents WHERE content_hash = ? LIMIT 1`
      )
      .get(contentHash) as DocumentRecord | undefined;
    return row ?? null;
  }

  public createDocument(input: {
    id: string;
    filename: string;
    originalName: string;
    filePath: string;
    fileType: 'pdf' | 'docx' | 'txt' | 'md';
    fileSize: number;
    category: string;
    contentHash: string;
  }): DocumentRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO documents (
          id, filename, original_name, file_path, file_type, file_size,
          category, content_hash, page_count, upload_date, processing_status, total_chunks
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'uploaded', 0)`
      )
      .run(
        input.id,
        input.filename,
        input.originalName,
        input.filePath,
        input.fileType,
        input.fileSize,
        input.category,
        input.contentHash,
        now
      );

    return this.getDocumentRecord(input.id)!;
  }

  public updateDocumentStatus(
    id: string,
    status: ProcessingStatus,
    options?: {
      totalChunks?: number;
      pageCount?: number;
      errorMessage?: string | null;
      extractedText?: string | null;
    }
  ): void {
    this.db
      .prepare(
        `UPDATE documents
         SET processing_status = ?,
             total_chunks = COALESCE(?, total_chunks),
             page_count = COALESCE(?, page_count),
             error_message = ?,
             extracted_text = COALESCE(?, extracted_text)
         WHERE id = ?`
      )
      .run(
        status,
        options?.totalChunks ?? null,
        options?.pageCount ?? null,
        options?.errorMessage ?? null,
        options?.extractedText ?? null,
        id
      );
  }

  public getDocumentRecord(id: string): DocumentRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, filename, original_name, file_type, file_size, category, page_count,
                upload_date, processing_status, total_chunks, error_message
         FROM documents WHERE id = ?`
      )
      .get(id) as DocumentRecord | undefined;
    return row ?? null;
  }

  public getDocumentFilePath(id: string): string | null {
    const row = this.db
      .prepare('SELECT file_path FROM documents WHERE id = ?')
      .get(id) as { file_path: string } | undefined;
    return row?.file_path ?? null;
  }

  public getDocumentDetail(id: string): DocumentDetail | null {
    const doc = this.db
      .prepare(
        `SELECT id, filename, original_name, file_type, file_size, category, page_count,
                upload_date, processing_status, total_chunks, error_message, extracted_text
         FROM documents WHERE id = ?`
      )
      .get(id) as (DocumentRecord & { extracted_text: string | null }) | undefined;

    if (!doc) return null;

    const chunks = this.db
      .prepare(
        `SELECT id, document_id, filename, page_number, section_title,
                chunk_index, token_count, text, embedding_model
         FROM chunks WHERE document_id = ? ORDER BY chunk_index ASC`
      )
      .all(id) as DocumentDetail['chunks'];

    return {
      ...doc,
      chunks,
    };
  }

  public listDocuments(): DocumentRecord[] {
    return this.db
      .prepare(
        `SELECT id, filename, original_name, file_type, file_size, category, page_count,
                upload_date, processing_status, total_chunks, error_message
         FROM documents ORDER BY upload_date DESC`
      )
      .all() as DocumentRecord[];
  }

  public deleteChunksForDocument(documentId: string): void {
    this.db.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
  }

  public insertChunks(
    chunks: Array<{
      id: string;
      documentId: string;
      filename: string;
      pageNumber: number | null;
      sectionTitle: string | null;
      chunkIndex: number;
      tokenCount: number;
      text: string;
      embeddingModel: string;
      embedding: number[];
    }>
  ): void {
    const insert = this.db.prepare(
      `INSERT INTO chunks (
        id, document_id, filename, page_number, section_title,
        chunk_index, token_count, text, embedding_model, embedding, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      for (const c of chunks) {
        const floatArr = Float32Array.from(c.embedding);
        const buf = Buffer.from(floatArr.buffer, floatArr.byteOffset, floatArr.byteLength);
        insert.run(
          c.id,
          c.documentId,
          c.filename,
          c.pageNumber,
          c.sectionTitle,
          c.chunkIndex,
          c.tokenCount,
          c.text,
          c.embeddingModel,
          buf,
          now
        );
      }
    });
    tx();
  }

  public getAllChunks(): ChunkRow[] {
    return this.db
      .prepare(
        `SELECT c.id, c.document_id, c.filename, c.page_number, c.section_title,
                c.chunk_index, c.token_count, c.text, c.embedding_model, c.embedding, c.created_at
         FROM chunks c
         INNER JOIN documents d ON d.id = c.document_id
         WHERE d.processing_status = 'completed'
         ORDER BY c.document_id, c.chunk_index ASC`
      )
      .all() as ChunkRow[];
  }

  public deleteDocument(id: string): { deleted: boolean; filePath: string | null } {
    const filePath = this.getDocumentFilePath(id);
    const result = this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    return {
      deleted: result.changes > 0,
      filePath,
    };
  }

  public logSearch(query: string, mode: SearchMode, resultCount: number): void {
    this.db
      .prepare(
        'INSERT INTO search_logs (id, query, mode, result_count, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(crypto.randomUUID(), query, mode, resultCount, new Date().toISOString());
  }

  public createConversation(title: string): ConversationSummary {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const safeTitle = title.trim().slice(0, 100) || 'New Conversation';
    this.db
      .prepare('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, safeTitle, now, now);
    return {
      id,
      title: safeTitle,
      created_at: now,
      updated_at: now,
      message_count: 0,
    };
  }

  public listConversations(): ConversationSummary[] {
    return this.db
      .prepare(
        `SELECT c.id, c.title, c.created_at, c.updated_at,
                COUNT(m.id) AS message_count
         FROM conversations c
         LEFT JOIN messages m ON m.conversation_id = c.id
         GROUP BY c.id
         ORDER BY c.updated_at DESC`
      )
      .all() as ConversationSummary[];
  }

  public getConversation(id: string): ConversationDetail | null {
    const conv = this.db
      .prepare('SELECT id, title, created_at, updated_at FROM conversations WHERE id = ?')
      .get(id) as Omit<ConversationSummary, 'message_count'> | undefined;

    if (!conv) return null;

    const rawMessages = this.db
      .prepare(
        `SELECT id, conversation_id, role, content, citations, model_used, created_at
         FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC`
      )
      .all(id) as Array<{
      id: string;
      conversation_id: string;
      role: 'user' | 'assistant';
      content: string;
      citations: string;
      model_used: string | null;
      created_at: string;
    }>;

    const messages: ChatMessage[] = rawMessages.map((m) => ({
      id: m.id,
      conversation_id: m.conversation_id,
      role: m.role,
      content: m.content,
      citations: safeParseCitations(m.citations),
      model_used: m.model_used,
      created_at: m.created_at,
    }));

    return {
      ...conv,
      message_count: messages.length,
      messages,
    };
  }

  public addMessage(input: {
    id?: string;
    conversationId: string;
    role: 'user' | 'assistant';
    content: string;
    citations?: Citation[];
    modelUsed?: string | null;
  }): ChatMessage {
    const id = input.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const citations = input.citations ?? [];

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO messages (id, conversation_id, role, content, citations, model_used, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.conversationId,
          input.role,
          input.content,
          JSON.stringify(citations),
          input.modelUsed ?? null,
          now
        );

      this.db
        .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
        .run(now, input.conversationId);
    });
    tx();

    return {
      id,
      conversation_id: input.conversationId,
      role: input.role,
      content: input.content,
      citations,
      model_used: input.modelUsed ?? null,
      created_at: now,
    };
  }

  public updateConversationTitle(id: string, title: string): void {
    this.db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title.trim().slice(0, 100), new Date().toISOString(), id);
  }

  public deleteConversation(id: string): boolean {
    const res = this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return res.changes > 0;
  }

  public getDashboardStats(): DashboardStats {
    const docCounts = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN processing_status = 'completed' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN processing_status IN ('uploaded', 'processing') THEN 1 ELSE 0 END) AS processing,
           SUM(CASE WHEN processing_status = 'failed' THEN 1 ELSE 0 END) AS failed
         FROM documents`
      )
      .get() as {
      total: number;
      completed: number | null;
      processing: number | null;
      failed: number | null;
    };

    const chunkRow = this.db.prepare('SELECT COUNT(*) AS total FROM chunks').get() as {
      total: number;
    };
    const searchRow = this.db.prepare('SELECT COUNT(*) AS total FROM search_logs').get() as {
      total: number;
    };
    const convRow = this.db.prepare('SELECT COUNT(*) AS total FROM conversations').get() as {
      total: number;
    };

    const recentDocuments = this.db
      .prepare(
        `SELECT id, filename, original_name, file_type, file_size, category, page_count,
                upload_date, processing_status, total_chunks, error_message
         FROM documents ORDER BY upload_date DESC LIMIT 6`
      )
      .all() as DocumentRecord[];

    const recentQuestions = this.db
      .prepare(
        `SELECT id, conversation_id, content, created_at
         FROM messages WHERE role = 'user'
         ORDER BY created_at DESC, rowid DESC LIMIT 6`
      )
      .all() as DashboardStats['recentQuestions'];

    const categoryBreakdown = this.db
      .prepare(
        `SELECT category, COUNT(*) AS count, COALESCE(SUM(total_chunks), 0) AS chunks
         FROM documents
         GROUP BY category
         ORDER BY count DESC`
      )
      .all() as DashboardStats['categoryBreakdown'];

    const searchModeBreakdown = this.db
      .prepare(
        `SELECT mode, COUNT(*) AS count
         FROM search_logs
         GROUP BY mode
         ORDER BY count DESC`
      )
      .all() as DashboardStats['searchModeBreakdown'];

    return {
      totalDocuments: docCounts.total,
      completedDocuments: docCounts.completed ?? 0,
      processingDocuments: docCounts.processing ?? 0,
      failedDocuments: docCounts.failed ?? 0,
      totalChunks: chunkRow.total,
      totalSearches: searchRow.total,
      totalConversations: convRow.total,
      recentDocuments,
      recentQuestions,
      categoryBreakdown,
      searchModeBreakdown,
    };
  }

  public close(): void {
    this.db.close();
  }
}

function safeParseCitations(raw: string): Citation[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
