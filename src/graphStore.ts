// CodeScope AI v2.0 - Graph Database for Relationship Queries
// Stores and queries code relationships (imports, calls, extends, etc.)
// Currently uses SQLite, can be swapped for Neo4j later

import { GraphNode, GraphEdge, GraphView, ModuleAnalytics } from './types-v2';
import { IndexStore } from './indexStore';

export interface IGraphStore {
    addNode(node: GraphNode): Promise<void>;
    addEdge(edge: GraphEdge): Promise<void>;
    getNode(nodeId: string): Promise<GraphNode | null>;
    getNeighbors(nodeId: string, relationType?: string): Promise<GraphNode[]>;
    getEdges(sourceId?: string, targetId?: string, relationType?: string): Promise<GraphEdge[]>;
    getGraphView(centerNodeId: string, depth: number): Promise<GraphView>;
    calculateCentrality(nodeId: string): Promise<number>;
    getModuleAnalytics(modulePath: string): Promise<ModuleAnalytics | null>;
    clear(): Promise<void>;
}

/**
 * Graph store implementation using IndexStore's relations table
 * Enhanced for v2.0 with enhanced graph operations
 */
export class GraphStore implements IGraphStore {
    private indexStore: IndexStore;

    constructor(indexStore: IndexStore) {
        this.indexStore = indexStore;
    }

    async addNode(node: GraphNode): Promise<void> {
        // Nodes are stored implicitly through edges
        // For explicit node storage, we'd add a nodes table
        // For now, nodes are created when edges are added
    }

    async addEdge(edge: GraphEdge): Promise<void> {
        // Use existing IndexStore relations table
        await this.indexStore.addRelation(
            edge.source_id,
            edge.target_id,
            edge.relation_type,
            edge.metadata?.file_path,
            edge.metadata?.line
        );
    }

    async getNode(nodeId: string): Promise<GraphNode | null> {
        // Get node by checking if it appears in any edges
        const edges = await this.getEdges(nodeId);
        if (edges.length === 0) {
            // Check if it's a target
            const incomingEdges = await this.getEdges(undefined, nodeId);
            if (incomingEdges.length === 0) return null;
        }

        // Extract node info from edges
        const edgesAsSource = await this.getEdges(nodeId);
        const edgesAsTarget = await this.getEdges(undefined, nodeId);

        return {
            id: nodeId,
            type: 'symbol', // Default, could be enhanced
            name: nodeId,
            metadata: {
                fan_in: edgesAsTarget.length,
                fan_out: edgesAsSource.length
            }
        };
    }

    async getNeighbors(nodeId: string, relationType?: string): Promise<GraphNode[]> {
        const edges = await this.getEdges(nodeId, undefined, relationType);
        const neighborIds = new Set<string>();

        for (const edge of edges) {
            neighborIds.add(edge.target_id);
        }

        // Also get incoming edges
        const incomingEdges = await this.getEdges(undefined, nodeId, relationType);
        for (const edge of incomingEdges) {
            neighborIds.add(edge.source_id);
        }

        const neighbors: GraphNode[] = [];
        for (const neighborId of neighborIds) {
            const node = await this.getNode(neighborId);
            if (node) {
                neighbors.push(node);
            }
        }

        return neighbors;
    }

    async getEdges(sourceId?: string, targetId?: string, relationType?: string): Promise<GraphEdge[]> {
        const relationships = await this.indexStore.getRelationships(
            sourceId ? 'symbol' : undefined,
            sourceId || undefined,
            relationType
        );

        const edges: GraphEdge[] = [];
        for (const rel of relationships) {
            if (targetId && rel.target_id !== targetId) continue;
            if (relationType && rel.relation_type !== relationType) continue;

            edges.push({
                source_id: rel.source_id,
                target_id: rel.target_id,
                relation_type: rel.relation_type as any,
                metadata: {
                    file_path: rel.file_path,
                    line: rel.line
                }
            });
        }

        return edges;
    }

    async getGraphView(centerNodeId: string, depth: number = 2): Promise<GraphView> {
        const nodes = new Map<string, GraphNode>();
        const edges: GraphEdge[] = [];

        // BFS traversal
        const queue: Array<{ nodeId: string; currentDepth: number }> = [{ nodeId: centerNodeId, currentDepth: 0 }];
        const visited = new Set<string>();

        while (queue.length > 0) {
            const { nodeId, currentDepth } = queue.shift()!;
            if (visited.has(nodeId) || currentDepth > depth) continue;
            visited.add(nodeId);

            const node = await this.getNode(nodeId);
            if (node) {
                nodes.set(nodeId, node);
            }

            if (currentDepth < depth) {
                const neighbors = await this.getNeighbors(nodeId);
                const nodeEdges = await this.getEdges(nodeId);

                for (const edge of nodeEdges) {
                    edges.push(edge);
                    if (!visited.has(edge.target_id)) {
                        queue.push({ nodeId: edge.target_id, currentDepth: currentDepth + 1 });
                    }
                }
            }
        }

        return {
            nodes: Array.from(nodes.values()),
            edges,
            center_node_id: centerNodeId,
            depth
        };
    }

    async calculateCentrality(nodeId: string): Promise<number> {
        // Simple degree centrality (fan-in + fan-out)
        const edgesAsSource = await this.getEdges(nodeId);
        const edgesAsTarget = await this.getEdges(undefined, nodeId);

        return edgesAsSource.length + edgesAsTarget.length;
    }

    async getModuleAnalytics(modulePath: string): Promise<ModuleAnalytics | null> {
        // Find all symbols in the module
        const symbols = await this.indexStore.searchSymbols('', 1000); // Get all, filter by path
        const moduleSymbols = symbols.filter(s => s.file_path.startsWith(modulePath));

        let fanIn = 0;
        let fanOut = 0;

        for (const symbol of moduleSymbols) {
            const edgesOut = await this.getEdges(symbol.symbol);
            const edgesIn = await this.getEdges(undefined, symbol.symbol);
            fanOut += edgesOut.length;
            fanIn += edgesIn.length;
        }

        const centrality = await this.calculateCentrality(moduleSymbols[0]?.symbol || '');

        return {
            module_name: modulePath.split('/').pop() || modulePath,
            file_path: modulePath,
            fan_in: fanIn,
            fan_out: fanOut,
            centrality
        };
    }

    async clear(): Promise<void> {
        // Clear is handled by IndexStore
    }
}

