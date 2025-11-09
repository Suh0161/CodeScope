import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { glob } from 'glob';
import { IndexStore } from './indexStore';
import { FileEntry } from './types';
import { ParserRegistry } from './parsers/parserRegistry';

export class Indexer {
    private indexStore: IndexStore;
    private workspaceRoot: string;
    private parserRegistry: ParserRegistry;
    private excludePatterns: string[] = [];

    constructor(indexStore: IndexStore, workspaceRoot: string) {
        this.indexStore = indexStore;
        this.workspaceRoot = workspaceRoot;
        this.parserRegistry = new ParserRegistry();
        this.updateExcludePatterns();
    }

    private updateExcludePatterns() {
        const config = vscode.workspace.getConfiguration('codescope');
        this.excludePatterns = config.get<string[]>('excludePatterns', [
            '**/node_modules/**',
            '**/.git/**',
            '**/dist/**',
            '**/build/**',
            '**/.vscode/**'
        ]);
    }

    async indexWorkspace(): Promise<{ indexed: number; skipped: number }> {
        this.updateExcludePatterns();
        await this.indexStore.clear();

        const config = vscode.workspace.getConfiguration('codescope');
        const maxFileSize = config.get<number>('maxFileSize', 10485760);

        // Find all files
        const allFiles: string[] = [];
        for (const pattern of ['**/*']) {
            try {
                const files = await glob(pattern, {
                    cwd: this.workspaceRoot,
                    ignore: this.excludePatterns,
                    absolute: true,
                    nodir: true
                });
                allFiles.push(...files);
            } catch (err) {
                console.error(`Error globbing ${pattern}:`, err);
            }
        }

        const uniqueFiles = Array.from(new Set(allFiles));
        let indexed = 0;
        let skipped = 0;

        for (const filePath of uniqueFiles) {
            try {
                const stats = fs.statSync(filePath);
                if (stats.size > maxFileSize) {
                    skipped++;
                    continue;
                }

                const content = fs.readFileSync(filePath, 'utf-8');
                const entry = this.parseFile(filePath, content);

                if (entry) {
                    // Store full content for deep search (limit to 500KB per file to avoid memory issues)
                    const fullContent = content.length < 500000 ? content : content.substring(0, 500000);
                    const fileId = await this.indexStore.addFile(entry, fullContent);
                    await this.indexStore.addSymbols(fileId, entry.symbols);
                    await this.indexStore.addImports(fileId, entry.imports);
                    await this.indexStore.addExports(fileId, entry.exports);
                    
                    // Store relationships (function calls, etc.)
                    if (entry.symbols.length > 0) {
                        await this.indexStore.addRelationships(fileId, entry.symbols, fullContent, filePath);
                    }
                    
                    indexed++;
                }
            } catch (err) {
                console.error(`Error indexing ${filePath}:`, err);
                skipped++;
            }
        }

        console.log(`CodeScope: Indexed ${indexed} files, skipped ${skipped}`);
        return { indexed, skipped };
    }

    async indexFile(filePath: string): Promise<void> {
        try {
            const content = fs.readFileSync(filePath, 'utf-8');
            const entry = this.parseFile(filePath, content);

            if (entry) {
                const fullContent = content.length < 500000 ? content : content.substring(0, 500000);
                const fileId = await this.indexStore.addFile(entry, fullContent);
                await this.indexStore.addSymbols(fileId, entry.symbols);
                await this.indexStore.addImports(fileId, entry.imports);
                await this.indexStore.addExports(fileId, entry.exports);
                
                // Store relationships
                if (entry.symbols.length > 0) {
                    await this.indexStore.addRelationships(fileId, entry.symbols, fullContent, filePath);
                }
            }
        } catch (err) {
            console.error(`Error indexing file ${filePath}:`, err);
        }
    }

    async removeFile(filePath: string): Promise<void> {
        // SQLite will handle cascade deletes
        // We could add explicit deletion logic here if needed
    }

    private parseFile(filePath: string, content: string): FileEntry | null {
        const language = this.detectLanguage(filePath);
        const fileType = this.detectFileType(filePath, language);
        const stats = fs.statSync(filePath);

        const parser = this.parserRegistry.getParser(filePath, language);
        if (parser) {
            try {
                const entry = parser.parse(filePath, content);
                entry.file_type = fileType;
                entry.last_modified = stats.mtimeMs;
                return entry;
            } catch (err) {
                console.error(`Parser error for ${filePath}:`, err);
            }
        }

        // Fallback: create basic entry for non-code files
        return {
            file_path: filePath,
            language: language,
            file_type: fileType,
            symbols: [],
            imports: [],
            exports: [],
            last_modified: stats.mtimeMs,
            content_preview: content.substring(0, 1000)
        };
    }

    private detectLanguage(filePath: string): string {
        const ext = path.extname(filePath).toLowerCase();
        const langMap: { [key: string]: string } = {
            '.ts': 'typescript',
            '.tsx': 'typescript',
            '.js': 'javascript',
            '.jsx': 'javascript',
            '.mjs': 'javascript',
            '.cjs': 'javascript',
            '.py': 'python',
            '.java': 'java',
            '.c': 'c',
            '.cpp': 'cpp',
            '.cc': 'cpp',
            '.cxx': 'cpp',
            '.h': 'c',
            '.hpp': 'cpp',
            '.cs': 'csharp',
            '.go': 'go',
            '.rs': 'rust',
            '.rb': 'ruby',
            '.php': 'php',
            '.swift': 'swift',
            '.kt': 'kotlin',
            '.scala': 'scala',
            '.r': 'r',
            '.sql': 'sql',
            '.sh': 'shell',
            '.bash': 'shell',
            '.ps1': 'powershell',
            '.lua': 'lua',
            '.pl': 'perl',
            '.dart': 'dart',
            '.hs': 'haskell',
            '.ex': 'elixir',
            '.fs': 'fsharp',
            '.ml': 'ocaml',
            '.erl': 'erlang',
            '.jl': 'julia',
            '.m': 'matlab',
            '.md': 'markdown',
            '.json': 'json',
            '.yaml': 'yaml',
            '.yml': 'yaml',
            '.xml': 'xml',
            '.html': 'html',
            '.css': 'css',
            '.scss': 'scss',
            '.txt': 'text'
        };

        return langMap[ext] || 'unknown';
    }

    private detectFileType(filePath: string, language: string): 'code' | 'config' | 'documentation' | 'data' | 'other' {
        const ext = path.extname(filePath).toLowerCase();
        const codeExts = ['.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.c', '.cpp', '.cs', '.go', '.rs', '.rb', '.php', '.swift', '.kt', '.scala', '.r', '.sql', '.sh', '.bash', '.ps1', '.lua', '.pl', '.dart', '.hs', '.ex', '.fs', '.ml', '.erl', '.jl', '.m'];
        const configExts = ['.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.properties', '.env'];
        const docExts = ['.md', '.markdown', '.rst', '.adoc', '.org', '.txt'];
        const dataExts = ['.csv', '.tsv', '.xml', '.html'];

        if (codeExts.includes(ext)) return 'code';
        if (configExts.includes(ext)) return 'config';
        if (docExts.includes(ext)) return 'documentation';
        if (dataExts.includes(ext)) return 'data';
        return 'other';
    }

    async getIndexedFileCount(): Promise<number> {
        return await this.indexStore.getFileCount();
    }
}

