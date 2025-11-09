import { IndexStore } from './indexStore';
import { ResultItem } from './types';
import * as fs from 'fs';

export interface Relationship {
    source: string;
    target: string;
    type: 'calls' | 'imports' | 'extends' | 'uses' | 'references';
    file: string;
    line: number;
    context?: string;
}

export interface CausalChain {
    trigger: string;
    effects: Array<{
        symbol: string;
        file: string;
        line: number;
        relationship: string;
        context: string;
    }>;
}

export class RelationshipAnalyzer {
    private indexStore: IndexStore;

    constructor(indexStore: IndexStore) {
        this.indexStore = indexStore;
    }

    /**
     * Extract function calls and relationships from code content
     */
    extractRelationships(content: string, filePath: string, symbols: Array<{ name: string; kind: string; start_line: number }>): Relationship[] {
        const relationships: Relationship[] = [];
        const lines = content.split('\n');

        // Pattern: function calls (methodName(), ClassName(), etc.)
        const callPatterns = [
            /(\w+)\.(\w+)\s*\(/g,  // obj.method()
            /(\w+)\s*\(/g,          // function()
            /new\s+(\w+)\s*\(/g,    // new ClassName()
            /(\w+)\.(\w+)\s*\[/g,   // obj.property[]
        ];

        symbols.forEach(symbol => {
            const symbolLine = symbol.start_line - 1;
            if (symbolLine < 0 || symbolLine >= lines.length) return;

            // Look for calls within this symbol's scope (next 50 lines or until next symbol)
            const endLine = Math.min(symbolLine + 50, lines.length);
            
            for (let i = symbolLine; i < endLine; i++) {
                const line = lines[i];

                // Find function calls
                for (const pattern of callPatterns) {
                    let match;
                    while ((match = pattern.exec(line)) !== null) {
                        const calledSymbol = match[1] || match[2];
                        if (calledSymbol && calledSymbol !== symbol.name) {
                            relationships.push({
                                source: symbol.name,
                                target: calledSymbol,
                                type: 'calls',
                                file: filePath,
                                line: i + 1,
                                context: line.trim()
                            });
                        }
                    }
                }

                // Find class inheritance
                if (line.includes('extends') || line.includes(':')) {
                    const extendsMatch = line.match(/(?:extends|:)\s+(\w+)/);
                    if (extendsMatch) {
                        relationships.push({
                            source: symbol.name,
                            target: extendsMatch[1],
                            type: 'extends',
                            file: filePath,
                            line: i + 1,
                            context: line.trim()
                        });
                    }
                }

                // Find property/method access
                const accessPattern = /(\w+)\.(\w+)/g;
                let accessMatch;
                while ((accessMatch = accessPattern.exec(line)) !== null) {
                    if (accessMatch[1] !== symbol.name) {
                        relationships.push({
                            source: symbol.name,
                            target: accessMatch[1],
                            type: 'uses',
                            file: filePath,
                            line: i + 1,
                            context: line.trim()
                        });
                    }
                }
            }
        });

        return relationships;
    }

    /**
     * Analyze causal chain: if A happens, what happens to B?
     */
    async analyzeCausality(triggerSymbol: string, targetSymbol?: string): Promise<CausalChain> {
        const effects: CausalChain['effects'] = [];

        // Find all relationships where triggerSymbol is the source
        const relationships = await this.findRelationshipsFrom(triggerSymbol);

        for (const rel of relationships) {
            // Get the target symbol's definition
            const targetDef = await this.getSymbolDefinition(rel.target);
            
            if (targetDef) {
                effects.push({
                    symbol: rel.target,
                    file: rel.file,
                    line: rel.line,
                    relationship: rel.type,
                    context: rel.context || ''
                });

                // If target symbol specified, check if we reached it
                if (targetSymbol && rel.target === targetSymbol) {
                    break;
                }

                // Recursively find what the target calls (depth 2)
                const subRelationships = await this.findRelationshipsFrom(rel.target);
                for (const subRel of subRelationships.slice(0, 3)) { // Limit depth
                    if (!effects.find(e => e.symbol === subRel.target)) {
                        const subDef = await this.getSymbolDefinition(subRel.target);
                        if (subDef) {
                            effects.push({
                                symbol: subRel.target,
                                file: subRel.file,
                                line: subRel.line,
                                relationship: `${rel.type} -> ${subRel.type}`,
                                context: subRel.context || ''
                            });
                        }
                    }
                }
            }
        }

        return {
            trigger: triggerSymbol,
            effects
        };
    }

    /**
     * Find all relationships where a symbol is the source
     */
    private async findRelationshipsFrom(symbolName: string): Promise<Relationship[]> {
        // Search in file contents for function calls
        const results = await this.indexStore.deepTextSearch(symbolName, 50);
        const relationships: Relationship[] = [];

        for (const result of results) {
            try {
                if (fs.existsSync(result.file_path)) {
                    const content = fs.readFileSync(result.file_path, 'utf-8');
                    const lines = content.split('\n');
                    const line = lines[result.line - 1] || '';

                    // Extract relationships from this line
                    const callMatch = line.match(new RegExp(`\\b${symbolName}\\s*\\(`, 'i'));
                    if (callMatch) {
                        // Find what calls this symbol
                        const beforeLine = lines[result.line - 2] || '';
                        const functionMatch = beforeLine.match(/(?:function|def|class)\s+(\w+)/);
                        if (functionMatch) {
                            relationships.push({
                                source: functionMatch[1],
                                target: symbolName,
                                type: 'calls',
                                file: result.file_path,
                                line: result.line,
                                context: line.trim()
                            });
                        }
                    }
                }
            } catch (err) {
                // Skip files that can't be read
            }
        }

        return relationships;
    }

    /**
     * Get symbol definition
     */
    private async getSymbolDefinition(symbolName: string): Promise<ResultItem | null> {
        const results = await this.indexStore.searchSymbols(symbolName, 1);
        return results.length > 0 ? results[0] : null;
    }

    /**
     * Answer "if A then what happens to B?" type questions
     */
    async answerCausalQuestion(query: string): Promise<{
        answer: string;
        chain: CausalChain;
        relatedCode: ResultItem[];
    }> {
        // Parse query like "if userLogin then what happens to session"
        const ifMatch = query.match(/if\s+(\w+)\s+then\s+(?:what\s+happens\s+to\s+)?(\w+)?/i);
        
        if (ifMatch) {
            const trigger = ifMatch[1];
            const target = ifMatch[2];

            const chain = await this.analyzeCausality(trigger, target);
            const relatedCode = await this.indexStore.deepTextSearch(`${trigger} ${target || ''}`, 10);

            let answer = `When ${trigger} is called:\n\n`;
            if (chain.effects.length === 0) {
                answer += `No direct relationships found for ${trigger}.`;
            } else {
                chain.effects.forEach((effect, i) => {
                    answer += `${i + 1}. ${effect.relationship}: ${effect.symbol} (${effect.file}:${effect.line})\n`;
                    if (effect.context) {
                        answer += `   ${effect.context.substring(0, 80)}...\n`;
                    }
                });
            }

            if (target && chain.effects.find(e => e.symbol === target)) {
                answer += `\n✓ ${target} is affected by ${trigger} through the chain above.`;
            } else if (target) {
                answer += `\n✗ No direct relationship found between ${trigger} and ${target}.`;
            }

            return { answer, chain, relatedCode };
        }

        // Fallback: regular search
        const results = await this.indexStore.deepTextSearch(query, 20);
        return {
            answer: `Found ${results.length} results for "${query}"`,
            chain: { trigger: query, effects: [] },
            relatedCode: results
        };
    }
}

