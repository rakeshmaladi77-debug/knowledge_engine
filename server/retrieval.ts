import type { ChunkRow } from './db.ts';
import { bufferToFloat32, cosineSimilarity, embedTexts } from './embeddings.ts';
import type { SearchMode, SearchResultItem } from '../src/types/knowledge.ts';

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'can',
  'could', 'would', 'should', 'do', 'does', 'did', 'this', 'these', 'those',
]);

export function tokenizeForBm25(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const filtered = raw.filter((t) => !STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : raw;
}

export function buildSnippet(text: string, query: string, maxLength: number = 280): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;

  const terms = tokenizeForBm25(query);
  const lower = clean.toLowerCase();
  let matchIdx = -1;

  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1) {
      matchIdx = idx;
      break;
    }
  }

  if (matchIdx === -1) {
    return `${clean.slice(0, maxLength - 3).trim()}...`;
  }

  const half = Math.floor(maxLength / 2);
  const start = Math.max(0, matchIdx - half);
  const end = Math.min(clean.length, start + maxLength);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < clean.length ? '...' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

export function bm25Search(
  chunks: ChunkRow[],
  query: string,
  limit: number = 10
): SearchResultItem[] {
  if (chunks.length === 0 || !query.trim()) return [];

  const queryTerms = Array.from(new Set(tokenizeForBm25(query)));
  if (queryTerms.length === 0) return [];

  const docTokens = chunks.map((c) => tokenizeForBm25(c.text));
  const N = chunks.length;
  const avgdl = docTokens.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, N);

  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const toks of docTokens) {
      if (toks.includes(term)) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored: SearchResultItem[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const toks = docTokens[i];
    const dl = toks.length;
    if (dl === 0) continue;

    const tfMap = new Map<string, number>();
    for (const t of toks) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
    }

    let score = 0;
    for (const term of queryTerms) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
      const numerator = tf * (k1 + 1);
      const denominator = tf + k1 * (1 - b + b * (dl / Math.max(1, avgdl)));
      score += idf * (numerator / denominator);
    }

    if (score > 0) {
      const chunk = chunks[i];
      scored.push({
        chunk_id: chunk.id,
        document_id: chunk.document_id,
        filename: chunk.filename,
        page_number: chunk.page_number,
        section_title: chunk.section_title,
        chunk_index: chunk.chunk_index,
        snippet: buildSnippet(chunk.text, query),
        text: chunk.text,
        score: Number(score.toFixed(4)),
        bm25_score: Number(score.toFixed(4)),
        method: 'keyword',
      });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score);
  return scored.slice(0, limit);
}

export async function semanticSearch(
  chunks: ChunkRow[],
  query: string,
  limit: number = 10,
  threshold: number = 0.25
): Promise<SearchResultItem[]> {
  if (chunks.length === 0 || !query.trim()) return [];

  const models = Array.from(new Set(chunks.map((c) => c.embedding_model)));
  const queryVecByModel = new Map<string, number[]>();

  for (const model of models) {
    const res = await embedTexts([query], model);
    if (res.embeddings[0]) {
      queryVecByModel.set(res.model, res.embeddings[0]);
      if (res.model !== model) {
        // Fallback occurred; ensure we don't mismatch dimensions
        queryVecByModel.set(model, []);
      }
    }
  }

  const scored: SearchResultItem[] = [];
  for (const chunk of chunks) {
    const qVec = queryVecByModel.get(chunk.embedding_model);
    if (!qVec || qVec.length === 0) continue;
    const chunkVec = bufferToFloat32(chunk.embedding);
    if (chunkVec.length !== qVec.length) continue;

    const sim = cosineSimilarity(qVec, chunkVec);
    if (sim >= threshold) {
      scored.push({
        chunk_id: chunk.id,
        document_id: chunk.document_id,
        filename: chunk.filename,
        page_number: chunk.page_number,
        section_title: chunk.section_title,
        chunk_index: chunk.chunk_index,
        snippet: buildSnippet(chunk.text, query),
        text: chunk.text,
        score: Number(sim.toFixed(4)),
        semantic_score: Number(sim.toFixed(4)),
        method: 'semantic',
      });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score);
  return scored.slice(0, limit);
}

export async function hybridSearch(
  chunks: ChunkRow[],
  query: string,
  limit: number = 10,
  threshold: number = 0.15
): Promise<SearchResultItem[]> {
  if (chunks.length === 0 || !query.trim()) return [];

  const poolSize = Math.max(limit * 3, 25);
  const bm25Results = bm25Search(chunks, query, poolSize);
  const semanticResults = await semanticSearch(chunks, query, poolSize, threshold);

  const rrfK = 60;
  const merged = new Map<
    string,
    {
      item: SearchResultItem;
      rrfScore: number;
      bm25Score?: number;
      semanticScore?: number;
    }
  >();

  bm25Results.forEach((item, rank) => {
    const rrf = 1 / (rrfK + rank + 1);
    merged.set(item.chunk_id, {
      item,
      rrfScore: rrf,
      bm25Score: item.bm25_score,
    });
  });

  semanticResults.forEach((item, rank) => {
    const rrf = 1 / (rrfK + rank + 1);
    const existing = merged.get(item.chunk_id);
    if (existing) {
      existing.rrfScore += rrf;
      existing.semanticScore = item.semantic_score;
    } else {
      merged.set(item.chunk_id, {
        item,
        rrfScore: rrf,
        semanticScore: item.semantic_score,
      });
    }
  });

  const combined: SearchResultItem[] = Array.from(merged.values()).map((entry) => ({
    ...entry.item,
    score: Number(entry.rrfScore.toFixed(5)),
    bm25_score: entry.bm25Score,
    semantic_score: entry.semanticScore,
    method: 'hybrid' as SearchMode,
  }));

  combined.sort((a, bItem) => bItem.score - a.score);
  return combined.slice(0, limit);
}
