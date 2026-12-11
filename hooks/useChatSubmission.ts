import { useCallback } from 'react';
import type { FormEvent } from 'react';
import type { Mode, ChatMessage, ChatSettings, AIProviderSettings } from '../types';
import type { WorkspaceState } from './useWorkspaceState';
import type { ProviderInfo } from '../services/providerRegistry';
import type { ProviderTextResponse } from '../services/providerClient';
import { getProviderLabel, requiresApiKey } from '../services/providerRegistry';
import type { SetModeValue } from './useMainFormProps';
import { sendChatMessage } from '../services/aiService';
import { bindProviderConfigToSignal } from '../services/providerClient';
import { fileToGenerativePart } from '../utils/fileUtils';
import { resolveProviderSelection } from '../utils/providerSettings';

interface UseChatSubmissionParams {
  activeMode: Mode;
  aiProviderSettings: AIProviderSettings;
  activeProviderInfo?: ProviderInfo;
  chatSettings: ChatSettings;
  canSubmit: boolean;
  chatInput: string;
  chatFiles: File[] | null;
  getStateForMode: (mode: Mode) => WorkspaceState;
  setModeValue: SetModeValue;
  /** Receives the run's AbortController so the caller can offer a Stop button. */
  onRunStart?: (controller: AbortController) => void;
  /** Called when the run settles (success, failure, or stop) with the same controller. */
  onRunEnd?: (controller: AbortController) => void;
}

export const useChatSubmission = ({
  activeMode,
  aiProviderSettings,
  activeProviderInfo,
  chatSettings,
  canSubmit,
  chatInput,
  chatFiles,
  getStateForMode,
  setModeValue,
  onRunStart,
  onRunEnd,
}: UseChatSubmissionParams) => {
  const resolveChatProviderConfig = useCallback(
    () => resolveProviderSelection(aiProviderSettings, 'chat'),
    [aiProviderSettings],
  );

  const mergeProviderUpdate = useCallback(
    (history: ChatMessage[], update: ProviderTextResponse): ChatMessage[] => {
      if (history.length === 0) {
        return history;
      }

      const lastIndex = history.length - 1;
      const lastMessage = history[lastIndex];
      if (!lastMessage || lastMessage.role !== 'model') {
        return history;
      }

      const existingParts = Array.isArray(lastMessage.parts) ? lastMessage.parts : [];
      let nextParts: ChatMessage['parts'];

      if (existingParts.length > 0 && 'text' in existingParts[0]) {
        nextParts = existingParts.map((part, index) => {
          if (index === 0 && 'text' in part) {
            return { ...part, text: update.text };
          }
          return part;
        });
      } else {
        nextParts = [{ text: update.text }];
      }

      const nextMessage: ChatMessage = {
        ...lastMessage,
        parts: nextParts,
      };

      if (update.thinking && update.thinking.length > 0) {
        nextMessage.thinking = update.thinking.map((segment) => ({ ...segment }));
      } else if (nextMessage.thinking) {
        delete nextMessage.thinking;
      }

      const updatedHistory = [...history];
      updatedHistory[lastIndex] = nextMessage;
      return updatedHistory;
    },
    [],
  );

  return useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (!canSubmit) return;

      const modeAtSubmit = activeMode;
      const { providerId, model } = resolveChatProviderConfig();
      const providerInfo: ProviderInfo | undefined =
        activeProviderInfo && activeProviderInfo.id === providerId ? activeProviderInfo : undefined;
      const providerLabel = providerInfo?.label ?? getProviderLabel(providerId);
      const providerRequiresKey = providerInfo?.requiresApiKey ?? requiresApiKey(providerId);

      if (providerRequiresKey) {
        const apiKeyForProvider = aiProviderSettings.apiKeys?.[providerId]?.trim();
        if (!apiKeyForProvider) {
          setModeValue(
            'error',
            {
              message: `${providerLabel} requires an API key. Please add it in settings before starting a chat.`,
            },
            modeAtSubmit,
          );
          return;
        }
      }

      const historyBeforeMessage = [...getStateForMode(modeAtSubmit).chatHistory];
      const trimmedInput = chatInput.trim();

      const fileParts = chatFiles ? await Promise.all(chatFiles.map(fileToGenerativePart)) : [];
      const textParts = trimmedInput ? [{ text: trimmedInput }] : [];
      const userMessageParts = [...fileParts, ...textParts];

      if (userMessageParts.length === 0) {
        return;
      }

      const userMessage: ChatMessage = { role: 'user', parts: userMessageParts };
      const placeholder: ChatMessage = { role: 'model', parts: [{ text: '' }], thinking: [] };

      setModeValue('chatHistory', prev => [...prev, userMessage, placeholder], modeAtSubmit);
      setModeValue('chatInput', '', modeAtSubmit);
      setModeValue('chatFiles', null, modeAtSubmit);
      setModeValue('isStreamingResponse', true, modeAtSubmit);
      setModeValue('error', null, modeAtSubmit);

      // Pin this reply's provider/model/key to its own signal so a settings or tool change while
      // it streams cannot switch providers mid-response; expose the controller for Stop.
      const controller = new AbortController();
      bindProviderConfigToSignal(controller.signal, {
        providerId,
        model,
        apiKey: aiProviderSettings.apiKeys?.[providerId],
        maxOutputTokens: aiProviderSettings.maxOutputTokens,
      });
      onRunStart?.(controller);

      try {
        const response = await sendChatMessage({
          history: historyBeforeMessage,
          userMessage: userMessageParts,
          systemInstruction: chatSettings.systemInstruction,
          vectorStoreSettings: chatSettings.vectorStore,
          generation: chatSettings.generation,
          signal: controller.signal,
          onUpdate: (partial) => {
            setModeValue(
              'chatHistory',
              (prev) => mergeProviderUpdate(prev, partial),
              modeAtSubmit,
            );
          },
        });

        setModeValue(
          'chatHistory',
          prev => mergeProviderUpdate(prev, response),
          modeAtSubmit,
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // Stopped by the user: keep whatever streamed so far; drop the placeholder only if empty.
          setModeValue('chatHistory', prev => {
            const last = prev[prev.length - 1];
            const partialText = last?.role === 'model'
              ? last.parts.map(part => ('text' in part ? part.text : '')).join('').trim()
              : '';
            return last?.role === 'model' && !partialText ? prev.slice(0, -1) : prev;
          }, modeAtSubmit);
          return;
        }
        console.error('Chat error:', err);
        const errorMessage = err instanceof Error ? err.message : 'An unknown error occurred.';
        setModeValue('error', { message: `Chat failed: ${errorMessage}` }, modeAtSubmit);
        setModeValue('chatHistory', prev => (prev.length > 0 ? prev.slice(0, prev.length - 1) : prev), modeAtSubmit);
      } finally {
        setModeValue('isStreamingResponse', false, modeAtSubmit);
        onRunEnd?.(controller);
      }
    },
    [
      activeMode,
      activeProviderInfo,
      aiProviderSettings,
      chatSettings.systemInstruction,
      chatSettings.vectorStore,
      chatSettings.generation,
      canSubmit,
      chatInput,
      chatFiles,
      getStateForMode,
      resolveChatProviderConfig,
      mergeProviderUpdate,
      setModeValue,
      onRunStart,
      onRunEnd,
    ],
  );
};
