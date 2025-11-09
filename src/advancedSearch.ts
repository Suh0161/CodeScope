// CodeScope AI v2.0 - Advanced Search Features
// Power search enhancements: filters, scopes, suggestions

import { RetrievalEngine } from './retrievalEngine';
import { IndexStore } from './indexStore';
import { ResultItem } from './types';
import * as path from 'path';

export interface SearchFilters {
    fileType?: ('code' | 'config' | 'documentation' | 'data' | 'other')[];
    language?: string[];
    modifiedAfter?: string; // ISO date string
    modifiedBefore?: string;
    pathPattern?: string; // Glob pattern
    minScore?: number;
    maxResults?: number;
}

export interface SearchScope {
    path: string; // Glob pattern
    recursive?: boolean;
}

export interface AdvancedSearchOptions {
    query: string;
    filters?: SearchFilters;
    scopes?: SearchScope[];
    contextLines?: number;
    mode?: 'fast' | 'deep' | 'smart';
    minScore?: number; // Minimum relevance score threshold (0.0-1.0, default: 0.1) - higher = more precise
    maxResults?: number; // Optional: Maximum number of results (for UI pagination, not accuracy)
}

export class AdvancedSearch {
    private retrievalEngine: RetrievalEngine;
    private indexStore: IndexStore;

    constructor(retrievalEngine: RetrievalEngine, indexStore: IndexStore) {
        this.retrievalEngine = retrievalEngine;
        this.indexStore = indexStore;
    }

    /**
     * Advanced search with filters and scopes
     * Focuses on accuracy and precision, not limiting results
     */
    async search(options: AdvancedSearchOptions): Promise<ResultItem[]> {
        const minScore = options.minScore ?? options.filters?.minScore ?? 0.1;
        let results: ResultItem[] = [];

        // Determine search mode
        const mode = options.mode || 'smart';
        if (mode === 'fast') {
            // Fast: lexical only
            results = await this.retrievalEngine.findDefinition(options.query);
        } else if (mode === 'deep') {
            // Deep: all methods with precision filtering
            results = await this.retrievalEngine.deepSearch(options.query, minScore);
        } else {
            // Smart: auto-select with precision filtering
            results = await this.retrievalEngine.deepSearch(options.query, minScore);
        }

        // Apply filters
        if (options.filters) {
            results = await this.applyFilters(results, options.filters);
        }

        // Apply scopes
        if (options.scopes && options.scopes.length > 0) {
            results = this.applyScopes(results, options.scopes);
        }

        // Add context if requested
        if (options.contextLines && options.contextLines > 0) {
            results = await this.addContext(results, options.contextLines);
        }

        // Optional: Apply maxResults only if specified (for UI pagination, not for accuracy)
        if (options.maxResults || options.filters?.maxResults) {
            const maxResults = options.maxResults || options.filters?.maxResults;
            return results.slice(0, maxResults);
        }

        // Return all precise results (no artificial limit)
        return results;
    }


    /**
     * Apply filters to results
     */
    private async applyFilters(results: ResultItem[], filters: SearchFilters): Promise<ResultItem[]> {
        let filtered = results;

        // Filter by file type
        if (filters.fileType && filters.fileType.length > 0) {
            // Would need to check file type from index
            // For now, skip if not available
        }

        // Filter by language (async filtering)
        if (filters.language && filters.language.length > 0) {
            const languageFiltered: ResultItem[] = [];
            for (const result of filtered) {
                const fileInfo = await this.indexStore.findFileByPath(result.file_path);
                if (fileInfo && filters.language!.includes(fileInfo.language)) {
                    languageFiltered.push(result);
                }
            }
            filtered = languageFiltered;
        }

        // Filter by path pattern
        if (filters.pathPattern) {
            const pattern = this.globToRegex(filters.pathPattern);
            filtered = filtered.filter(result => pattern.test(result.file_path));
        }

        // Filter by score
        if (filters.minScore !== undefined) {
            filtered = filtered.filter(result => result.score >= filters.minScore!);
        }

        // Limit results
        if (filters.maxResults) {
            filtered = filtered.slice(0, filters.maxResults);
        }

        return filtered;
    }

    /**
     * Apply search scopes
     */
    private applyScopes(results: ResultItem[], scopes: SearchScope[]): ResultItem[] {
        return results.filter(result => {
            return scopes.some(scope => {
                const pattern = this.globToRegex(scope.path);
                return pattern.test(result.file_path);
            });
        });
    }

    /**
     * Add context lines around results
     */
    private async addContext(results: ResultItem[], contextLines: number): Promise<ResultItem[]> {
        // This would require reading file content
        // For now, return results as-is
        // TODO: Implement file reading and context extraction
        return results;
    }

    /**
     * Get search suggestions based on indexed symbols
     */
    async getSuggestions(prefix: string, limit: number = 10): Promise<string[]> {
        const allSymbols = await this.indexStore.searchSymbols(prefix, 100);
        return allSymbols
            .map(s => s.symbol)
            .filter(symbol => symbol.toLowerCase().startsWith(prefix.toLowerCase()))
            .slice(0, limit);
    }

    /**
     * Convert glob pattern to regex
     */
    private globToRegex(pattern: string): RegExp {
        // Simple glob to regex conversion
        const regexPattern = pattern
            .replace(/\*\*/g, '.*')
            .replace(/\*/g, '[^/]*')
            .replace(/\?/g, '.');
        return new RegExp(`^${regexPattern}$`);
    }
}

