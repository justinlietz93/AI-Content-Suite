import React, { useState, useEffect, useCallback, useRef } from 'react';
import type {
  ChatSettings,
  SavedPrompt,
  AIProviderSettings,
  AIProviderId,
  ModelOption,
  VectorStoreSettings,
  FeatureModelPreferences,
  Mode,
} from '../../types';
import type { ProviderInfo, EmbeddingProviderInfo } from '../../services/providerRegistry';
import { DEFAULT_PROVIDER_MODELS } from '../../constants';
import {
  EMBEDDING_PROVIDERS,
  requiresEmbeddingApiKey,
  getEmbeddingProviderDefaultEndpoint,
} from '../../services/providerRegistry';
import { useResizableModal } from '../../hooks/useResizableModal';
import { sanitizeFeatureModelPreferences } from '../../utils/providerSettings';
import { GlobalProviderSection } from './settings/GlobalProviderSection';
import { FeatureOverridesSection } from './settings/FeatureOverridesSection';
import { VectorStoreSection } from './settings/VectorStoreSection';
import { ChatPresetsSection } from './settings/ChatPresetsSection';
import { SettingsModalHeader } from './settings/SettingsModalHeader';
import { SettingsModalFooter } from './settings/SettingsModalFooter';
import {
  ensureVectorStoreSettings,
  withDefaults,
  featurePreferenceCount,
  sanitizeVectorStoreSettings,
} from './settings/helpers';
import type { SettingsCategoryId } from './settings/categories';
import { SETTINGS_CATEGORIES } from './settings/categories';
import { SettingsCategoryTabs } from './settings/SettingsCategoryTabs';
import { SettingsCategorySidebar } from './settings/SettingsCategorySidebar';
import { createVectorStoreHandlers } from './settings/vectorStoreHandlers';



interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSettings: ChatSettings;
  providerSettings: AIProviderSettings;
  providers: ProviderInfo[];
  onSave: (newSettings: ChatSettings, providerSettings: AIProviderSettings) => void;
  onFetchModels: (
    providerId: AIProviderId,
    apiKey?: string,
    options?: { signal?: AbortSignal; forceRefresh?: boolean },
  ) => Promise<ModelOption[]>;
  savedPrompts: SavedPrompt[];
  onSavePreset: (name: string, prompt: string) => void;
  onDeletePreset: (name: string) => void;
}

/**
 * Presents the workspace settings experience inside a full-featured, resizable modal window.
 *
 * @param props - Collection of event handlers and the current workspace configuration state.
 * @returns A rendered modal tree bound to the provided state values.
 */
export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  currentSettings,
  providerSettings,
  providers,
  onSave,
  onFetchModels,
  savedPrompts,
  onSavePreset,
  onDeletePreset,
}) => {
  const [editedSettings, setEditedSettings] = useState<ChatSettings>(() => withDefaults(currentSettings));
  const [editedProviderSettings, setEditedProviderSettings] = useState<AIProviderSettings>(providerSettings);
  const [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('global');
  const loadRequestIdRef = useRef(0);
  const { windowStyle, isResizing, handleResizePointerDown, handleOverlayClick, scrollbarClassName: WORKSPACE_SCROLLBAR_CLASS } =
    useResizableModal(isOpen, onClose);



  const updateVectorStore = useCallback((updater: (prev: VectorStoreSettings) => VectorStoreSettings) => {
    setEditedSettings(prev => {
      const currentVector = ensureVectorStoreSettings(prev.vectorStore);
      return {
        ...prev,
        vectorStore: updater(currentVector),
      };
    });
  }, []);

  const enableFeatureOverride = useCallback((mode: Mode, enabled: boolean) => {
    setEditedProviderSettings(prev => {
      const nextPreferences: FeatureModelPreferences = { ...(prev.featureModelPreferences ?? {}) };
      if (enabled) {
        const globalModel = prev.selectedModel?.trim() || DEFAULT_PROVIDER_MODELS[prev.selectedProvider] || '';
        nextPreferences[mode] = {
          provider: prev.selectedProvider,
          model: globalModel,
        };
      } else {
        delete nextPreferences[mode];
      }

      return {
        ...prev,
        featureModelPreferences: featurePreferenceCount(nextPreferences) > 0 ? nextPreferences : undefined,
      };
    });
  }, []);

  const updateFeaturePreference = useCallback((mode: Mode, updater: (prev: { provider: AIProviderId; model: string }) => {
    provider: AIProviderId;
    model: string;
  }) => {
    setEditedProviderSettings(prev => {
      const existing = prev.featureModelPreferences?.[mode] ?? {
        provider: prev.selectedProvider,
        model: prev.selectedModel?.trim() || DEFAULT_PROVIDER_MODELS[prev.selectedProvider] || '',
      };
      const nextPreferences: FeatureModelPreferences = {
        ...(prev.featureModelPreferences ?? {}),
        [mode]: updater(existing),
      };
      return {
        ...prev,
        featureModelPreferences: nextPreferences,
      };
    });
  }, []);

  const loadModels = useCallback(async (providerId: AIProviderId, apiKey?: string) => {
    const providerInfo = providers.find(p => p.id === providerId);
    const trimmedKey = apiKey?.trim();

    if (providerInfo?.requiresApiKey && !trimmedKey) {
      setModelOptions([]);
      setModelsError(`${providerInfo.label} requires an API key to load models.`);
      setModelsLoading(false);
      return;
    }

    const requestId = ++loadRequestIdRef.current;
    setModelsLoading(true);
    setModelsError(null);
    setModelOptions([]);

    try {
      const models = await onFetchModels(providerId, trimmedKey, { forceRefresh: true });
      if (loadRequestIdRef.current !== requestId) {
        return;
      }
      setModelOptions(models);
      if (models.length > 0) {
        setEditedProviderSettings(prev => {
          if (prev.selectedProvider !== providerId) return prev;
          if (models.some(model => model.id === prev.selectedModel)) {
            return prev;
          }
          // Prefer the provider's default model over whatever sorts first alphabetically.
          const preferred = models.find(model => model.id === DEFAULT_PROVIDER_MODELS[providerId]) ?? models[0];
          return { ...prev, selectedModel: preferred.id };
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setModelsError(message);
      setModelOptions([]);
    } finally {
      if (loadRequestIdRef.current === requestId) {
        setModelsLoading(false);
      }
    }
  }, [onFetchModels, providers]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setEditedSettings(withDefaults(currentSettings));
    setEditedProviderSettings(providerSettings);
    setModelOptions([]);
    setModelsError(null);
    setModelsLoading(false);
    setSelectedPreset('');
    setActiveCategory('global');
  }, [isOpen, currentSettings, providerSettings]);


  useEffect(() => {
    if (isOpen) {
      const providerId = providerSettings.selectedProvider;
      const apiKey = providerSettings.apiKeys?.[providerId];
      loadModels(providerId, apiKey);
    }
  }, [isOpen, providerSettings, loadModels]);

  const handleSave = () => {
    const providerId = editedProviderSettings.selectedProvider;
    const trimmedModel = editedProviderSettings.selectedModel.trim();
    const fallbackModel = DEFAULT_PROVIDER_MODELS[providerId] ?? DEFAULT_PROVIDER_MODELS[providerSettings.selectedProvider];

    const sanitizedApiKeys = Object.entries(editedProviderSettings.apiKeys || {}).reduce<AIProviderSettings['apiKeys']>((acc, [key, value]) => {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (trimmed) {
        acc[key as AIProviderId] = trimmed;
      }
      return acc;
    }, {});

    const sanitizedVectorStore = sanitizeVectorStoreSettings(editedSettings.vectorStore);

    const sanitizedFeaturePreferences = sanitizeFeatureModelPreferences(editedProviderSettings.featureModelPreferences);
    const finalFeaturePreferences = featurePreferenceCount(sanitizedFeaturePreferences) > 0
      ? sanitizedFeaturePreferences
      : undefined;

    const finalProviderSettings: AIProviderSettings = {
      selectedProvider: providerId,
      selectedModel: trimmedModel || fallbackModel,
      apiKeys: sanitizedApiKeys,
      featureModelPreferences: finalFeaturePreferences,
      maxOutputTokens: Math.max(1, Math.round(editedProviderSettings.maxOutputTokens)),
    };

    const finalChatSettings: ChatSettings = {
      ...editedSettings,
      vectorStore: sanitizedVectorStore,
    };

    onSave(finalChatSettings, finalProviderSettings);
  };

  const handleProviderChange = (providerId: AIProviderId) => {
    setEditedProviderSettings(prev => {
      const fallbackModel = DEFAULT_PROVIDER_MODELS[providerId] ?? prev.selectedModel;
      return {
        ...prev,
        selectedProvider: providerId,
        selectedModel: fallbackModel,
      };
    });
    const apiKey = editedProviderSettings.apiKeys?.[providerId];
    loadModels(providerId, apiKey);
  };

  const handleApiKeyChange = (providerId: AIProviderId, value: string) => {
    setEditedProviderSettings(prev => ({
      ...prev,
      apiKeys: { ...prev.apiKeys, [providerId]: value },
    }));
  };

  const handleModelInputChange = (value: string) => {
    setEditedProviderSettings(prev => ({
      ...prev,
      selectedModel: value,
    }));
  };

  const handleMaxOutputTokensChange = (value: number) => {
    setEditedProviderSettings(prev => ({
      ...prev,
      maxOutputTokens: Math.max(1, Math.round(value)),
    }));
  };

  const vectorStoreHandlers = createVectorStoreHandlers(updateVectorStore);

  const handleLoadPreset = (name: string) => {
    const preset = savedPrompts.find(p => p.name === name);
    if (preset) {
      setEditedSettings({ ...editedSettings, systemInstruction: preset.prompt });
      setSelectedPreset(name);
    } else {
      setSelectedPreset('');
    }
  };

  const handleSaveAsPreset = () => {
    const name = window.prompt('Enter a name for this preset:', selectedPreset || 'New Preset');
    if (name && name.trim() !== '') {
      onSavePreset(name.trim(), editedSettings.systemInstruction);
      setSelectedPreset(name.trim());
    }
  };

  const handleDeletePreset = () => {
    if (selectedPreset && window.confirm(`Are you sure you want to delete the preset "${selectedPreset}"?`)) {
      onDeletePreset(selectedPreset);
      setSelectedPreset('');
    }
  };



  const selectedProviderInfo = providers.find(p => p.id === editedProviderSettings.selectedProvider);
  const globalProviderLabel = selectedProviderInfo?.label ?? 'Selected provider';
  const selectedApiKey = editedProviderSettings.apiKeys?.[editedProviderSettings.selectedProvider] ?? '';
  const vectorStoreSettings = ensureVectorStoreSettings(editedSettings.vectorStore);
  const embeddingSettings = vectorStoreSettings.embedding;
  const selectedEmbeddingProviderInfo = EMBEDDING_PROVIDERS.find(
    provider => provider.id === embeddingSettings.provider,
  ) as EmbeddingProviderInfo | undefined;
  const embeddingEndpointPlaceholder =
    embeddingSettings.provider === 'custom'
      ? 'https://your-embedding-endpoint/v1/embeddings'
      : getEmbeddingProviderDefaultEndpoint(embeddingSettings.provider) ?? '';
  const embeddingRequiresApiKey = requiresEmbeddingApiKey(embeddingSettings.provider);
  const featurePreferences = editedProviderSettings.featureModelPreferences ?? {};
  const globalModelName = editedProviderSettings.selectedModel?.trim() || DEFAULT_PROVIDER_MODELS[editedProviderSettings.selectedProvider] || '';
  const activeCategoryConfig = SETTINGS_CATEGORIES.find(category => category.id === activeCategory);

  const renderCategoryContent = () => {
    switch (activeCategory) {
      case 'global':
        return (
          <GlobalProviderSection
            providers={providers}
            selectedProviderId={editedProviderSettings.selectedProvider}
            selectedModel={editedProviderSettings.selectedModel}
            selectedApiKey={selectedApiKey}
            maxOutputTokens={editedProviderSettings.maxOutputTokens}
            modelOptions={modelOptions}
            modelsLoading={modelsLoading}
            modelsError={modelsError}
            onProviderChange={handleProviderChange}
            onApiKeyChange={handleApiKeyChange}
            onModelChange={handleModelInputChange}
            onMaxOutputTokensChange={handleMaxOutputTokensChange}
            onRefreshModels={() => loadModels(editedProviderSettings.selectedProvider, selectedApiKey)}
          />
        );
      case 'feature-overrides':
        return (
          <FeatureOverridesSection
            providers={providers}
            featurePreferences={featurePreferences}
            globalProviderLabel={globalProviderLabel}
            globalModelName={globalModelName}
            selectedProviderId={editedProviderSettings.selectedProvider}
            onToggleOverride={enableFeatureOverride}
            onUpdatePreference={updateFeaturePreference}
          />
        );
      case 'vector-store':
        return (
          <VectorStoreSection
            vectorStoreSettings={vectorStoreSettings}
            embeddingEndpointPlaceholder={embeddingEndpointPlaceholder}
            embeddingRequiresApiKey={embeddingRequiresApiKey}
            selectedEmbeddingProviderInfo={selectedEmbeddingProviderInfo}
            {...vectorStoreHandlers}
          />
        );
      case 'chat-presets':
        return (
          <ChatPresetsSection
            savedPrompts={savedPrompts}
            selectedPreset={selectedPreset}
            systemInstruction={editedSettings.systemInstruction}
            generation={editedSettings.generation}
            onSelectPreset={handleLoadPreset}
            onDeletePreset={handleDeletePreset}
            onSystemInstructionChange={value => {
              setEditedSettings({ ...editedSettings, systemInstruction: value });
              if (selectedPreset) setSelectedPreset('');
            }}
            onGenerationChange={updater => {
              setEditedSettings(prev => ({
                ...prev,
                generation: updater(prev.generation),
              }));
              if (selectedPreset) setSelectedPreset('');
            }}
          />
        );
      default:
        return null;
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-10 z-50 transition-opacity duration-300 animate-fade-in-scale"
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-settings-modal"
    >
      <div
        data-testid="settings-modal-window"
        className={`relative flex flex-col overflow-hidden rounded-2xl bg-background/95 border border-border-color shadow-[0_48px_140px_-40px_rgba(0,0,0,0.85)] backdrop-blur-md ${
          isResizing ? 'select-none' : ''
        }`}
        style={windowStyle}
      >
        <SettingsModalHeader onClose={onClose} />
        <SettingsCategoryTabs
          categories={SETTINGS_CATEGORIES}
          activeCategory={activeCategory}
          onSelect={categoryId => setActiveCategory(categoryId)}
        />

        <div className="flex flex-1 overflow-hidden">
          <SettingsCategorySidebar
            categories={SETTINGS_CATEGORIES}
            activeCategory={activeCategory}
            onSelect={categoryId => setActiveCategory(categoryId)}
            scrollbarClassName={WORKSPACE_SCROLLBAR_CLASS}
          />

          <div
            className="relative flex-1 bg-background/85"
            role="tabpanel"
            id={`settings-panel-${activeCategory}`}
            aria-labelledby={`settings-tab-${activeCategory}`}
          >
            <div
              key={activeCategory}
              className={`h-full overflow-y-auto ${WORKSPACE_SCROLLBAR_CLASS} px-6 py-6 sm:px-9 sm:py-8 transition-opacity duration-200 ease-out`}
            >
              {activeCategoryConfig && (
                <div className="mb-6 hidden sm:block">
                  <h3 className="text-lg font-semibold text-text-primary">{activeCategoryConfig.label}</h3>
                  <p className="mt-1 text-sm text-text-secondary/80">{activeCategoryConfig.description}</p>
                </div>
              )}
              {renderCategoryContent()}
            </div>
          </div>
        </div>

        <SettingsModalFooter onClose={onClose} onSave={handleSave} onSaveAsPreset={handleSaveAsPreset} />
        <div
          className="absolute bottom-0 right-0 p-3 cursor-nwse-resize text-text-secondary/70 hover:text-primary transition-colors duration-150"
          onPointerDown={handleResizePointerDown}
          role="presentation"
          aria-hidden="true"
          data-testid="settings-modal-resize-handle"
        >
          <div
            className={`pointer-events-none h-3 w-3 border-b border-r border-current ${
              isResizing ? 'opacity-100' : 'opacity-70'
            }`}
          />
        </div>
      </div>
    </div>
  );
};
