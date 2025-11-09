// CodeScope AI v2.0 - Standalone Core API
// IDE-agnostic core that can be used by any IDE or company
// No VS Code dependencies - pure TypeScript/Node.js

export { Indexer } from '../indexer';
export { RetrievalEngineV2 } from '../retrievalEngineV2';
export { IndexStore } from '../indexStore';
export * from '../types';
export * from '../types-v2';
export * from '../vectorStore';
export { GraphStore } from '../graphStore';
export { EmbeddingService } from '../embedder';
export { ChunkingService } from '../chunker';
export { CodeScopeAPI, createCodeScopeAPI } from './api';

