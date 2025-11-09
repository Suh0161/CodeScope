import { Parser } from '../types';
import { TypeScriptParser } from './typescriptParser';
import { JavaScriptParser } from './javascriptParser';
import { PythonParser } from './pythonParser';
import { FallbackParser } from './fallbackParser';

export class ParserRegistry {
    private parsers: Parser[];

    constructor() {
        this.parsers = [
            new TypeScriptParser(),
            new JavaScriptParser(),
            new PythonParser(),
            new FallbackParser() // Always last as fallback
        ];
    }

    getParser(filePath: string, language: string): Parser | null {
        for (const parser of this.parsers) {
            if (parser.canParse(filePath, language)) {
                return parser;
            }
        }
        return null;
    }

    registerParser(parser: Parser) {
        this.parsers.unshift(parser); // Add to front for priority
    }
}

