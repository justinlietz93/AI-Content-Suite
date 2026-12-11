import type { AIProviderSettings, FeatureModelPreferences, Mode, AIProviderId } from '../types';
import { DEFAULT_PROVIDER_MODELS } from '../config/providerConfig';
import { MODE_IDS } from '../constants/uiConstants';
import { AI_PROVIDERS } from '../services/providerRegistry';

const MODE_SET = new Set<Mode>(MODE_IDS);
const PROVIDER_SET = new Set<AIProviderId>(AI_PROVIDERS.map(provider => provider.id));

export const sanitizeFeatureModelPreferences = (
  rawPreferences?: Partial<Record<string, unknown>>,
): FeatureModelPreferences => {
  if (!rawPreferences || typeof rawPreferences !== 'object') {
    return {};
  }

  const sanitized: FeatureModelPreferences = {};
  for (const [modeKey, value] of Object.entries(rawPreferences)) {
    if (!MODE_SET.has(modeKey as Mode)) {
      continue;
    }
    if (!value || typeof value !== 'object') {
      continue;
    }

    const providerId = (value as { provider?: AIProviderId }).provider;
    if (!providerId || !PROVIDER_SET.has(providerId)) {
      continue;
    }

    const modelValue = (value as { model?: unknown }).model;
    sanitized[modeKey as Mode] = {
      provider: providerId,
      model: typeof modelValue === 'string' ? modelValue.trim() : '',
    };
  }

  return sanitized;
};

/**
 * Resolves the provider and model a feature mode should use.
 *
 * A per-feature override wins. When the override names a provider but no model, the global model
 * is reused only if it belongs to the same provider; otherwise the override provider's default
 * model is used. This prevents e.g. sending an OpenAI model id to Gemini.
 *
 * @param settings - Persisted provider settings.
 * @param mode - Feature mode whose override should apply (omit for the global selection).
 * @returns Provider id and a non-empty model id.
 * @throws Never; unknown providers fall back to the global selection.
 * @remarks Side effects: none.
 */
export const resolveProviderSelection = (
  settings: Pick<AIProviderSettings, 'selectedProvider' | 'selectedModel' | 'featureModelPreferences'>,
  mode?: Mode,
): { providerId: AIProviderId; model: string } => {
  const override = mode ? settings.featureModelPreferences?.[mode] : undefined;
  const globalModel = settings.selectedModel?.trim() || DEFAULT_PROVIDER_MODELS[settings.selectedProvider] || '';

  if (!override || !PROVIDER_SET.has(override.provider)) {
    return { providerId: settings.selectedProvider, model: globalModel };
  }

  const overrideModel = override.model?.trim();
  if (overrideModel) {
    return { providerId: override.provider, model: overrideModel };
  }
  return {
    providerId: override.provider,
    model: override.provider === settings.selectedProvider
      ? globalModel
      : DEFAULT_PROVIDER_MODELS[override.provider] ?? '',
  };
};
