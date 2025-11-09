import { Parser, FileEntry, Symbol } from '../types';

export class PythonParser implements Parser {
    private parser: any;

    constructor() {
        try {
            // Try to initialize tree-sitter parser
            const Parser = require('tree-sitter');
            const Python = require('tree-sitter-python');
            this.parser = new Parser();
            this.parser.setLanguage(Python.python);
        } catch (err) {
            console.warn('Tree-sitter Python parser not available:', err);
            this.parser = null;
        }
    }

    canParse(filePath: string, language: string): boolean {
        return language === 'python' && this.parser != null;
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
                language: 'python',
                file_type: 'code',
                symbols,
                imports: Array.from(new Set(imports)),
                exports: Array.from(new Set(exports)),
                last_modified: Date.now()
            };
        } catch (err) {
            console.error('Python parsing error:', err);
            return this.fallbackParse(filePath, content);
        }
    }

    private traverseTree(node: any, content: string, symbols: Symbol[], imports: string[], exports: string[]) {
        if (!node) return;

        const nodeType = node.type;

        // Extract class definitions
        if (nodeType === 'class_definition') {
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

        // Extract function definitions
        if (nodeType === 'function_definition') {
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

        // Extract imports
        if (nodeType === 'import_statement' || nodeType === 'import_from_statement') {
            const moduleNode = node.childForFieldName('module_name') || node.childForFieldName('module');
            if (moduleNode) {
                imports.push(moduleNode.text);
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

        // Extract class definitions
        const classRegex = /^class\s+(\w+)/gm;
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

        // Extract function definitions
        const functionRegex = /^def\s+(\w+)/gm;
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
        const importRegex = /^import\s+(\w+)|^from\s+(\w+)\s+import/gm;
        while ((match = importRegex.exec(content)) !== null) {
            imports.push(match[1] || match[2]);
        }

        return {
            file_path: filePath,
            language: 'python',
            file_type: 'code',
            symbols,
            imports: Array.from(new Set(imports)),
            exports: Array.from(new Set(exports)),
            last_modified: Date.now()
        };
    }
}

