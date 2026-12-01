import { GoogleGenAI } from '@google/genai';

const LOCAL_DIM = 384;

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

export function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface EmbeddingBatchResult {
  model: string;
  embeddings: number[][];
}

/**
 * Deterministic 384-dimensional local dense vector embedding using signed feature hashing
 * over unigrams, bigrams, and character trigrams, L2-normalized for cosine similarity.
 * Used when GEMINI_API_KEY is not configured so document ingestion and semantic search
 * continue to operate deterministically.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(LOCAL_DIM);
  const cleaned = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const tokens = cleaned.split(/\s+/).filter((t) => t.length > 1);

  if (tokens.length === 0) {
    vec[0] = 1;
    return Array.from(vec);
  }

  const addFeature = (feat: string, weight: number) => {
    let h1 = 2166136261;
    let h2 = 0x811c9dc5;
    for (let i = 0; i < feat.length; i++) {
      const ch = feat.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 16777619);
      h2 ^= ch + (i << 1);
      h2 = Math.imul(h2, 16777619);
    }
    const idx = (h1 >>> 0) % LOCAL_DIM;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addFeature(`w:${tok}`, 1.0);
    if (i + 1 < tokens.length) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 0.75);
    }
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 3; j++) {
        addFeature(`c:${tok.slice(j, j + 3)}`, 0.35);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < LOCAL_DIM; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < LOCAL_DIM; i++) {
      vec[i] /= norm;
    }
  } else {
    vec[0] = 1;
  }

  return Array.from(vec);
}

export async function embedTexts(
  texts: string[],
  preferredModel?: string
): Promise<EmbeddingBatchResult> {
  if (texts.length === 0) {
    return {
      model: getGeminiApiKey() ? 'gemini-embedding-2' : 'local-hash-384',
      embeddings: [],
    };
  }

  if (preferredModel === 'local-hash-384') {
    return {
      model: 'local-hash-384',
      embeddings: texts.map((t) => computeLocalEmbedding(t)),
    };
  }

  const ai = createGeminiClient();
  if (ai) {
    try {
      const embeddings: number[][] = [];
      const batchSize = 32;
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize);
        const result = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: batch,
        });
        const batchEmbeddings = result.embeddings?.map((e) => e.values ?? []) ?? [];
        if (batchEmbeddings.length !== batch.length || batchEmbeddings.some((v) => v.length === 0)) {
          throw new Error('Incomplete embedding vector response from Gemini.');
        }
        embeddings.push(...batchEmbeddings);
      }
      return {
        model: 'gemini-embedding-2',
        embeddings,
      };
    } catch (err) {
      // If Gemini embedding fails (e.g. invalid key or offline sandbox), fall back cleanly to local embeddings
      // so document processing and search remain operational.
      console.warn(
        '[embeddings] Gemini embedding unavailable, using local dense vector embeddings:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return {
    model: 'local-hash-384',
    embeddings: texts.map((t) => computeLocalEmbedding(t)),
  };
}

export function cosineSimilarity(a: Float32Array | number[], b: Float32Array | number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function bufferToFloat32(buf: Buffer): Float32Array {
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}
