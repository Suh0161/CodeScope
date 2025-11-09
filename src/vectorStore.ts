// CodeScope AI v2.0 - Vector Store for Semantic Search
// Provides interface for storing and searching code embeddings
// Currently uses in-memory storage, can be swapped for Qdrant/Milvus later

import { Chunk } from './types-v2';

export interface VectorSearchResult {
    chunk_id: string;
    score: number; // Cosine similarity score (0-1)
    chunk: Chunk;
}

export interface VectorStoreConfig {
    dimension: number; // Embedding dimension (e.g., 384, 768)
    similarity_threshold: number; // Minimum similarity to return (0-1)
}

/**
 * Vector store interface - can be implemented with different backends
 */
export interface IVectorStore {
    /**
     * Add or update a chunk with its embedding
     */
    addChunk(chunk: Chunk, embedding: number[]): Promise<void>;

    /**
     * Remove a chunk
     */
    removeChunk(chunkId: string): Promise<void>;

    /**
     * Search for similar chunks by embedding
     */
    search(queryEmbedding: number[], limit: number, threshold?: number): Promise<VectorSearchResult[]>;

    /**
     * Get chunk by ID
     */
    getChunk(chunkId: string): Promise<Chunk | null>;

    /**
     * Get all chunks for a file
     */
    getChunksForFile(filePath: string): Promise<Chunk[]>;

    /**
     * Clear all data
     */
    clear(): Promise<void>;

    /**
     * Get statistics
     */
    getStats(): Promise<{ chunkCount: number; dimension: number }>;
}

/**
 * In-memory vector store implementation
 * For production, replace with Qdrant/Milvus client
 */
export class InMemoryVectorStore implements IVectorStore {
    private chunks: Map<string, Chunk> = new Map();
    private embeddings: Map<string, number[]> = new Map();
    private config: VectorStoreConfig;

    constructor(config: VectorStoreConfig = { dimension: 384, similarity_threshold: 0.3 }) {
        this.config = config;
    }

    async addChunk(chunk: Chunk, embedding: number[]): Promise<void> {
        if (embedding.length !== this.config.dimension) {
            throw new Error(`Embedding dimension mismatch: expected ${this.config.dimension}, got ${embedding.length}`);
        }
        this.chunks.set(chunk.id, chunk);
        this.embeddings.set(chunk.id, embedding);
    }

    async removeChunk(chunkId: string): Promise<void> {
        this.chunks.delete(chunkId);
        this.embeddings.delete(chunkId);
    }

    async search(queryEmbedding: number[], limit: number, threshold?: number): Promise<VectorSearchResult[]> {
        const minThreshold = threshold ?? 0;
               const results: VectorSearchResult[] = [];

        for (const [chunkId, embedding] of this.embeddings.entries()) {
            const similarity = this.cosineSimilarity(queryEmbedding, embedding);
            
            if (similarity >= minThreshold) {
                const chunk = this.chunks.get(chunkId);
                if (chunk) {
                    results.push({
                        chunk_id: chunkId,
                        score: similarity,
                        chunk
                    });
                }
            }
        }

        // Sort by score descending and return top results
        return results
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
    }

    async getChunk(chunkId: string): Promise<Chunk | null> {
        return this.chunks.get(chunkId) || null;
    }

    async getChunksForFile(filePath: string): Promise<Chunk[]> {
        const chunks: Chunk[] = [];
        for (const chunk of this.chunks.values()) {
            if (chunk.file_path === filePath) {
                chunks.push(chunk);
            }
        }
        return chunks.sort((a, b) => a.start_line - b.start_line);
    }

    async clear(): Promise<void> {
        this.chunks.clear();
        this.embeddings.clear();
    }

    async getStats(): Promise<{ chunkCount: number; dimension: number }> {
        return {
            chunkCount: this.chunks.size,
            dimension: this.config.dimension
        };
    }

    /**
     * Calculate cosine similarity between two vectors
     */
    private cosineSimilarity(a: number[], b: number[]): number {
        if (a.length !== b.length) {
            throw new Error('Vectors must have same dimension');
        }

        let dotProduct = 0;
        let normA = 0;
        let normB = 0;

        for (let i = 0; i < a.length; i++) {
            dotProduct += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }

        const denominator = Math.sqrt(normA) * Math.sqrt(normB);
        if (denominator === 0) return 0;

        return dotProduct / denominator;
    }
}

