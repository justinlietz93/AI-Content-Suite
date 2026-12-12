/**
 * Starts a run for a non-chat tool and wires its state setters, cancellation, and provider pin.
 *
 * Purpose: extracted from App.tsx. Creates one AbortController per run (registered so Stop and
 * Reset can cancel it), pins that run's provider configuration to the controller's signal, and
 * forwards the tool's inputs to `handleSubmission`.
 *
 * External dependencies: `handleSubmission` (which performs the provider calls).
 * Fallback semantics: errors are surfaced through the mode's `error` state by handleSubmission.
 * Timeout strategy: none; cancellation via the registered AbortController.
 */
import { useCallback, type MutableRefObject } from 'react';
import type { AIProviderId, ChatSettings, Mode } from '../types';
import type { WorkspaceState } from './useWorkspaceState';
import type { SetModeValue } from './useMainFormProps';
import { handleSubmission } from '../services/submissionService';
import { bindProviderConfigToSignal } from '../services/providerClient';

interface UseFeatureSubmissionParams {
  activeMode: Mode;
  abortControllersRef: MutableRefObject<Partial<Record<Mode, AbortController>>>;
  buildProviderConfigForMode: (mode: Mode) => {
    providerId: AIProviderId;
    model: string;
    apiKey?: string;
    maxOutputTokens?: number;
  };
  chatSettings: ChatSettings;
  getStateForMode: (mode: Mode) => WorkspaceState;
  setModeValue: SetModeValue;
}

/**
 * @returns A callback that starts a run for the currently active tool.
 * @remarks Side effects: network I/O via handleSubmission; mutates `abortControllersRef`.
 */
export const useFeatureSubmission = ({
  activeMode,
  abortControllersRef,
  buildProviderConfigForMode,
  chatSettings,
  getStateForMode,
  setModeValue,
}: UseFeatureSubmissionParams) =>
  useCallback(() => {
    const modeAtSubmission = activeMode;
    const controller = new AbortController();
    abortControllersRef.current[modeAtSubmission] = controller;
    // Pin the provider for the whole multi-step run so switching tools mid-run cannot change it.
    bindProviderConfigToSignal(controller.signal, buildProviderConfigForMode(modeAtSubmission));

    const stateForMode = getStateForMode(modeAtSubmission);

    const submissionPromise = handleSubmission({
      activeMode: modeAtSubmission,
      currentFiles: stateForMode.currentFiles,
      settings: {
        summaryTextInput: stateForMode.summaryTextInput,
        useHierarchical: stateForMode.useHierarchical,
        summaryFormat: stateForMode.summaryFormat,
        styleTarget: stateForMode.styleTarget,
        rewriteStyle: stateForMode.rewriteStyle,
        rewriteInstructions: stateForMode.rewriteInstructions,
        rewriteLength: stateForMode.rewriteLength,
        reasoningPrompt: stateForMode.reasoningPrompt,
        reasoningSettings: stateForMode.reasoningSettings,
        scaffolderPrompt: stateForMode.scaffolderPrompt,
        scaffolderSettings: stateForMode.scaffolderSettings,
        requestSplitterSpec: stateForMode.requestSplitterSpec,
        requestSplitterSettings: stateForMode.requestSplitterSettings,
        promptEnhancerSettings: stateForMode.promptEnhancerSettings,
        agentDesignerSettings: stateForMode.agentDesignerSettings,
        chatSettings,
      },
      setAppState: value => setModeValue('appState', value, modeAtSubmission),
      setError: value => setModeValue('error', value, modeAtSubmission),
      setProcessedData: value => setModeValue('processedData', value, modeAtSubmission),
      setProgress: value => setModeValue('progress', value, modeAtSubmission),
      setNextStepSuggestions: value => setModeValue('nextStepSuggestions', value, modeAtSubmission),
      setSuggestionsLoading: value => setModeValue('suggestionsLoading', value, modeAtSubmission),
      signal: controller.signal,
    });

    submissionPromise
      .finally(() => {
        if (abortControllersRef.current[modeAtSubmission] === controller) {
          delete abortControllersRef.current[modeAtSubmission];
        }
      })
      .catch(() => {
        // Errors are handled within handleSubmission
      });
  }, [abortControllersRef, activeMode, buildProviderConfigForMode, chatSettings, getStateForMode, setModeValue]);
