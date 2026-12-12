/**
 * Field-level change handlers for the vector store / embedding settings panel.
 *
 * Purpose: build the `VectorStoreSection` callbacks from a single immutable `updateVectorStore`
 * updater, keeping `SettingsModal.tsx` under the 500-line limit.
 *
 * External dependencies: none (pure state updaters).
 * Fallback semantics: switching embedding provider resets model and endpoint to that provider's
 * defaults; a non-numeric top-K keeps the previous value.
 * Timeout strategy: not applicable.
 */
import type { EmbeddingProviderId, VectorStoreSettings } from '../../../types';
import { DEFAULT_EMBEDDING_MODELS } from '../../../constants';
import { getEmbeddingProviderDefaultEndpoint } from '../../../services/providerRegistry';

type VectorStoreUpdater = (updater: (prev: VectorStoreSettings) => VectorStoreSettings) => void;

/**
 * Creates the change handlers consumed by `VectorStoreSection`.
 *
 * @param updateVectorStore - Applies an immutable update to the edited vector store settings.
 * @returns Handlers keyed by the `VectorStoreSection` prop names.
 */
export const createVectorStoreHandlers = (updateVectorStore: VectorStoreUpdater) => ({
    onEnabledChange: (enabled: boolean) => {
      updateVectorStore(prev => ({ ...prev, enabled }));
    },

    onUrlChange: (value: string) => {
      updateVectorStore(prev => ({ ...prev, url: value }));
    },

    onCollectionChange: (value: string) => {
      updateVectorStore(prev => ({ ...prev, collection: value }));
    },

    onApiKeyChange: (value: string) => {
      updateVectorStore(prev => ({ ...prev, apiKey: value }));
    },

    onTopKChange: (value: string) => {
      const numericValue = Number(value);
      updateVectorStore(prev => ({
        ...prev,
        topK: value === '' ? 0 : Number.isFinite(numericValue) ? numericValue : prev.topK,
      }));
    },

    onEmbeddingProviderChange: (providerId: EmbeddingProviderId) => {
      updateVectorStore(prev => {
        if (prev.embedding.provider === providerId) {
          return { ...prev, embedding: { ...prev.embedding, provider: providerId } };
        }
        const defaultModel = DEFAULT_EMBEDDING_MODELS[providerId] ?? '';
        const defaultEndpoint = getEmbeddingProviderDefaultEndpoint(providerId) ?? '';
        return {
          ...prev,
          embedding: {
            ...prev.embedding,
            provider: providerId,
            model: defaultModel,
            baseUrl: providerId === 'custom' ? '' : defaultEndpoint,
          },
        };
      });
    },

    onEmbeddingModelChange: (value: string) => {
      updateVectorStore(prev => ({
        ...prev,
        embedding: { ...prev.embedding, model: value },
      }));
    },

    onEmbeddingApiKeyChange: (value: string) => {
      updateVectorStore(prev => ({
        ...prev,
        embedding: { ...prev.embedding, apiKey: value },
      }));
    },

    onEmbeddingBaseUrlChange: (value: string) => {
      updateVectorStore(prev => ({
        ...prev,
        embedding: { ...prev.embedding, baseUrl: value },
      }));
    },
});
