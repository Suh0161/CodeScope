// CodeScope AI v2.0 - Enhanced Types

import { Symbol, SymbolKind, FileType, ResultType } from './types';

/**
 * Code chunk - a semantic unit of code (class, method, function block)
 */
export interface Chunk {
    id: string;
    file_path: string;
    start_line: number;
    end_line: number;
    content: string;
    symbol_name?: string;
    symbol_kind?: SymbolKind;
    language: string;
    embedding?: number[]; // Vector embedding (e.g., 384 or 768 dimensions)
    metadata: {
        parent_symbol?: string;
        complexity?: number;
        tags?: string[]; // e.g., "high-fan-in", "core-module", "recently-modified"
    };
}

/**
 * Repository metadata
 */
export interface RepoMeta {
    repo_id: string;
    root_path: string;
    languages: string[];
    last_indexed_commit?: string;
    last_indexed_time: number;
    file_count: number;
}

/**
 * Graph node - represents a symbol or file in the dependency graph
 */
export interface GraphNode {
    id: string;
    type: 'symbol' | 'file' | 'module';
    name: string;
    file_path?: string;
    metadata?: {
        kind?: SymbolKind;
        fan_in?: number; // Number of incoming edges
        fan_out?: number; // Number of outgoing edges
        centrality?: number; // Graph centrality score
    };
}

/**
 * Graph edge - represents a relationship between nodes
 */
export interface GraphEdge {
    source_id: string;
    target_id: string;
    relation_type: 'imports' | 'uses' | 'extends' | 'calls' | 'implements' | 'integrates' | 'depends_on';
    weight?: number; // Relationship strength
    metadata?: {
        file_path?: string;
        line?: number;
    };
}

/**
 * Enhanced search result with v2.0 features
 */
export interface ResultItemV2 {
    type: ResultType;
    symbol: string;
    file_path: string;
    line: number;
    score: number;
    reason: string;
    // v2.0 additions
    embedding_score?: number; // Semantic similarity score (0-1)
    graph_distance?: number; // Distance in dependency graph
    repo_id?: string;
    tags?: string[]; // e.g., "high-fan-in", "core-module"
    chunk_id?: string; // Reference to source chunk
    context?: string; // Expanded context around the result
}

/**
 * Feedback entry for learning loop
 */
export interface FeedbackEntry {
    query_id: string;
    user_id?: string;
    result_id: string;
    label: 'relevant' | 'irrelevant' | 'missing';
    timestamp: number;
    query_text?: string;
}

/**
 * Search query metadata
 */
export interface SearchQuery {
    id: string;
    text: string;
    query_type: 'symbol' | 'causal' | 'pattern' | 'text' | 'semantic';
    timestamp: number;
    result_count: number;
    latency_ms?: number;
}

/**
 * Graph visualization data
 */
export interface GraphView {
    nodes: GraphNode[];
    edges: GraphEdge[];
    center_node_id?: string; // Node to center the view on
    depth?: number; // Graph depth to show
}

/**
 * Analytics data
 */
export interface ModuleAnalytics {
    module_name: string;
    file_path: string;
    fan_in: number;
    fan_out: number;
    centrality: number;
    change_frequency?: number; // Commits per time period
    search_popularity?: number; // How often this module appears in search results
}

