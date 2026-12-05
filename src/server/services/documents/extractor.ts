import mammoth from "mammoth";
import { extractText } from "unpdf";
import { createGeminiClient } from "../llm/geminiProvider.ts";

export interface ExtractedPage {
  pageNumber: number | null;
  text: string;
}

export interface ExtractionResult {
  pages: ExtractedPage[];
  fullText: string;
  pageCount: number;
  ocrUsed: boolean;
}

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function formatCsvText(rawCsv: string): string {
  const lines = cleanExtractedText(rawCsv)
    .split("\n")
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return "";

  const headers = parseCsvLine(lines[0]);
  if (lines.length === 1) return headers.join(" | ");

  const rows: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const pairs = headers.map((h, idx) => `${h || `Col ${idx + 1}`}: ${cols[idx] ?? ""}`);
    rows.push(`Row ${i}: ${pairs.join(" | ")}`);
  }
  return rows.join("\n");
}

async function runGeminiPdfOcr(buffer: Buffer): Promise<ExtractedPage[]> {
  const ai = createGeminiClient();
  const base64Pdf = buffer.toString("base64");

  const response = await ai.models.generateContent({
    model: process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen",
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: "application/pdf",
            data: base64Pdf,
          },
        },
        {
          text: "Extract all readable text accurately from this scanned PDF document. Preserve headings, lists, and tables. Separate pages with a line containing exactly ---PAGE_BREAK---. Return only the extracted text without commentary.",
        },
      ],
    },
  });

  const text = cleanExtractedText(response.text ?? "");
  if (!text) return [];

  const splitPages = text
    .split(/---PAGE_BREAK---/g)
    .map((p) => cleanExtractedText(p))
    .filter((p) => p.length > 0);

  return splitPages.map((pageText, idx) => ({
    pageNumber: idx + 1,
    text: pageText,
  }));
}

export async function extractDocumentContent(input: {
  buffer: Buffer;
  extension: string;
}): Promise<ExtractionResult> {
  const ext = input.extension.toLowerCase();

  if (ext === ".pdf") {
    const parsed = await extractText(new Uint8Array(input.buffer), {
      mergePages: false,
    });

    const rawPages = Array.isArray(parsed.text)
      ? parsed.text
      : [String(parsed.text ?? "")];

    let pages: ExtractedPage[] = rawPages
      .map((pageText, idx) => ({
        pageNumber: idx + 1,
        text: cleanExtractedText(pageText),
      }))
      .filter((p) => p.text.length > 0);

    const totalChars = pages.reduce((acc, p) => acc + p.text.length, 0);
    let ocrUsed = false;

    // Fallback to Gemini multimodal OCR when PDF appears scanned or image-only
    if (totalChars < 40 && process.env.GEMINI_API_KEY) {
      const ocrPages = await runGeminiPdfOcr(input.buffer);
      if (ocrPages.length > 0) {
        pages = ocrPages;
        ocrUsed = true;
      }
    }

    const fullText = pages.map((p) => p.text).join("\n\n").trim();
    return {
      pages,
      fullText,
      pageCount: Math.max(parsed.totalPages || pages.length, pages.length),
      ocrUsed,
    };
  }

  if (ext === ".docx") {
    const result = await mammoth.extractRawText({ buffer: input.buffer });
    const cleaned = cleanExtractedText(result.value ?? "");
    const pages: ExtractedPage[] = cleaned
      ? [{ pageNumber: 1, text: cleaned }]
      : [];
    return {
      pages,
      fullText: cleaned,
      pageCount: pages.length,
      ocrUsed: false,
    };
  }

  if (ext === ".csv") {
    const raw = input.buffer.toString("utf-8");
    const formatted = formatCsvText(raw);
    const pages: ExtractedPage[] = formatted
      ? [{ pageNumber: 1, text: formatted }]
      : [];
    return {
      pages,
      fullText: formatted,
      pageCount: pages.length,
      ocrUsed: false,
    };
  }

  // .txt, .md, .markdown
  const cleaned = cleanExtractedText(input.buffer.toString("utf-8"));
  const pages: ExtractedPage[] = cleaned
    ? [{ pageNumber: 1, text: cleaned }]
    : [];
  return {
    pages,
    fullText: cleaned,
    pageCount: pages.length,
    ocrUsed: false,
  };
}
