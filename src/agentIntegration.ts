import * as vscode from 'vscode';
import { RetrievalEngine } from './retrievalEngine';
import { Indexer } from './indexer';
import { getAgentAPI } from './agentAPI';

/**
 * Integrates CodeScope with Cursor's AI agent
 * Makes CodeScope discoverable and usable by the agent
 */
export class AgentIntegration {
    private retrievalEngine: RetrievalEngine;
    private indexer: Indexer;
    private agentAPI: NonNullable<ReturnType<typeof getAgentAPI>>;

    constructor(retrievalEngine: RetrievalEngine, indexer: Indexer) {
        this.retrievalEngine = retrievalEngine;
        this.indexer = indexer;
        const api = getAgentAPI(retrievalEngine, indexer);
        if (!api) {
            throw new Error('Failed to initialize Agent API');
        }
        this.agentAPI = api;
    }

    /**
     * Register CodeScope as a tool/participant for AI agents
     */
    register(context: vscode.ExtensionContext) {
        const api = this.agentAPI; // Capture for closure
        
        // Expose search function globally so agents can access it
        (global as any).codescope = {
            search: async (query: string) => {
                return await api.search(query);
            },
            answerCausal: async (query: string) => {
                return await api.answerCausalQuestion(query);
            },
            getRelationships: async (symbol: string) => {
                return await api.getRelationships(symbol);
            },
            getContext: async (symbol: string, file: string, line: number) => {
                return await api.getContext(symbol, file, line);
            }
        };

        // Register as a chat participant (if Chat API is available)
        this.registerChatParticipant(context);

        console.log('CodeScope: Agent integration registered');
        console.log('CodeScope: Available at global.codescope for agents');
    }

    private registerChatParticipant(context: vscode.ExtensionContext) {
        try {
            // Try to register as chat participant for Cursor/VS Code agents
            if (vscode.chat && (vscode.chat as any).createChatParticipant) {
                const participant = (vscode.chat as any).createChatParticipant(
                    'codescope',
                    {
                        name: 'CodeScope',
                        description: 'Intelligent codebase search and relationship analysis',
                        fullName: 'CodeScope AI Search'
                    },
                    {
                        provideFollowups: async (request: any, response: any, token: vscode.CancellationToken) => {
                            return [];
                        }
                    }
                );

                context.subscriptions.push(participant);
                console.log('CodeScope: Registered as chat participant');
            }
        } catch (err) {
            // Chat API might not be available, that's okay
            console.log('CodeScope: Chat API not available, using command-based integration');
        }
    }

    /**
     * Make CodeScope commands agent-friendly with structured responses
     */
    async executeCommandForAgent(command: string, args: any[]): Promise<any> {
        const api = this.agentAPI;
        
        switch (command) {
            case 'codescope.search':
                const query = args[0] || '';
                const results = await api.search(query);
                return {
                    success: true,
                    data: results,
                    summary: results.summary
                };

            case 'codescope.answerCausal':
                const causalQuery = args[0] || '';
                const causalResult = await api.answerCausalQuestion(causalQuery);
                return {
                    success: true,
                    data: causalResult,
                    answer: causalResult.answer
                };

            case 'codescope.getRelationships':
                const symbol = args[0] || '';
                const relationships = await api.getRelationships(symbol);
                return {
                    success: true,
                    data: relationships
                };

            default:
                return {
                    success: false,
                    error: `Unknown command: ${command}`
                };
        }
    }
}

