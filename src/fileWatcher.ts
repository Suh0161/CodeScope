import * as vscode from 'vscode';
import * as chokidar from 'chokidar';
import { Indexer } from './indexer';

export class FileWatcher implements vscode.Disposable {
    private watcher: chokidar.FSWatcher | null = null;
    private indexer: Indexer;
    private workspaceRoot: string;
    private debounceTimer: NodeJS.Timeout | null = null;
    private pendingFiles: Set<string> = new Set();

    constructor(indexer: Indexer, workspaceRoot: string) {
        this.indexer = indexer;
        this.workspaceRoot = workspaceRoot;
        this.startWatching();
    }

    private startWatching() {
        const config = vscode.workspace.getConfiguration('codescope');
        const excludePatterns = config.get<string[]>('excludePatterns', [
            '**/node_modules/**',
            '**/.git/**',
            '**/dist/**',
            '**/build/**',
            '**/.vscode/**'
        ]);

        const ignore = excludePatterns.map(pattern => {
            // Convert glob pattern to chokidar ignore pattern
            return pattern.replace(/\*\*/g, '**');
        });

        this.watcher = chokidar.watch(this.workspaceRoot, {
            ignored: ignore,
            ignoreInitial: true,
            persistent: true
        });

        this.watcher
            .on('add', (path) => this.handleFileChange(path))
            .on('change', (path) => this.handleFileChange(path))
            .on('unlink', (path) => this.handleFileDelete(path));
    }

    private handleFileChange(filePath: string) {
        this.pendingFiles.add(filePath);

        // Debounce: wait 500ms before indexing
        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
        }

        this.debounceTimer = setTimeout(() => {
            const files = Array.from(this.pendingFiles);
            this.pendingFiles.clear();

            // Index files in batch
            files.forEach(file => {
                this.indexer.indexFile(file).catch(err => {
                    console.error(`Error indexing ${file}:`, err);
                });
            });
        }, 500);
    }

    private handleFileDelete(filePath: string) {
        this.pendingFiles.delete(filePath);
        this.indexer.removeFile(filePath).catch(err => {
            console.error(`Error removing ${filePath}:`, err);
        });
    }

    dispose() {
        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
        }
        if (this.watcher) {
            this.watcher.close();
        }
    }
}

