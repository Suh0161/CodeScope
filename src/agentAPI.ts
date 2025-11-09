import { RetrievalEngine } from './retrievalEngine';
import { Indexer } from './indexer';
import { ResultItem } from './types';
import { RelationshipAnalyzer } from './relationshipAnalyzer';

/**
 * Agent API - Exposes CodeScope functionality for AI agents to use programmatically
 * 
 * Agents can call these methods directly instead of going through VS Code commands
 */
export class CodeScopeAgentAPI {
    private retrievalEngine: RetrievalEngine;
    private indexer: Indexer;
    private relationshipAnalyzer: RelationshipAnalyzer;

    constructor(retrievalEngine: RetrievalEngine, indexer: Indexer) {
        this.retrievalEngine = retrievalEngine;
        this.indexer = indexer;
        this.relationshipAnalyzer = new RelationshipAnalyzer(retrievalEngine.indexStore);
    }

    /**
     * Main search method for agents - returns structured results
     */
    async search(query: string, options?: { minScore?: number; includeContext?: boolean }): Promise<{
        results: ResultItem[];
        summary: string;
        queryType: 'symbol' | 'causal' | 'pattern' | 'text';
    }> {
        // Use minScore for precision (default 0.1, can be increased for stricter matching)
        const minScore = options?.minScore ?? 0.1;
        const results = await this.retrievalEngine.deepSearch(query, minScore);
        
        // Determine query type
        let queryType: 'symbol' | 'causal' | 'pattern' | 'text' = 'text';
        if (this.retrievalEngine.isCausalQuestion(query)) {
            queryType = 'causal';
        } else if (this.retrievalEngine.looksLikeCodePattern(query)) {
            queryType = 'pattern';
        } else if (results.some(r => r.type === 'definition')) {
            queryType = 'symbol';
        }

        // Generate summary for agent
        const summary = this.generateSummary(results, query, queryType);

        return {
            results: results, // All precise results, no artificial limit
            summary,
            queryType
        };
    }

    /**
     * Answer causal questions: "if A then what happens to B?"
     */
    async answerCausalQuestion(query: string): Promise<{
        answer: string;
        chain: Array<{
            step: number;
            symbol: string;
            file: string;
            line: number;
            relationship: string;
            context: string;
        }>;
        relatedCode: ResultItem[];
    }> {
        const analysis = await this.relationshipAnalyzer.answerCausalQuestion(query);
        
        const chain = analysis.chain.effects.map((effect, index) => ({
            step: index + 1,
            symbol: effect.symbol,
            file: effect.file,
            line: effect.line,
            relationship: effect.relationship,
            context: effect.context
        }));

        return {
            answer: analysis.answer,
            chain,
            relatedCode: analysis.relatedCode
        };
    }

    /**
     * Find all relationships for a symbol
     */
    async getRelationships(symbolName: string): Promise<{
        calls: string[];      // What this symbol calls
        calledBy: string[];  // What calls this symbol
        imports: string[];   // What this imports
        usedIn: string[];    // Files that use this
    }> {
        const usages = await this.retrievalEngine.findUsages(symbolName);
        const related = await this.retrievalEngine.indexStore.findRelatedSymbols(symbolName);
        
        const calls: string[] = [];
        const calledBy: string[] = [];
        const imports: string[] = [];
        const usedIn: string[] = [];

        // Extract relationships from results
        usages.forEach(result => {
            if (result.type === 'import') {
                imports.push(result.file_path);
            } else {
                usedIn.push(result.file_path);
            }
        });

        related.forEach(result => {
            if (result.reason.includes('calls')) {
                calls.push(result.symbol);
            } else if (result.reason.includes('called by')) {
                calledBy.push(result.symbol);
            }
        });

        return { calls, calledBy, imports, usedIn };
    }

    /**
     * Get code context around a symbol
     */
    async getContext(symbolName: string, filePath: string, line: number, contextLines: number = 5): Promise<{
        symbol: string;
        file: string;
        line: number;
        context: string[];
        definition?: string;
    }> {
        const results = await this.retrievalEngine.findDefinition(symbolName);
        const definition = results.find(r => r.file_path === filePath);

        // Read file and extract context
        const fs = require('fs');
        let context: string[] = [];
        
        try {
            if (fs.existsSync(filePath)) {
                const content = fs.readFileSync(filePath, 'utf-8');
                const lines = content.split('\n');
                const start = Math.max(0, line - contextLines - 1);
                const end = Math.min(lines.length, line + contextLines);
                context = lines.slice(start, end);
            }
        } catch (err) {
            context = [`Error reading file: ${err}`];
        }

        return {
            symbol: symbolName,
            file: filePath,
            line,
            context,
            definition: definition?.reason
        };
    }

    /**
     * Reindex workspace (for agents to trigger)
     */
    async reindex(): Promise<{ indexed: number; skipped: number }> {
        return await this.indexer.indexWorkspace();
    }

    /**
     * Generate a summary for agents
     */
    private generateSummary(results: ResultItem[], query: string, queryType: string): string {
        if (results.length === 0) {
            return `No results found for "${query}"`;
        }

        const definitions = results.filter(r => r.type === 'definition').length;
        const usages = results.filter(r => r.type === 'usage').length;
        const related = results.filter(r => r.type === 'related').length;

        let summary = `Found ${results.length} results for "${query}" (${queryType} search):\n`;
        summary += `- ${definitions} definitions\n`;
        summary += `- ${usages} usages\n`;
        summary += `- ${related} related matches\n\n`;
        summary += `Top results:\n`;

        results.slice(0, 5).forEach((result, i) => {
            summary += `${i + 1}. ${result.symbol} (${result.file_path}:${result.line}) - ${result.reason}\n`;
        });

        return summary;
    }
}

// Export singleton instance getter for agents
let agentAPIInstance: CodeScopeAgentAPI | null = null;

export function getAgentAPI(retrievalEngine?: RetrievalEngine, indexer?: Indexer): CodeScopeAgentAPI | null {
    if (agentAPIInstance) {
        return agentAPIInstance;
    }
    if (retrievalEngine && indexer) {
        agentAPIInstance = new CodeScopeAgentAPI(retrievalEngine, indexer);
        return agentAPIInstance;
    }
    return null;
}

