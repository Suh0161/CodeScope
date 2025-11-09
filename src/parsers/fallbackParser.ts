import { Parser, FileEntry, Symbol } from '../types';

/**
 * Fallback parser for files that don't have dedicated parsers.
 * Uses regex-based extraction for common patterns.
 */
export class FallbackParser implements Parser {
    canParse(filePath: string, language: string): boolean {
        return true; // Always available as fallback
    }

    parse(filePath: string, content: string): FileEntry {
        const symbols: Symbol[] = [];
        const imports: string[] = [];
        const exports: string[] = [];

        // Try to extract common patterns across languages
        this.extractCommonPatterns(content, symbols, imports, exports);

        // Detect language from file extension
        const language = this.detectLanguage(filePath);

        return {
            file_path: filePath,
            language: language,
            file_type: 'code',
            symbols,
            imports: Array.from(new Set(imports)),
            exports: Array.from(new Set(exports)),
            last_modified: Date.now(),
            content_preview: content.substring(0, 500)
        };
    }

    private detectLanguage(filePath: string): string {
        const ext = filePath.split('.').pop()?.toLowerCase() || '';
        const langMap: { [key: string]: string } = {
            'ts': 'typescript', 'tsx': 'typescript',
            'js': 'javascript', 'jsx': 'javascript', 'mjs': 'javascript', 'cjs': 'javascript',
            'py': 'python',
            'java': 'java', 'c': 'c', 'cpp': 'cpp', 'h': 'c', 'hpp': 'cpp',
            'cs': 'csharp', 'go': 'go', 'rs': 'rust', 'rb': 'ruby', 'php': 'php',
            'swift': 'swift', 'kt': 'kotlin', 'scala': 'scala', 'r': 'r', 'sql': 'sql',
            'sh': 'shell', 'bash': 'shell', 'ps1': 'powershell', 'lua': 'lua',
            'pl': 'perl', 'dart': 'dart', 'hs': 'haskell', 'ex': 'elixir',
            'fs': 'fsharp', 'ml': 'ocaml', 'erl': 'erlang', 'jl': 'julia', 'm': 'matlab'
        };
        return langMap[ext] || 'unknown';
    }

    private extractCommonPatterns(content: string, symbols: Symbol[], imports: string[], exports: string[]) {
        const lines = content.split('\n');

        lines.forEach((line, index) => {
            const lineNum = index + 1;

            // Generic class pattern
            const classMatch = line.match(/(?:public\s+|private\s+|protected\s+)?(?:abstract\s+)?class\s+(\w+)/);
            if (classMatch) {
                symbols.push({
                    name: classMatch[1],
                    kind: 'class',
                    parent: null,
                    range: { start_line: lineNum, end_line: lineNum }
                });
            }

            // Generic function pattern
            const functionMatch = line.match(/(?:public\s+|private\s+|protected\s+)?(?:static\s+)?(?:async\s+)?function\s+(\w+)/);
            if (functionMatch) {
                symbols.push({
                    name: functionMatch[1],
                    kind: 'function',
                    parent: null,
                    range: { start_line: lineNum, end_line: lineNum }
                });
            }

            // Generic import patterns
            const importMatch = line.match(/(?:import|require|use|include)\s+['"](.+?)['"]/);
            if (importMatch) {
                imports.push(importMatch[1]);
            }

            // Generic export patterns
            const exportMatch = line.match(/(?:export|module\.exports)\s+(?:const|let|var|function|class)\s+(\w+)/);
            if (exportMatch) {
                exports.push(exportMatch[1]);
            }
        });
    }
}

