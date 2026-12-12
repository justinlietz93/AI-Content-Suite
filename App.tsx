import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { ProgressBar } from './components/ui/ProgressBar';
import { ReportModal } from './components/modals/ReportModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { useStarfield } from './hooks/useStarfield';
import type { Mode } from './types';
import { INITIAL_PROGRESS } from './constants';
import { TABS, DESCRIPTION_TEXT, getButtonText } from './constants/uiConstants';
import { setActiveProviderConfig } from './services/aiService';
import { AI_PROVIDERS, fetchModelsForProvider } from './services/providerRegistry';
import {
  downloadReasoningArtifact,
  downloadScaffoldArtifact,
  downloadRequestSplitterArtifact,
  downloadPromptEnhancerArtifact,
  downloadAgentDesignerArtifact,
} from './utils/downloadUtils';
import { useWorkspaceState } from './hooks/useWorkspaceState';
import { usePersistentChatSettings } from './hooks/usePersistentChatSettings';
import { usePersistentProviderSettings } from './hooks/usePersistentProviderSettings';
import { useSavedPrompts } from './hooks/useSavedPrompts';
import { useLayoutPreferences } from './hooks/useLayoutPreferences';
import { useMainFormProps } from './hooks/useMainFormProps';
import { useChatSubmission } from './hooks/useChatSubmission';
import { useFeatureSubmission } from './hooks/useFeatureSubmission';
import { useLibraryHandoff } from './hooks/useLibraryHandoff';
import { deepClone } from './utils/deepClone';
import { isReadyToSubmit } from './utils/submissionReadiness';
import { ErrorPanel } from './components/layouts/ErrorPanel';
import { MobileSidebarOverlay } from './components/layouts/MobileSidebarOverlay';
import { MenuBar } from './components/layouts/MenuBar';
import { Sidebar } from './components/layouts/Sidebar';

import { ChatInterface } from './components/layouts/ChatInterface';
import { MainForm } from './components/layouts/MainForm';
import { SubmitButton } from './components/ui/SubmitButton';
import { StopButton } from './components/ui/StopButton';
import { ResultsViewer } from './components/layouts/ResultsViewer';
import { FeaturePanel } from './components/layouts/FeaturePanel';
import { PromptLibraryWorkspace } from './components/views/promptLibrary/PromptLibraryWorkspace';
import { WORKSPACE_CARD_STYLE } from './config/uiConfig';

const App: React.FC = () => {
  const [activeMode, setActiveMode] = useState<Mode>('technical');
  const {
    state: modeState,
    setValue: setModeValue,
    mergeState,
    resetMode,
    getStateForMode,
  } = useWorkspaceState(activeMode);
  const abortControllersRef = useRef<Partial<Record<Mode, AbortController>>>({});
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const { chatSettings, setChatSettings } = usePersistentChatSettings();
  const {
    providerSettings: aiProviderSettings,
    setProviderSettings: setAiProviderSettings,
    resolveProviderForMode,
    activeProviderInfo,
    activeProviderLabel,
    activeModelName,
    providerStatusText,
    providerStatusTone,
    providerSummaryText,
  } = usePersistentProviderSettings(activeMode);
  const { savedPrompts, savePreset: handleSavePromptPreset, deletePreset: handleDeletePromptPreset } = useSavedPrompts();
  const { isSidebarCollapsed, toggleSidebar } = useLayoutPreferences();

  const activeTabDefinition = useMemo(
    () => TABS.find(tab => tab.id === activeMode),
    [activeMode],
  );

  const {
    currentFiles,
    appState,
    progress,
    processedData,
    error,
    nextStepSuggestions,
    suggestionsLoading,
    styleTarget,
    rewriteStyle,
    rewriteInstructions,
    rewriteLength,
    useHierarchical,
    summaryFormat,
    summarySearchTerm,
    summaryTextInput,
    reasoningPrompt,
    reasoningSettings,
    scaffolderPrompt,
    scaffolderSettings,
    requestSplitterSpec,
    requestSplitterSettings,
    promptEnhancerSettings,
    agentDesignerSettings,
    chatHistory,
    isStreamingResponse,
    chatInput,
    chatFiles,
  } = modeState;

  useStarfield('space-background');

  /** Provider/model/key/token ceiling that a run in `mode` should use. */
  const buildProviderConfigForMode = useCallback(
    (mode: Mode) => {
      const { providerId, model } = resolveProviderForMode(mode);
      return {
        providerId,
        model,
        apiKey: aiProviderSettings.apiKeys?.[providerId],
        maxOutputTokens: aiProviderSettings.maxOutputTokens,
      };
    },
    [aiProviderSettings, resolveProviderForMode],
  );

  useEffect(() => {
    // Global config drives labels/report footers; each run additionally pins its own config.
    setActiveProviderConfig(buildProviderConfigForMode(activeMode));
  }, [activeMode, buildProviderConfigForMode]);

  const canSubmit = useMemo(() => isReadyToSubmit(activeMode, {
    currentFiles,
    summaryTextInput,
    reasoningPrompt,
    scaffolderPrompt,
    requestSplitterSpec,
    promptEnhancerRawPrompt: promptEnhancerSettings.rawPrompt,
    agentDesignerGoal: agentDesignerSettings.goal,
    chatInput,
    chatFiles,
    isStreamingResponse,
  }), [
    activeMode,
    currentFiles,
    summaryTextInput,
    reasoningPrompt,
    scaffolderPrompt,
    requestSplitterSpec,
    promptEnhancerSettings.rawPrompt,
    agentDesignerSettings.goal,
    chatInput,
    chatFiles,
    isStreamingResponse,
  ]);

  const buttonText = useMemo(() => {
    return getButtonText(
      activeMode,
      currentFiles?.length ?? 0,
      summaryTextInput,
      reasoningPrompt,
      scaffolderPrompt,
      requestSplitterSpec,
      promptEnhancerSettings.rawPrompt,
      agentDesignerSettings.goal
    );
  }, [activeMode, currentFiles, summaryTextInput, reasoningPrompt, scaffolderPrompt, requestSplitterSpec, promptEnhancerSettings.rawPrompt, agentDesignerSettings.goal]);
  
  // --- EVENT HANDLERS ---
  const handleReset = useCallback(
    (mode: Mode = activeMode) => {
      const controller = abortControllersRef.current[mode];
      if (controller) {
        controller.abort();
        delete abortControllersRef.current[mode];
      }
      resetMode(mode);
      setIsReportModalOpen(false);
    },
    [activeMode, resetMode],
  );

  const handleStop = useCallback(() => {
    const controller = abortControllersRef.current[activeMode];
    if (controller) {
      controller.abort();
      delete abortControllersRef.current[activeMode];
    }
    setModeValue('appState', 'cancelled');
  }, [activeMode, setModeValue]);

  const handleSubmit = useFeatureSubmission({
    activeMode,
    abortControllersRef,
    buildProviderConfigForMode,
    chatSettings,
    getStateForMode,
    setModeValue,
  });

  const handleChatRunStart = useCallback((controller: AbortController) => {
    abortControllersRef.current.chat = controller;
  }, []);

  const handleChatRunEnd = useCallback((controller: AbortController) => {
    if (abortControllersRef.current.chat === controller) {
      delete abortControllersRef.current.chat;
    }
  }, []);

  const handleChatSubmit = useChatSubmission({
    activeMode,
    aiProviderSettings,
    activeProviderInfo,
    chatSettings,
    canSubmit,
    chatInput,
    chatFiles,
    getStateForMode,
    setModeValue,
    onRunStart: handleChatRunStart,
    onRunEnd: handleChatRunEnd,
  });

  const handleChatStop = useCallback(() => {
    abortControllersRef.current.chat?.abort();
    delete abortControllersRef.current.chat;
  }, []);
  

  useEffect(() => {
    if (appState === 'cancelled') {
      handleReset();
    }
  }, [appState, handleReset]);

  const handleFileSelect = useCallback(
    (files: File[]) => {
      if (files.length > 0) {
        setModeValue('summaryTextInput', '', activeMode);
      }
      const nextFiles = files.length > 0 ? Array.from(files) : null;
      mergeState(
        {
          currentFiles: nextFiles,
          processedData: null,
          error: null,
          appState: 'fileSelected',
          progress: deepClone(INITIAL_PROGRESS),
          nextStepSuggestions: null,
          suggestionsLoading: false,
        },
        activeMode,
      );
    },
    [activeMode, mergeState, setModeValue],
  );

  const handleSummaryTextChange = useCallback(
    (text: string) => {
      setModeValue('summaryTextInput', text);
      if (text.trim()) {
        setModeValue('currentFiles', null);
      }
    },
    [setModeValue],
  );

  const openMobileSidebar = useCallback(() => {
    setIsMobileSidebarOpen(true);
  }, []);

  const closeMobileSidebar = useCallback(() => {
    setIsMobileSidebarOpen(false);
  }, []);

  const handleModeChange = useCallback(
    (mode: Mode) => {
      if (mode === activeMode) {
        closeMobileSidebar();
        return;
      }
      // Each tool keeps its own state (results, inputs, in-flight runs); navigating never wipes it.
      setActiveMode(mode);
      setIsReportModalOpen(false);
      closeMobileSidebar();
    },
    [activeMode, closeMobileSidebar],
  );

  const handleLibraryHandoff = useLibraryHandoff(setModeValue, handleModeChange);

  // Chat and the Prompt Library render their own panels instead of the shared form/submit flow.
  const hasOwnPanel = activeMode === 'chat' || activeMode === 'promptLibrary';
  const showMainForm = !hasOwnPanel && (appState === 'idle' || appState === 'fileSelected');
  const showSubmitButton = !hasOwnPanel && canSubmit && appState !== 'completed' && appState !== 'error';
  const showResults = appState === 'completed' && !!processedData;
  // Chat never enters the 'error' app state (it streams inline), so show its errors whenever set.
  const showError = !!error && (appState === 'error' || activeMode === 'chat');

  const mainFormProps = useMainFormProps({
    activeMode,
    state: modeState,
    setModeValue,
    onFileSelect: handleFileSelect,
    onSummaryTextChange: handleSummaryTextChange,
  });

  const chatInterfaceProps = useMemo(() => ({
    history: chatHistory,
    isStreaming: isStreamingResponse,
    chatInput,
    onChatInputChange: (value: string) => setModeValue('chatInput', value),
    chatFiles,
    onChatFilesChange: (value: File[] | null) => setModeValue('chatFiles', value),
    onSubmit: handleChatSubmit,
    onStop: handleChatStop,
    canSubmit,
    onOpenSettings: () => setIsSettingsModalOpen(true),
  }), [
    handleChatStop,
    chatHistory,
    isStreamingResponse,
    chatInput,
    chatFiles,
    setModeValue,
    handleChatSubmit,
    canSubmit,
  ]);

  const isProcessing = appState === 'processing';

  const featurePanelContent = activeMode === 'chat'
    ? <ChatInterface {...chatInterfaceProps} />
    : activeMode === 'promptLibrary'
      ? <PromptLibraryWorkspace onHandoff={handleLibraryHandoff} />
      : showMainForm
        ? <MainForm {...mainFormProps} />
        : null;

  const panelFooter = isProcessing ? (
    <div className="flex h-full w-full flex-col justify-center gap-4">
      <ProgressBar progress={progress} />
      <StopButton onClick={handleStop} wrapperClassName="w-full text-center" />
    </div>
  ) : showSubmitButton ? (
    <div className="flex h-full w-full items-center justify-center">
      <SubmitButton
        onClick={handleSubmit}
        disabled={isProcessing}
        appState={appState}
        buttonText={buttonText}
        wrapperClassName="w-full text-center"
      />
    </div>
  ) : null;

  const panelFooterHeight = isProcessing
    ? 'var(--feature-panel-footer-processing)'
    : showSubmitButton
      ? 'var(--feature-panel-footer-default)'
      : '0px';

  const resultsViewerProps = useMemo(() => {
    if (!processedData) return undefined;
    return {
      processedData,
      activeMode,
      scaffolderSettings,
      onReset: () => handleReset(),
      onOpenReportModal: () => setIsReportModalOpen(true),
      onDownloadReasoning: (type: 'md' | 'json') => downloadReasoningArtifact(processedData, type),
      onDownloadScaffold: (type: 'script' | 'plan') => downloadScaffoldArtifact(processedData, scaffolderSettings, type),
      onDownloadRequestSplitter: (type: 'md' | 'json') => downloadRequestSplitterArtifact(processedData, type),
      onDownloadPromptEnhancer: (type: 'md' | 'json') => downloadPromptEnhancerArtifact(processedData, type),
      onDownloadAgentDesigner: (type: 'md' | 'json') => downloadAgentDesignerArtifact(processedData, type),
    };
  }, [processedData, activeMode, scaffolderSettings, handleReset]);

  const shouldShowResultsInPanel = showResults && !!resultsViewerProps;

  const panelContent = shouldShowResultsInPanel && resultsViewerProps ? (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
      <ResultsViewer {...resultsViewerProps} />
    </div>
  ) : (
    featurePanelContent
  );

  return (
    <>
      <MenuBar onOpenSettings={() => setIsSettingsModalOpen(true)} />
      <div className="flex min-h-screen bg-transparent transition-all duration-300">
        <Sidebar
          collapsed={isSidebarCollapsed}
          onToggle={toggleSidebar}
          activeMode={activeMode}
          onSelectMode={handleModeChange}
          variant="desktop"
        />
        <div className="flex flex-1 flex-col items-center justify-center p-4 sm:p-8">
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 min-h-0">
            <div
              data-testid="workspace-card"
              className="w-full max-w-6xl bg-surface shadow-2xl rounded-lg px-6 sm:px-10 pt-6 sm:pt-10 pb-6 sm:pb-8 border border-border-color animate-breathing-glow transition-colors duration-500 ease-in-out flex flex-col min-h-0 overflow-hidden"
              style={WORKSPACE_CARD_STYLE}
            >
              <header className="mb-6 text-center">
                <p className="text-text-secondary text-sm sm:text-base">
                  {DESCRIPTION_TEXT[activeMode]}
                </p>
                <div className="mt-4 flex flex-col items-center gap-2 md:hidden">
                  <span className="text-xs uppercase tracking-widest text-text-secondary">
                    Active tool:{' '}
                    <span className="font-semibold text-text-primary">{activeTabDefinition?.label ?? ''}</span>
                  </span>
                  <button
                    type="button"
                    onClick={openMobileSidebar}
                    className="rounded-md bg-secondary px-4 py-2 text-sm font-semibold text-text-primary shadow-sm transition-colors duration-150 hover:bg-secondary/80 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-surface"
                    aria-label="Open feature navigation"
                  >
                    Browse tools
                  </button>
                </div>
              </header>

              <div className="mb-6 bg-secondary/60 border border-border-color rounded-lg px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-sm">
                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-text-secondary">
                  <div>
                    <span className="text-text-primary font-semibold">Active AI Provider:</span>{' '}
                    <span className="font-medium text-text-primary">{activeProviderLabel}</span>
                  </div>
                  <span className="hidden sm:inline text-text-secondary">•</span>
                  <div>
                    <span>Model: </span>
                    <span className="font-medium text-text-primary">{activeModelName || 'Select a model'}</span>
                  </div>
                </div>
                <span className={`font-medium ${providerStatusTone}`}>{providerStatusText}</span>
              </div>

              <FeaturePanel footer={panelFooter} footerHeight={panelFooterHeight} className="mb-6 flex-1">
                {panelContent}
              </FeaturePanel>

              {showError && error && (
                <ErrorPanel
                  error={error}
                  actionLabel={activeMode === 'chat' ? 'Dismiss' : 'Try Again'}
                  onAction={() => (activeMode === 'chat' ? setModeValue('error', null) : handleReset())}
                />
              )}
            </div>

            <footer className="text-center text-text-secondary text-xs">
              <p>&copy; {new Date().getFullYear()} AI Content Suite. Powered by {providerSummaryText}.</p>
            </footer>
          </div>
        </div>
      </div>

      {isMobileSidebarOpen && (
        <MobileSidebarOverlay activeMode={activeMode} onSelectMode={handleModeChange} onClose={closeMobileSidebar} />
      )}

      <ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        output={processedData}
        mode={activeMode}
        styleTarget={activeMode === 'styleExtractor' ? styleTarget : undefined}
        nextStepSuggestions={nextStepSuggestions}
      />
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        currentSettings={chatSettings}
        providerSettings={aiProviderSettings}
        providers={AI_PROVIDERS}
        onSave={(newSettings, newProviderSettings) => {
          setChatSettings(newSettings);
          setAiProviderSettings(newProviderSettings);
          setIsSettingsModalOpen(false);
        }}
        onFetchModels={fetchModelsForProvider}
        savedPrompts={savedPrompts}
        onSavePreset={handleSavePromptPreset}
        onDeletePreset={handleDeletePromptPreset}
      />
    </>
  );
};

export default App;
