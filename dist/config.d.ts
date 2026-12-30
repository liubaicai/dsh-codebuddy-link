export declare const CODEBUDDY_EFFORTS: readonly ["auto", "minimal", "low", "medium", "high", "xhigh", "max", "ultracode"];
export type CodeBuddyEffort = typeof CODEBUDDY_EFFORTS[number];
export declare function isCodeBuddyEffort(value: unknown): value is CodeBuddyEffort;
export interface ModelReasoning {
    supportedEfforts: string[];
    defaultEffort?: string;
    canDisableThinking?: boolean;
}
/** Keep only explicit model levels. CLI defaults and workflow modes are not levels. */
export declare function parseModelReasoning(value: unknown): ModelReasoning | undefined;
export declare function isCatalogModelId(id: unknown): id is string;
export interface AcpOptions {
    agent: string;
    addDirs: string[];
    autoCompact: string;
    toolMode: string;
    strictMcp: boolean;
}
/** Validate both stored settings and direct ACP requests before spawning a child. */
export declare function resolveAcpOptions(input: Partial<Record<keyof AcpOptions, unknown>>): AcpOptions;
export interface PluginConfig extends AcpOptions {
    enabled: boolean;
    codebuddyBin: string;
    defaultModel: string;
    models: string[];
    hiddenModels: string[];
    /** Ordered alternatives for same-session continuation after rate limiting. */
    fallbackModels: string[];
    workspaceRoot: string;
    permissionMode: 'dontAsk' | 'plan' | 'acceptEdits';
    tools: string;
    /** Fixed: provider calls always run through ACP autonomous execution. */
    executionMode: 'autonomous';
    dangerouslySkipPermissions: boolean;
    /** ACP setup/model-switch RPC budget and print-mode total execution budget. */
    timeoutMs: number;
    reasoningEffort: string;
    maxConcurrency: number;
    queueTimeoutMs: number;
    stallWarnMs: number;
    contextWindow: number;
    /** Per-model context windows (models.dev) persisted by model discovery. */
    modelContext: Record<string, number>;
    /** Explicit reasoning levels from the selected official CLI catalog. */
    modelReasoning: Record<string, ModelReasoning>;
    maxPromptChars: number;
    askTool: boolean;
    sideEnabled: boolean;
    sideModel: string;
    sideEffort: string;
    progressMode: 'expanded' | 'collapsed' | 'hidden';
    followProgress: boolean;
    showHeaderBadge: boolean;
}
export declare function resolveConfig(entry?: Record<string, unknown>, env?: NodeJS.ProcessEnv): PluginConfig;
