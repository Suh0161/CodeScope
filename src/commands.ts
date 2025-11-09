import * as vscode from 'vscode';
import { Indexer } from './indexer';
import { RetrievalEngine } from './retrievalEngine';
import { ResultItem } from './types';
import { SearchUI } from './searchUI';

export class CodeScopeCommands {
    private indexer: Indexer;
    private retrievalEngine: RetrievalEngine;
    private statusBarItem: vscode.StatusBarItem;
    private searchUI: SearchUI;

    constructor(indexer: Indexer, retrievalEngine: RetrievalEngine, statusBarItem: vscode.StatusBarItem) {
        this.indexer = indexer;
        this.retrievalEngine = retrievalEngine;
        this.statusBarItem = statusBarItem;
        this.searchUI = new SearchUI(retrievalEngine, retrievalEngine.indexStore);
    }

    register(context: vscode.ExtensionContext) {
        context.subscriptions.push(
            // Main search - supports both agent calls (with query) and user UI
            vscode.commands.registerCommand('codescope.search', async (query?: string) => {
                if (query) {
                    // Called by agent with query - return structured results (all precise matches)
                    const results = await this.retrievalEngine.deepSearch(query, 0.1);
                    return {
                        results: results,
                        query,
                        count: results.length
                    };
                } else {
                    // Called by user - show interactive UI with live feedback
                    return this.searchUI.showInteractiveSearch();
                }
            }),
            // Reindex workspace
            vscode.commands.registerCommand('codescope.reindex', async () => {
                await this.reindexWorkspace();
            })
        );
    }

    private async reindexWorkspace() {
        const statusBarItem = this.statusBarItem;
        
        // Update status bar to show indexing in progress
        statusBarItem.text = '$(sync~spin) CodeScope';
        statusBarItem.tooltip = 'CodeScope AI - Indexing...';
        
        try {
            // Show progress notification
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'CodeScope AI',
                cancellable: false
            }, async (progress) => {
                progress.report({ increment: 0, message: 'Reindexing workspace...' });
                
                const result = await this.indexer.indexWorkspace();
                
                progress.report({ increment: 100, message: `Indexed ${result.indexed} files` });
                
                // Update status bar to show success
                statusBarItem.text = '$(check) CodeScope';
                statusBarItem.tooltip = `CodeScope AI - Indexed ${result.indexed} files`;
                
                vscode.window.showInformationMessage(`CodeScope AI: Reindexed ${result.indexed} files`);
            });
        } catch (error) {
            console.error('CodeScope AI: Reindexing error:', error);
            statusBarItem.text = '$(error) CodeScope';
            statusBarItem.tooltip = 'CodeScope AI - Indexing failed';
            vscode.window.showErrorMessage(`CodeScope AI: Failed to reindex: ${error}`);
        }
    }


    private async showResults(results: ResultItem[], title: string) {
        if (results.length === 0) {
            vscode.window.showInformationMessage('No results found');
            return;
        }

        // Create QuickPick items with cleaner, more visual display
        const items: vscode.QuickPickItem[] = results.map((result, index) => {
            const relativePath = vscode.workspace.asRelativePath(result.file_path);
            const fileName = relativePath.split('/').pop() || relativePath;
            const folderPath = relativePath.substring(0, relativePath.length - fileName.length);
            
            // Get icon based on result type
            const icon = this.getResultIcon(result.type);
            
            // Shorten reason text (max 60 chars)
            const shortReason = this.shortenReason(result.reason);
            
            // Format score as percentage
            const scorePercent = Math.round(result.score * 100);
            const scoreBadge = scorePercent >= 80 ? '$(star-full)' : scorePercent >= 60 ? '$(star-half)' : '$(star-empty)';
            
            return {
                label: `${icon} ${result.symbol}`,
                description: `${scoreBadge} ${scorePercent}% • ${fileName}:${result.line}`,
                detail: folderPath ? `${folderPath}${fileName} • ${shortReason}` : shortReason,
                picked: index === 0
            };
        });

        const selected = await vscode.window.showQuickPick(items, {
            title: `${title} (${results.length} results)`,
            canPickMany: false,
            matchOnDescription: false,
            matchOnDetail: false
        });

        if (selected) {
            const result = results[items.indexOf(selected)];
            await this.openFileAtLine(result.file_path, result.line);
        }
    }

    private getResultIcon(type: string): string {
        // Professional VS Code icons
        switch (type) {
            case 'definition':
                return '$(symbol-class)'; // Class/type definition
            case 'usage':
                return '$(symbol-method)'; // Method/function usage
            case 'import':
                return '$(import)'; // Import statement
            case 'related':
                return '$(link-external)'; // Related code (external link icon)
            default:
                return '$(file-code)'; // Code file
        }
    }

    private shortenReason(reason: string, maxLength: number = 60): string {
        if (reason.length <= maxLength) return reason;
        
        // Try to find a good break point
        const truncated = reason.substring(0, maxLength - 3);
        const lastSpace = truncated.lastIndexOf(' ');
        
        if (lastSpace > maxLength * 0.7) {
            return truncated.substring(0, lastSpace) + '...';
        }
        
        return truncated + '...';
    }

    private async openFileAtLine(filePath: string, line: number) {
        const uri = vscode.Uri.file(filePath);
        const document = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(document);
        const position = new vscode.Position(Math.max(0, line - 1), 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    }
}

