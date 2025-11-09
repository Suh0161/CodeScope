import { Parser, FileEntry, Symbol } from '../types';

export class JavaScriptParser implements Parser {
    private parser: any;

    constructor() {
        try {
            // Try to initialize tree-sitter parser
            const Parser = require('tree-sitter');
            const JavaScript = require('tree-sitter-javascript');
            this.parser = new Parser();
            this.parser.setLanguage(JavaScript.javascript);
        } catch (err) {
            console.warn('Tree-sitter JavaScript parser not available:', err);
            this.parser = null;
        }
    }

    canParse(filePath: string, language: string): boolean {
        return language === 'javascript' && this.parser != null;
    }

    parse(filePath: string, content: string): FileEntry {
        if (!this.parser) {
            return this.fallbackParse(filePath, content);
        }

        try {
            const tree = this.parser.parse(content);
            const symbols: Symbol[] = [];
            const imports: string[] = [];
            const exports: string[] = [];

            this.traverseTree(tree.rootNode, content, symbols, imports, exports);

            return {
                file_path: filePath,
                language: 'javascript',
                file_type: 'code',
                symbols,
                imports: Array.from(new Set(imports)),
                exports: Array.from(new Set(exports)),
                last_modified: Date.now()
            };
        } catch (err) {
            console.error('JavaScript parsing error:', err);
            return this.fallbackParse(filePath, content);
        }
    }

    private traverseTree(node: any, content: string, symbols: Symbol[], imports: string[], exports: string[]) {
        if (!node) return;

        const nodeType = node.type;

        // Extract classes
        if (nodeType === 'class_declaration') {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
                symbols.push({
                    name: nameNode.text,
                    kind: 'class',
                    parent: null,
                    range: {
                        start_line: node.startPosition.row + 1,
                        end_line: node.endPosition.row + 1
                    }
                });
            }
        }

        // Extract functions
        if (nodeType === 'function_declaration') {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
                symbols.push({
                    name: nameNode.text,
                    kind: 'function',
                    parent: null,
                    range: {
                        start_line: node.startPosition.row + 1,
                        end_line: node.endPosition.row + 1
                    }
                });
            }
        }

        // Extract methods
        if (nodeType === 'method_definition') {
            const nameNode = node.childForFieldName('name');
            if (nameNode) {
                symbols.push({
                    name: nameNode.text,
                    kind: 'method',
                    parent: null,
                    range: {
                        start_line: node.startPosition.row + 1,
                        end_line: node.endPosition.row + 1
                    }
                });
            }
        }

        // Extract imports
        if (nodeType === 'import_statement') {
            const sourceNode = node.childForFieldName('source');
            if (sourceNode) {
                const importPath = sourceNode.text.replace(/['"]/g, '');
                imports.push(importPath);
            }
        }

        // Recurse into children
        for (let i = 0; i < node.childCount; i++) {
            this.traverseTree(node.child(i), content, symbols, imports, exports);
        }
    }

    private fallbackParse(filePath: string, content: string): FileEntry {
        const symbols: Symbol[] = [];
        const imports: string[] = [];
        const exports: string[] = [];

        // Extract class declarations
        const classRegex = /(?:export\s+)?class\s+(\w+)/g;
        let match;
        while ((match = classRegex.exec(content)) !== null) {
            const line = content.substring(0, match.index).split('\n').length;
            symbols.push({
                name: match[1],
                kind: 'class',
                parent: null,
                range: { start_line: line, end_line: line }
            });
        }

        // Extract function declarations
        const functionRegex = /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g;
        while ((match = functionRegex.exec(content)) !== null) {
            const line = content.substring(0, match.index).split('\n').length;
            symbols.push({
                name: match[1],
                kind: 'function',
                parent: null,
                range: { start_line: line, end_line: line }
            });
        }

        // Extract imports
        const importRegex = /import\s+.*?from\s+['"](.+?)['"]/g;
        while ((match = importRegex.exec(content)) !== null) {
            imports.push(match[1]);
        }

        // Extract exports
        const exportRegex = /export\s+(?:const|let|var|function|class)\s+(\w+)/g;
        while ((match = exportRegex.exec(content)) !== null) {
            exports.push(match[1]);
        }

        return {
            file_path: filePath,
            language: 'javascript',
            file_type: 'code',
            symbols,
            imports: Array.from(new Set(imports)),
            exports: Array.from(new Set(exports)),
            last_modified: Date.now()
        };
    }
}

