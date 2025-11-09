import * as vscode from 'vscode';
import { Indexer } from './indexer';
import { IndexStore } from './indexStore';
import { RetrievalEngine } from './retrievalEngine';
import { CodeScopeCommands } from './commands';
import { FileWatcher } from './fileWatcher';
import { getAgentAPI } from './agentAPI';
import { AgentIntegration } from './agentIntegration';

let indexer: Indexer;
let indexStore: IndexStore;
let retrievalEngine: RetrievalEngine;
let fileWatcher: FileWatcher;
let statusBarItem: vscode.StatusBarItem;

export async function activate(context: vscode.ExtensionContext) {
    console.log('CodeScope AI: Starting activation...');

    try {
        // Initialize components
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (!workspaceFolder) {
            vscode.window.showWarningMessage('CodeScope AI: No workspace folder found');
            console.warn('CodeScope AI: No workspace folder - extension will not activate');
            return;
        }

        console.log('CodeScope AI: Workspace folder found:', workspaceFolder.uri.fsPath);

        // Create database path
        const indexPath = vscode.Uri.joinPath(context.globalStorageUri, 'codescope', 'index.db');
        console.log('CodeScope AI: Database path:', indexPath.fsPath);

        // Initialize store (async initialization)
        try {
            indexStore = new IndexStore(indexPath.fsPath);
            // Wait for initialization to complete
            await indexStore.initPromise;
            console.log('CodeScope AI: IndexStore initialized');
        } catch (err) {
            console.error('CodeScope AI: Failed to initialize IndexStore:', err);
            vscode.window.showErrorMessage(`CodeScope AI: Failed to initialize index store: ${err}`);
            return;
        }

        retrievalEngine = new RetrievalEngine(indexStore);
        indexer = new Indexer(indexStore, workspaceFolder.uri.fsPath);
        console.log('CodeScope AI: Core components initialized');

        // Initialize Agent API for programmatic access
        getAgentAPI(retrievalEngine, indexer);
        console.log('CodeScope AI: Agent API initialized');

        // Register agent integration (makes CodeScope discoverable by Cursor's agent)
        const agentIntegration = new AgentIntegration(retrievalEngine, indexer);
        agentIntegration.register(context);
        console.log('CodeScope AI: Agent integration active');

        // Create status bar item
        statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
        statusBarItem.command = 'codescope.reindex';
        statusBarItem.text = '$(search) CodeScope';
        statusBarItem.tooltip = 'CodeScope AI - Click to reindex';
        statusBarItem.show();
        context.subscriptions.push(statusBarItem);
        console.log('CodeScope AI: Status bar item created');

        // Initialize commands
        const commands = new CodeScopeCommands(indexer, retrievalEngine, statusBarItem);
        commands.register(context);
        console.log('CodeScope AI: Commands registered');

        // Setup file watcher for incremental indexing
        fileWatcher = new FileWatcher(indexer, workspaceFolder.uri.fsPath);
        context.subscriptions.push(fileWatcher);
        console.log('CodeScope AI: File watcher initialized');

        // Index on startup if configured
        const config = vscode.workspace.getConfiguration('codescope');
        if (config.get<boolean>('indexOnStartup', true)) {
            console.log('CodeScope AI: Starting initial indexing...');
            indexer.indexWorkspace().then(() => {
                statusBarItem.text = '$(check) CodeScope';
                statusBarItem.tooltip = 'CodeScope AI - Index up to date';
                console.log('CodeScope AI: Initial indexing completed');
            }).catch(err => {
                console.error('CodeScope AI: Indexing error:', err);
                statusBarItem.text = '$(error) CodeScope';
                statusBarItem.tooltip = 'CodeScope AI - Indexing failed';
            });
        }

        console.log('CodeScope AI is now active!');
    } catch (error) {
        console.error('CodeScope AI: Activation failed:', error);
        vscode.window.showErrorMessage(`CodeScope AI: Failed to activate: ${error}`);
    }
}

export function deactivate() {
    if (fileWatcher) {
        fileWatcher.dispose();
    }
    if (indexStore) {
        indexStore.close();
    }
}

