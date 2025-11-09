// CodeScope AI v2.0 - Professional Search UI with Live Visual Feedback
// Provides interactive search experience with real-time suggestions

import * as vscode from 'vscode';
import { RetrievalEngine } from './retrievalEngine';
import { IndexStore } from './indexStore';
import { ResultItem } from './types';
import { AdvancedSearch, AdvancedSearchOptions } from './advancedSearch';

export class SearchUI {
    private retrievalEngine: RetrievalEngine;
    private indexStore: IndexStore;
    private advancedSearch: AdvancedSearch;
    private quickPick: vscode.QuickPick<vscode.QuickPickItem> | null = null;
    private searchDebounceTimer: NodeJS.Timeout | null = null;
    private suggestionDebounceTimer: NodeJS.Timeout | null = null;
    private currentSuggestions: string[] = [];

    constructor(retrievalEngine: RetrievalEngine, indexStore: IndexStore) {
        this.retrievalEngine = retrievalEngine;
        this.indexStore = indexStore;
        this.advancedSearch = new AdvancedSearch(retrievalEngine, indexStore);
    }

    /**
     * Show interactive search with live visual feedback
     */
    async showInteractiveSearch(): Promise<void> {
        // Create QuickPick for interactive search
        this.quickPick = vscode.window.createQuickPick();
        this.quickPick.title = 'CodeScope AI Search';
        this.quickPick.placeholder = 'Type to search... (symbol, pattern, or natural language)';
        this.quickPick.matchOnDescription = false;
        this.quickPick.matchOnDetail = false;
        this.quickPick.canSelectMany = false;

        // Show loading state initially
        this.quickPick.items = [{
            label: '$(sync~spin) Type your query to search...',
            description: '',
            detail: ''
        }];
        this.quickPick.busy = false;

        // Handle input changes with debounce
        this.quickPick.onDidChangeValue(async (value) => {
            await this.handleInputChange(value);
            await this.updateSuggestions(value);
        });

        // Handle selection
        this.quickPick.onDidAccept(async () => {
            await this.handleSelection();
        });

        // Handle escape
        this.quickPick.onDidHide(() => {
            this.cleanup();
        });

        this.quickPick.show();
    }

    private async handleInputChange(value: string) {
        if (!this.quickPick) return;

        // Clear previous debounce
        if (this.searchDebounceTimer) {
            clearTimeout(this.searchDebounceTimer);
        }

        // If empty, show placeholder
        if (!value.trim()) {
            this.quickPick.items = [{
                label: '$(search) Start typing to search...',
                description: 'Try: symbol names, patterns, or natural language queries',
                detail: 'Tip: Use filters like "lang:typescript" or "in:src" for precision'
            }];
            this.quickPick.busy = false;
            return;
        }

        // Show loading state
        this.quickPick.busy = true;
        this.quickPick.items = [{
            label: '$(sync~spin) Searching...',
            description: '',
            detail: ''
        }];

        // Debounce search (wait 300ms after user stops typing)
        this.searchDebounceTimer = setTimeout(async () => {
            await this.performAdvancedSearch(value);
        }, 300);
    }

    private async updateSuggestions(value: string) {
        if (!this.quickPick || value.length < 2) return;

        // Clear previous suggestion debounce
        if (this.suggestionDebounceTimer) {
            clearTimeout(this.suggestionDebounceTimer);
        }

        // Debounce suggestions (faster than search)
        this.suggestionDebounceTimer = setTimeout(async () => {
            try {
                const suggestions = await this.advancedSearch.getSuggestions(value, 5);
                this.currentSuggestions = suggestions;

                // Update placeholder with suggestions
                if (suggestions.length > 0 && this.quickPick) {
                    const suggestionText = suggestions.slice(0, 3).join(', ');
                    this.quickPick.placeholder = `Type to search... (Suggestions: ${suggestionText}...)`;
                }
            } catch (error) {
                // Ignore suggestion errors
            }
        }, 150);
    }

    private async performAdvancedSearch(query: string) {
        if (!this.quickPick) return;

        try {
            // Detect if query contains filter syntax
            const filterMatch = query.match(/^(.+?)\s+(?:in|from|type|lang):(.+)$/i);
            let searchOptions: AdvancedSearchOptions = {
                query: filterMatch ? filterMatch[1] : query,
                mode: 'smart'
            };

            // Parse simple filters from query
            if (filterMatch) {
                const filterType = filterMatch[2].toLowerCase();
                if (filterType.includes('ts') || filterType.includes('typescript')) {
                    searchOptions.filters = { language: ['typescript'] };
                } else if (filterType.includes('js') || filterType.includes('javascript')) {
                    searchOptions.filters = { language: ['javascript'] };
                } else if (filterType.includes('py') || filterType.includes('python')) {
                    searchOptions.filters = { language: ['python'] };
                } else if (filterType.includes('src')) {
                    searchOptions.scopes = [{ path: 'src/**' }];
                } else if (filterType.includes('backend')) {
                    searchOptions.scopes = [{ path: 'backend/**' }];
                }
            }

            // Perform advanced search
            const results = await this.advancedSearch.search(searchOptions);

            if (results.length === 0) {
                this.quickPick.items = [
                    {
                        label: '$(info) No results found',
                        description: `No matches for "${query}"`,
                        detail: 'Try: different query, check filters, or use suggestions below'
                    },
                    ...this.createSuggestionItems(query)
                ];
                this.quickPick.busy = false;
                return;
            }

            // Convert to professional QuickPick items
            const items = this.createProfessionalItems(results, query);
            this.quickPick.items = items;
            this.quickPick.busy = false;

            // Update title with result count
            this.quickPick.title = `CodeScope AI: "${query}" (${results.length} results)`;

        } catch (error) {
            this.quickPick.items = [{
                label: '$(error) Search error',
                description: String(error),
                detail: ''
            }];
            this.quickPick.busy = false;
        }
    }

    private createSuggestionItems(query: string): vscode.QuickPickItem[] {
        if (this.currentSuggestions.length === 0) return [];

        return this.currentSuggestions.slice(0, 3).map(suggestion => ({
            label: `$(lightbulb) ${suggestion}`,
            description: 'Suggestion - Press Enter to search',
            detail: `Did you mean "${suggestion}"?`
        }));
    }

    private createProfessionalItems(results: ResultItem[], query: string): vscode.QuickPickItem[] {
        return results.map((result, index) => {
            const relativePath = vscode.workspace.asRelativePath(result.file_path);
            const fileName = relativePath.split('/').pop() || relativePath;
            const folderPath = relativePath.substring(0, relativePath.length - fileName.length);
            
            // Professional icon based on type
            const icon = this.getProfessionalIcon(result.type);
            
            // Clean, concise reason
            const reason = this.formatReason(result.reason, 50);
            
            // Score badge (professional style)
            const scorePercent = Math.round(result.score * 100);
            const scoreLabel = scorePercent >= 90 ? 'High' : scorePercent >= 70 ? 'Medium' : 'Low';
            
            return {
                label: `${icon} ${result.symbol}`,
                description: `${fileName}:${result.line} • ${scoreLabel} relevance (${scorePercent}%)`,
                detail: folderPath ? `${folderPath}${fileName} • ${reason}` : reason,
                picked: index === 0
            };
        });
    }

    private getProfessionalIcon(type: string): string {
        // Use VS Code's professional icon set (same as commands.ts)
        switch (type) {
            case 'definition':
                return '$(symbol-class)'; // Class/definition icon
            case 'usage':
                return '$(symbol-method)'; // Method/usage icon
            case 'import':
                return '$(import)'; // Import icon
            case 'related':
                return '$(link-external)'; // External link icon (more professional than $(link))
            default:
                return '$(file-code)'; // Code file icon
        }
    }

    private formatReason(reason: string, maxLength: number = 50): string {
        // Clean and truncate reason text professionally
        const cleaned = reason
            .replace(/Found in file content:/gi, '')
            .replace(/Symbol definition:/gi, '')
            .trim();
        
        if (cleaned.length <= maxLength) return cleaned;
        
        const truncated = cleaned.substring(0, maxLength - 3);
        const lastSpace = truncated.lastIndexOf(' ');
        
        if (lastSpace > maxLength * 0.7) {
            return truncated.substring(0, lastSpace) + '...';
        }
        
        return truncated + '...';
    }

    private async handleSelection() {
        if (!this.quickPick || this.quickPick.selectedItems.length === 0) return;

        const selected = this.quickPick.selectedItems[0];
        const query = this.quickPick.value;

        // Check if it's a suggestion item
        if (selected.label.includes('$(lightbulb)')) {
            // User selected a suggestion - search for that instead
            const suggestion = selected.label.replace('$(lightbulb) ', '').trim();
            this.quickPick.value = suggestion;
            await this.performAdvancedSearch(suggestion);
            return;
        }
        
        // Find the corresponding result
        const results = await this.advancedSearch.search({
            query,
            mode: 'smart'
        });
        const selectedIndex = this.quickPick.items.indexOf(selected);
        
        if (selectedIndex >= 0 && selectedIndex < results.length) {
            const result = results[selectedIndex];
            await this.openFileAtLine(result.file_path, result.line);
        }

        this.quickPick.hide();
        this.cleanup();
    }

    private async openFileAtLine(filePath: string, line: number) {
        const uri = vscode.Uri.file(filePath);
        const document = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(document);
        const position = new vscode.Position(Math.max(0, line - 1), 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    }

    private cleanup() {
        if (this.searchDebounceTimer) {
            clearTimeout(this.searchDebounceTimer);
            this.searchDebounceTimer = null;
        }
        if (this.suggestionDebounceTimer) {
            clearTimeout(this.suggestionDebounceTimer);
            this.suggestionDebounceTimer = null;
        }
        this.quickPick = null;
        this.currentSuggestions = [];
    }
}

