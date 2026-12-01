import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { KnowledgeDatabase } from './db.ts';
import {
  chunkSections,
  computeSha256,
  extractDocumentContent,
  MAX_FILE_SIZE_BYTES,
  removeStoredFile,
  resolveSafeStoragePath,
  validateUploadFile,
} from './documentProcessor.ts';
import { embedTexts, getGeminiApiKey } from './embeddings.ts';
import { RagServiceError, runRagPipeline } from './rag.ts';
import { bm25Search, hybridSearch, semanticSearch } from './retrieval.ts';
import type { AIStatus, DocumentRecord, SearchMode } from '../src/types/knowledge.ts';

export interface CreateAppOptions {
  dbPath?: string;
  uploadDir?: string;
  rateLimitMax?: number;
}

interface RateLimitBucket {
  timestamps: number[];
}

export function createApp(options?: CreateAppOptions): {
  app: express.Express;
  db: KnowledgeDatabase;
  uploadDir: string;
} {
  const uploadDir = path.resolve(
    process.cwd(),
    options?.uploadDir || process.env.UPLOAD_DIR || './uploads'
  );
  const db = new KnowledgeDatabase(options?.dbPath || process.env.DATABASE_URL);
  const startTime = Date.now();
  const rateLimitMax = options?.rateLimitMax ?? 30;
  const rateBuckets = new Map<string, RateLimitBucket>();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Restrict CORS to explicit same-origin or APP_URL when configured
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const appUrl = process.env.APP_URL;
    if (origin && (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:') || (appUrl && origin === appUrl))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_FILE_SIZE_BYTES,
      files: 10,
    },
  });

  const aiRateLimiter = (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const windowMs = 60_000;
    const bucket = rateBuckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
    if (bucket.timestamps.length >= rateLimitMax) {
      res.status(429).json({
        error: 'Rate limit exceeded for AI endpoints. Please wait a minute before sending more questions.',
      });
      return;
    }
    bucket.timestamps.push(now);
    rateBuckets.set(key, bucket);
    next();
  };

  async function processAndIndexDocument(
    docId: string,
    buffer: Buffer,
    fileType: 'pdf' | 'docx' | 'txt' | 'md',
    filename: string
  ): Promise<DocumentRecord> {
    db.updateDocumentStatus(docId, 'processing', { errorMessage: null });

    try {
      const settings = db.getSettings();
      const extracted = await extractDocumentContent(buffer, fileType);
      const chunks = chunkSections(extracted.sections, settings.chunkSize, settings.chunkOverlap);

      if (chunks.length === 0) {
        throw new Error('No meaningful text chunks could be generated from this document.');
      }

      const embedResult = await embedTexts(chunks.map((c) => c.text));
      db.deleteChunksForDocument(docId);
      db.insertChunks(
        chunks.map((c, idx) => ({
          id: crypto.randomUUID(),
          documentId: docId,
          filename,
          pageNumber: c.pageNumber,
          sectionTitle: c.sectionTitle,
          chunkIndex: c.chunkIndex,
          tokenCount: c.tokenCount,
          text: c.text,
          embeddingModel: embedResult.model,
          embedding: embedResult.embeddings[idx],
        }))
      );

      db.updateDocumentStatus(docId, 'completed', {
        totalChunks: chunks.length,
        pageCount: extracted.pageCount,
        errorMessage: null,
        extractedText: extracted.fullText.slice(0, 120_000),
      });

      return db.getDocumentRecord(docId)!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document extraction failed.';
      db.updateDocumentStatus(docId, 'failed', {
        totalChunks: 0,
        errorMessage: msg,
      });
      return db.getDocumentRecord(docId)!;
    }
  }

  function buildAiStatus(): AIStatus {
    const key = getGeminiApiKey();
    const settings = db.getSettings();
    return {
      configured: Boolean(key),
      provider: 'Google Gemini (@google/genai)',
      activeModel: settings.model,
      embeddingModel: key ? 'gemini-embedding-2' : 'local-hash-384',
      message: key
        ? 'Google Gemini API is configured on the server and ready for RAG generation.'
        : 'GEMINI_API_KEY is not configured. Document ingestion, chunking, and search remain active; add GEMINI_API_KEY in Settings > Secrets to enable AI answers.',
    };
  }

  // 1. Health
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'healthy',
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      timestamp: new Date().toISOString(),
      aiConfigured: Boolean(getGeminiApiKey()),
    });
  });

  // 2. Dashboard Metrics
  app.get('/api/dashboard', (_req: Request, res: Response) => {
    res.json(db.getDashboardStats());
  });

  // 3. Document Upload (single or multiple via field "files" or "file")
  app.post(
    '/api/documents/upload',
    (req: Request, res: Response, next: NextFunction) => {
      const handler = upload.any();
      handler(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'Uploaded file exceeds the 25 MB size limit.' });
            return;
          }
          res.status(400).json({ error: err.message });
          return;
        }
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      const files = (req.files as Express.Multer.File[] | undefined) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No document files were provided.' });
        return;
      }

      const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim() : 'General';
      const category = categoryRaw.slice(0, 60) || 'General';
      await fs.mkdir(uploadDir, { recursive: true });

      const uploaded: DocumentRecord[] = [];
      const errors: Array<{ filename: string; error: string }> = [];

      for (const file of files) {
        try {
          const { ext, safeName } = validateUploadFile(file.originalname, file.mimetype, file.size);
          const contentHash = computeSha256(file.buffer);
          const duplicate = db.findDocumentByHash(contentHash);

          if (duplicate) {
            errors.push({
              filename: safeName,
              error: `Duplicate document detected. Already indexed as "${duplicate.filename}". Use Reprocess if you want to rebuild chunks.`,
            });
            continue;
          }

          const docId = crypto.randomUUID();
          const storedFilename = `${docId}_${safeName}`;
          const storagePath = resolveSafeStoragePath(uploadDir, storedFilename);
          await fs.writeFile(storagePath, file.buffer);

          db.createDocument({
            id: docId,
            filename: safeName,
            originalName: file.originalname,
            filePath: storagePath,
            fileType: ext,
            fileSize: file.size,
            category,
            contentHash,
          });

          const processed = await processAndIndexDocument(docId, file.buffer, ext, safeName);
          uploaded.push(processed);
        } catch (err) {
          errors.push({
            filename: file.originalname,
            error: err instanceof Error ? err.message : 'Invalid file.',
          });
        }
      }

      if (uploaded.length === 0 && errors.length > 0) {
        res.status(400).json({
          error: errors[0].error,
          errors,
          documents: [],
        });
        return;
      }

      res.status(201).json({
        documents: uploaded,
        errors,
      });
    }
  );

  // 4. List Documents
  app.get('/api/documents', (_req: Request, res: Response) => {
    res.json({ documents: db.listDocuments() });
  });

  // 5. Get Document Detail
  app.get('/api/documents/:documentId', (req: Request, res: Response) => {
    const detail = db.getDocumentDetail(String(req.params.documentId));
    if (!detail) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json(detail);
  });

  // 6. Delete Document
  app.delete('/api/documents/:documentId', async (req: Request, res: Response) => {
    const docId = String(req.params.documentId);
    const { deleted, filePath } = db.deleteDocument(docId);
    if (!deleted) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    await removeStoredFile(uploadDir, filePath);
    res.json({ deleted: true, id: docId });
  });

  // 7. Reprocess Document
  app.post('/api/documents/:documentId/reprocess', async (req: Request, res: Response) => {
    const docId = String(req.params.documentId);
    const doc = db.getDocumentRecord(docId);
    const filePath = db.getDocumentFilePath(docId);

    if (!doc || !filePath) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    try {
      const safePath = resolveSafeStoragePath(uploadDir, path.basename(filePath));
      const buffer = await fs.readFile(safePath);
      const updated = await processAndIndexDocument(docId, buffer, doc.file_type, doc.filename);
      res.json({ document: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read stored document file.';
      db.updateDocumentStatus(docId, 'failed', { errorMessage: msg });
      res.status(500).json({ error: msg });
    }
  });

  // 8. Search Endpoints (Keyword BM25, Semantic, Hybrid RRF)
  const handleSearch = (mode: SearchMode) => async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'Search query must not be empty.' });
      return;
    }

    const settings = db.getSettings();
    const limitRaw = Number(req.body?.limit ?? settings.searchLimit);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.round(limitRaw)), 30) : settings.searchLimit;
    const thresholdRaw = Number(req.body?.threshold ?? settings.similarityThreshold);
    const threshold = Number.isFinite(thresholdRaw) ? Math.min(Math.max(0, thresholdRaw), 1) : settings.similarityThreshold;

    const chunks = db.getAllChunks();
    let results;
    if (mode === 'keyword') {
      results = bm25Search(chunks, query, limit);
    } else if (mode === 'semantic') {
      results = await semanticSearch(chunks, query, limit, threshold);
    } else {
      results = await hybridSearch(chunks, query, limit, Math.min(threshold, 0.15));
    }

    db.logSearch(query, mode, results.length);
    res.json({
      query,
      mode,
      total: results.length,
      results,
    });
  };

  app.post('/api/search/keyword', handleSearch('keyword'));
  app.post('/api/search/semantic', handleSearch('semantic'));
  app.post('/api/search/hybrid', handleSearch('hybrid'));

  // 9. RAG Question Answering (supports standard JSON + SSE streaming)
  app.post('/api/chat/ask', aiRateLimiter, async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Question must not be empty.' });
      return;
    }

    const wantStream = Boolean(req.body?.stream);
    const topKRaw = Number(req.body?.topK);
    const topK = Number.isFinite(topKRaw) && topKRaw > 0 ? Math.min(Math.round(topKRaw), 20) : undefined;
    const skipUserPersist = Boolean(req.body?.regenerate);

    let conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
    if (conversationId) {
      const existing = db.getConversation(conversationId);
      if (!existing) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      if (existing.message_count === 0) {
        db.updateConversationTitle(conversationId, question.slice(0, 72));
      }
    } else {
      const created = db.createConversation(question.slice(0, 72));
      conversationId = created.id;
    }

    const userMessage = skipUserPersist
      ? null
      : db.addMessage({
          conversationId,
          role: 'user',
          content: question,
        });

    if (wantStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      const sendEvent = (event: string, payload: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      sendEvent('meta', { conversationId, userMessage });

      try {
        const result = await runRagPipeline(db, question, {
          topK,
          stream: true,
          onChunk: (delta) => sendEvent('token', { delta }),
        });

        const assistantMessage = db.addMessage({
          conversationId,
          role: 'assistant',
          content: result.answer,
          citations: result.citations,
          modelUsed: result.modelUsed,
        });

        sendEvent('done', {
          conversationId,
          userMessage,
          assistantMessage,
        });
        res.end();
      } catch (err) {
        const statusCode = err instanceof RagServiceError ? err.statusCode : 500;
        const message = err instanceof Error ? err.message : 'Failed to generate AI answer.';
        sendEvent('error', { statusCode, error: message });
        res.end();
      }
      return;
    }

    try {
      const result = await runRagPipeline(db, question, { topK, stream: false });
      const assistantMessage = db.addMessage({
        conversationId,
        role: 'assistant',
        content: result.answer,
        citations: result.citations,
        modelUsed: result.modelUsed,
      });

      res.json({
        conversationId,
        userMessage,
        assistantMessage,
      });
    } catch (err) {
      const statusCode = err instanceof RagServiceError ? err.statusCode : 500;
      const message = err instanceof Error ? err.message : 'Failed to generate AI answer.';
      res.status(statusCode).json({
        error: message,
        code: err instanceof RagServiceError ? err.code : 'RAG_ERROR',
        conversationId,
      });
    }
  });

  // 10. Conversations
  app.get('/api/conversations', (_req: Request, res: Response) => {
    res.json({ conversations: db.listConversations() });
  });

  app.post('/api/conversations', (req: Request, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : 'New Conversation';
    const conv = db.createConversation(title);
    res.status(201).json(conv);
  });

  app.get('/api/conversations/:conversationId', (req: Request, res: Response) => {
    const conv = db.getConversation(String(req.params.conversationId));
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(conv);
  });

  app.delete('/api/conversations/:conversationId', (req: Request, res: Response) => {
    const id = String(req.params.conversationId);
    const deleted = db.deleteConversation(id);
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ deleted: true, id });
  });

  // 11. Settings & AI Status
  app.get('/api/settings', (_req: Request, res: Response) => {
    const stats = db.getDashboardStats();
    res.json({
      settings: db.getSettings(),
      aiStatus: buildAiStatus(),
      database: {
        engine: 'SQLite (WAL)',
        vectorStore: 'Embedded Float32 Vector Index',
        totalDocuments: stats.totalDocuments,
        totalChunks: stats.totalChunks,
        totalConversations: stats.totalConversations,
      },
      health: {
        status: 'healthy',
        uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.put('/api/settings', (req: Request, res: Response) => {
    const updated = db.updateSettings({
      model: typeof req.body?.model === 'string' ? req.body.model : undefined,
      chunkSize: typeof req.body?.chunkSize === 'number' ? req.body.chunkSize : undefined,
      chunkOverlap: typeof req.body?.chunkOverlap === 'number' ? req.body.chunkOverlap : undefined,
      searchLimit: typeof req.body?.searchLimit === 'number' ? req.body.searchLimit : undefined,
      similarityThreshold:
        typeof req.body?.similarityThreshold === 'number' ? req.body.similarityThreshold : undefined,
    });
    res.json({ settings: updated });
  });

  app.get('/api/settings/ai-status', (_req: Request, res: Response) => {
    res.json(buildAiStatus());
  });

  return { app, db, uploadDir };
}
