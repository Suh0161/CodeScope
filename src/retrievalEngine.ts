import { IndexStore } from './indexStore';
import { ResultItem } from './types';
import { Heuristics } from './heuristics';
import { RelationshipAnalyzer } from './relationshipAnalyzer';

export class RetrievalEngine {
    public readonly indexStore: IndexStore;
    private heuristics: Heuristics;
    private relationshipAnalyzer: RelationshipAnalyzer;

    constructor(indexStore: IndexStore) {
        this.indexStore = indexStore;
        this.heuristics = new Heuristics();
        this.relationshipAnalyzer = new RelationshipAnalyzer(indexStore);
    }

    async findDefinition(query: string): Promise<ResultItem[]> {
        // Normalize query
        const normalized = this.heuristics.normalizeName(query);
        const variants = this.heuristics.generateVariants(query);

        // Search for exact matches first
        let results = await this.indexStore.searchSymbols(normalized, 50);

        // If not enough results, try variants
        if (results.length < 5) {
            for (const variant of variants) {
                const variantResults = await this.indexStore.searchSymbols(variant, 20);
                results = this.mergeResults(results, variantResults);
            }
        }

        // Filter to definitions only and rank
        return results
            .filter(r => r.type === 'definition')
            .sort((a, b) => b.score - a.score)
            .slice(0, 20);
    }

    async findUsages(query: string): Promise<ResultItem[]> {
        const normalized = this.heuristics.normalizeName(query);
        const variants = this.heuristics.generateVariants(query);

        let results = await this.indexStore.findUsages(normalized);

        // Try variants
        for (const variant of variants) {
            const variantResults = await this.indexStore.findUsages(variant);
            results = this.mergeResults(results, variantResults);
        }

        // Rank and deduplicate
        return this.deduplicateResults(results)
            .sort((a, b) => b.score - a.score)
            .slice(0, 50);
    }

    async naturalLanguageSearch(query: string): Promise<ResultItem[]> {
        // Extract keywords from natural language query
        const keywords = this.extractKeywords(query);
        const results: ResultItem[] = [];

        // Deep text search through all file contents
        const deepResults = await this.indexStore.deepTextSearch(query, 50);
        results.push(...deepResults);

        for (const keyword of keywords) {
            // Search symbols
            const symbolResults = await this.indexStore.searchSymbols(keyword, 30);
            results.push(...symbolResults);

            // Search usages
            const usageResults = await this.indexStore.findUsages(keyword);
            results.push(...usageResults);

            // Find related symbols
            const relatedResults = await this.indexStore.findRelatedSymbols(keyword);
            results.push(...relatedResults);
        }

        // Rank by relevance
        return this.rankByRelevance(results, query)
            .slice(0, 50);
    }

    async deepSearch(query: string, minScore: number = 0.1): Promise<ResultItem[]> {
        // Check if it's a causal question (if A then B)
        if (this.isCausalQuestion(query)) {
            return await this.handleCausalQuery(query);
        }

        // Intelligent search that prioritizes the most relevant results
        const results: ResultItem[] = [];

        // 1. Symbol search (highest priority - exact matches)
        const symbolResults = await this.indexStore.searchSymbols(query, 100);
        results.push(...symbolResults);

        // 2. Usage search (high priority - where it's used)
        const usageResults = await this.indexStore.findUsages(query);
        results.push(...usageResults);

        // 3. Related symbols (medium priority)
        const relatedResults = await this.indexStore.findRelatedSymbols(query);
        results.push(...relatedResults);

        // 4. Full-text content search (for patterns and partial matches)
        const textResults = await this.indexStore.deepTextSearch(query, 200);
        results.push(...textResults);

        // 5. Pattern search (if query looks like code pattern)
        if (this.looksLikeCodePattern(query)) {
            const patternResults = await this.searchCodePattern(query);
            results.push(...patternResults);
        }

        // Deduplicate, rank by relevance with improved precision, and filter by minimum score
        const ranked = this.rankByRelevance(this.deduplicateResults(results), query);
        return ranked.filter(r => r.score >= minScore); // Only return results above relevance threshold
    }

    public isCausalQuestion(query: string): boolean {
        // Detect questions like "if A then B", "what happens when A", "if A what happens to B"
        const causalPatterns = [
            /if\s+\w+\s+then/i,
            /if\s+\w+\s+what/i,
            /what\s+happens\s+(?:when|if)/i,
            /when\s+\w+\s+then/i
        ];
        return causalPatterns.some(pattern => pattern.test(query));
    }

    private async handleCausalQuery(query: string): Promise<ResultItem[]> {
        const analysis = await this.relationshipAnalyzer.answerCausalQuestion(query);
        const results: ResultItem[] = [];

        // Convert causal chain to results
        analysis.chain.effects.forEach((effect, index) => {
            results.push({
                type: 'related',
                symbol: effect.symbol,
                file_path: effect.file,
                line: effect.line,
                score: 1.0 - (index * 0.1), // Higher score for earlier effects
                reason: `[Causal Chain] ${analysis.chain.trigger} → ${effect.relationship} → ${effect.symbol}: ${effect.context.substring(0, 60)}...`
            });
        });

        // Add related code
        results.push(...analysis.relatedCode);

        return results.slice(0, 20);
    }

    public looksLikeCodePattern(query: string): boolean {
        // Check if query looks like code (contains operators, keywords, etc.)
        const codePatterns = /(if|for|while|function|class|=>|\.|\(|\)|{|}|\[|\]|===|==|!=)/;
        return codePatterns.test(query);
    }

    private async searchCodePattern(pattern: string): Promise<ResultItem[]> {
        // Search for code patterns in file contents
        return await this.indexStore.deepTextSearch(pattern, 30);
    }

    private extractKeywords(query: string): string[] {
        // Simple keyword extraction - can be enhanced with NLP
        const words = query.toLowerCase()
            .split(/\s+/)
            .filter(w => w.length > 2)
            .filter(w => !['the', 'is', 'are', 'where', 'which', 'what', 'how', 'does', 'do', 'handle', 'contains'].includes(w));

        return words;
    }

    private mergeResults(a: ResultItem[], b: ResultItem[]): ResultItem[] {
        const map = new Map<string, ResultItem>();

        for (const item of a) {
            const key = `${item.file_path}:${item.line}`;
            if (!map.has(key) || map.get(key)!.score < item.score) {
                map.set(key, item);
            }
        }

        for (const item of b) {
            const key = `${item.file_path}:${item.line}`;
            if (!map.has(key) || map.get(key)!.score < item.score) {
                map.set(key, item);
            }
        }

        return Array.from(map.values());
    }

    private deduplicateResults(results: ResultItem[]): ResultItem[] {
        const seen = new Set<string>();
        return results.filter(item => {
            const key = `${item.file_path}:${item.line}:${item.symbol}`;
            if (seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        });
    }

    private rankByRelevance(results: ResultItem[], query: string): ResultItem[] {
        const queryLower = query.toLowerCase().trim();
        const queryWords = queryLower.split(/\s+/).filter(w => w.length > 0);
        
        return results.map(item => {
            let score = item.score;
            const symbolLower = item.symbol.toLowerCase();
            const reasonLower = (item.reason || '').toLowerCase();

            // Exact match boost (highest priority)
            if (symbolLower === queryLower) {
                score *= 2.0;
            }

            // Starts with query boost
            if (symbolLower.startsWith(queryLower)) {
                score *= 1.8;
            }

            // Contains exact query boost
            if (symbolLower.includes(queryLower)) {
                score *= 1.5;
            }

            // Word-by-word matching (for multi-word queries)
            if (queryWords.length > 1) {
                const symbolWords = symbolLower.split(/[_\-\s]+/);
                const matchedWords = queryWords.filter(qw => 
                    symbolWords.some(sw => sw === qw || sw.startsWith(qw) || sw.includes(qw))
                );
                const wordMatchRatio = matchedWords.length / queryWords.length;
                score *= (1.0 + wordMatchRatio * 0.5); // Boost based on word match ratio
            }

            // Boost definitions over usages (more precise)
            if (item.type === 'definition') {
                score *= 1.4;
            } else if (item.type === 'usage') {
                score *= 1.1; // Slight boost for usages
            }

            // Boost if query appears in reason/context
            if (reasonLower.includes(queryLower)) {
                score *= 1.2;
            }

            // Penalize very long symbol names (less precise)
            if (symbolLower.length > queryLower.length * 3) {
                score *= 0.9;
            }

            // Ensure score is between 0 and 1
            score = Math.min(1.0, Math.max(0.0, score));

            return { ...item, score };
        }).sort((a, b) => {
            // Primary sort: score (descending)
            if (Math.abs(b.score - a.score) > 0.01) {
                return b.score - a.score;
            }
            // Secondary sort: definition before usage
            if (a.type === 'definition' && b.type !== 'definition') {
                return -1;
            }
            if (b.type === 'definition' && a.type !== 'definition') {
                return 1;
            }
            // Tertiary sort: shorter symbol names first (more precise)
            return a.symbol.length - b.symbol.length;
        });
    }
}

