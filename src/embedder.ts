// CodeScope AI v2.0 - Embedding Generation
// Generates embeddings for code chunks and queries
// Currently uses a simple hash-based approach, can be swapped for CodeBERT/UniXcoder

import { Chunk } from './types-v2';

export interface EmbeddingModel {
    dimension: number;
    generateEmbedding(text: string): Promise<number[]>;
    generateEmbeddingBatch(texts: string[]): Promise<number[][]>;
}

/**
 * Simple embedding model using TF-IDF-like hashing
 * For production, replace with actual model (CodeBERT, UniXcoder, etc.)
 */
export class SimpleEmbeddingModel implements EmbeddingModel {
    public readonly dimension: number = 384;

    async generateEmbedding(text: string): Promise<number[]> {
        // Simple hash-based embedding for now
        // In production, use: transformers.js, @xenova/transformers, or API call
        const normalized = this.normalizeText(text);
        const embedding = new Array(this.dimension).fill(0);

        // Create features from text
        const words = normalized.split(/\s+/).filter(w => w.length > 2);
        const chars = normalized.split('');

        // Hash-based feature extraction
        for (let i = 0; i < this.dimension; i++) {
            let value = 0;

            // Word-based features
            for (const word of words) {
                const hash = this.simpleHash(word + i);
                value += (hash % 100) / 100;
            }

            // Character n-gram features
            for (let j = 0; j < chars.length - 2; j++) {
                const trigram = chars.slice(j, j + 3).join('');
                const hash = this.simpleHash(trigram + i);
                value += (hash % 50) / 100;
            }

            // Normalize
            embedding[i] = value / (words.length + chars.length);
        }

        // L2 normalization
        return this.normalizeVector(embedding);
    }

    async generateEmbeddingBatch(texts: string[]): Promise<number[][]> {
        return Promise.all(texts.map(text => this.generateEmbedding(text)));
    }

    private normalizeText(text: string): string {
        return text
            .toLowerCase()
            .replace(/[^\w\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    private simpleHash(str: string): number {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash; // Convert to 32-bit integer
        }
        return Math.abs(hash);
    }

    private normalizeVector(vector: number[]): number[] {
        const magnitude = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
        if (magnitude === 0) return vector;
        return vector.map(val => val / magnitude);
    }
}

/**
 * Embedding service - manages embedding generation for chunks and queries
 */
export class EmbeddingService {
    private model: EmbeddingModel;

    constructor(model?: EmbeddingModel) {
        this.model = model || new SimpleEmbeddingModel();
    }

    /**
     * Generate embedding for a code chunk
     */
    async embedChunk(chunk: Chunk): Promise<number[]> {
        // Combine chunk content with metadata for better embeddings
        const text = this.buildChunkText(chunk);
        return await this.model.generateEmbedding(text);
    }

    /**
     * Generate embedding for a search query
     */
    async embedQuery(query: string): Promise<number[]> {
        return await this.model.generateEmbedding(query);
    }

    /**
     * Generate embeddings for multiple chunks in batch
     */
    async embedChunks(chunks: Chunk[]): Promise<Map<string, number[]>> {
        const texts = chunks.map(chunk => this.buildChunkText(chunk));
        const embeddings = await this.model.generateEmbeddingBatch(texts);
        
        const result = new Map<string, number[]>();
        for (let i = 0; i < chunks.length; i++) {
            result.set(chunks[i].id, embeddings[i]);
        }
        return result;
    }

    /**
     * Build text representation of chunk for embedding
     */
    private buildChunkText(chunk: Chunk): string {
        const parts: string[] = [];

        // Add symbol name if available
        if (chunk.symbol_name) {
            parts.push(chunk.symbol_name);
        }

        // Add symbol kind
        if (chunk.symbol_kind) {
            parts.push(chunk.symbol_kind);
        }

        // Add content
        parts.push(chunk.content);

        // Add metadata tags
        if (chunk.metadata?.tags) {
            parts.push(...chunk.metadata.tags);
        }

        return parts.join(' ');
    }

    getDimension(): number {
        return this.model.dimension;
    }
}

