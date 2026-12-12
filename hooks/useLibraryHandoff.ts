/**
 * Prompt Library → tool hand-off.
 *
 * Purpose: put Prompt Library content into another tool's input (Chat message or Prompt
 * Enhancer raw request) and switch to that tool. Chat input is appended to, never
 * overwritten; the Prompt Enhancer request is replaced.
 *
 * External dependencies: workspace state setter and the mode switcher from `App`.
 * Fallback semantics: not applicable (pure state updates).
 * Timeout strategy: not applicable.
 */
import { useCallback, type SetStateAction } from 'react';
import type { LibraryHandoffTarget } from '../components/views/promptLibrary/libraryUi';
import type { Mode, PromptEnhancerSettings } from '../types';

type ModeValueSetter = {
  (key: 'chatInput', value: SetStateAction<string>, mode: Mode): void;
  (key: 'promptEnhancerSettings', value: SetStateAction<PromptEnhancerSettings>, mode: Mode): void;
};

/**
 * @param setModeValue - Workspace state setter (`useWorkspaceState().setValue`).
 * @param switchMode - Activates a tool.
 * @returns Hand-off callback for `PromptLibraryWorkspace`.
 */
export const useLibraryHandoff = (setModeValue: ModeValueSetter, switchMode: (mode: Mode) => void) =>
  useCallback(
    (target: LibraryHandoffTarget, text: string) => {
      if (target === 'chat') {
        setModeValue('chatInput', previous => (previous.trim() ? `${previous}\n\n${text}` : text), 'chat');
      } else {
        setModeValue('promptEnhancerSettings', previous => ({ ...previous, rawPrompt: text }), 'promptEnhancer');
      }
      switchMode(target);
    },
    [setModeValue, switchMode],
  );
