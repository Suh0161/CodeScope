import initSqlJs, { Database } from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import { FileEntry, Symbol, ResultItem } from './types';

export class IndexStore {
    private db: Database | null = null;
    private dbPath: string;
    private SQL: any;
    public readonly initPromise: Promise<void>;

    constructor(dbPath: string) {
        this.dbPath = dbPath;
        this.initPromise = this.initialize();
    }

    private async initialize(): Promise<void> {
        try {
            // Ensure directory exists
            const dbDir = path.dirname(this.dbPath);
            if (!fs.existsSync(dbDir)) {
                fs.mkdirSync(dbDir, { recursive: true });
            }

            // Initialize sql.js
            // In VS Code extensions, we need to use the file system path
            const sqlJsDistPath = path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist');
            this.SQL = await initSqlJs({
                locateFile: (file: string) => {
                    return path.join(sqlJsDistPath, file);
                }
            });

            // Load existing database or create new one
            if (fs.existsSync(this.dbPath)) {
                const buffer = fs.readFileSync(this.dbPath);
                this.db = new this.SQL.Database(buffer);
            } else {
                this.db = new this.SQL.Database();
            }

            this.initializeSchema();
            this.save(); // Save initial schema
        } catch (error) {
            console.error('IndexStore: Failed to initialize database:', error);
            throw new Error(`Failed to initialize index store: ${error}`);
        }
    }

    private async ensureInitialized() {
        await this.initPromise;
    }

    private initializeSchema() {
        if (!this.db) return;

        // Files table
        this.db.run(`
            CREATE TABLE IF NOT EXISTS files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_path TEXT UNIQUE NOT NULL,
                language TEXT,
                file_type TEXT,
                last_modified INTEGER,
                content_preview TEXT,
                full_content TEXT
            )
        `);

        // Migrate existing database: add full_content column if it doesn't exist
        try {
            this.db.run(`ALTER TABLE files ADD COLUMN full_content TEXT`);
        } catch (err: any) {
            // Column already exists, ignore error
            if (!err.message?.includes('duplicate column')) {
                console.warn('Schema migration note:', err.message);
            }
        }

        // Symbols table
        this.db.run(`
            CREATE TABLE IF NOT EXISTS symbols (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                parent TEXT,
                start_line INTEGER NOT NULL,
                end_line INTEGER NOT NULL,
                FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
            )
        `);

        // Imports table
        this.db.run(`
            CREATE TABLE IF NOT EXISTS imports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_id INTEGER NOT NULL,
                imported_path TEXT NOT NULL,
                FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
            )
        `);

        // Exports table
        this.db.run(`
            CREATE TABLE IF NOT EXISTS exports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_id INTEGER NOT NULL,
                exported_symbol TEXT NOT NULL,
                FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
            )
        `);

        // Relations table (for graph)
        this.db.run(`
            CREATE TABLE IF NOT EXISTS relations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_type TEXT NOT NULL,
                source_id INTEGER NOT NULL,
                target_type TEXT NOT NULL,
                target_id INTEGER NOT NULL,
                relation_type TEXT NOT NULL,
                UNIQUE(source_type, source_id, target_type, target_id, relation_type)
            )
        `);

        // Create indexes for performance
        this.db.run(`
            CREATE INDEX IF NOT EXISTS idx_files_path ON files(file_path);
            CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(name);
            CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_id);
            CREATE INDEX IF NOT EXISTS idx_imports_file ON imports(file_id);
            CREATE INDEX IF NOT EXISTS idx_exports_file ON exports(file_id);
            CREATE INDEX IF NOT EXISTS idx_relations_source ON relations(source_type, source_id);
            CREATE INDEX IF NOT EXISTS idx_relations_target ON relations(target_type, target_id);
        `);
    }

    private save() {
        if (!this.db) return;
        try {
            const data = this.db.export();
            const buffer = Buffer.from(data);
            fs.writeFileSync(this.dbPath, buffer);
        } catch (error) {
            console.error('IndexStore: Failed to save database:', error);
        }
    }

    async addFile(entry: FileEntry, fullContent?: string): Promise<number> {
        await this.ensureInitialized();
        if (!this.db) {
            console.warn('IndexStore: Database not initialized');
            return 0;
        }

        const stmt = this.db.prepare(`
            INSERT OR REPLACE INTO files (file_path, language, file_type, last_modified, content_preview, full_content)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        stmt.bind([
            entry.file_path,
            entry.language,
            entry.file_type,
            entry.last_modified,
            entry.content_preview || null,
            fullContent || null
        ]);
        stmt.step();
        const fileId = this.db.exec("SELECT last_insert_rowid()")[0].values[0][0] as number;
        stmt.free();
        this.save();
        return fileId;
    }

    async addSymbols(fileId: number, symbols: Symbol[]): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        // Delete existing symbols
        const deleteStmt = this.db.prepare('DELETE FROM symbols WHERE file_id = ?');
        deleteStmt.bind([fileId]);
        deleteStmt.step();
        deleteStmt.free();

        // Insert new symbols
        const insertStmt = this.db.prepare(`
            INSERT INTO symbols (file_id, name, kind, parent, start_line, end_line)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        for (const symbol of symbols) {
            insertStmt.bind([
                fileId,
                symbol.name,
                symbol.kind,
                symbol.parent || null,
                symbol.range.start_line,
                symbol.range.end_line
            ]);
            insertStmt.step();
            insertStmt.reset();
        }
        insertStmt.free();
        this.save();
    }

    async addImports(fileId: number, imports: string[]): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        const deleteStmt = this.db.prepare('DELETE FROM imports WHERE file_id = ?');
        deleteStmt.bind([fileId]);
        deleteStmt.step();
        deleteStmt.free();

        const insertStmt = this.db.prepare(`
            INSERT INTO imports (file_id, imported_path)
            VALUES (?, ?)
        `);

        for (const imp of imports) {
            insertStmt.bind([fileId, imp]);
            insertStmt.step();
            insertStmt.reset();
        }
        insertStmt.free();
        this.save();
    }

    async addExports(fileId: number, exports: string[]): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        const deleteStmt = this.db.prepare('DELETE FROM exports WHERE file_id = ?');
        deleteStmt.bind([fileId]);
        deleteStmt.step();
        deleteStmt.free();

        const insertStmt = this.db.prepare(`
            INSERT INTO exports (file_id, exported_symbol)
            VALUES (?, ?)
        `);

        for (const exp of exports) {
            insertStmt.bind([fileId, exp]);
            insertStmt.step();
            insertStmt.reset();
        }
        insertStmt.free();
        this.save();
    }

    async findFileByPath(filePath: string): Promise<FileEntry | null> {
        await this.ensureInitialized();
        if (!this.db) return null;

        const stmt = this.db.prepare('SELECT * FROM files WHERE file_path = ?');
        stmt.bind([filePath]);
        if (!stmt.step()) {
            stmt.free();
            return null;
        }

        const row = stmt.getAsObject() as any;
        stmt.free();

        return {
            file_path: row.file_path,
            language: row.language,
            file_type: row.file_type,
            last_modified: row.last_modified,
            content_preview: row.content_preview,
            symbols: [],
            imports: [],
            exports: []
        };
    }

    async searchSymbols(query: string, limit: number = 50): Promise<ResultItem[]> {
        await this.ensureInitialized();
        if (!this.db) return [];

        const stmt = this.db.prepare(`
            SELECT 
                s.name,
                s.kind,
                s.start_line,
                s.end_line,
                f.file_path,
                f.language
            FROM symbols s
            JOIN files f ON s.file_id = f.id
            WHERE s.name LIKE ? OR s.name LIKE ? OR s.name LIKE ?
            ORDER BY 
                CASE 
                    WHEN s.name = ? THEN 1
                    WHEN s.name LIKE ? THEN 2
                    ELSE 3
                END
            LIMIT ?
        `);

        const results: ResultItem[] = [];
        stmt.bind([query, query + '%', '%' + query + '%', query, query + '%', limit]);

        while (stmt.step()) {
            const row = stmt.getAsObject() as any;
            results.push({
                type: 'definition',
                symbol: row.name,
                file_path: row.file_path,
                line: row.start_line,
                score: 1.0,
                reason: `${row.kind} definition`
            });
        }
        stmt.free();
        return results;
    }

    async findUsages(symbolName: string): Promise<ResultItem[]> {
        await this.ensureInitialized();
        if (!this.db) return [];

        const results: ResultItem[] = [];

        // Find symbol definitions
        const symbolStmt = this.db.prepare(`
            SELECT DISTINCT
                f.file_path,
                s.start_line,
                s.name,
                s.kind
            FROM symbols s
            JOIN files f ON s.file_id = f.id
            WHERE s.name = ? OR s.name LIKE ?
        `);

        symbolStmt.bind([symbolName, '%' + symbolName + '%']);
        while (symbolStmt.step()) {
            const row = symbolStmt.getAsObject() as any;
            results.push({
                type: 'usage',
                symbol: row.name,
                file_path: row.file_path,
                line: row.start_line,
                score: 0.9,
                reason: `Found usage of ${symbolName}`
            });
        }
        symbolStmt.free();

        // Find imports
        const importStmt = this.db.prepare(`
            SELECT DISTINCT
                f.file_path,
                0 as start_line,
                i.imported_path as name,
                'import' as kind
            FROM imports i
            JOIN files f ON i.file_id = f.id
            WHERE i.imported_path LIKE ?
        `);

        importStmt.bind(['%' + symbolName + '%']);
        while (importStmt.step()) {
            const row = importStmt.getAsObject() as any;
            results.push({
                type: 'import',
                symbol: row.name,
                file_path: row.file_path,
                line: row.start_line,
                score: 0.9,
                reason: `Found usage of ${symbolName}`
            });
        }
        importStmt.free();

        return results;
    }

    async getFileCount(): Promise<number> {
        await this.ensureInitialized();
        if (!this.db) return 0;

        const result = this.db.exec('SELECT COUNT(*) as count FROM files');
        if (result.length === 0) return 0;
        return result[0].values[0][0] as number;
    }

    async deepTextSearch(query: string, limit: number = 100): Promise<ResultItem[]> {
        await this.ensureInitialized();
        if (!this.db) return [];

        const results: ResultItem[] = [];
        const queryLower = query.toLowerCase();
        const searchTerms = query.split(/\s+/).filter(t => t.length > 2);

        // Search in full content
        const stmt = this.db.prepare(`
            SELECT file_path, full_content, content_preview, language
            FROM files
            WHERE full_content IS NOT NULL
        `);

        while (stmt.step()) {
            const row = stmt.getAsObject() as any;
            const content = (row.full_content || row.content_preview || '').toLowerCase();
            
            if (!content) continue;

            // Check if query appears in content
            let score = 0;
            let matchLine = 0;

            if (content.includes(queryLower)) {
                score = 1.0;
                // Find the line number
                const lines = (row.full_content || row.content_preview || '').split('\n');
                for (let i = 0; i < lines.length; i++) {
                    if (lines[i].toLowerCase().includes(queryLower)) {
                        matchLine = i + 1;
                        break;
                    }
                }
            } else if (searchTerms.length > 0) {
                // Partial match - count how many terms match
                let matches = 0;
                for (const term of searchTerms) {
                    if (content.includes(term.toLowerCase())) {
                        matches++;
                    }
                }
                score = matches / searchTerms.length;
                if (score > 0.3) { // At least 30% of terms match
                    const lines = (row.full_content || row.content_preview || '').split('\n');
                    for (let i = 0; i < lines.length; i++) {
                        if (lines[i].toLowerCase().includes(searchTerms[0].toLowerCase())) {
                            matchLine = i + 1;
                            break;
                        }
                    }
                }
            }

            if (score > 0) {
                // Extract context around the match
                const lines = (row.full_content || row.content_preview || '').split('\n');
                const context = matchLine > 0 
                    ? lines.slice(Math.max(0, matchLine - 2), Math.min(lines.length, matchLine + 3)).join(' ')
                    : content.substring(0, 200);

                // Extract a cleaner snippet (first meaningful line)
                const snippet = this.extractCleanSnippet(context, query);
                
                results.push({
                    type: 'related',
                    symbol: query,
                    file_path: row.file_path,
                    line: matchLine || 1,
                    score: score,
                    reason: snippet
                });
            }
        }
        stmt.free();

        return results
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
    }

    private extractCleanSnippet(context: string, query: string): string {
        // Find the line containing the query
        const lines = context.split('\n');
        const queryLower = query.toLowerCase();
        
        for (const line of lines) {
            if (line.toLowerCase().includes(queryLower)) {
                // Clean up the line
                const cleaned = line.trim()
                    .replace(/\s+/g, ' ') // Normalize whitespace
                    .substring(0, 50); // Limit length
                return cleaned || `Found "${query}"`;
            }
        }
        
        // Fallback: return first meaningful line
        const firstLine = lines.find(l => l.trim().length > 10);
        if (firstLine) {
            return firstLine.trim().substring(0, 50);
        }
        
        return `Found "${query}" in file`;
    }

    async findRelatedSymbols(symbolName: string): Promise<ResultItem[]> {
        await this.ensureInitialized();
        if (!this.db) return [];

        const results: ResultItem[] = [];

        // Find files that import or use this symbol
        const importStmt = this.db.prepare(`
            SELECT DISTINCT f.file_path, f.full_content, f.language
            FROM imports i
            JOIN files f ON i.file_id = f.id
            WHERE i.imported_path LIKE ? OR i.imported_path LIKE ?
        `);

        importStmt.bind(['%' + symbolName + '%', '%/' + symbolName]);
        while (importStmt.step()) {
            const row = importStmt.getAsObject() as any;
            const content = (row.full_content || '').toLowerCase();
            
            if (content) {
                // Find where it's used in the file
                const lines = (row.full_content || '').split('\n');
                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i].toLowerCase();
                    if (line.includes(symbolName.toLowerCase()) && 
                        (line.includes('import') || line.includes('require') || line.includes('from'))) {
                        results.push({
                            type: 'import',
                            symbol: symbolName,
                            file_path: row.file_path,
                            line: i + 1,
                            score: 0.9,
                            reason: `Imports ${symbolName}`
                        });
                        break;
                    }
                }
            }
        }
        importStmt.free();

        // Find symbols in same files or related files
        const relatedStmt = this.db.prepare(`
            SELECT DISTINCT
                s2.name,
                s2.kind,
                s2.start_line,
                f.file_path
            FROM symbols s1
            JOIN files f ON s1.file_id = f.id
            JOIN symbols s2 ON s2.file_id = f.id
            WHERE s1.name = ? AND s2.name != ?
            LIMIT 20
        `);

        relatedStmt.bind([symbolName, symbolName]);
        while (relatedStmt.step()) {
            const row = relatedStmt.getAsObject() as any;
            results.push({
                type: 'related',
                symbol: row.name,
                file_path: row.file_path,
                line: row.start_line,
                score: 0.7,
                reason: `Related to ${symbolName}`
            });
        }
        relatedStmt.free();

        return results;
    }

    async addRelationships(fileId: number, symbols: Array<{ name: string; kind: string; range: { start_line: number } }>, content: string, filePath: string): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        // Extract relationships from code
        const lines = content.split('\n');
        
        for (const symbol of symbols) {
            const symbolLine = symbol.range.start_line - 1;
            if (symbolLine < 0 || symbolLine >= lines.length) continue;

            // Look for function calls in the next 50 lines
            const endLine = Math.min(symbolLine + 50, lines.length);
            
            for (let i = symbolLine; i < endLine; i++) {
                const line = lines[i];
                
                // Find function calls: methodName() or ClassName()
                const callMatches = line.matchAll(/(\w+)\s*\(/g);
                for (const match of callMatches) {
                    const calledSymbol = match[1];
                    if (calledSymbol && calledSymbol !== symbol.name && calledSymbol.length > 2) {
                        // Store relationship
                        try {
                            this.db.run(`
                                INSERT OR IGNORE INTO relations (source_type, source_id, target_type, target_id, relation_type)
                                VALUES (?, ?, ?, ?, ?)
                            `, [
                                'symbol',
                                symbol.name,
                                'symbol',
                                calledSymbol,
                                'calls'
                            ]);
                        } catch (err) {
                            // Ignore duplicates
                        }
                    }
                }
            }
        }
        
        this.save();
    }

    async clear(): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        this.db.run('DELETE FROM relations');
        this.db.run('DELETE FROM exports');
        this.db.run('DELETE FROM imports');
        this.db.run('DELETE FROM symbols');
        this.db.run('DELETE FROM files');
        this.save();
    }

    async getRelationships(
        sourceType?: string,
        sourceId?: string,
        relationType?: string
    ): Promise<Array<{
        source_type: string;
        source_id: string;
        target_type: string;
        target_id: string;
        relation_type: string;
        file_path?: string;
        line?: number;
    }>> {
        await this.ensureInitialized();
        if (!this.db) return [];

        let query = 'SELECT source_type, source_id, target_type, target_id, relation_type FROM relations WHERE 1=1';
        const params: any[] = [];

        if (sourceType) {
            query += ' AND source_type = ?';
            params.push(sourceType);
        }
        if (sourceId) {
            query += ' AND source_id = ?';
            params.push(sourceId);
        }
        if (relationType) {
            query += ' AND relation_type = ?';
            params.push(relationType);
        }

        const stmt = this.db.prepare(query);
        stmt.bind(params);

        const results: Array<{
            source_type: string;
            source_id: string;
            target_type: string;
            target_id: string;
            relation_type: string;
            file_path?: string;
            line?: number;
        }> = [];

        while (stmt.step()) {
            const row = stmt.getAsObject() as any;
            results.push({
                source_type: row.source_type,
                source_id: row.source_id,
                target_type: row.target_type,
                target_id: row.target_id,
                relation_type: row.relation_type
            });
        }
        stmt.free();

        return results;
    }

    async getSymbolInfo(symbolName: string): Promise<{
        name: string;
        file_path: string;
        start_line: number;
        end_line: number;
        kind: string;
    } | null> {
        await this.ensureInitialized();
        if (!this.db) return null;

        const stmt = this.db.prepare(`
            SELECT s.name, s.kind, s.start_line, s.end_line, f.file_path
            FROM symbols s
            JOIN files f ON s.file_id = f.id
            WHERE s.name = ?
            LIMIT 1
        `);
        stmt.bind([symbolName]);

        if (!stmt.step()) {
            stmt.free();
            return null;
        }

        const row = stmt.getAsObject() as any;
        stmt.free();

        return {
            name: row.name,
            file_path: row.file_path,
            start_line: row.start_line,
            end_line: row.end_line,
            kind: row.kind
        };
    }

    async addRelation(
        sourceId: string,
        targetId: string,
        relationType: string,
        filePath?: string,
        line?: number
    ): Promise<void> {
        await this.ensureInitialized();
        if (!this.db) return;

        try {
            this.db.run(`
                INSERT OR IGNORE INTO relations (source_type, source_id, target_type, target_id, relation_type)
                VALUES (?, ?, ?, ?, ?)
            `, [
                'symbol',
                sourceId,
                'symbol',
                targetId,
                relationType
            ]);
            this.save();
        } catch (err) {
            // Ignore duplicates
        }
    }

    close() {
        if (this.db) {
            this.save();
            this.db.close();
            this.db = null;
        }
    }
}
