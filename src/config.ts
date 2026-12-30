import { isAbsolute } from 'node:path'
import { isRequestModelIdentifier } from './model-id.ts'

export const CODEBUDDY_EFFORTS = ['auto', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode'] as const
export type CodeBuddyEffort = typeof CODEBUDDY_EFFORTS[number]
export function isCodeBuddyEffort(value: unknown): value is CodeBuddyEffort {
  return typeof value === 'string' && (CODEBUDDY_EFFORTS as readonly string[]).includes(value)
}

export interface ModelReasoning {
  supportedEfforts: string[]
  defaultEffort?: string
  canDisableThinking?: boolean
}

/** Keep only explicit model levels. CLI defaults and workflow modes are not levels. */
export function parseModelReasoning(value: unknown): ModelReasoning | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const {supportedEfforts, defaultEffort, canDisableThinking} = value as Record<string, unknown>
  if (!Array.isArray(supportedEfforts)) return
  const levels = [...new Set<string>(supportedEfforts.filter(id => isCodeBuddyEffort(id) && id !== 'auto' && id !== 'ultracode'))]
  if (!levels.length) return
  return {
    supportedEfforts: levels,
    ...(typeof defaultEffort === 'string' && levels.includes(defaultEffort) ? {defaultEffort} : {}),
    ...(typeof canDisableThinking === 'boolean' ? {canDisableThinking} : {}),
  }
}

export function isCatalogModelId(id: unknown): id is string {
  return isRequestModelIdentifier(id) && id !== 'default' && id !== 'prototype' && !Object.hasOwn(Object.prototype, id)
}

export interface AcpOptions {
  agent: string
  addDirs: string[]
  autoCompact: string
  toolMode: string
  strictMcp: boolean
}

function settingBoolean(key: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new TypeError(`${key} must be a boolean`)
  return value
}

/** Validate both stored settings and direct ACP requests before spawning a child. */
export function resolveAcpOptions(input: Partial<Record<keyof AcpOptions, unknown>>): AcpOptions {
  const { agent = '', addDirs = [], autoCompact = '', toolMode = '' } = input
  if (typeof agent !== 'string' || (agent && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(agent))) throw new TypeError('Invalid agent')
  if (!Array.isArray(addDirs) || addDirs.length > 16 || [...addDirs].some(dir =>
    typeof dir !== 'string' || !isAbsolute(dir) || /[\x00-\x1f\x7f]/.test(dir))) throw new TypeError('addDirs must contain at most 16 absolute directory paths')
  if (typeof autoCompact !== 'string' || (autoCompact && autoCompact !== 'auto' && !/^(?:[1-9][0-9]{5}|1000000)$/.test(autoCompact))) {
    throw new TypeError('autoCompact must be empty, auto or a decimal integer from 100000 to 1000000')
  }
  if (typeof toolMode !== 'string' || !['', 'cli', 'ptc', 'minimal', 'create'].includes(toolMode)) throw new TypeError('Invalid toolMode')
  return { agent, addDirs: [...new Set<string>(addDirs)], autoCompact, toolMode, strictMcp: settingBoolean('strictMcp', input.strictMcp, false) }
}

export interface PluginConfig extends AcpOptions {
  enabled: boolean
  codebuddyBin: string
  defaultModel: string
  models: string[]
  hiddenModels: string[]
  /** Ordered alternatives for same-session continuation after rate limiting. */
  fallbackModels: string[]
  workspaceRoot: string
  permissionMode: 'dontAsk' | 'plan' | 'acceptEdits'
  tools: string
  /** Fixed: provider calls always run through ACP autonomous execution. */
  executionMode: 'autonomous'
  dangerouslySkipPermissions: boolean
  /** ACP setup/model-switch RPC budget and print-mode total execution budget. */
  timeoutMs: number
  reasoningEffort: string
  maxConcurrency: number
  queueTimeoutMs: number
  stallWarnMs: number
  contextWindow: number
  /** Per-model context windows (models.dev) persisted by model discovery. */
  modelContext: Record<string, number>
  /** Explicit reasoning levels from the selected official CLI catalog. */
  modelReasoning: Record<string, ModelReasoning>
  maxPromptChars: number
  askTool: boolean
  sideEnabled: boolean
  sideModel: string
  sideEffort: string
  progressMode: 'expanded' | 'collapsed' | 'hidden'
  followProgress: boolean
  showHeaderBadge: boolean
}

export function resolveConfig(entry: Record<string, unknown> = {}, env = process.env): PluginConfig {
  const value = (key: string, variable: string, fallback: unknown) => entry[key] ?? env[variable] ?? fallback
  const string = (key: string, variable: string, fallback = '') => {
    const v = value(key, variable, fallback)
    if (typeof v !== 'string') throw new Error(`${key} must be a string`)
    return v.trim()
  }
  const bool = (key: string, variable: string, fallback: boolean) => {
    const v = value(key, variable, fallback)
    if (v === true || v === 'true') return true
    if (v === false || v === 'false') return false
    throw new Error(`${key} must be true or false`)
  }
  const number = (key: string, variable: string, fallback: number) => {
    const v = Number(value(key, variable, fallback))
    if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`${key} must be a positive integer`)
    return v
  }
  const boundedInteger = (key: string, variable: string, fallback: number, min: number, max: number) => {
    const raw = value(key, variable, fallback)
    const v = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Number(raw) : NaN
    if (!Number.isSafeInteger(v) || v < min || v > max) throw new Error(`${key} must be an integer from ${min} to ${max}`)
    return v
  }
  const reasoningEffort = string('reasoningEffort', 'DSH_CODEBUDDY_REASONING_EFFORT', 'auto')
  if (!isCodeBuddyEffort(reasoningEffort)) throw new Error(`reasoningEffort must be ${CODEBUDDY_EFFORTS.join(', ')}`)
  const mode = string('permissionMode', 'DSH_CODEBUDDY_MODE', 'dontAsk')
  if (mode !== 'dontAsk' && mode !== 'plan' && mode !== 'acceptEdits') throw new Error('permissionMode must be dontAsk, plan or acceptEdits')
  const modelValue = value('defaultModel', 'DSH_CODEBUDDY_DEFAULT_MODEL', 'default')
  if (typeof modelValue !== 'string') throw new Error('defaultModel must be a string')
  if (/[\x00-\x1f\x7f]/.test(modelValue)) throw new Error('Invalid model id')
  const model = modelValue.trim() || 'default'
  const rawModels = value('models', 'DSH_CODEBUDDY_MODELS', '')
  if (!Array.isArray(rawModels) && typeof rawModels !== 'string') throw new Error('models must be an array or comma-separated string')
  const models = Array.isArray(rawModels) ? rawModels : (rawModels as string).split(',')
  const hidden = value('hiddenModels', 'DSH_CODEBUDDY_HIDDEN_MODELS', [])
  const hiddenModels = Array.isArray(hidden) ? hidden : typeof hidden === 'string' ? hidden.split(',').filter(Boolean) : null
  if (!hiddenModels || hiddenModels.some(v => !isRequestModelIdentifier(v))) throw new Error('Invalid hiddenModels')
  const cleanModels = [...new Set(['default', model, ...models].map(v => {
    if (typeof v !== 'string') throw new Error('models must contain strings')
    if (/[\x00-\x1f\x7f]/.test(v)) throw new Error('Invalid model id')
    return v.trim()
  }).filter(Boolean))]
  if (cleanModels.some(v => !isRequestModelIdentifier(v))) throw new Error('Invalid model id')
  const fallback = entry.fallbackModels === undefined ? [] : entry.fallbackModels
  if (!Array.isArray(fallback) || [...fallback].some(id => !isRequestModelIdentifier(id))) throw new Error('Invalid fallbackModels')
  const fallbackModels = [...new Set<string>(fallback)]
  const { sideModel = '', sideEffort = '', progressMode = 'expanded' } = entry
  if (sideModel !== '' && !isRequestModelIdentifier(sideModel)) throw new TypeError('Invalid sideModel')
  if (sideEffort !== '' && !isCodeBuddyEffort(sideEffort)) throw new TypeError('Invalid sideEffort')
  if (progressMode !== 'expanded' && progressMode !== 'collapsed' && progressMode !== 'hidden') throw new TypeError('Invalid progressMode')
  const rawModelContext = value('modelContext', 'DSH_CODEBUDDY_MODEL_CONTEXT', {})
  const modelContextSource = typeof rawModelContext === 'string' ? JSON.parse(rawModelContext) : rawModelContext
  if (!modelContextSource || typeof modelContextSource !== 'object' || Array.isArray(modelContextSource)) throw new Error('modelContext must be an object')
  const modelContext: Record<string, number> = {}
  for (const [id, window] of Object.entries(modelContextSource)) {
    if (!isRequestModelIdentifier(id)) throw new Error('Invalid modelContext id')
    const size = Number(window)
    if (!Number.isSafeInteger(size) || size <= 0) throw new Error(`Invalid context window for ${id}`)
    modelContext[id] = size
  }
  const {modelReasoning: rawReasoning = {}} = entry
  if (!rawReasoning || typeof rawReasoning !== 'object' || Array.isArray(rawReasoning)) throw new Error('modelReasoning must be an object')
  const modelReasoning: Record<string, ModelReasoning> = {}
  for (const [id, metadata] of Object.entries(rawReasoning)) {
    if (!isCatalogModelId(id)) throw new Error('Invalid modelReasoning id')
    const reasoning = parseModelReasoning(metadata)
    if (reasoning) modelReasoning[id] = reasoning
  }
  return {
    enabled: bool('enabled', 'DSH_CODEBUDDY_ENABLED', true),
    codebuddyBin: string('codebuddyBin', 'DSH_CODEBUDDY_BIN'),
    defaultModel: model, models: cleanModels, hiddenModels: [...new Set(hiddenModels)], fallbackModels,
    workspaceRoot: string('workspaceRoot', 'DSH_CODEBUDDY_WORKSPACE_ROOT'),
    permissionMode: mode, tools: string('tools', 'DSH_CODEBUDDY_TOOLS'),
    ...resolveAcpOptions(entry),
    executionMode: 'autonomous',
    dangerouslySkipPermissions: bool('dangerouslySkipPermissions', 'DSH_CODEBUDDY_DANGEROUSLY_SKIP_PERMISSIONS', false),
    timeoutMs: number('timeoutMs', 'DSH_CODEBUDDY_TIMEOUT_MS', 600000),
    reasoningEffort,
    maxConcurrency: boundedInteger('maxConcurrency', 'DSH_CODEBUDDY_MAX_CONCURRENCY', 2, 1, 16),
    queueTimeoutMs: boundedInteger('queueTimeoutMs', 'DSH_CODEBUDDY_QUEUE_TIMEOUT_MS', 600000, 1, 2147483647),
    stallWarnMs: boundedInteger('stallWarnMs', 'DSH_CODEBUDDY_STALL_WARN_MS', 600000, 0, 2147483647),
    contextWindow: number('contextWindow', 'DSH_CODEBUDDY_CONTEXT_WINDOW', 128000),
    modelContext, modelReasoning,
    maxPromptChars: number('maxPromptChars', 'DSH_CODEBUDDY_MAX_PROMPT_CHARS', 1000000),
    askTool: bool('askTool', 'DSH_CODEBUDDY_ASK_TOOL', true),
    sideEnabled: settingBoolean('sideEnabled', entry.sideEnabled, true),
    sideModel: cleanModels.includes(sideModel) && !hiddenModels.includes(sideModel) ? sideModel : '',
    sideEffort, progressMode,
    followProgress: settingBoolean('followProgress', entry.followProgress, true),
    showHeaderBadge: settingBoolean('showHeaderBadge', entry.showHeaderBadge, false),
  }
}
