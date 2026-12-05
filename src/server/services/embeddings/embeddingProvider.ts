import { createGeminiClient } from "../llm/geminiProvider.ts";

export const EMBEDDING_DIMENSIONS = 768;

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  embedText(text: string): Promise<number[]>;
  embedBatch(texts: string[]): Promise<number[][]>;
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly model = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embedText(text: string): Promise<number[]> {
    const vectors = await this.embedBatch([text]);
    return vectors[0];
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const ai = createGeminiClient();
    const results: number[][] = [];

    // Process in batches of 16 to stay safely within payload/rate limits
    const batchSize = 16;
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await ai.models.embedContent({
        model: this.model,
        contents: batch,
        config: {
          outputDimensionality: this.dimensions,
        },
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error(
          `Embedding provider returned ${embeddings.length} vectors for ${batch.length} inputs.`
        );
      }

      for (const item of embeddings) {
        if (!item.values || item.values.length !== this.dimensions) {
          throw new Error(
            `Expected ${this.dimensions}-dimensional embedding, received ${item.values?.length ?? 0}.`
          );
        }
        results.push(item.values);
      }
    }

    return results;
  }
}

export const defaultEmbeddingProvider: EmbeddingProvider =
  new GeminiEmbeddingProvider();
