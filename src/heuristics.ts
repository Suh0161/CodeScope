export class Heuristics {
    normalizeName(name: string): string {
        // Remove common prefixes/suffixes
        let normalized = name.trim();

        // Handle camelCase to snake_case
        if (normalized.includes('_')) {
            normalized = normalized.toLowerCase();
        }

        return normalized;
    }

    generateVariants(name: string): string[] {
        const variants: string[] = [];

        // Case variants
        variants.push(name.toLowerCase());
        variants.push(name.toUpperCase());
        variants.push(this.toCamelCase(name));
        variants.push(this.toPascalCase(name));
        variants.push(this.toSnakeCase(name));

        // Singular/plural
        if (name.endsWith('s') && name.length > 1) {
            variants.push(name.slice(0, -1)); // Remove 's'
        } else {
            variants.push(name + 's'); // Add 's'
        }

        // Common suffixes
        const suffixes = ['Handler', 'Service', 'Manager', 'Controller', 'Util', 'Helper'];
        for (const suffix of suffixes) {
            if (name.endsWith(suffix)) {
                variants.push(name.slice(0, -suffix.length));
            } else {
                variants.push(name + suffix);
            }
        }

        // Remove duplicates
        return Array.from(new Set(variants));
    }

    private toCamelCase(str: string): string {
        return str.replace(/(?:^|[-_\s])(\w)/g, (_, c) => c ? c.toUpperCase() : '')
            .replace(/^[A-Z]/, c => c.toLowerCase());
    }

    private toPascalCase(str: string): string {
        return str.replace(/(?:^|[-_\s])(\w)/g, (_, c) => c ? c.toUpperCase() : '');
    }

    private toSnakeCase(str: string): string {
        return str.replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
    }

    detectAlias(importStatement: string): { original: string; alias: string } | null {
        // Match patterns like "import X as Y" or "import { X as Y }"
        const aliasMatch = importStatement.match(/(?:import|from)\s+.*?(\w+)\s+as\s+(\w+)/);
        if (aliasMatch) {
            return {
                original: aliasMatch[1],
                alias: aliasMatch[2]
            };
        }
        return null;
    }

    extractConstructorPattern(content: string, className: string): number[] {
        const lines: number[] = [];
        const regex = new RegExp(`new\\s+${className}\\s*\\(`, 'g');
        const matches = content.matchAll(regex);

        for (const match of matches) {
            const line = content.substring(0, match.index!).split('\n').length;
            lines.push(line);
        }

        return lines;
    }

    extractMethodInvocation(content: string, methodName: string): number[] {
        const lines: number[] = [];
        const regex = new RegExp(`\\.${methodName}\\s*\\(`, 'g');
        const matches = content.matchAll(regex);

        for (const match of matches) {
            const line = content.substring(0, match.index!).split('\n').length;
            lines.push(line);
        }

        return lines;
    }
}

