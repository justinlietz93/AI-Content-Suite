/**
 * Single source of truth for "does this tool have enough input to run?".
 *
 * Purpose: App.tsx (to enable the submit button) and submissionService (as a guard) previously
 * each carried their own copy of this switch, which could drift apart. Both now call this.
 *
 * External dependencies: none (pure function).
 * Fallback semantics: unknown modes are never ready.
 * Timeout strategy: not applicable.
 */
import type { Mode } from '../types';

export interface ReadinessInputs {
  currentFiles: File[] | null;
  summaryTextInput: string;
  reasoningPrompt: string;
  scaffolderPrompt: string;
  requestSplitterSpec: string;
  promptEnhancerRawPrompt: string;
  agentDesignerGoal: string;
  chatInput?: string;
  chatFiles?: File[] | null;
  isStreamingResponse?: boolean;
}

/**
 * Reports whether `mode` has the input it needs.
 *
 * @param mode - Tool to check.
 * @param inputs - The tool's current inputs.
 * @returns True when a run can start.
 */
export const isReadyToSubmit = (mode: Mode, inputs: ReadinessInputs): boolean => {
  const hasFiles = !!inputs.currentFiles && inputs.currentFiles.length > 0;
  const has = (value: string | undefined) => !!value && value.trim().length > 0;

  switch (mode) {
    case 'technical':
      return hasFiles || has(inputs.summaryTextInput);
    case 'styleExtractor':
    case 'rewriter':
    case 'mathFormatter':
      return hasFiles;
    case 'reasoningStudio':
      return hasFiles || has(inputs.reasoningPrompt);
    case 'scaffolder':
      return hasFiles || has(inputs.scaffolderPrompt);
    case 'requestSplitter':
      return hasFiles || has(inputs.requestSplitterSpec);
    case 'promptEnhancer':
      return hasFiles || has(inputs.promptEnhancerRawPrompt);
    case 'agentDesigner':
      return hasFiles || has(inputs.agentDesignerGoal);
    case 'promptLibrary':
      // The Prompt Library runs searches from its own panel and has no submit step.
      return false;
    case 'chat':
      return (has(inputs.chatInput) || (!!inputs.chatFiles && inputs.chatFiles.length > 0)) && !inputs.isStreamingResponse;
    default:
      return false;
  }
};
