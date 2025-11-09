// CodeScope AI v2.0 - Code Chunking
// Splits code into semantic chunks for embedding

import { FileEntry, Symbol } from './types';
import { Chunk } from './types-v2';
import * as path from 'path';

export interface ChunkingStrategy {
    chunkFile(filePath: string, content: string, fileEntry: FileEntry): Chunk[];
}

/**
 * Default chunking strategy: one chunk per symbol (class, function, method)
 */
export class SymbolBasedChunker implements ChunkingStrategy {
    private maxChunkSize: number = 500; // Max lines per chunk

    chunkFile(filePath: string, content: string, fileEntry: FileEntry): Chunk[] {
        const chunks: Chunk[] = [];
        const lines = content.split('\n');
        const language = fileEntry.language;

        // Create chunks for each symbol
        for (const symbol of fileEntry.symbols) {
            const startLine = symbol.range.start_line;
            const endLine = Math.min(symbol.range.end_line, startLine + this.maxChunkSize);
            
            const chunkContent = lines.slice(startLine - 1, endLine).join('\n');
            
            chunks.push({
                id: this.generateChunkId(filePath, symbol.name, startLine),
                file_path: filePath,
                start_line: startLine,
                end_line: endLine,
                content: chunkContent,
                symbol_name: symbol.name,
                symbol_kind: symbol.kind,
                language,
                metadata: {
                    parent_symbol: symbol.parent || undefined,
                    tags: this.generateTags(symbol, fileEntry)
                }
            });
        }

        // If no symbols found, create a single chunk for the file
        if (chunks.length === 0 && content.length > 0) {
            chunks.push({
                id: this.generateChunkId(filePath, 'file', 1),
                file_path: filePath,
                start_line: 1,
                end_line: Math.min(lines.length, this.maxChunkSize),
                content: lines.slice(0, this.maxChunkSize).join('\n'),
                language,
                metadata: {
                    tags: ['no-symbols']
                }
            });
        }

        return chunks;
    }

    private generateChunkId(filePath: string, symbolName: string, line: number): string {
        const baseName = path.basename(filePath, path.extname(filePath));
        return `${baseName}_${symbolName}_${line}`.replace(/[^a-zA-Z0-9_]/g, '_');
    }

    private generateTags(symbol: Symbol, fileEntry: FileEntry): string[] {
        const tags: string[] = [];

        // Check if symbol is exported
        if (fileEntry.exports.includes(symbol.name)) {
            tags.push('exported');
        }

        // Check if symbol is imported elsewhere (would need usage data)
        if (fileEntry.imports.length > 0) {
            tags.push('has-imports');
        }

        // Symbol kind tags
        if (symbol.kind === 'class' || symbol.kind === 'interface') {
            tags.push('type-definition');
        }

        if (symbol.kind === 'function' || symbol.kind === 'method') {
            tags.push('executable');
        }

        return tags;
    }
}

/**
 * Sliding window chunker for large files without clear symbols
 */
export class WindowChunker implements ChunkingStrategy {
    private windowSize: number = 100; // Lines per window
    private overlap: number = 20; // Overlapping lines

    chunkFile(filePath: string, content: string, fileEntry: FileEntry): Chunk[] {
        const chunks: Chunk[] = [];
        const lines = content.split('\n');
        const language = fileEntry.language;

        let startLine = 1;
        while (startLine <= lines.length) {
            const endLine = Math.min(startLine + this.windowSize - 1, lines.length);
            const chunkContent = lines.slice(startLine - 1, endLine).join('\n');

            chunks.push({
                id: `${path.basename(filePath)}_chunk_${startLine}`,
                file_path: filePath,
                start_line: startLine,
                end_line: endLine,
                content: chunkContent,
                language,
                metadata: {
                    tags: ['window-chunk']
                }
            });

            startLine += this.windowSize - this.overlap;
        }

        return chunks;
    }
}

/**
 * Chunking service - selects appropriate strategy
 */
export class ChunkingService {
    private symbolChunker: SymbolBasedChunker;
    private windowChunker: WindowChunker;

    constructor() {
        this.symbolChunker = new SymbolBasedChunker();
        this.windowChunker = new WindowChunker();
    }

    chunkFile(filePath: string, content: string, fileEntry: FileEntry): Chunk[] {
        // Use symbol-based chunking if symbols exist, otherwise use window chunking
        if (fileEntry.symbols.length > 0) {
            return this.symbolChunker.chunkFile(filePath, content, fileEntry);
        } else {
            return this.windowChunker.chunkFile(filePath, content, fileEntry);
        }
    }
}

