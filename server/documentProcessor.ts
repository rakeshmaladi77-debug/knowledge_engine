import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';

export interface ExtractedSection {
  pageNumber: number | null;
  sectionTitle: string | null;
  text: string;
}

export interface ExtractedDocument {
  pageCount: number;
  fullText: string;
  sections: ExtractedSection[];
}

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number | null;
  sectionTitle: string | null;
  tokenCount: number;
  text: string;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/octet-stream', // Some OS/browsers send generic octet-stream for .md or .docx
]);

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export function validateUploadFile(originalName: string, mimeType: string, size: number): {
  ext: 'pdf' | 'docx' | 'txt' | 'md';
  safeName: string;
} {
  const baseName = path.basename(originalName).replace(/[^\w.\-() ]+/g, '_').trim();
  if (!baseName) {
    throw new Error('Invalid filename.');
  }

  const extWithDot = path.extname(baseName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extWithDot)) {
    throw new Error(
      `Unsupported file format "${extWithDot || 'unknown'}". Allowed formats: .pdf, .docx, .txt, .md`
    );
  }

  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
    throw new Error(`Unsupported MIME type "${mimeType}" for ${baseName}.`);
  }

  if (size <= 0) {
    throw new Error(`File "${baseName}" is empty (0 bytes).`);
  }

  if (size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`File "${baseName}" exceeds the 25 MB upload size limit.`);
  }

  return {
    ext: extWithDot.slice(1) as 'pdf' | 'docx' | 'txt' | 'md',
    safeName: baseName,
  };
}

export function resolveSafeStoragePath(uploadDir: string, storedFilename: string): string {
  const baseDir = path.resolve(uploadDir);
  const safeFile = path.basename(storedFilename);
  const resolved = path.resolve(baseDir, safeFile);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolved;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function cleanText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function estimateTokens(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.3));
}

export async function extractDocumentContent(
  buffer: Buffer,
  fileType: 'pdf' | 'docx' | 'txt' | 'md'
): Promise<ExtractedDocument> {
  if (fileType === 'pdf') {
    return extractPdf(buffer);
  }
  if (fileType === 'docx') {
    return extractDocx(buffer);
  }
  return extractPlainOrMarkdown(buffer, fileType === 'md');
}

async function extractPdf(buffer: Buffer): Promise<ExtractedDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const sections: ExtractedSection[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const textItem = item as { str: string; transform?: number[] };
      const y = Array.isArray(textItem.transform) ? Math.round(textItem.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = textItem.str;
      } else {
        currentLine += (currentLine && textItem.str ? ' ' : '') + textItem.str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = cleanText(lines.join('\n'));
    if (pageText.length > 0) {
      sections.push({
        pageNumber: pageNum,
        sectionTitle: `Page ${pageNum}`,
        text: pageText,
      });
    }
  }

  const fullText = sections.map((s) => `[Page ${s.pageNumber}]\n${s.text}`).join('\n\n');
  if (!cleanText(fullText)) {
    throw new Error('No extractable text found in PDF document (the file may be scanned or empty).');
  }

  return {
    pageCount,
    fullText,
    sections,
  };
}

async function extractDocx(buffer: Buffer): Promise<ExtractedDocument> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const rawResult = await mammoth.extractRawText({ buffer });
  const rawText = cleanText(rawResult.value);

  if (!rawText) {
    throw new Error('The Word (.docx) document contains no extractable text.');
  }

  const sections: ExtractedSection[] = [];
  const headingRegex = /<(h[1-4]|p|li)[^>]*>([\s\S]*?)<\/\1>/gi;
  let currentSection = 'Document Body';
  let bufferLines: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = headingRegex.exec(htmlResult.value)) !== null) {
    const tag = match[1].toLowerCase();
    const inner = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ')).trim();
    if (!inner) continue;

    if (tag.startsWith('h')) {
      if (bufferLines.length > 0) {
        sections.push({
          pageNumber: null,
          sectionTitle: currentSection,
          text: cleanText(bufferLines.join('\n')),
        });
        bufferLines = [];
      }
      currentSection = inner.slice(0, 120);
      bufferLines.push(inner);
    } else {
      bufferLines.push(inner);
    }
  }

  if (bufferLines.length > 0) {
    sections.push({
      pageNumber: null,
      sectionTitle: currentSection,
      text: cleanText(bufferLines.join('\n')),
    });
  }

  if (sections.length === 0) {
    sections.push({
      pageNumber: null,
      sectionTitle: 'Document Body',
      text: rawText,
    });
  }

  const approxPages = Math.max(1, Math.ceil(rawText.split(/\s+/).length / 450));
  return {
    pageCount: approxPages,
    fullText: rawText,
    sections,
  };
}

function extractPlainOrMarkdown(buffer: Buffer, isMarkdown: boolean): ExtractedDocument {
  const raw = cleanText(buffer.toString('utf8'));
  if (!raw) {
    throw new Error('The uploaded text document is empty.');
  }

  const sections: ExtractedSection[] = [];
  if (isMarkdown) {
    const lines = raw.split('\n');
    let currentTitle = 'Introduction';
    let currentLines: string[] = [];

    for (const line of lines) {
      const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
      if (headingMatch) {
        if (currentLines.length > 0) {
          const text = cleanText(currentLines.join('\n'));
          if (text) {
            sections.push({ pageNumber: null, sectionTitle: currentTitle, text });
          }
          currentLines = [];
        }
        currentTitle = headingMatch[1].trim().slice(0, 120);
        currentLines.push(headingMatch[1].trim());
      } else {
        currentLines.push(line);
      }
    }
    if (currentLines.length > 0) {
      const text = cleanText(currentLines.join('\n'));
      if (text) {
        sections.push({ pageNumber: null, sectionTitle: currentTitle, text });
      }
    }
  }

  if (sections.length === 0) {
    sections.push({
      pageNumber: null,
      sectionTitle: isMarkdown ? 'Document' : 'Plain Text',
      text: raw,
    });
  }

  const approxPages = Math.max(1, Math.ceil(raw.split(/\s+/).length / 450));
  return {
    pageCount: approxPages,
    fullText: raw,
    sections,
  };
}

export function chunkSections(
  sections: ExtractedSection[],
  chunkSizeTokens: number = 800,
  chunkOverlapTokens: number = 120
): TextChunk[] {
  const maxWords = Math.max(50, Math.floor(chunkSizeTokens / 1.3));
  const overlapWords = Math.max(0, Math.min(Math.floor(chunkOverlapTokens / 1.3), Math.floor(maxWords * 0.6)));
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const section of sections) {
    const paragraphs = section.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const wordsQueue: string[] = [];

    const flushSlice = (sliceWords: string[]) => {
      const text = sliceWords.join(' ').trim();
      if (!text) return;
      chunks.push({
        chunkIndex: chunkIndex++,
        pageNumber: section.pageNumber,
        sectionTitle: section.sectionTitle,
        tokenCount: estimateTokens(text),
        text,
      });
    };

    for (const para of paragraphs) {
      const paraWords = para.split(/\s+/).filter(Boolean);
      wordsQueue.push(...paraWords);

      while (wordsQueue.length >= maxWords) {
        const windowWords = wordsQueue.slice(0, maxWords);
        flushSlice(windowWords);
        const step = Math.max(1, maxWords - overlapWords);
        wordsQueue.splice(0, step);
      }
    }

    if (wordsQueue.length > 0) {
      flushSlice(wordsQueue);
    }
  }

  return chunks;
}

export async function removeStoredFile(uploadDir: string, filePath: string | null): Promise<void> {
  if (!filePath) return;
  try {
    const baseDir = path.resolve(uploadDir);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(baseDir + path.sep)) return;
    await fs.unlink(resolved);
  } catch {
    // Ignore if already removed
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}
