export type FileType = 'code' | 'config' | 'documentation' | 'data' | 'other';
export type SymbolKind = 'class' | 'function' | 'method' | 'variable' | 'constant' | 'type' | 'interface' | 'enum' | 'namespace' | 'module';
export type ResultType = 'definition' | 'usage' | 'import' | 'related';

export interface Symbol {
    name: string;
    kind: SymbolKind;
    parent: string | null;
    range: {
        start_line: number;
        end_line: number;
    };
}

export interface FileEntry {
    file_path: string;
    language: string;
    file_type: FileType;
    symbols: Symbol[];
    imports: string[];
    exports: string[];
    last_modified: number;
    content_preview?: string;
}

export interface ResultItem {
    type: ResultType;
    symbol: string;
    file_path: string;
    line: number;
    score: number;
    reason: string;
}

export interface Parser {
    canParse(filePath: string, language: string): boolean;
    parse(filePath: string, content: string): FileEntry;
}

