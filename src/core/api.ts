// CodeScope AI v2.0 - Standalone REST API
// Can be used by any IDE or company to integrate CodeScope

import { Indexer } from '../indexer';
import { RetrievalEngineV2 } from '../retrievalEngineV2';
import { IndexStore } from '../indexStore';
import { InMemoryVectorStore, VectorStoreConfig } from '../vectorStore';
import { GraphStore } from '../graphStore';
import { EmbeddingService } from '../embedder';
import { ResultItemV2 } from '../types-v2';

export interface CodeScopeConfig {
    workspacePath: string;
    dbPath: string;
    enableSemantic?: boolean;
    enableGraph?: boolean;
}

export interface SearchRequest {
    query: string;
    limit?: number;
    enableSemantic?: boolean;
    enableGraph?: boolean;
}

export interface SearchResponse {
    results: ResultItemV2[];
    query: string;
    count: number;
    queryType: string;
    confidence: number;
}

/**
 * Standalone CodeScope API - IDE-agnostic
 * Can be used by any IDE, web app, or company
 */
export class CodeScopeAPI {
    private indexer: Indexer;
    private retrievalEngine: RetrievalEngineV2;
    private indexStore: IndexStore;
    private vectorStore: InMemoryVectorStore;
    private graphStore: GraphStore;
    private embeddingService: EmbeddingService;
    private config: CodeScopeConfig;

    constructor(config: CodeScopeConfig) {
        this.config = config;
        
        // Initialize core components (no VS Code dependencies)
        this.indexStore = new IndexStore(config.dbPath);
        this.vectorStore = new InMemoryVectorStore({ 
            dimension: 384, 
            similarity_threshold: 0.3 
        } as VectorStoreConfig);
        this.graphStore = new GraphStore(this.indexStore);
        this.embeddingService = new EmbeddingService();
        
        this.indexer = new Indexer(this.indexStore, config.workspacePath);
        this.retrievalEngine = new RetrievalEngineV2(
            this.indexStore,
            this.vectorStore,
            this.graphStore,
            this.embeddingService
        );
    }

    /**
     * Initialize and index workspace
     */
    async initialize(): Promise<void> {
        await this.indexStore.initPromise;
        // Index workspace if needed
    }

    /**
     * Search codebase
     */
    async search(request: SearchRequest): Promise<SearchResponse> {
        const results = await this.retrievalEngine.hybridSearch(request.query, {
            enableSemantic: request.enableSemantic ?? this.config.enableSemantic ?? true,
            enableGraph: request.enableGraph ?? this.config.enableGraph ?? true,
            limit: request.limit || 20
        });

        // Calculate confidence
        const confidence = results.length > 0 
            ? results[0].score 
            : 0;

        // Detect query type
        const queryType = this.detectQueryType(request.query, results);

        return {
            results,
            query: request.query,
            count: results.length,
            queryType,
            confidence
        };
    }

    /**
     * Index a file
     */
    async indexFile(filePath: string): Promise<void> {
        await this.indexer.indexFile(filePath);
    }

    /**
     * Index entire workspace
     */
    async indexWorkspace(): Promise<{ indexed: number; skipped: number }> {
        return await this.indexer.indexWorkspace();
    }

    /**
     * Get statistics
     */
    async getStats(): Promise<{
        fileCount: number;
        chunkCount: number;
        indexedFiles: number;
    }> {
        const fileCount = await this.indexStore.getFileCount();
        const vectorStats = await this.vectorStore.getStats();
        
        return {
            fileCount,
            chunkCount: vectorStats.chunkCount,
            indexedFiles: fileCount
        };
    }

    private detectQueryType(query: string, results: ResultItemV2[]): string {
        if (/if\s+\w+\s+then/i.test(query)) return 'causal';
        if (/^[A-Z][a-zA-Z0-9]*$/.test(query.trim())) return 'symbol';
        if (results.some(r => r.embedding_score && r.embedding_score > 0.6)) return 'semantic';
        if (results.some(r => r.graph_distance !== undefined)) return 'graph';
        return 'text';
    }
}

/**
 * Create CodeScope API instance
 * Use this in your IDE or application
 */
export async function createCodeScopeAPI(config: CodeScopeConfig): Promise<CodeScopeAPI> {
    const api = new CodeScopeAPI(config);
    await api.initialize();
    return api;
}

