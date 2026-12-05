import crypto from "crypto";
import path from "path";

export const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".docx",
  ".txt",
  ".md",
  ".markdown",
  ".csv",
]);

export const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "text/csv",
  "application/csv",
  "application/octet-stream", // fallback when browser omits text/markdown MIME; extension still enforced
]);

export const MAX_UPLOAD_SIZE_BYTES =
  (Number(process.env.MAX_UPLOAD_SIZE_MB) || 15) * 1024 * 1024;

export interface ValidatedFile {
  safeFilename: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || "document.txt");
  const cleaned = base
    .replace(/[\0<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 180) || "document.txt";
}

export function resolveConfinedStoragePath(
  baseDir: string,
  relativeFilename: string
): string {
  const resolvedBase = path.resolve(baseDir);
  const safeName = sanitizeFilename(relativeFilename);
  const resolvedTarget = path.resolve(resolvedBase, safeName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error("Invalid file storage path.");
  }
  return resolvedTarget;
}

export function validateUploadedFile(input: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}): ValidatedFile {
  const safeFilename = sanitizeFilename(input.originalname);
  const extension = path.extname(safeFilename).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error(
      `Unsupported file type "${extension || "unknown"}". Allowed formats: PDF, DOCX, TXT, Markdown, CSV.`
    );
  }

  if (input.size <= 0 || !input.buffer || input.buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }

  if (input.size > MAX_UPLOAD_SIZE_BYTES) {
    const maxMb = Math.round(MAX_UPLOAD_SIZE_BYTES / (1024 * 1024));
    throw new Error(`File exceeds maximum allowed size of ${maxMb} MB.`);
  }

  const normalizedMime = (input.mimetype || "application/octet-stream")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new Error(`Unsupported MIME type "${normalizedMime}".`);
  }

  // Verify PDF magic header when extension is .pdf
  if (extension === ".pdf") {
    const header = input.buffer.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      throw new Error("Invalid PDF file signature.");
    }
  }

  // Verify ZIP magic header for DOCX (OOXML container)
  if (extension === ".docx") {
    if (input.buffer.length < 4 || input.buffer[0] !== 0x50 || input.buffer[1] !== 0x4b) {
      throw new Error("Invalid DOCX file signature.");
    }
  }

  const contentHash = crypto
    .createHash("sha256")
    .update(input.buffer)
    .digest("hex");

  return {
    safeFilename,
    extension,
    mimeType: normalizedMime,
    sizeBytes: input.size,
    contentHash,
  };
}
