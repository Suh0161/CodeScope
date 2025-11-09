// CodeScope AI v2.0 - Enhanced Agent API
// Makes CodeScope MUCH smarter for AI agents with semantic understanding

import { RetrievalEngineV2 } from './retrievalEngineV2';
import { Indexer } from './indexer';
import { ResultItemV2, GraphView } from './types-v2';
import { IGraphStore } from './graphStore';

/**
 * Enhanced Agent API V2 - Designed specifically for AI agents
 * Provides rich context, semantic understanding, and intelligent summaries
 */
export class CodeScopeAgentAPIV2 {
    private retrievalEngineV2: RetrievalEngineV2;
    private indexer: Indexer;
    private graphStore: IGraphStore;

    constructor(
        retrievalEngineV2: RetrievalEngineV2,
        indexer: Indexer,
        graphStore: IGraphStore
    ) {
        this.retrievalEngineV2 = retrievalEngineV2;
        this.indexer = indexer;
        this.graphStore = graphStore;
    }

    /**
     * Smart search for AI agents - returns rich context and explanations
     * This is MUCH smarter than v1.0 because it understands:
     * - Semantic meaning (not just exact matches)
     * - Code relationships (graph-based)
     * - Context and intent
     */
    async smartSearch(
        query: string,
        options?: {
            limit?: number;
            includeContext?: boolean;
            explainResults?: boolean;
        }
    ): Promise<{
        results: ResultItemV2[];
        summary: string;
        queryType: 'symbol' | 'causal' | 'pattern' | 'semantic' | 'graph';
        explanation: string; // Why these results are relevant
        confidence: number; // 0-1, how confident we are in results
        suggestedQueries?: string[]; // Related queries AI might want to try
    }> {
        const limit = options?.limit || 20;
        const includeContext = options?.includeContext ?? true;
        const explainResults = options?.explainResults ?? true;

        // Use hybrid search (lexical + semantic + graph)
        const results = await this.retrievalEngineV2.hybridSearch(query, {
            enableSemantic: true,
            enableGraph: true,
            limit: limit * 2 // Get more to filter
        });

        // Determine query type intelligently
        const queryType = this.detectQueryType(query, results);

        // Calculate confidence based on result quality
        const confidence = this.calculateConfidence(results);

        // Generate intelligent explanation for AI
        const explanation = explainResults
            ? this.generateExplanation(query, results, queryType, confidence)
            : '';

        // Generate summary with context
        const summary = this.generateIntelligentSummary(query, results, queryType, confidence);

        // Suggest related queries
        const suggestedQueries = this.suggestRelatedQueries(query, results);

        // Add context to results if requested
        const enrichedResults = includeContext
            ? await this.enrichResultsWithContext(results.slice(0, limit))
            : results.slice(0, limit);

        return {
            results: enrichedResults,
            summary,
            queryType,
            explanation,
            confidence,
            suggestedQueries
        };
    }

    /**
     * Answer "how does X work?" questions with full context
     * AI agents can use this to understand code flow
     */
    async explainHowItWorks(
        symbolOrQuery: string
    ): Promise<{
        explanation: string;
        codeFlow: Array<{
            step: number;
            symbol: string;
            file: string;
            line: number;
            whatItDoes: string;
            relationships: string[];
        }>;
        relatedComponents: ResultItemV2[];
        graphView?: GraphView;
    }> {
        // Find the symbol
        const results = await this.retrievalEngineV2.hybridSearch(symbolOrQuery, { limit: 5 });
        if (results.length === 0) {
            return {
                explanation: `Could not find "${symbolOrQuery}" in codebase.`,
                codeFlow: [],
                relatedComponents: []
            };
        }

        const mainSymbol = results[0].symbol;

        // Get graph view to understand relationships
        const graphView = await this.retrievalEngineV2.getGraphView(mainSymbol, 2);

        // Build code flow explanation
        const codeFlow = await this.buildCodeFlow(mainSymbol, graphView);

        // Get related components
        const relatedComponents = await this.retrievalEngineV2.hybridSearch(
            `related to ${mainSymbol}`,
            { limit: 10 }
        );

        // Generate explanation
        const explanation = this.generateHowItWorksExplanation(
            mainSymbol,
            codeFlow,
            relatedComponents
        );

        return {
            explanation,
            codeFlow,
            relatedComponents,
            graphView
        };
    }

    /**
     * Find "what calls X" or "what does X call" - perfect for AI understanding dependencies
     */
    async findDependencies(
        symbol: string,
        direction: 'incoming' | 'outgoing' | 'both' = 'both'
    ): Promise<{
        symbol: string;
        incoming: Array<{ symbol: string; relationship: string; file: string; line: number }>;
        outgoing: Array<{ symbol: string; relationship: string; file: string; line: number }>;
        summary: string;
    }> {
        const neighbors = await this.graphStore.getNeighbors(symbol);

        const incoming: Array<{ symbol: string; relationship: string; file: string; line: number }> = [];
        const outgoing: Array<{ symbol: string; relationship: string; file: string; line: number }> = [];

        for (const neighbor of neighbors) {
            const edges = await this.graphStore.getEdges(neighbor.id, symbol);
            const outEdges = await this.graphStore.getEdges(symbol, neighbor.id);

            for (const edge of edges) {
                const symbolInfo = await this.retrievalEngineV2['indexStore'].getSymbolInfo(neighbor.id);
                if (symbolInfo) {
                    incoming.push({
                        symbol: neighbor.id,
                        relationship: edge.relation_type,
                        file: symbolInfo.file_path,
                        line: symbolInfo.start_line
                    });
                }
            }

            for (const edge of outEdges) {
                const symbolInfo = await this.retrievalEngineV2['indexStore'].getSymbolInfo(neighbor.id);
                if (symbolInfo) {
                    outgoing.push({
                        symbol: neighbor.id,
                        relationship: edge.relation_type,
                        file: symbolInfo.file_path,
                        line: symbolInfo.start_line
                    });
                }
            }
        }

        const summary = this.generateDependencySummary(symbol, incoming, outgoing, direction);

        return {
            symbol,
            incoming: direction === 'incoming' || direction === 'both' ? incoming : [],
            outgoing: direction === 'outgoing' || direction === 'both' ? outgoing : [],
            summary
        };
    }

    /**
     * Semantic search - find code by meaning, not exact match
     * This is KEY for AI agents - they can ask "authentication logic" and find "loginHandler"
     */
    async semanticSearch(
        naturalLanguageQuery: string,
        options?: { limit?: number }
    ): Promise<{
        results: ResultItemV2[];
        explanation: string;
        semanticMatches: Array<{
            originalQuery: string;
            matchedCode: string;
            similarity: number;
            whyItMatches: string;
        }>;
    }> {
        const limit = options?.limit || 20;

        // Use semantic search from hybrid engine
        const results = await this.retrievalEngineV2.hybridSearch(naturalLanguageQuery, {
            enableSemantic: true,
            semanticWeight: 0.7, // Prioritize semantic
            lexicalWeight: 0.2,
            graphWeight: 0.1,
            limit
        });

        // Explain semantic matches
        const semanticMatches = results
            .filter(r => r.embedding_score && r.embedding_score > 0.5)
            .map(r => ({
                originalQuery: naturalLanguageQuery,
                matchedCode: r.symbol,
                similarity: r.embedding_score || 0,
                whyItMatches: this.explainSemanticMatch(naturalLanguageQuery, r)
            }));

        const explanation = this.generateSemanticExplanation(naturalLanguageQuery, semanticMatches);

        return {
            results,
            explanation,
            semanticMatches
        };
    }

    // Private helper methods

    private detectQueryType(query: string, results: ResultItemV2[]): 'symbol' | 'causal' | 'pattern' | 'semantic' | 'graph' {
        if (/if\s+\w+\s+then/i.test(query)) return 'causal';
        if (/^[A-Z][a-zA-Z0-9]*$/.test(query.trim())) return 'symbol'; // PascalCase = likely symbol
        if (results.some(r => r.embedding_score && r.embedding_score > 0.6)) return 'semantic';
        if (results.some(r => r.graph_distance !== undefined && r.graph_distance < 3)) return 'graph';
        return 'pattern';
    }

    private calculateConfidence(results: ResultItemV2[]): number {
        if (results.length === 0) return 0;

        // Average score of top results
        const topScores = results.slice(0, 5).map(r => r.score);
        const avgScore = topScores.reduce((a, b) => a + b, 0) / topScores.length;

        // Boost if we have semantic matches
        const hasSemantic = results.some(r => r.embedding_score && r.embedding_score > 0.5);
        const semanticBoost = hasSemantic ? 0.2 : 0;

        // Boost if we have graph relationships
        const hasGraph = results.some(r => r.graph_distance !== undefined);
        const graphBoost = hasGraph ? 0.1 : 0;

        return Math.min(1.0, avgScore + semanticBoost + graphBoost);
    }

    private generateExplanation(
        query: string,
        results: ResultItemV2[],
        queryType: string,
        confidence: number
    ): string {
        let explanation = `Found ${results.length} results for "${query}" using ${queryType} search. `;

        if (confidence > 0.7) {
            explanation += 'High confidence in results. ';
        } else if (confidence > 0.4) {
            explanation += 'Moderate confidence. ';
        } else {
            explanation += 'Lower confidence - consider refining query. ';
        }

        const semanticCount = results.filter(r => r.embedding_score && r.embedding_score > 0.5).length;
        const graphCount = results.filter(r => r.graph_distance !== undefined).length;

        if (semanticCount > 0) {
            explanation += `${semanticCount} results matched semantically (meaning-based, not exact text). `;
        }

        if (graphCount > 0) {
            explanation += `${graphCount} results found through code relationships. `;
        }

        explanation += `Top result: ${results[0]?.symbol} at ${results[0]?.file_path}:${results[0]?.line}`;

        return explanation;
    }

    private generateIntelligentSummary(
        query: string,
        results: ResultItemV2[],
        queryType: string,
        confidence: number
    ): string {
        const summary = `CodeScope v2.0 Search Results for "${query}"\n\n`;
        const typeSummary = `Query Type: ${queryType} | Confidence: ${(confidence * 100).toFixed(0)}%\n\n`;

        const topResults = results.slice(0, 5).map((r, i) => {
            let line = `${i + 1}. ${r.symbol} (${r.file_path}:${r.line})\n`;
            line += `   Score: ${r.score.toFixed(2)}`;
            if (r.embedding_score) line += ` | Semantic: ${r.embedding_score.toFixed(2)}`;
            if (r.graph_distance !== undefined) line += ` | Graph Distance: ${r.graph_distance}`;
            line += `\n   ${r.reason}\n`;
            return line;
        }).join('\n');

        return summary + typeSummary + topResults;
    }

    private suggestRelatedQueries(query: string, results: ResultItemV2[]): string[] {
        const suggestions: string[] = [];

        // Suggest related symbols
        const relatedSymbols = results
            .filter(r => r.type === 'related')
            .slice(0, 3)
            .map(r => r.symbol);

        for (const symbol of relatedSymbols) {
            suggestions.push(`Find usages of ${symbol}`);
            suggestions.push(`What calls ${symbol}?`);
        }

        // Suggest semantic variations
        if (results.some(r => r.embedding_score && r.embedding_score > 0.6)) {
            suggestions.push(`Find similar code to ${query}`);
        }

        return suggestions;
    }

    private async enrichResultsWithContext(results: ResultItemV2[]): Promise<ResultItemV2[]> {
        // Add more context to each result
        return results.map(result => ({
            ...result,
            context: result.context || `Code at ${result.file_path}:${result.line}`
        }));
    }

    private async buildCodeFlow(symbol: string, graphView: GraphView): Promise<Array<{
        step: number;
        symbol: string;
        file: string;
        line: number;
        whatItDoes: string;
        relationships: string[];
    }>> {
        const flow: Array<{
            step: number;
            symbol: string;
            file: string;
            line: number;
            whatItDoes: string;
            relationships: string[];
        }> = [];

        // Start with the main symbol
        const mainNode = graphView.nodes.find(n => n.id === symbol);
        if (mainNode) {
            flow.push({
                step: 0,
                symbol,
                file: mainNode.file_path || '',
                line: 1,
                whatItDoes: `Main component: ${symbol}`,
                relationships: graphView.edges
                    .filter(e => e.source_id === symbol)
                    .map(e => `${e.relation_type} ${e.target_id}`)
            });
        }

        // Add related components
        let step = 1;
        for (const edge of graphView.edges.slice(0, 5)) {
            const targetNode = graphView.nodes.find(n => n.id === edge.target_id);
            if (targetNode) {
                flow.push({
                    step: step++,
                    symbol: edge.target_id,
                    file: targetNode.file_path || '',
                    line: 1,
                    whatItDoes: `${symbol} ${edge.relation_type} ${edge.target_id}`,
                    relationships: [edge.relation_type]
                });
            }
        }

        return flow;
    }

    private generateHowItWorksExplanation(
        symbol: string,
        codeFlow: Array<any>,
        relatedComponents: ResultItemV2[]
    ): string {
        let explanation = `How ${symbol} works:\n\n`;

        for (const step of codeFlow) {
            explanation += `Step ${step.step}: ${step.whatItDoes}\n`;
            if (step.relationships.length > 0) {
                explanation += `  Relationships: ${step.relationships.join(', ')}\n`;
            }
            explanation += `  Location: ${step.file}:${step.line}\n\n`;
        }

        if (relatedComponents.length > 0) {
            explanation += `Related components (${relatedComponents.length}):\n`;
            relatedComponents.slice(0, 5).forEach(comp => {
                explanation += `- ${comp.symbol} (${comp.file_path}:${comp.line})\n`;
            });
        }

        return explanation;
    }

    private generateDependencySummary(
        symbol: string,
        incoming: Array<any>,
        outgoing: Array<any>,
        direction: string
    ): string {
        let summary = `Dependencies for ${symbol}:\n\n`;

        if (direction === 'incoming' || direction === 'both') {
            summary += `Incoming (${incoming.length}):\n`;
            incoming.slice(0, 5).forEach(dep => {
                summary += `  - ${dep.symbol} ${dep.relationship} ${symbol} (${dep.file}:${dep.line})\n`;
            });
            summary += '\n';
        }

        if (direction === 'outgoing' || direction === 'both') {
            summary += `Outgoing (${outgoing.length}):\n`;
            outgoing.slice(0, 5).forEach(dep => {
                summary += `  - ${symbol} ${dep.relationship} ${dep.symbol} (${dep.file}:${dep.line})\n`;
            });
        }

        return summary;
    }

    private explainSemanticMatch(query: string, result: ResultItemV2): string {
        return `Matched "${result.symbol}" because it semantically relates to "${query}" (similarity: ${(result.embedding_score || 0).toFixed(2)})`;
    }

    private generateSemanticExplanation(
        query: string,
        matches: Array<any>
    ): string {
        return `Semantic search for "${query}" found ${matches.length} meaning-based matches. ` +
            `These results match the intent of your query, not just exact text. ` +
            `For example: "${matches[0]?.matchedCode}" matches because ${matches[0]?.whyItMatches}`;
    }
}

