

import type {
  ProgressUpdate,
  ReasoningSettings,
  ScaffolderSettings,
  RequestSplitterSettings,
  PromptEnhancerSettings,
  AgentDesignerSettings,
  ChatSettings,
  AIProviderId,
  EmbeddingProviderId,
  AIProviderSettings,
} from './types';
import { DEFAULT_PROVIDER_MODELS, DEFAULT_EMBEDDING_MODELS } from './config/providerConfig';
import { GENERATION_DEFAULTS } from './config/generationConfig';

// Import all summary prompts from the new modular structure
import * as summaryPrompts from './prompts/summaries';

// Import other specific prompts from their new, organized locations
import { HIGHLIGHT_EXTRACTION_PROMPT_TEMPLATE } from './prompts/shared/highlightExtraction';
import { NEXT_STEPS_TECHNICAL_SUMMARY_PROMPT_TEMPLATE, NEXT_STEPS_STYLE_MODEL_PROMPT_TEMPLATE } from './prompts/shared/nextSteps';
import { SINGLE_TEXT_STYLE_EXTRACTION_PROMPT_TEMPLATE, CHUNK_STYLE_ANALYSIS_PROMPT_TEMPLATE, REDUCE_STYLE_ANALYSES_PROMPT_TEMPLATE } from './prompts/styleExtractor';
// FIX: Corrected import path for rewriter template
import { REWRITER_PROMPT_TEMPLATE } from './prompts/rewriter/index';
import { CHUNK_MATH_FORMAT_PROMPT_TEMPLATE } from './prompts/mathFormatter';
import { GENERATE_MERMAID_FROM_DIGEST_PROMPT, GENERATE_SIMPLIFIED_MERMAID_PROMPT, GENERATE_REVERSE_ENGINEERING_MERMAID_PROMPT } from './prompts/shared/mermaid';
// FIX: Corrected import path for request splitter templates
import { REQUEST_SPLITTER_PLANNING_PROMPT_TEMPLATE, REQUEST_SPLITTER_GENERATION_PROMPT_TEMPLATE } from './prompts/requestSplitter/index';
// FIX: Corrected import path for prompt enhancer template
import { PROMPT_ENHANCER_PROMPT_TEMPLATE } from './prompts/promptEnhancer/index';
// FIX: Corrected import path for agent designer template
import { AGENT_DESIGNER_PROMPT_TEMPLATE } from './prompts/agentDesigner/index';
export { DEFAULT_PROVIDER_MODELS, DEFAULT_EMBEDDING_MODELS };

export const INITIAL_AI_PROVIDER_SETTINGS: AIProviderSettings = {
  selectedProvider: 'gemini',
  selectedModel: DEFAULT_PROVIDER_MODELS.gemini,
  apiKeys: {},
  featureModelPreferences: undefined,
  maxOutputTokens: GENERATION_DEFAULTS.maxOutputTokens,
};


// Approximate token estimation: 1 token ~ 4 characters.
// Target chunk size for LLM processing. Drastically increased to maximize model's context window.
// Aiming for ~112.5k tokens (450k chars) per chunk; fits the 1M-token Gemini Flash context and most 128k+ models.
export const TARGET_CHUNK_CHAR_SIZE = 450000; 
// Overlap characters to maintain context between chunks, adjusted for new chunk size (10%).
export const CHUNK_OVERLAP_CHAR_SIZE = 45000; 
// Maximum character size for a single prompt's user-provided content before summarization is triggered.
// Gemini Flash models have a 1M token limit. 1 token ~ 4 chars.
// Set a safe limit of ~800k tokens for user content, allowing space for the prompt template.
export const MAX_CONTENT_CHAR_SIZE = 3200000;

export const MAX_REDUCTION_INPUT_SUMMARIES = 5; // Number of summaries/analyses to combine in one reduction step

// Low concurrency as individual chunk processing calls will be very large and take significant time.
export const CONCURRENT_CHUNK_REQUEST_LIMIT = 2; 

// New constants for hierarchical "power" mode
export const HIERARCHICAL_CONCURRENT_CHUNK_REQUEST_LIMIT = 5; // Reduced from 10 to avoid rate limiting
export const HIERARCHICAL_CHUNK_GROUP_SIZE = 3;

export const INITIAL_PROGRESS: ProgressUpdate = {
  stage: 'Idle',
  percentage: 0,
  message: 'Waiting for file selection.'
};

export const INITIAL_REASONING_SETTINGS: ReasoningSettings = {
    depth: 3,
    breadth: 2,
    criticRounds: 1,
    evidenceMode: 'none',
    style: 'plain',
    customStyle: '',
    persona: 'none',
    customPersonaDirective: '',
    temperature: 0.3,
    seed: 42,
    budget: 0.25,
    safety: {
        pii: true,
        claimCheck: true,
        jailbreak: true
    }
};

export const INITIAL_SCAFFOLDER_SETTINGS: ScaffolderSettings = {
    language: 'python',
    template: 'api',
    packageManager: 'pip',
    license: 'mit',
    depth: 2,
    criticRounds: 1
};

export const INITIAL_REQUEST_SPLITTER_SETTINGS: RequestSplitterSettings = {
    projectName: '',
    persona: 'none',
    customPersonaDirective: '',
};

export const INITIAL_PROMPT_ENHANCER_SETTINGS: PromptEnhancerSettings = {
    rawPrompt: '',
    template: 'featureBuilder',
};

export const INITIAL_AGENT_DESIGNER_SETTINGS: AgentDesignerSettings = {
    goal: '',
    provider: 'gemini',
    trigger: 'manual',
    capabilities: {
        webSearch: true,
        emailAccess: false,
        fileIO: false,
        codeExecution: false,
    },
    systemType: 'multiAgent',
};

export const INITIAL_CHAT_SETTINGS: ChatSettings = {
    systemInstruction: 'You are a helpful and friendly AI assistant. Answer the user\'s questions clearly and concisely.',
    generation: {
        maxOutputTokens: GENERATION_DEFAULTS.maxOutputTokens,
        temperature: GENERATION_DEFAULTS.temperature,
        reasoning: {
            enabled: true,
            effort: GENERATION_DEFAULTS.reasoningEffort,
            budgetTokens: undefined,
        },
        thinking: {
            enabled: true,
            budgetTokens: undefined,
        },
    },
    vectorStore: {
        enabled: false,
        url: '',
        apiKey: undefined,
        collection: '',
        topK: 5,
        embedding: {
            provider: 'gemini',
            model: DEFAULT_EMBEDDING_MODELS.gemini,
            apiKey: undefined,
            baseUrl: '',
        },
    },
};

// --- Prompt Collections (Re-constructed from imports) ---
export const CHUNK_SUMMARY_PROMPTS = {
  default: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_DEFAULT,
  sessionHandoff: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_SESSION_HANDOFF,
  readme: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_README,
  solutionFinder: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_SOLUTION_FINDER,
  timeline: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_TIMELINE,
  decisionMatrix: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_DECISION_MATRIX,
  pitchGenerator: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_PITCH_GENERATOR,
  causeEffectChain: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_CAUSE_EFFECT_CHAIN,
  swotAnalysis: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_SWOT_ANALYSIS,
  checklist: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_CHECKLIST,
  dialogCondensation: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_DIALOG_CONDENSATION,
  graphTreeOutline: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_GRAPH_TREE_OUTLINE,
  entityRelationshipDigest: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_ENTITY_RELATIONSHIP_DIGEST,
  rulesDistiller: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_RULES_DISTILLER,
  metricsDashboard: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_METRICS_DASHBOARD,
  qaPairs: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_QA_PAIRS,
  processFlow: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_PROCESS_FLOW,
  raciSnapshot: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_RACI_SNAPSHOT,
  riskRegister: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_RISK_REGISTER,
  milestoneTracker: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_MILESTONE_TRACKER,
  glossaryTermMap: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_GLOSSARY_TERM_MAP,
  hierarchyOfNeeds: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_HIERARCHY_OF_NEEDS,
  stakeholderMap: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_STAKEHOLDER_MAP,
  constraintList: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_CONSTRAINT_LIST,
  prosConsTable: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_PROS_CONS_TABLE,
  priorityRanking: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_PRIORITY_RANKING,
  agentSystemInstructions: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_AGENT_SYSTEM_INSTRUCTIONS,
  reverseEngineering: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_REVERSE_ENGINEERING,
  systemWalkthrough: summaryPrompts.CHUNK_SUMMARY_PROMPT_TEMPLATE_SYSTEM_WALKTHROUGH
};

export const REDUCE_SUMMARIES_PROMPTS = {
  default: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_DEFAULT,
  sessionHandoff: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_SESSION_HANDOFF,
  readme: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_README,
  solutionFinder: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_SOLUTION_FINDER,
  timeline: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_TIMELINE,
  decisionMatrix: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_DECISION_MATRIX,
  pitchGenerator: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_PITCH_GENERATOR,
  // FIX: Corrected typo from REDUce to REDUCE
  causeEffectChain: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_CAUSE_EFFECT_CHAIN,
  swotAnalysis: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_SWOT_ANALYSIS,
  checklist: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_CHECKLIST,
  dialogCondensation: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_DIALOG_CONDENSATION,
  graphTreeOutline: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_GRAPH_TREE_OUTLINE,
  entityRelationshipDigest: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_ENTITY_RELATIONSHIP_DIGEST,
  rulesDistiller: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_RULES_DISTILLER,
  metricsDashboard: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_METRICS_DASHBOARD,
  qaPairs: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_QA_PAIRS,
  processFlow: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_PROCESS_FLOW,
  raciSnapshot: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_RACI_SNAPSHOT,
  riskRegister: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_RISK_REGISTER,
  milestoneTracker: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_MILESTONE_TRACKER,
  glossaryTermMap: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_GLOSSARY_TERM_MAP,
  hierarchyOfNeeds: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_HIERARCHY_OF_NEEDS,
  stakeholderMap: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_STAKEHOLDER_MAP,
  constraintList: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_CONSTRAINT_LIST,
  prosConsTable: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_PROS_CONS_TABLE,
  priorityRanking: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_PRIORITY_RANKING,
  agentSystemInstructions: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_AGENT_SYSTEM_INSTRUCTIONS,
  reverseEngineering: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_REVERSE_ENGINEERING,
  systemWalkthrough: summaryPrompts.REDUCE_SUMMARIES_PROMPT_TEMPLATE_SYSTEM_WALKTHROUGH
};

// Re-export other prompts so other files don't need to change their imports
export { 
    GENERATE_MERMAID_FROM_DIGEST_PROMPT, 
    GENERATE_SIMPLIFIED_MERMAID_PROMPT, 
    GENERATE_REVERSE_ENGINEERING_MERMAID_PROMPT,
    HIGHLIGHT_EXTRACTION_PROMPT_TEMPLATE,
    NEXT_STEPS_TECHNICAL_SUMMARY_PROMPT_TEMPLATE,
    NEXT_STEPS_STYLE_MODEL_PROMPT_TEMPLATE,
    SINGLE_TEXT_STYLE_EXTRACTION_PROMPT_TEMPLATE,
    CHUNK_STYLE_ANALYSIS_PROMPT_TEMPLATE,
    REDUCE_STYLE_ANALYSES_PROMPT_TEMPLATE,
    REWRITER_PROMPT_TEMPLATE,
    CHUNK_MATH_FORMAT_PROMPT_TEMPLATE,
    REQUEST_SPLITTER_PLANNING_PROMPT_TEMPLATE,
    REQUEST_SPLITTER_GENERATION_PROMPT_TEMPLATE,
    PROMPT_ENHANCER_PROMPT_TEMPLATE,
    AGENT_DESIGNER_PROMPT_TEMPLATE
};