import type { ExtractedPage } from "./extractor.ts";
import type { ChunkMetadata } from "../../../db/schema.ts";

export interface ChunkingConfig {
  chunkSize: number;
  chunkOverlap: number;
}

export interface DocumentChunkDraft {
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
  tokenEstimate: number;
  metadata: ChunkMetadata;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function getDefaultChunkingConfig(): ChunkingConfig {
  const chunkSize = Math.max(
    200,
    Math.min(4000, Number(process.env.RAG_CHUNK_SIZE) || 1000)
  );
  const rawOverlap = Number(process.env.RAG_CHUNK_OVERLAP) || 200;
  const chunkOverlap = Math.max(0, Math.min(Math.floor(chunkSize / 2), rawOverlap));
  return { chunkSize, chunkOverlap };
}

function splitTextIntoChunks(
  text: string,
  chunkSize: number,
  chunkOverlap: number
): Array<{ content: string; charStart: number; charEnd: number }> {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) {
    return [{ content: normalized, charStart: 0, charEnd: normalized.length }];
  }

  const results: Array<{ content: string; charStart: number; charEnd: number }> = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + chunkSize, normalized.length);

    if (end < normalized.length) {
      const windowSlice = normalized.slice(start, end);
      const paragraphBreak = windowSlice.lastIndexOf("\n\n");
      const sentenceBreak = Math.max(
        windowSlice.lastIndexOf(". "),
        windowSlice.lastIndexOf("? "),
        windowSlice.lastIndexOf("! "),
        windowSlice.lastIndexOf("\n")
      );
      const spaceBreak = windowSlice.lastIndexOf(" ");

      const minBreak = Math.floor(chunkSize * 0.55);
      if (paragraphBreak >= minBreak) {
        end = start + paragraphBreak + 2;
      } else if (sentenceBreak >= minBreak) {
        end = start + sentenceBreak + 1;
      } else if (spaceBreak >= minBreak) {
        end = start + spaceBreak + 1;
      }
    }

    const slice = normalized.slice(start, end).trim();
    if (slice.length > 0) {
      results.push({
        content: slice,
        charStart: start,
        charEnd: end,
      });
    }

    if (end >= normalized.length) break;
    const nextStart = Math.max(start + 1, end - chunkOverlap);
    start = nextStart;
  }

  return results;
}

export function chunkDocumentPages(params: {
  pages: ExtractedPage[];
  filename: string;
  mimeType: string;
  ocrUsed: boolean;
  config?: Partial<ChunkingConfig>;
}): DocumentChunkDraft[] {
  const defaults = getDefaultChunkingConfig();
  const chunkSize = Math.max(200, params.config?.chunkSize ?? defaults.chunkSize);
  const chunkOverlap = Math.max(
    0,
    Math.min(
      Math.floor(chunkSize / 2),
      params.config?.chunkOverlap ?? defaults.chunkOverlap
    )
  );

  const chunks: DocumentChunkDraft[] = [];
  let globalIndex = 0;

  for (const page of params.pages) {
    const pieces = splitTextIntoChunks(page.text, chunkSize, chunkOverlap);
    for (const piece of pieces) {
      chunks.push({
        chunkIndex: globalIndex++,
        pageNumber: page.pageNumber,
        content: piece.content,
        tokenEstimate: estimateTokens(piece.content),
        metadata: {
          filename: params.filename,
          mimeType: params.mimeType,
          pageNumber: page.pageNumber,
          charStart: piece.charStart,
          charEnd: piece.charEnd,
          ocrUsed: params.ocrUsed,
        },
      });
    }
  }

  return chunks;
}
