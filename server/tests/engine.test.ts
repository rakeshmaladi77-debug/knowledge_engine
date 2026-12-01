import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { createApp } from '../app.ts';
import {
  chunkSections,
  extractDocumentContent,
  resolveSafeStoragePath,
  validateUploadFile,
} from '../documentProcessor.ts';
import { cosineSimilarity, embedTexts } from '../embeddings.ts';
import { buildRagPrompt, INSUFFICIENT_INFO_RESPONSE, runRagPipeline } from '../rag.ts';

function createMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function createMinimalDocxBuffer(heading: string, body: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${heading}</w:t></w:r></w:p>
    <w:p><w:r><w:t>${body}</w:t></w:r></w:p>
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('Enterprise Knowledge Engine end-to-end integration suite', async (t) => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eke-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const uploadDir = path.join(tmpDir, 'uploads');

  const { app, db } = createApp({ dbPath, uploadDir, rateLimitMax: 100 });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  await t.test('1. Backend health check returns healthy status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'healthy');
    assert.equal(typeof body.uptimeSeconds, 'number');
  });

  await t.test('2. Path traversal protection and file validation reject unsafe inputs', () => {
    assert.throws(() => validateUploadFile('malware.exe', 'application/octet-stream', 1024));
    assert.throws(() => validateUploadFile('empty.txt', 'text/plain', 0));
    const safePath = resolveSafeStoragePath(uploadDir, '../../etc/passwd');
    assert.ok(safePath.startsWith(path.resolve(uploadDir) + path.sep));
  });

  await t.test('3. PDF text extraction preserves page numbers', async () => {
    const pdfBuf = createMinimalPdfBuffer('Annual leave policy provides 22 paid vacation days.');
    const extracted = await extractDocumentContent(pdfBuf, 'pdf');
    assert.equal(extracted.pageCount, 1);
    assert.equal(extracted.sections[0].pageNumber, 1);
    assert.match(extracted.fullText, /22 paid vacation days/i);
  });

  await t.test('4. DOCX text extraction preserves headings and body text', async () => {
    const docxBuf = await createMinimalDocxBuffer(
      'Security Policy',
      'All production deployments require multi-factor authentication and hardware security keys.'
    );
    const extracted = await extractDocumentContent(docxBuf, 'docx');
    assert.match(extracted.fullText, /multi-factor authentication/i);
    assert.equal(extracted.sections[0].sectionTitle, 'Security Policy');
  });

  await t.test('5. Text chunking and deterministic embedding generation', async () => {
    const longText = Array.from({ length: 300 }, (_, i) => `enterprise_term_${i}`).join(' ');
    const chunks = chunkSections(
      [{ pageNumber: 3, sectionTitle: 'Governance', text: longText }],
      120,
      30
    );
    assert.ok(chunks.length >= 2);
    assert.equal(chunks[0].pageNumber, 3);

    const embRes = await embedTexts([chunks[0].text, chunks[1].text], 'local-hash-384');
    assert.equal(embRes.embeddings.length, 2);
    const selfSim = cosineSimilarity(embRes.embeddings[0], embRes.embeddings[0]);
    assert.ok(Math.abs(selfSim - 1) < 0.001);
  });

  let uploadedPdfId = '';

  await t.test('6. Valid PDF & Markdown uploads index chunks in SQLite vector store', async () => {
    const pdfBuf = createMinimalPdfBuffer(
      'Employee handbook: full-time staff receive 24 days of annual PTO and parental leave.'
    );
    const form = new FormData();
    form.append('category', 'HR Policy');
    form.append('files', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'Employee_Handbook.pdf');
    form.append(
      'files',
      new Blob(
        [
          '# Incident Response Playbook\n\nSeverity 1 security incidents must be escalated within 15 minutes to the SOC.',
        ],
        { type: 'text/markdown' }
      ),
      'Incident_Playbook.md'
    );

    const res = await fetch(`${baseUrl}/api/documents/upload`, { method: 'POST', body: form });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.documents.length, 2);
    assert.equal(body.documents[0].processing_status, 'completed');
    assert.ok(body.documents[0].total_chunks >= 1);
    uploadedPdfId = body.documents[0].id;

    // Duplicate upload rejection
    const dupForm = new FormData();
    dupForm.append('files', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'Employee_Handbook.pdf');
    const dupRes = await fetch(`${baseUrl}/api/documents/upload`, { method: 'POST', body: dupForm });
    assert.equal(dupRes.status, 400);

    // SQLite vector chunks exist
    const allChunks = db.getAllChunks();
    assert.ok(allChunks.length >= 2);
    assert.ok(allChunks[0].embedding.byteLength > 0);
  });

  await t.test('7. Invalid file upload via API returns 400 error', async () => {
    const form = new FormData();
    form.append('files', new Blob(['invalid binary'], { type: 'application/octet-stream' }), 'script.exe');
    const res = await fetch(`${baseUrl}/api/documents/upload`, { method: 'POST', body: form });
    assert.equal(res.status, 400);
  });

  await t.test('8. BM25 keyword search, semantic search, and hybrid RRF retrieval work', async () => {
    const kwRes = await fetch(`${baseUrl}/api/search/keyword`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'parental leave vacation PTO', limit: 5 }),
    });
    assert.equal(kwRes.status, 200);
    const kwBody = await kwRes.json();
    assert.ok(kwBody.results.length >= 1);
    assert.equal(kwBody.results[0].filename, 'Employee_Handbook.pdf');
    assert.equal(kwBody.results[0].page_number, 1);

    const semRes = await fetch(`${baseUrl}/api/search/semantic`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'security incident escalation SOC', limit: 5, threshold: 0.05 }),
    });
    assert.equal(semRes.status, 200);
    const semBody = await semRes.json();
    assert.ok(semBody.results.length >= 1);

    const hybRes = await fetch(`${baseUrl}/api/search/hybrid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Severity 1 security incidents 15 minutes', limit: 5, threshold: 0.05 }),
    });
    assert.equal(hybRes.status, 200);
    const hybBody = await hybRes.json();
    assert.ok(hybBody.results.length >= 1);
    assert.equal(hybBody.results[0].method, 'hybrid');
  });

  await t.test('9. Conversation CRUD storage works in SQLite', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'HR Benefits Inquiry' }),
    });
    assert.equal(createRes.status, 201);
    const conv = await createRes.json();

    db.addMessage({
      conversationId: conv.id,
      role: 'user',
      content: 'How many PTO days do employees get?',
    });
    db.addMessage({
      conversationId: conv.id,
      role: 'assistant',
      content: 'Full-time staff receive 24 days of annual PTO [1].',
      citations: [
        {
          index: 1,
          chunk_id: 'c1',
          document_id: uploadedPdfId,
          filename: 'Employee_Handbook.pdf',
          page_number: 1,
          section_title: 'Page 1',
          snippet: 'full-time staff receive 24 days of annual PTO',
          score: 0.032,
        },
      ],
      modelUsed: 'gemini-4-hydrogen',
    });

    const getRes = await fetch(`${baseUrl}/api/conversations/${conv.id}`);
    assert.equal(getRes.status, 200);
    const detail = await getRes.json();
    assert.equal(detail.messages.length, 2);
    assert.equal(detail.messages[1].citations[0].filename, 'Employee_Handbook.pdf');
    assert.equal(detail.messages[1].citations[0].page_number, 1);

    const delRes = await fetch(`${baseUrl}/api/conversations/${conv.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  await t.test('10. Missing GEMINI_API_KEY returns clear 503 while search continues working', async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const chatRes = await fetch(`${baseUrl}/api/chat/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'How many PTO days are provided?' }),
      });
      assert.equal(chatRes.status, 503);
      const body = await chatRes.json();
      assert.match(body.error, /GEMINI_API_KEY/i);
      assert.equal(body.code, 'GEMINI_NOT_CONFIGURED');

      // Verify RAG prompt construction and empty corpus guard
      const prompt = buildRagPrompt('What is the PTO policy?', [
        {
          index: 1,
          filename: 'Employee_Handbook.pdf',
          pageNumber: 1,
          sectionTitle: 'Page 1',
          text: '24 days of annual PTO',
        },
      ]);
      assert.match(prompt, /<retrieved_document_context>/);
      assert.match(prompt, /Employee_Handbook\.pdf/);
      assert.equal(
        INSUFFICIENT_INFO_RESPONSE,
        'I could not find sufficient information in the uploaded documents to answer this question.'
      );
    } finally {
      if (originalKey !== undefined) {
        process.env.GEMINI_API_KEY = originalKey;
      }
    }
  });

  await t.test('11. Live Gemini RAG check when GEMINI_API_KEY is available', async (subtest) => {
    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
      subtest.skip('GEMINI_API_KEY not configured in test environment');
      return;
    }
    const result = await runRagPipeline(db, 'How many days of annual PTO do full-time staff receive?');
    assert.match(result.answer, /24/);
    assert.ok(result.citations.length >= 1);
    assert.equal(result.citations[0].filename, 'Employee_Handbook.pdf');
  });

  await t.test('12. Document deletion removes SQLite records, vector chunks, and stored file', async () => {
    const detailBefore = db.getDocumentDetail(uploadedPdfId);
    assert.ok(detailBefore);
    const storedPath = db.getDocumentFilePath(uploadedPdfId)!;

    const delRes = await fetch(`${baseUrl}/api/documents/${uploadedPdfId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    assert.equal(db.getDocumentRecord(uploadedPdfId), null);
    assert.equal(
      db.getAllChunks().filter((c) => c.document_id === uploadedPdfId).length,
      0
    );
    await assert.rejects(() => fs.access(storedPath));
  });
});
