import path from "path";
import { describe, expect, it } from "vitest";
import {
  MAX_UPLOAD_SIZE_BYTES,
  resolveConfinedStoragePath,
  sanitizeFilename,
  validateUploadedFile,
} from "../src/server/services/documents/validation.ts";
import {
  cleanExtractedText,
  extractDocumentContent,
} from "../src/server/services/documents/extractor.ts";
import {
  chunkDocumentPages,
  estimateTokens,
} from "../src/server/services/documents/chunker.ts";

describe("Document Validation & Storage Security", () => {
  it("accepts valid TXT, Markdown, CSV, PDF, and DOCX files with valid signatures", () => {
    const txtResult = validateUploadedFile({
      originalname: "architecture-notes.txt",
      mimetype: "text/plain",
      size: 32,
      buffer: Buffer.from("Nami RAG architecture notes v2.0"),
    });
    expect(txtResult.extension).toBe(".txt");
    expect(txtResult.contentHash).toHaveLength(64);

    const pdfBuffer = Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      Buffer.from("sample pdf body"),
    ]);
    const pdfResult = validateUploadedFile({
      originalname: "report.pdf",
      mimetype: "application/pdf",
      size: pdfBuffer.length,
      buffer: pdfBuffer,
    });
    expect(pdfResult.extension).toBe(".pdf");

    const docxBuffer = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const docxResult = validateUploadedFile({
      originalname: "handbook.docx",
      mimetype:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      size: docxBuffer.length,
      buffer: docxBuffer,
    });
    expect(docxResult.extension).toBe(".docx");
  });

  it("rejects unsupported file extensions and dangerous file types", () => {
    for (const badName of ["payload.exe", "script.js", "page.html", "vector.svg"]) {
      expect(() =>
        validateUploadedFile({
          originalname: badName,
          mimetype: "text/plain",
          size: 20,
          buffer: Buffer.from("malicious content"),
        })
      ).toThrow(/Unsupported file type/i);
    }
  });

  it("rejects empty files and files exceeding MAX_UPLOAD_SIZE_BYTES", () => {
    expect(() =>
      validateUploadedFile({
        originalname: "empty.txt",
        mimetype: "text/plain",
        size: 0,
        buffer: Buffer.alloc(0),
      })
    ).toThrow(/empty/i);

    expect(() =>
      validateUploadedFile({
        originalname: "huge.txt",
        mimetype: "text/plain",
        size: MAX_UPLOAD_SIZE_BYTES + 1024,
        buffer: Buffer.from("stub"),
      })
    ).toThrow(/exceeds maximum/i);
  });

  it("rejects spoofed PDF and DOCX files with invalid magic bytes", () => {
    expect(() =>
      validateUploadedFile({
        originalname: "fake.pdf",
        mimetype: "application/pdf",
        size: 32,
        buffer: Buffer.from("<html><body>not a pdf</body></html>"),
      })
    ).toThrow(/Invalid PDF file signature/i);

    expect(() =>
      validateUploadedFile({
        originalname: "fake.docx",
        mimetype:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: 24,
        buffer: Buffer.from("NOT_A_ZIP_CONTAINER"),
      })
    ).toThrow(/Invalid DOCX file signature/i);
  });

  it("sanitizes path traversal attempts and confines storage paths inside baseDir", () => {
    const sanitized = sanitizeFilename("../../../etc/passwd");
    expect(sanitized).toBe("passwd");
    expect(sanitized).not.toContain("..");
    expect(sanitized).not.toContain("/");

    const baseDir = "/tmp/nami-test-uploads";
    const resolved = resolveConfinedStoragePath(
      baseDir,
      "../../secret/report.pdf"
    );
    expect(resolved.startsWith(path.resolve(baseDir) + path.sep)).toBe(true);
    expect(path.basename(resolved)).toBe("report.pdf");
  });
});

describe("Text Extraction & Overlap Chunking", () => {
  it("extracts and cleans TXT and Markdown content", async () => {
    const raw = "Heading 1\r\n\r\n\r\nParagraph with \u0000null bytes.   \nNext line.";
    expect(cleanExtractedText(raw)).toBe(
      "Heading 1\n\nParagraph with null bytes.\nNext line."
    );

    const extracted = await extractDocumentContent({
      buffer: Buffer.from("# Nami Guide\n\nSupports Telugu, Hindi, and English."),
      extension: ".md",
    });
    expect(extracted.pageCount).toBe(1);
    expect(extracted.ocrUsed).toBe(false);
    expect(extracted.fullText).toContain("Supports Telugu");
  });

  it("extracts structured rows from CSV including quoted commas", async () => {
    const csv = 'Name,Location,Role\n"Aarav, Jr.","Hyderabad, IN",Engineer\nMeera,Bengaluru,Architect';
    const extracted = await extractDocumentContent({
      buffer: Buffer.from(csv),
      extension: ".csv",
    });
    expect(extracted.fullText).toContain("Row 1: Name: Aarav, Jr. | Location: Hyderabad, IN | Role: Engineer");
    expect(extracted.fullText).toContain("Row 2: Name: Meera | Location: Bengaluru | Role: Architect");
  });

  it("chunks multi-page documents with overlap and preserves page metadata", () => {
    const page1Text = Array.from(
      { length: 25 },
      (_, i) => `Sentence number ${i + 1} explains vector indexing in PostgreSQL.`
    ).join(" ");
    const page2Text = "Page two discusses multilingual speech synthesis with Sarvam AI.";

    const chunks = chunkDocumentPages({
      pages: [
        { pageNumber: 1, text: page1Text },
        { pageNumber: 2, text: page2Text },
      ],
      filename: "system-design.pdf",
      mimeType: "application/pdf",
      ocrUsed: false,
      config: { chunkSize: 300, chunkOverlap: 60 },
    });

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks[0].chunkIndex).toBe(0);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[0].metadata.filename).toBe("system-design.pdf");
    expect(chunks[0].tokenEstimate).toBe(estimateTokens(chunks[0].content));

    // Verify overlap exists between consecutive page-1 chunks
    const firstEndSnippet = chunks[0].content.slice(-30).trim();
    expect(chunks[1].content.includes(firstEndSnippet.slice(-15))).toBe(true);

    // Last chunk should belong to page 2
    const lastChunk = chunks[chunks.length - 1];
    expect(lastChunk.pageNumber).toBe(2);
    expect(lastChunk.content).toContain("Sarvam AI");
  });
});
