// CodeScope AI v2.0 - Enhanced Hybrid Retrieval Engine
// Combines lexical, structural, semantic, and graph-based search

import { IndexStore } from './indexStore';
import { ResultItem } from './types';
import { ResultItemV2, GraphView } from './types-v2';
import { IVectorStore, VectorSearchResult } from './vectorStore';
import { IGraphStore } from './graphStore';
import { EmbeddingService } from './embedder';
import { Heuristics } from './heuristics';
import { RelationshipAnalyzer } from './relationshipAnalyzer';

export interface HybridSearchOptions {
    enableSemantic?: boolean;
    enableGraph?: boolean;
    semanticWeight?: number; // 0-1, weight for semantic results
    graphWeight?: number; // 0-1, weight for graph-based results
    lexicalWeight?: number; // 0-1, weight for lexical results
    limit?: number;
}

export class RetrievalEngineV2 {
    private indexStore: IndexStore;
    private vectorStore: IVectorStore;
    private graphStore: IGraphStore;
    private embeddingService: EmbeddingService;
    private heuristics: Heuristics;
    private relationshipAnalyzer: RelationshipAnalyzer;

    constructor(
        indexStore: IndexStore,
        vectorStore: IVectorStore,
        graphStore: IGraphStore,
        embeddingService: EmbeddingService
    ) {
        this.indexStore = indexStore;
        this.vectorStore = vectorStore;
        this.graphStore = graphStore;
        this.embeddingService = embeddingService;
        this.heuristics = new Heuristics();
        this.relationshipAnalyzer = new RelationshipAnalyzer(indexStore);
    }

    /**
     * Hybrid search combining all search methods
     */
    async hybridSearch(
        query: string,
        options: HybridSearchOptions = {}
    ): Promise<ResultItemV2[]> {
        const {
            enableSemantic = true,
            enableGraph = true,
            semanticWeight = 0.4,
            graphWeight = 0.3,
            lexicalWeight = 0.3,
            limit = 20
        } = options;

        const results: Map<string, ResultItemV2> = new Map();

        // 1. Lexical search (fast, exact matches)
        const lexicalResults = await this.lexicalSearch(query);
        for (const result of lexicalResults) {
            const key = `${result.file_path}:${result.line}`;
            if (!results.has(key)) {
                results.set(key, {
                    ...result,
                    embedding_score: 0,
                    graph_distance: undefined
                });
            }
        }

        // 2. Semantic search (if enabled)
        if (enableSemantic) {
            const semanticResults = await this.semanticSearch(query, limit * 2);
            for (const result of semanticResults) {
                const key = `${result.file_path}:${result.line}`;
                const existing = results.get(key);
                if (existing) {
                    existing.embedding_score = result.embedding_score;
                    existing.score = existing.score * lexicalWeight + result.score * semanticWeight;
                } else {
                    results.set(key, result);
                }
            }
        }

        // 3. Graph-based search (if enabled)
        if (enableGraph) {
            const graphResults = await this.graphSearch(query);
            for (const result of graphResults) {
                const key = `${result.file_path}:${result.line}`;
                const existing = results.get(key);
                if (existing) {
                    existing.graph_distance = result.graph_distance;
                    existing.score = existing.score + result.score * graphWeight;
                } else {
                    results.set(key, result);
                }
            }
        }

        // 4. Combine and re-rank
        const finalResults = Array.from(results.values())
            .sort((a, b) => {
                // Combined score with all factors
                const scoreA = this.calculateFinalScore(a, semanticWeight, graphWeight, lexicalWeight);
                const scoreB = this.calculateFinalScore(b, semanticWeight, graphWeight, lexicalWeight);
                return scoreB - scoreA;
            })
            .slice(0, limit);

        return finalResults;
    }

    /**
     * Lexical search (symbol names, text matching)
     */
    private async lexicalSearch(query: string): Promise<ResultItem[]> {
        // Use existing retrieval engine methods
        const symbolResults = await this.indexStore.searchSymbols(query, 20);
        const usageResults = await this.indexStore.findUsages(query);
        const textResults = await this.indexStore.deepTextSearch(query, 20);

        return [...symbolResults, ...usageResults, ...textResults];
    }

    /**
     * Semantic search using embeddings
     */
    private async semanticSearch(query: string, limit: number): Promise<ResultItemV2[]> {
        try {
            // Generate query embedding
            const queryEmbedding = await this.embeddingService.embedQuery(query);

            // Search vector store
            const vectorResults = await this.vectorStore.search(queryEmbedding, limit, 0.3);

            // Convert to ResultItemV2
            const results: ResultItemV2[] = [];
            for (const vectorResult of vectorResults) {
                const chunk = vectorResult.chunk;
                results.push({
                    type: 'related',
                    symbol: chunk.symbol_name || 'chunk',
                    file_path: chunk.file_path,
                    line: chunk.start_line,
                    score: vectorResult.score,
                    reason: `Semantic match: ${chunk.content.substring(0, 100)}...`,
                    embedding_score: vectorResult.score,
                    chunk_id: chunk.id,
                    context: chunk.content,
                    tags: chunk.metadata?.tags
                });
            }

            return results;
        } catch (error) {
            console.warn('Semantic search failed:', error);
            return [];
        }
    }

    /**
     * Graph-based search (find related symbols through relationships)
     */
    private async graphSearch(query: string): Promise<ResultItemV2[]> {
        try {
            // First, find symbols matching the query
            const symbolResults = await this.indexStore.searchSymbols(query, 5);
            if (symbolResults.length === 0) return [];

            const results: ResultItemV2[] = [];

            // For each matching symbol, find related symbols in the graph
            for (const symbolResult of symbolResults) {
                const symbolName = symbolResult.symbol;
                const neighbors = await this.graphStore.getNeighbors(symbolName);

                for (const neighbor of neighbors) {
                    // Get symbol info
                    const symbolInfo = await this.indexStore.getSymbolInfo(neighbor.name);
                    if (symbolInfo) {
                        const distance = await this.calculateGraphDistance(symbolName, neighbor.name);
                        results.push({
                            type: 'related',
                            symbol: neighbor.name,
                            file_path: symbolInfo.file_path,
                            line: symbolInfo.start_line,
                            score: 0.7 / (distance + 1), // Closer = higher score
                            reason: `Graph relationship from ${symbolName}`,
                            graph_distance: distance,
                            tags: neighbor.metadata?.fan_in && neighbor.metadata.fan_in > 10 
                                ? ['high-fan-in'] 
                                : []
                        });
                    }
                }
            }

            return results;
        } catch (error) {
            console.warn('Graph search failed:', error);
            return [];
        }
    }

    /**
     * Calculate graph distance between two symbols
     */
    private async calculateGraphDistance(sourceId: string, targetId: string): Promise<number> {
        // Simple BFS to find shortest path
        const queue: Array<{ nodeId: string; distance: number }> = [{ nodeId: sourceId, distance: 0 }];
        const visited = new Set<string>();
        const maxDepth = 5;

        while (queue.length > 0) {
            const { nodeId, distance } = queue.shift()!;
            if (visited.has(nodeId) || distance > maxDepth) continue;
            visited.add(nodeId);

            if (nodeId === targetId) {
                return distance;
            }

            const neighbors = await this.graphStore.getNeighbors(nodeId);
            for (const neighbor of neighbors) {
                if (!visited.has(neighbor.id)) {
                    queue.push({ nodeId: neighbor.id, distance: distance + 1 });
                }
            }
        }

        return maxDepth + 1; // Not found or too far
    }

    /**
     * Calculate final score combining all factors
     */
    private calculateFinalScore(
        result: ResultItemV2,
        semanticWeight: number,
        graphWeight: number,
        lexicalWeight: number
    ): number {
        let score = result.score * lexicalWeight;

        if (result.embedding_score !== undefined) {
            score += result.embedding_score * semanticWeight;
        }

        if (result.graph_distance !== undefined) {
            // Closer = higher score
            const graphScore = 1 / (result.graph_distance + 1);
            score += graphScore * graphWeight;
        }

        // Boost for tags
        if (result.tags?.includes('high-fan-in') || result.tags?.includes('core-module')) {
            score *= 1.2;
        }

        return score;
    }

    /**
     * Get graph visualization for a symbol
     */
    async getGraphView(symbolName: string, depth: number = 2): Promise<GraphView> {
        return await this.graphStore.getGraphView(symbolName, depth);
    }

    /**
     * Natural language query with automatic method selection
     */
    async naturalLanguageSearch(query: string): Promise<ResultItemV2[]> {
        // Detect query type
        if (this.isCausalQuestion(query)) {
            return await this.handleCausalQuery(query);
        }

        // Use hybrid search
        return await this.hybridSearch(query, {
            enableSemantic: true,
            enableGraph: true,
            limit: 20
        });
    }

    private isCausalQuestion(query: string): boolean {
        return /if\s+\w+\s+then/i.test(query) || 
               /what\s+happens\s+(?:when|if)/i.test(query);
    }

    private async handleCausalQuery(query: string): Promise<ResultItemV2[]> {
        // Use relationship analyzer for causal queries
        const causalResult = await this.relationshipAnalyzer.answerCausalQuestion(query);
        
        const results: ResultItemV2[] = [];
        for (const item of causalResult.relatedCode) {
            results.push({
                ...item,
                embedding_score: 0.8,
                tags: ['causal-chain']
            });
        }

        return results;
    }
}

