// DSH maps require('react') to its own React instance when loading dist/client.js.
// Keep this client dependency-free: tsc emits it directly, without a browser bundle.
type ReactApi = {
  createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => unknown;
  useState: <T>(initial: T) => [T, (next: T | ((previous: T) => T)) => void];
  useEffect: (setup: () => void | (() => void), dependencies: unknown[]) => void;
  useRef: <T>(initial: T) => { current: T };
};
const { createElement, useState, useEffect, useRef } = require('react') as ReactApi;
const border = '0.5px solid var(--dsw-alias-border-l2, var(--gray-6, currentColor))';
const foreground = 'var(--dsw-alias-label-primary, var(--gray-12, inherit))';
const secondary = 'var(--dsw-alias-label-secondary, var(--gray-11, inherit))';
const surface = 'var(--dsw-alias-bg-layer-1, var(--gray-2, transparent))';
const accent = 'var(--dsw-alias-brand-text, var(--dsw-alias-state-business-primary, var(--accent-9, currentColor)))';
const danger = 'var(--dsw-alias-state-error-primary, var(--red-11, currentColor))';
const success = 'var(--dsw-alias-state-success-primary, currentColor)';
const subtle = 'var(--dsw-alias-bg-layer-2, var(--gray-3, transparent))';
const activeFill = 'var(--dsw-alias-brand-primary-soft, var(--accent-3, transparent))';
const controlStyle = { font: 'inherit', fontSize: '12px', minHeight: '28px', minWidth:0, maxWidth:'100%', boxSizing: 'border-box', border, borderRadius: '6px', padding: '4px 9px', background: surface, color: foreground };
function h(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown {
  const styles: Record<string, Record<string, unknown>> = {
    button: { ...controlStyle, cursor: props?.disabled ? 'not-allowed' : 'pointer', opacity: props?.disabled ? 0.5 : 1, fontWeight: 500 },
    select: { ...controlStyle, width: '100%' },
    input: props?.type === 'checkbox' ? { accentColor: accent, width: '16px', height: '16px', verticalAlign: 'middle', marginRight: '8px' } : { ...controlStyle, width: '100%' },
    h2: { fontSize: '18px', fontWeight: 600, margin: '0 0 12px' },
    h3: { fontSize: '13px', fontWeight: 700, margin: 0 },
    p: { margin: '8px 0', lineHeight: 1.6, color: secondary },
    legend: { fontSize: '14px', fontWeight: 600, padding: '0 6px' },
    a: { color: accent, display: 'inline-block', margin: '8px 0' },
  };
  return createElement(type, { ...props, style: { ...(typeof type === 'string' ? styles[type] : {}), ...(props?.role === 'alert' ? { color: danger } : {}), ...(props?.style as object ?? {}) } }, ...children);
}

export const name = 'dsh-codebuddy-link-client';
export const inject = ['slots'];

export interface ClientContext {
  slots: {
    inject(name: string, register: () => () => void): void;
    register(options: { name: string; id?: string; key?: string; order?: number; label?: string }, component: (props?: unknown) => unknown): () => void;
  };
  inject?(services: readonly ['uiConversation'], callback: (scope: ClientContext & {
    uiConversation: { events: { register(definition: typeof progressDefinition): () => void } };
  }) => void): void;
}

type PermissionMode = 'dontAsk' | 'plan' | 'acceptEdits';
const extraDefaults = {
  sideEnabled:true, sideModel:'', sideEffort:'', progressMode:'expanded', followProgress:true, showHeaderBadge:false,
  agent:'', autoCompact:'', toolMode:'', strictMcp:false, addDirs:[] as string[],
};
type Enhancements = typeof extraDefaults;
interface Config extends Enhancements {
  enabled: boolean;
  permissionMode: string;
  dangerouslySkipPermissions: boolean;
  models: string[];
  hiddenModels: string[];
  defaultModel: string;
  fallbackModels: string[];
  tools: string;
  reasoningEffort: string;
  maxConcurrency: number;
  queueTimeoutMs: number;
  stallWarnMs: number;
}
interface Account {
  status: 'ok' | 'unavailable' | 'auth-required' | 'error';
  message?: string;
  remaining?: number;
  total?: number;
  used?: number;
  unit?: string;
  updatedAt?: string;
  source?: string;
}
interface ManagedAccount {
  id: string;
  name: string;
  enabled: boolean;
  authState: 'ready' | 'auth-required';
  createdAt: string;
  active?: number;
  quota?: Account;
  catalogModels?: { id: string; name: string }[];
}
interface AccountPool { mode: 'fixed' | 'pool'; selectedAccountId?: string; accounts: ManagedAccount[] }
interface RunSnapshot {
  accountId?: string;
  accountName?: string;
  id: string;
  source: 'model' | 'ask';
  state: 'queued' | 'starting' | 'waiting' | 'responding' | 'completed' | 'failed' | 'cancelled';
  requestedModel: string;
  returnedModel?: string;
  requestedEffort: string;
  contextWindow?: number;
  contextSource?: 'model' | 'fallback';
  contextOverrideSent: false;
  reasoningConfirmed: false;
  queuedAt: number;
  startedAt?: number;
  lastProgressAt?: number;
  endedAt?: number;
  warning: boolean;
  queuePosition: number;
  totalCredits?: number;
  totalCostUsd?: number;
  failure?: 'timeout' | 'queue-timeout' | 'aborted' | 'error';
}
type ModelReasoning = Record<string, {supportedEfforts:string[]; defaultEffort?:string}>;
interface Status {
  settingsError: boolean;
  modelMessage: string;
  modelReasoning: ModelReasoning;
  runs: RunSnapshot[];
  config: Config;
  account: Account;
  accountPool?: AccountPool;
  catalogModels: { id: string; name: string }[];
  auth: { configured: boolean };
}
interface AuthFlow { flowId: string; verificationUri: string | null; expiresIn: number }
type AuthAction = 'start' | 'poll' | 'cancel';
type AccountAction = 'account/update' | 'account/remove' | 'account/select' | 'account/refresh';
const modes: PermissionMode[] = ['dontAsk', 'plan', 'acceptEdits'];
// The classic-script entry cannot import server modules.
const modelEfforts = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
// Older servers and run history may still carry the workflow mode.
const efforts = ['auto', ...modelEfforts, 'ultracode'];
const bounded = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

function parseModelReasoning(value: unknown): ModelReasoning {
  const result: ModelReasoning = Object.create(null);
  if (!isRecord(value)) return result;
  for (const [id, entry] of Object.entries(value)) {
    if (!isRequestModelIdentifier(id) || !isRecord(entry) || !strings(entry.supportedEfforts)) continue;
    const supportedEfforts = [...new Set(entry.supportedEfforts.filter(level => modelEfforts.includes(level)))];
    const defaultEffort = typeof entry.defaultEffort === 'string' && supportedEfforts.includes(entry.defaultEffort) ? entry.defaultEffort : undefined;
    result[id] = {supportedEfforts, defaultEffort};
  }
  return result;
}

// With a baseline, only normalize edited fields. Never write back stale values on an unrelated save.
function compatibleEfforts(config: Config, capabilities: ModelReasoning, baseline?: Config): Config {
  const valid = (model:string, level:string) => level === 'auto' || capabilities[model]?.supportedEfforts.includes(level);
  const sideModel = config.sideModel || config.defaultModel;
  const keepMain = baseline?.defaultModel === config.defaultModel && baseline.reasoningEffort === config.reasoningEffort;
  const keepSide = baseline && (baseline.sideModel || baseline.defaultModel) === sideModel && baseline.sideEffort === config.sideEffort;
  const reasoningEffort = keepMain || valid(config.defaultModel, config.reasoningEffort) ? config.reasoningEffort : 'auto';
  const sideEffort = keepSide || !config.sideEffort || valid(sideModel, config.sideEffort) ? config.sideEffort : 'auto';
  return reasoningEffort === config.reasoningEffort && sideEffort === config.sideEffort ? config : {...config, reasoningEffort, sideEffort};
}

function effortOptions(model?: ModelReasoning[string]): unknown[] {
  const label = model?.defaultEffort ? `auto（官方默认 ${model.defaultEffort}）` : model?.supportedEfforts.length ? 'auto' : 'auto（未声明可调档位）';
  return [h('option', {key:'auto', value:'auto'}, label),
    ...(model?.supportedEfforts ?? []).map(id => h('option', {key:id, value:id}, id))];
}

function parseAccount(value: unknown): Account {
  if (!isRecord(value) || !['ok', 'unavailable', 'auth-required', 'error'].includes(String(value.status))) throw new Error('服务端状态格式无效');
  const result: Account = { status: value.status as Account['status'] };
  for (const key of ['remaining', 'total', 'used'] as const) {
    if (typeof value[key] === 'number' && Number.isFinite(value[key])) result[key] = value[key];
  }
  for (const key of ['unit', 'updatedAt'] as const) {
    if (typeof value[key] === 'string') result[key] = value[key].slice(0, 128);
  }
  return result;
}
function parsePool(value: unknown): AccountPool | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !['fixed', 'pool'].includes(String(value.mode)) || !Array.isArray(value.accounts)
    || (value.selectedAccountId !== undefined && typeof value.selectedAccountId !== 'string')) throw new Error('服务端状态格式无效');
  const accounts = value.accounts.map(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id || typeof entry.name !== 'string'
      || typeof entry.enabled !== 'boolean' || !['ready', 'auth-required'].includes(String(entry.authState))
      || typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) throw new Error('服务端状态格式无效');
    const account: ManagedAccount = { id: entry.id, name: entry.name.slice(0, 128), enabled: entry.enabled,
      authState: entry.authState as ManagedAccount['authState'], createdAt: entry.createdAt };
    if (bounded(entry.active, 0, Number.MAX_SAFE_INTEGER)) account.active = entry.active;
    if (entry.quota !== undefined) account.quota = parseAccount(entry.quota);
    if (entry.catalogModels !== undefined) {
      if (!Array.isArray(entry.catalogModels) || !entry.catalogModels.every(model => isRecord(model) && isRequestModelIdentifier(model.id) && typeof model.name === 'string')) throw new Error('服务端状态格式无效');
      account.catalogModels = entry.catalogModels.map(model => ({id:model.id as string, name:(model.name as string).slice(0, 128)}));
    }
    return account;
  });
  return { mode: value.mode as AccountPool['mode'], selectedAccountId: value.selectedAccountId as string | undefined, accounts };
}
// Discovery messages are plugin-authored diagnostics, not arbitrary upstream text.
// This classic entry cannot import the server module; fail closed on unknown prose.
function parseModelMessage(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1000) return '';
  const allowed = new Set([
    '已获取中国区官方 CLI 目录。', '已获取国际区公开 CLI 目录。', '已合并安装包 CLI 模型候选。',
    '国际区公开目录未能获取，可能需要国际区独立授权；当前候选不代表完整国际目录，未向国际域名发送中国区凭据。',
    '模型候选未验证账户可用权限；实际调用仍受地区、账户权限与余额限制。',
    ...['官方配置未返回可识别的 CLI 模型列表。', '拒绝模型配置重定向。', '官方模型配置需要有效授权。',
      '官方模型配置请求失败。', '官方模型配置响应格式未知。', '模型发现超时。',
      '模型发现失败；请检查网络或显式授权。'].map(message => `中国区：${message}`),
  ]);
  // Sentences may contain spaces in "CLI 目录"; consume complete known messages.
  let rest = value;
  while (rest) {
    const part = [...allowed].find(message => rest === message || rest.startsWith(message + ' '));
    if (!part) return '';
    rest = rest.slice(part.length).trimStart();
  }
  return value;
}
const validAgent = (s:string) => !s || /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(s);
const validCompact = (s:string) => !s || s === 'auto' || /^(?:[1-9]\d{5}|1000000)$/.test(s);
function parseEnhancements(c:Record<string, unknown>): Enhancements {
  const extra = {...extraDefaults};
  for (const key of Object.keys(extraDefaults) as (keyof Enhancements)[]) {
    const v = c[key];
    if (v === undefined) continue;
    if (key === 'addDirs' ? !strings(v) || v.length > 16 || v.some(path => !path || /[\x00-\x1f\x7f]/.test(path))
      : typeof v !== typeof extraDefaults[key]) throw new Error('服务端状态格式无效');
    Object.assign(extra, {[key]:v});
  }
  if (!['expanded','collapsed','hidden'].includes(extra.progressMode) || !['','cli','ptc','minimal','create'].includes(extra.toolMode)
    || !validAgent(extra.agent) || !validCompact(extra.autoCompact) || (extra.sideEffort && !efforts.includes(extra.sideEffort))
    || (extra.sideModel && !isRequestModelIdentifier(extra.sideModel))) throw new Error('服务端状态格式无效');
  return extra;
}
function parseStatus(value: unknown): Status {
  if (!isRecord(value) || !isRecord(value.config) || !isRecord(value.account)) throw new Error('服务端状态格式无效');
  const c = value.config;
  if ((value.settingsError !== undefined && typeof value.settingsError !== 'string')
    || typeof c.enabled !== 'boolean' || typeof c.permissionMode !== 'string'
    || !strings(c.models) || !c.models.every(isRequestModelIdentifier)
    || !strings(c.hiddenModels) || !c.hiddenModels.every(isRequestModelIdentifier)
    || !isRequestModelIdentifier(c.defaultModel) || typeof c.tools !== 'string' || !Array.isArray(value.catalogModels)
    || !value.catalogModels.every(model => isRecord(model) && isRequestModelIdentifier(model.id) && typeof model.name === 'string')
    || !['ok', 'unavailable', 'auth-required', 'error'].includes(String(value.account.status))) throw new Error('服务端状态格式无效');
  // Missing fields from older servers keep the safe defaults; reject malformed new values.
  const dangerouslySkipPermissions = c.dangerouslySkipPermissions === undefined ? false : c.dangerouslySkipPermissions;
  if (typeof dangerouslySkipPermissions !== 'boolean') throw new Error('服务端状态格式无效');
  const rawFallbacks = c.fallbackModels === undefined ? [] : c.fallbackModels;
  if (!strings(rawFallbacks) || !rawFallbacks.every(isRequestModelIdentifier)) throw new Error('服务端状态格式无效');
  const hiddenModels = new Set(c.hiddenModels);
  const enabledModels = new Set(c.models.filter(id => !hiddenModels.has(id)));
  const fallbackModels = [...new Set(rawFallbacks)].filter(id => id !== 'default' && enabledModels.has(id));
  const reasoningEffort = c.reasoningEffort ?? 'auto';
  const maxConcurrency = c.maxConcurrency ?? 2;
  const queueTimeoutMs = c.queueTimeoutMs ?? 600000;
  const stallWarnMs = c.stallWarnMs ?? 600000;
  if (typeof reasoningEffort !== 'string' || !efforts.includes(reasoningEffort) || !bounded(maxConcurrency, 1, 16)
    || !bounded(queueTimeoutMs, 1, 2147483647) || !bounded(stallWarnMs, 0, 2147483647)) throw new Error('服务端状态格式无效');
  return { settingsError: typeof value.settingsError === 'string' && value.settingsError.length > 0,
    modelMessage: parseModelMessage(value.modelMessage), modelReasoning: parseModelReasoning(c.modelReasoning),
    config: { ...parseEnhancements(c), enabled:c.enabled, permissionMode:c.permissionMode, models:c.models, hiddenModels:c.hiddenModels,
    defaultModel:c.defaultModel, fallbackModels, tools:c.tools, dangerouslySkipPermissions, reasoningEffort, maxConcurrency, queueTimeoutMs, stallWarnMs },
    account: parseAccount(value.account), accountPool: parsePool(value.accountPool),
    catalogModels: value.catalogModels.map(model => ({id:model.id as string, name:model.name as string})),
    auth: { configured: isRecord(value.auth) && value.auth.configured === true }, runs: parseRuns(value.runs) };
}

// Mirror src/model-id.ts: the classic browser entry cannot import server modules.
function isRequestModelIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && !/^[a-zA-Z]:/.test(value)
    && /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.exec(value)?.[0] === value;
}
function isReturnedModelIdentifier(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const parts = value.split('/');
  return (parts.length === 1 || parts.length === 2) && parts.every(isRequestModelIdentifier) && !value.includes(':/');
}
function parseRuns(value: unknown): RunSnapshot[] {
  if (!Array.isArray(value)) return [];
  const runs: RunSnapshot[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !['model', 'ask'].includes(String(entry.source))
      || !['queued', 'starting', 'waiting', 'responding', 'completed', 'failed', 'cancelled'].includes(String(entry.state))
      || typeof entry.requestedModel !== 'string' || typeof entry.requestedEffort !== 'string'
      || !bounded(entry.queuedAt, 0, Number.MAX_SAFE_INTEGER)) continue;
    const run: RunSnapshot = {id:entry.id, source:entry.source as RunSnapshot['source'], state:entry.state as RunSnapshot['state'],
      requestedModel:isRequestModelIdentifier(entry.requestedModel) ? entry.requestedModel : 'unknown', requestedEffort:efforts.includes(entry.requestedEffort) ? entry.requestedEffort : 'auto', queuedAt:entry.queuedAt,
      contextOverrideSent:false, reasoningConfirmed:false, warning:entry.warning === true,
      queuePosition:bounded(entry.queuePosition, 0, Number.MAX_SAFE_INTEGER) ? entry.queuePosition : 0};
    if (typeof entry.accountId === 'string') run.accountId = entry.accountId;
    if (typeof entry.accountName === 'string') run.accountName = entry.accountName.slice(0, 128);
    if (isReturnedModelIdentifier(entry.returnedModel)) run.returnedModel = entry.returnedModel;
    if (entry.contextSource === 'model' || entry.contextSource === 'fallback') run.contextSource = entry.contextSource;
    for (const key of ['contextWindow', 'startedAt', 'lastProgressAt', 'endedAt', 'totalCredits', 'totalCostUsd'] as const) {
      if (typeof entry[key] === 'number' && Number.isFinite(entry[key]) && entry[key] >= 0) run[key] = entry[key];
    }
    if (['timeout', 'queue-timeout', 'aborted', 'error'].includes(String(entry.failure))) run.failure = entry.failure as RunSnapshot['failure'];
    runs.push(run);
  }
  // Latest five total, regardless of state or server ordering; retain only sanitized fields.
  return runs.sort((a, b) => b.queuedAt - a.queuedAt).slice(0, 5);
}

function officialVerificationUri(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.codebuddy.cn' && !url.username && !url.password
      && (!url.port || url.port === '443') ? url.href : null;
  } catch { return null; }
}

// Auth endpoints do not return a Status. Whitelist their fields, never display credentials
// or raw response/network errors (which can include submitted JSON).
async function requestAuth(action: AuthAction, body: unknown): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`/plugins/codebuddy-link/auth/${action}`, {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Error('登录请求失败，请重试'); }
  if (!response.ok) throw new Error(`登录请求失败（HTTP ${response.status}）`.slice(0, 300));
  let value: unknown;
  try { value = await response.json(); } catch { throw new Error('登录响应格式无效'); }
  if (!isRecord(value)) throw new Error('登录响应格式无效');
  if (action === 'start' && typeof value.flowId === 'string' && value.flowId.length > 0
    && typeof value.verificationUri === 'string' && Number.isInteger(value.expiresIn) && Number(value.expiresIn) > 0 && Number(value.expiresIn) <= 600 && value.interval === 2) {
    return { flowId: value.flowId, verificationUri: officialVerificationUri(value.verificationUri), expiresIn: value.expiresIn };
  }
  if (action === 'poll' && (value.status === 'pending' || value.status === 'ok')) return { status: value.status };
  if (action === 'cancel' && value.status === 'cancelled') return { status: value.status };
  throw new Error('登录响应格式无效');
}

async function request(action: 'status' | 'config' | 'refresh' | 'models' | AccountAction, body?: unknown): Promise<Status> {
  let response: Response;
  try { response = await fetch(`/plugins/codebuddy-link/${action}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    mode: 'same-origin',
    signal: AbortSignal.timeout(20_000),
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }); } catch { throw new Error('请求失败，请重试'); }
  // Only /status's exact, plugin-authored repair diagnostic may cross this boundary.
  // Account/auth mutations and unknown response text remain generic, never raw errors.
  if (!response.ok) {
    let diagnostic = '';
    if (action === 'status') {
      try {
        const value: unknown = await response.json();
        if (isRecord(value) && value.error === 'Cannot read CodeBuddy accounts; repair the account store before continuing') {
          diagnostic = 'CodeBuddy 账户存储无法读取，请修复账户存储后重试；不会回退本机登录。';
        }
      } catch { /* Non-JSON errors retain the generic HTTP diagnostic. */ }
    }
    throw new Error(diagnostic || `请求失败（HTTP ${response.status}）`);
  }
  let value: unknown;
  try { value = await response.json(); } catch { throw new Error('服务端状态格式无效'); }
  return parseStatus(value);
}

const box = { padding:'12px 14px', border, borderRadius:'9px', marginBottom:'10px', background:surface, minWidth:0, boxSizing:'border-box' };
const row = { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' };
const field = { display: 'flex', flexDirection: 'column', gap: '5px', minWidth: 0 };
const head = {...row, justifyContent:'space-between', borderBottom:border, paddingBottom:'8px', marginBottom:'10px'};
const caption = {color:secondary, fontSize:'12px', fontWeight:400, overflowWrap:'anywhere'};
const primary = {background:'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, var(--accent-9)))', color:'var(--dsw-alias-button-primary-label, var(--dsw-alias-label-white, var(--accent-contrast, var(--gray-1))))', fontWeight:600, paddingInline:'14px'};
const selectedStyle = {borderColor:accent, color:accent, background:activeFill, fontWeight:600};
const badge = {...row, display:'inline-flex', gap:'5px', padding:'2px 7px', fontWeight:600, borderRadius:'5px', background:subtle, fontSize:'12px'};
const segment = {...row, display:'inline-flex', gap:'2px', background:subtle, borderRadius:'7px', padding:'3px'};
const settingsCss = `
.cb-settings button:not(:disabled):hover { box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary) }
.cb-settings :is(button, input, select, summary, textarea, a):focus-visible { outline:2px solid var(--dsw-focus-ring-color, ${accent}); outline-offset:2px }
.cb-settings :is(button, summary, select) { cursor:pointer }
.cb-settings .cb-option { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px 16px; padding:7px 0 }
.cb-settings .cb-option + .cb-option { border-top:1px solid var(--dsw-alias-border-l1) }
.cb-settings .cb-option > :first-child { flex:1 1 210px; min-width:0 }
.cb-settings .cb-option > :last-child { max-width:100%; min-width:0 }
.cb-settings .cb-control { width:210px; max-width:100%; font-weight:500 }
.cb-settings .cb-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr)); gap:12px }
.cb-settings .cb-split { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px }
.cb-settings { container-type:inline-size }
.cb-settings .cb-accounts { display:grid; gap:8px; align-items:start; grid-template-columns:minmax(0,1fr) }
@container (min-width:720px) { .cb-settings .cb-accounts { grid-template-columns:repeat(2,minmax(0,1fr)) } }
@container (max-width:435px) {
  .cb-settings .cb-option > :first-child, .cb-settings .cb-control { flex-basis:100%; width:100% }
  .cb-settings button { min-height:32px !important }
}`;
function icon(name:'code'|'plus'|'refresh'|'sliders'|'play'|'models'): unknown {
  const paths = {
    code:'M8 5 1 12l7 7m8-14 7 7-7 7M14 3l-4 18', plus:'M5 12h14M12 5v14',
    refresh:'M21 4v6h-6M3 20v-6h6M21 10a9 9 0 0 0-16-4M3 14a9 9 0 0 0 16 4',
    sliders:'M4 7h5m4 0h7M4 17h9m4 0h3M9 5h4v4H9zM13 15h4v4h-4z',
    play:'M6 4v16l14-8z', models:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  };
  return h('svg', {width:name === 'code' ? 18 : 14, height:name === 'code' ? 18 : 14, viewBox:'0 0 24 24',
    style:{verticalAlign:'middle', marginRight:'5px'}, fill:'none', stroke:'currentColor', strokeWidth:1.8,
    strokeLinecap:'round', strokeLinejoin:'round', 'aria-hidden':true}, h('path', {d:paths[name]}));
}
function option(title:string, description:string, control:unknown): unknown {
  return h('div', {className:'cb-option'}, h('div', null, h('strong', {style:{fontWeight:500}}, title),
    h('div', {style:caption}, description)), control);
}
function choices(label:string, value:string, items:string[][], onChange:(value:string)=>void): unknown {
  return h('div', {role:'group', 'aria-label':label, style:segment}, ...items.map(([id, title]) =>
    h('button', {type:'button', key:id, 'aria-pressed':value === id, onClick:() => onChange(id!),
      style:{minHeight:'24px', padding:'2px 10px', borderColor:'transparent', background:'transparent', color:secondary,
        ...(id === value ? {background:surface, borderColor:'var(--dsw-alias-border-l1)', color:accent, fontWeight:600} : {})}}, title)));
}
function binary(title:string, description:string, value:boolean, change:(enabled:boolean)=>void): unknown {
  return option(title, description, choices(title, String(value), [['true','开启'],['false','关闭']], id => change(id === 'true')));
}
function health(status:Status) {
  const pool = status.accountPool;
  const ready = pool?.accounts.filter(a => a.enabled && a.authState === 'ready') ?? [];
  if (status.settingsError) return {label:'配置异常', color:danger};
  if (!status.config.enabled) return {label:'已停用', color:secondary};
  if (!pool?.accounts.length) return {label:status.account.status === 'ok' ? '本机已登录' : '未添加账户', color:secondary};
  if (pool.mode === 'pool') return {label:`账户池 ${ready.length}/${pool.accounts.length}`, color:ready.length ? success : danger};
  return ready.some(a => a.id === pool.selectedAccountId) ? {label:'固定账户已授权', color:success} : {label:'需选择已授权账户', color:danger};
}
function statusBadge(status:Status): unknown {
  const {label, color} = health(status);
  return h('span', {style:badge}, h('span', {style:{background:color, width:6, height:6, borderRadius:'50%'}}), label);
}
// Header requests only the local diagnostic snapshot. Panel changes update mounted badges immediately.
const badgeListeners = new Set<(value:Status)=>void>();
function HeaderBadge(props?:unknown): unknown {
  const [snapshot, setSnapshot] = useState<ReturnType<typeof health>|null>(null);
  const mobile = (props as {useMobile?:()=>boolean})?.useMobile?.();
  useEffect(() => {
    let updated = false;
    const receive = (value:Status) => { updated = true; setSnapshot(value.config.showHeaderBadge ? health(value) : null); };
    badgeListeners.add(receive);
    void request('status').then(value => { if (!updated) receive(value); }).catch(() => {});
    return () => { updated = true; badgeListeners.delete(receive); };
  }, []);
  if (!snapshot) return null;
  const {label, color} = snapshot;
  return h('span', {style:{...badge, whiteSpace:'nowrap'}, title:`CodeBuddy ${label}`, 'aria-label':`CodeBuddy ${label}`},
    h('span', {style:{height:7, width:7, borderRadius:'50%', background:color}}), mobile ? 'CB' : `CodeBuddy ${label}`);
}
const text = (value: unknown): string => typeof value === 'string' && value.trim() ? value : '未知';
const amount = (value: unknown): string => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '未知';
const settingsErrorHelp = 'CodeBuddy 配置无法加载，模型调用已停用。请修复插件 settings.json 或管理员配置后重启 DSH；原文件未修改。';
const safetyHelp = 'ACP 原生工具绕过 DSH 文件沙箱与确认流程，可直接读写文件、执行命令，也可能继承含凭据的环境变量或读取当前用户的文件。仅在信任当前工作区时使用。权限模式也用于独立委派；启用的独立委派工具同样不受 DSH 文件沙箱约束。';
const dangerHelp = '默认关闭。启用后为主调用传入 --dangerously-skip-permissions。若 CLI 仍请求权限，插件会选择其提供的单次允许选项；不会选择永久授权。不会隐式应用到独立委派或标题、压缩等后台请求；CLI 不受 DSH 沙箱与确认流程保护。';

function renderRun(run: RunSnapshot): unknown {
  const labels: Record<RunSnapshot['state'], string> = {queued:'排队中', starting:'启动中', waiting:'等待响应', responding:'响应中', completed:'已完成', failed:'失败', cancelled:'已取消'};
  const failures = {'timeout':'执行超时', 'queue-timeout':'排队超时', 'aborted':'已中止', 'error':'执行失败'};
  const time = (value: number | undefined) => value === undefined ? '未知' : new Date(value).toLocaleTimeString();
  return h('article', {key:run.id, style:{borderTop:border, padding:'8px 0', overflowWrap:'anywhere'}},
    h('div', {style:row}, h('strong', null, labels[run.state]), h('span', null, run.source === 'model' ? '模型调用' : '独立委派'),
      h('span', {style:{color:secondary}}, run.requestedModel), run.accountName ? h('span', null, run.accountName) : null,
      run.state === 'queued' ? h('span', null, `队列位置：${run.queuePosition}`) : null),
    h('p', null, `请求模型：${text(run.requestedModel)}；返回模型：${text(run.returnedModel)}`),
    h('p', null, `请求推理强度：${text(run.requestedEffort)}（服务端未确认）`),
    h('p', null, `DSH 上下文预算：${run.contextWindow ?? '未知'}；来源：${run.contextSource === 'model' ? '模型元数据' : run.contextSource === 'fallback' ? '回退配置' : '未知'}；未向 CLI 覆盖上下文限制`),
    h('p', null, `积分：${amount(run.totalCredits)}；费用（USD）：${amount(run.totalCostUsd)}`),
    h('p', null, `入队：${time(run.queuedAt)}；开始：${time(run.startedAt)}；进展：${time(run.lastProgressAt)}；结束：${time(run.endedAt)}`),
    run.warning ? h('p', {role:'status'}, '长时间无进展，仍在等待。') : null,
    run.failure ? h('p', null, failures[run.failure]) : null);
}

function SettingsPanel(): unknown {
  const [status, storeStatus] = useState<Status | null>(null);
  const [draft, setDraft] = useState<Config | null>(null);
  const levels = draft && status ? compatibleEfforts(draft, status.modelReasoning) : null;
  const sideCapabilities = draft && status ? status.modelReasoning[draft.sideModel || draft.defaultModel] : undefined;
  const inheritedEffort = draft && sideCapabilities?.supportedEfforts.includes(draft.reasoningEffort) ? draft.reasoningEffort : 'auto';
  const [filter, setFilter] = useState('');
  const [editingDirs, setEditingDirs] = useState(false);
  const baseline = useRef<Config|null>(null);
  // A trailing space can be part of a directory name. Never rewrite a saved permission scope.
  const dirs = [...new Set((draft?.addDirs ?? []).filter(dir => dir.trim()))];
  const validDirs = dirs.length <= 16 && dirs.every(path => /^(?:\/|[a-zA-Z]:[\\/]|\\\\)/.test(path) && !/[\x00-\x1f\x7f]/.test(path));
  const validExtras = !!draft && validAgent(draft.agent) && validCompact(draft.autoCompact) && validDirs;
  const [stallMinutes, setStallMinutes] = useState<string | null>(null);
  const stallMinutesValue = stallMinutes?.trim() ? Number(stallMinutes) : NaN;
  const stallWarnMs = Math.round(stallMinutesValue * 60_000);
  const validStall = stallMinutes === null || (bounded(stallWarnMs, 0, 2147483647)
    && (stallMinutesValue === 0 || stallWarnMs > 0));
  const [busy, setBusy] = useState('加载中');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef(false);
  const sequence = useRef(0);
  const pending = useRef(false);
  const [authFlow, setAuthFlow] = useState<AuthFlow | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean | 'checking'>(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const authPending = useRef<AuthAction | null>(null);
  const authExpires = useRef(0);
  const autoCheck = useRef<(() => void) | null>(null);
  const loginLink = useRef<{focus():void}|null>(null);
  const authSequence = useRef(0);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [accountName, setAccountName] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [hoverHelp, setHoverHelp] = useState<string | null>(null);
  const [focusHelp, setFocusHelp] = useState<string | null>(null);
  const [dismissedHelp, setDismissedHelp] = useState<string | null>(null);
  const tooltipPrefix = useRef(`codebuddy-help-${Math.random().toString(36).slice(2)}`);
  const polling = useRef<Promise<void> | null>(null);
  const settingsError = useRef(false);
  // Update the guard synchronously so even handlers captured before recovery mode
  // cannot save, including before React commits the next render.
  function setStatus(result: Status): void {
    settingsError.current = result.settingsError;
    baseline.current ??= result.config;
    // A catalog refresh may invalidate an unsaved selection. Keep unrelated edits.
    const saved = baseline.current;
    setDraft(previous => previous && previous !== saved ? compatibleEfforts(previous, result.modelReasoning, saved) : previous);
    for (const notify of badgeListeners) notify(result);
    storeStatus(result);
  }

  function finishLogin(message: string): void {
    autoCheck.current = null;
    authExpires.current = 0;
    setAuthFlow(null); setAuthError(''); setAuthNotice(message);
  }

  function pollStatus(): void {
    if (active.current && authExpires.current && !authPending.current && Date.now() >= authExpires.current) {
      finishLogin('登录链接已过期，请重新添加账户或重新授权。');
    }
    if (!active.current || polling.current || pending.current || authPending.current) return;
    if (autoCheck.current) return autoCheck.current();
    const ticket = ++sequence.current;
    const work = request('status').then(result => {
      if (!active.current || ticket !== sequence.current) return;
      setStatus(result);
      setDraft(previous => previous ?? result.config);
    }).catch(() => {
      // Background failures must not hide explicit errors or prevent queued work.
    }).finally(() => { if (polling.current === work) polling.current = null; });
    polling.current = work;
  }

  // Hold the in-flight lock across the full chain and check generation after every await.
  async function refreshAccount(current: () => boolean): Promise<void> {
    const account = await request('refresh', {});
    if (!current()) return;
    setStatus(account);
    const canDiscover = account.accountPool ? account.accountPool.accounts.some(item => item.enabled && item.authState === 'ready') : account.account.status === 'ok';
    if (!canDiscover) return;
    const models = await request('models', {});
    if (current()) setStatus(models);
  }

  const waitingForLogin = '请在浏览器中完成授权，正在自动检查登录结果…';
  function watchLogin(): void {
    if (!authFlow?.verificationUri || !authExpires.current || autoCheck.current || authPending.current === 'cancel') return;
    autoCheck.current = () => void authenticate('poll');
    setAuthError(''); setAuthNotice(waitingForLogin);
  }

  async function authenticate(action: AuthAction, accountId?: string): Promise<void> {
    if (!active.current || pending.current || !status) return;
    // Cancellation supersedes an outstanding check. Its late reply loses its ticket.
    if (authPending.current && !(action === 'cancel' && authPending.current === 'poll' && autoCheck.current)) return;
    if (action === 'start' && authFlow) return;
    if (action !== 'start' && (!authFlow || !authExpires.current)) return;
    if (action === 'cancel') autoCheck.current = null;
    authPending.current = action;
    const ticket = ++authSequence.current;
    ++sequence.current;
    const automatic = action === 'poll' && !!autoCheck.current;
    setAuthBusy(automatic ? 'checking' : true);
    if (!automatic) { setAuthError(''); setAuthNotice(''); }
    const current = () => active.current && ticket === authSequence.current;
    try {
      if (polling.current) await polling.current;
      if (!current()) return;
      const result = await requestAuth(action, action === 'poll' || action === 'cancel' ? { flowId: authFlow!.flowId }
        : accountId ? {accountId} : {});
      if (!current()) return;
      if (action === 'start') {
        const flow = result as unknown as AuthFlow;
        authExpires.current = Date.now() + flow.expiresIn * 1000;
        setAuthFlow(flow);
        setAuthNotice(flow.verificationUri ? '点击“打开浏览器登录”前往官方页面授权，插件会自动检查登录结果。' : '');
      } else if (action === 'cancel') {
        finishLogin('登录已取消，已有账户保持不变。');
      } else if (result.status === 'pending') {
        setAuthError('');
        setAuthNotice(autoCheck.current ? waitingForLogin : '尚未完成登录，请授权后再次检查。');
      } else {
        finishLogin('登录信息已更新。');
        setAuthBusy(true);
        // Auth never replaces the user's unsaved model draft.
        try { await refreshAccount(current); }
        catch { if (current()) setAuthError('登录操作已完成，但状态刷新失败，请手动刷新账户。'); }
      }
    } catch (cause) {
      if (current()) {
        if (autoCheck.current) setAuthNotice('暂时无法检查登录结果，将自动重试。');
        else if (action === 'cancel') setAuthError('取消登录失败，请再次点击“取消登录”。');
        else setAuthError(cause instanceof Error ? cause.message.slice(0, 300) : '登录请求失败，请重试');
      }
    } finally {
      if (ticket === authSequence.current) {
        authPending.current = null;
        if (active.current) setAuthBusy(false);
      }
    }
  }

  async function load(action: 'initial' | 'refresh' | 'config' | 'models', config?: Config): Promise<void> {
    if (!active.current || pending.current || authPending.current || (action === 'config' && (settingsError.current || !validStall || !validExtras || !validDefault || !validMode || !validEffort))) return;
    pending.current = true;
    const ticket = ++sequence.current;
    setBusy(action === 'config' ? '保存中' : action === 'refresh' ? '刷新中' : '加载中'); setError(''); setNotice('');
    const current = () => active.current && ticket === sequence.current;
    try {
      if (polling.current) await polling.current;
      if (!current() || (action === 'config' && settingsError.current)) return;
      if (action !== 'refresh') {
        const endpoint = action === 'initial' ? 'status' : action;
        // A second settings panel may have changed permissions while this draft was open.
        const changes:Partial<Config> = {};
        const editable = ['permissionMode', 'dangerouslySkipPermissions', 'models', 'hiddenModels', 'defaultModel',
          'fallbackModels', 'reasoningEffort', ...Object.keys(extraDefaults)] as (keyof Config)[];
        if (config) for (const key of editable) {
          const value = key === 'addDirs' ? dirs : config[key];
          if (JSON.stringify(value) !== JSON.stringify(baseline.current?.[key])) Object.assign(changes, {[key]:value});
        }
        if (config && stallMinutes !== null && stallWarnMs !== baseline.current?.stallWarnMs) changes.stallWarnMs = stallWarnMs;
        const result = await request(endpoint, endpoint === 'status' ? undefined : changes);
        if (!current()) return;
        setStatus(result);
        if (action === 'config') { baseline.current = result.config; setDraft(result.config); setStallMinutes(null); setEditingDirs(false); }
        else setDraft(previous => previous ?? result.config);
      }
      if (action === 'initial' || action === 'refresh') await refreshAccount(current);
      if (!current()) return;
      setNotice(action === 'config' ? '设置已保存' : action === 'refresh' ? '账户状态已刷新' : action === 'models' ? '模型列表已更新' : '');
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : '请求失败，请重试');
    } finally {
      if (ticket === sequence.current) { pending.current = false; if (active.current) setBusy(''); }
    }
  }

  async function manageAccount(action: AccountAction, body: { id?: string; name?: string; enabled?: boolean; mode?: 'fixed' | 'pool'; accountId?: string }): Promise<void> {
    if (!active.current || pending.current || authPending.current || authFlow) return;
    pending.current = true;
    const ticket = ++sequence.current;
    setBusy('更新中'); setError(''); setNotice('');
    try {
      if (polling.current) await polling.current;
      if (!active.current || ticket !== sequence.current) return;
      const result = await request(action, body);
      if (!active.current || ticket !== sequence.current) return;
      const changedScope = action === 'account/select' || action === 'account/remove' || body.enabled !== undefined;
      setStatus(result); setRenaming(null); setRemoving(null);
      setNotice(changedScope ? '账户已更新，请点击“获取模型列表”刷新可用推理强度。' : '账户已更新');
    } catch (cause) {
      if (active.current && ticket === sequence.current) setError(cause instanceof Error ? cause.message : '请求失败，请重试');
    } finally {
      if (ticket === sequence.current) { pending.current = false; if (active.current) setBusy(''); }
    }
  }

  useEffect(() => {
    active.current = true;
    setAuthBusy(false);
    void load('initial');
    const timer = setInterval(pollStatus, 2000);
    return () => { clearInterval(timer); autoCheck.current = null; active.current = false; ++sequence.current; ++authSequence.current; pending.current = false; authPending.current = null; polling.current = null; };
  }, []);

  function help(key: string, label: string, description: string, trigger: string = '?'): unknown {
    const id = `${tooltipPrefix.current}-${key}`;
    const visible = dismissedHelp !== key && (hoverHelp === key || focusHelp === key);
    return h('span', {style:{display:'inline-flex', alignItems:'center'},
      onMouseEnter:() => {setHoverHelp(key); setDismissedHelp(null);}, onMouseLeave:() => setHoverHelp(null)},
      h('button', {type:'button', 'aria-label':label, 'aria-describedby':visible ? id : undefined,
        onFocus:() => {setFocusHelp(key); setDismissedHelp(null);}, onBlur:() => setFocusHelp(null),
        onKeyDown:(event:{key:string}) => {if (event.key === 'Escape') setDismissedHelp(key);},
        onClick:() => {setFocusHelp(key); setDismissedHelp(null);},
        style:{minHeight:'24px', minWidth:'24px', padding:'1px 6px', fontSize:'12px', color:key === 'danger' ? danger : secondary}}, trigger),
      visible ? h('span', {id, role:'tooltip', style:{position:'absolute', zIndex:10, top:'100%', right:0, width:'min(340px, 100%)',
        boxSizing:'border-box', padding:'10px 12px', border, borderRadius:'6px', background:'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-base))',
        color:foreground, fontSize:'12px', fontWeight:400, lineHeight:1.6}}, description) : null);
  }
  const update = (patch: Partial<Config>) => {
    setDraft(previous => {
      if (!previous || !status) return previous;
      return compatibleEfforts({...previous, ...patch}, status.modelReasoning, previous);
    });
    setNotice('');
  };
  const models = new Map<string, string>();
  for (const model of status?.catalogModels ?? []) models.set(model.id, model.name);
  for (const id of [...(draft?.models ?? []), ...(draft?.hiddenModels ?? []), ...(draft?.defaultModel ? [draft.defaultModel] : [])]) {
    if (!models.has(id)) models.set(id, id);
  }
  const enabledModels = [...models.keys()].filter(id => draft?.models.includes(id) && !draft.hiddenModels.includes(id));
  const validDefault = !!draft?.defaultModel && enabledModels.includes(draft.defaultModel);
  const validMode = !!draft && modes.includes(draft.permissionMode as PermissionMode);
  const validEffort = !!draft && efforts.includes(draft.reasoningEffort);
  const pool = status?.accountPool;
  const locked = !!busy || authBusy === true;
  const requestLocked = locked || authBusy === 'checking';
  const accountLocked = locked || !!authFlow;
  const dirty = stallMinutes !== null || JSON.stringify(draft) !== JSON.stringify(baseline.current);
  useEffect(() => {
    if (!dirty && status && !status.settingsError && JSON.stringify(status.config) !== JSON.stringify(baseline.current)) {
      baseline.current = status.config; setDraft(status.config);
    }
  }, [status,dirty]);
  useEffect(() => { if (authFlow) loginLink.current?.focus(); }, [authFlow]);
  const invalidReason = !validDefault ? '请启用模型并选择默认模型' : !validMode ? '请选择权限模式' : !validEffort ? '请选择推理强度'
    : draft && !validAgent(draft.agent) ? '请检查 Agent 名称' : draft && !validCompact(draft.autoCompact) ? '请检查自动压缩阈值'
    : !validDirs ? '请检查附加工作区目录' : !validStall ? '请检查无进展超时分钟数' : '';
  const visibleModels = [...models].filter(([id, label]) => `${id} ${label}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const readyAccounts = pool?.accounts.filter(a => a.enabled && a.authState === 'ready') ?? [];
  const fixedAccount = readyAccounts.find(a => a.id === pool?.selectedAccountId) ?? readyAccounts[0];
  const fixedId = fixedAccount?.id;
  const accountLabels = { ok:'可用', unavailable:'暂不可用', 'auth-required':'需要登录', error:'查询失败' };
  function quotaView(account: Account | undefined): unknown {
    const percent = typeof account?.remaining === 'number' && typeof account.total === 'number' && account.total > 0
      ? Math.max(0, Math.min(100, account.remaining / account.total * 100)) : undefined;
    return h('div', {style:{display:'flex', flexDirection:'column', gap:'6px'}},
      h('div', {style:{...row, gap:'10px', color:secondary, fontSize:'12px'}},
        h('span', null, `剩余：${amount(account?.remaining)}`), h('span', null, `总额：${amount(account?.total)}`),
        h('span', null, `已用：${amount(account?.used)}`), account?.status && account.status !== 'ok' ? h('span', null, accountLabels[account.status]) : null),
      percent === undefined ? null : h('div', {role:'meter', 'aria-label':'剩余积分比例', 'aria-valuenow':percent, 'aria-valuemin':0, 'aria-valuemax':100,
        style:{height:'5px', borderRadius:'4px', background:subtle, overflow:'hidden'}},
        h('div', {style:{width:`${percent}%`, height:'100%', background:percent <= 15 ? danger : success}})));

  }
  return h('section', {'aria-label':'CodeBuddy 设置', className:'cb-settings', style:{width:'100%', minWidth:0, boxSizing:'border-box', padding:'8px', fontSize:'13px', lineHeight:1.5, color:foreground}},
    h('style', null, settingsCss),
    h('div', {className:'cb-split', style:{...box, paddingBlock:'10px', background:`linear-gradient(100deg, ${activeFill}, ${surface} 70%)`}},
      h('div', {style:row}, h('h2', {style:{margin:0, fontSize:'14px', fontWeight:700}}, icon('code'), 'CodeBuddy'), status ? statusBadge(status) : null),
      status ? h('span', {style:caption}, `ACP stdio  /  ${status.config.models.filter(id => !status.config.hiddenModels.includes(id)).length} 个模型已启用`) : null),
    locked ? h('progress', {'aria-label':busy || '登录操作中', style:{width:'100%', height:4, accentColor:accent}}) : null,
    h('div', {role:'status', 'aria-live':'polite', style:{color:secondary, marginBottom:busy || notice ? '8px' : 0}}, busy ? `${busy}…` : notice),
    status?.settingsError ? h('div', {role:'alert', style:{marginBottom:'10px'}}, settingsErrorHelp) : null,
    error ? h('div', {role:'alert', style:{marginBottom:'10px'}}, error,
      !status ? h('button', {type:'button', disabled:!!busy, onClick:() => void load('initial')}, '重试加载') : null) : null,
    h('section', {style:box, 'aria-label':'账户列表'},
      h('div', {style:head}, h('div', {style:row}, h('h3', null, '账户'), h('span', {style:badge}, `${readyAccounts.length}/${pool?.accounts.length ?? 0} 已授权并启用`)),
        h('div', {style:row}, h('button', {type:'button', disabled:accountLocked || !status, onClick:() => void load('refresh')}, icon('refresh'), '刷新账户'),
          h('button', {type:'button', style:primary, disabled:accountLocked || !status, onClick:() => void authenticate('start')}, icon('plus'), '添加账户'))),
      h('div', {role:'status', 'aria-live':'polite', style:caption}, authBusy === true ? '登录操作中…' : authNotice),
      authError ? h('p', {role:'alert'}, authError) : null,
      authFlow ? h('div', {style:{...box, marginTop:8, background:activeFill}},
        authFlow.verificationUri ? h('a', {ref:loginLink, href:authFlow.verificationUri, target:'_blank', rel:'noopener noreferrer', onClick:watchLogin, style:{margin:'0 0 8px'}}, '打开浏览器登录')
          : h('p', {role:'alert'}, '授权链接不安全，已禁止打开。请取消后重试。'),
        h('div', {style:row}, h('button', {type:'button', disabled:requestLocked, onClick:() => void authenticate('poll')}, '检查登录结果'),
          h('button', {type:'button', disabled:locked, onClick:() => void authenticate('cancel')}, '取消登录'))) : null,
      h('div', {className:'cb-split', style:{marginBottom:10}},
        h('div', {role:'group', 'aria-label':'账户使用方式', style:segment},
          h('button', {type:'button', 'aria-pressed':pool?.mode === 'fixed', disabled:accountLocked || !fixedId,
            style:pool?.mode === 'fixed' ? selectedStyle : {background:'transparent',borderColor:'transparent'}, onClick:() => void manageAccount('account/select', {mode:'fixed', accountId:fixedId})}, '固定账户'),
          h('button', {type:'button', 'aria-pressed':pool?.mode === 'pool', disabled:accountLocked || !pool,
            style:pool?.mode === 'pool' ? selectedStyle : {background:'transparent',borderColor:'transparent'}, onClick:() => void manageAccount('account/select', {mode:'pool'})}, '账户池')),
        h('span', {style:caption}, pool?.mode === 'pool' ? `新会话轮询分配，已有会话优先沿用原账户。${fixedAccount ? `切回固定模式将立即使用「${fixedAccount.name}」。` : ''}` : '账户操作立即生效，不受下方撤销更改影响。')),
      h('div', {className:pool && pool.accounts.length > 1 ? 'cb-accounts' : undefined},
      ...(pool?.accounts ?? []).map(account => h('div', {key:account.id, 'aria-label':`账户 ${account.name}`, style:{...box, ...field, padding:'10px 12px', gap:'9px', marginBottom:6,
        ...(pool!.mode === 'fixed' && pool!.selectedAccountId === account.id ? {borderColor:accent} : {})}},
        h('div', {style:{...row, justifyContent:'space-between'}},
          h('div', {style:{...row, minWidth:0}}, h('strong', {style:{overflowWrap:'anywhere'}}, account.name),
            h('span', {style:{...badge, color:!account.enabled ? secondary : account.authState === 'ready' ? success : danger}}, !account.enabled ? '已停用' : account.authState === 'ready' ? '已授权' : '需授权'),
            pool!.mode === 'fixed' && pool!.selectedAccountId === account.id ? h('span', {style:{...badge, color:accent, background:activeFill}}, '当前') : null,
            account.active ? h('span', {style:{fontSize:'12px', color:secondary}}, `运行中 ${account.active}`) : null),
          h('div', {style:row},
            h('button', {type:'button', disabled:accountLocked || !account.enabled || account.authState !== 'ready' || (pool!.mode === 'fixed' && pool!.selectedAccountId === account.id), onClick:() => void manageAccount('account/select', {mode:'fixed', accountId:account.id})}, pool!.mode === 'pool' ? '固定使用此账户' : '使用'),
            h('button', {type:'button', disabled:accountLocked, onClick:() => void manageAccount('account/refresh', {id:account.id})}, '刷新'),
            h('details', null, h('summary', {style:{...caption, padding:'4px'}}, '更多操作'), h('div', {style:{...row, marginTop:5}},
            h('button', {type:'button', disabled:accountLocked, onClick:() => {setRenaming(account.id); setAccountName(account.name); setRemoving(null);}}, '重命名'),
            h('button', {type:'button', disabled:accountLocked, 'aria-label':`${account.enabled ? '停用' : '启用'} ${account.name}`, onClick:() => void manageAccount('account/update', {id:account.id, enabled:!account.enabled})}, account.enabled ? '停用' : '启用'),
            h('button', {type:'button', disabled:accountLocked, onClick:() => void authenticate('start', account.id)}, '重新授权'),
            h('button', {type:'button', disabled:accountLocked, style:{color:danger}, onClick:() => {setRemoving(account.id); setRenaming(null);}}, '删除'))))),
        quotaView(account.quota),
        account.catalogModels?.length ? h('details', null, h('summary', {style:caption}, `账户模型目录 (${account.catalogModels.length})`),
          h('div', {style:{...row, marginTop:6}}, ...account.catalogModels.map(model => h('span', {key:model.id, title:model.id, style:{...badge, overflowWrap:'anywhere'}}, model.name)))) : null,
        renaming === account.id ? h('div', {style:row},
          h('label', {style:{...field, flex:'1 1 160px'}}, '账户名称', h('input', {value:accountName, maxLength:100, disabled:accountLocked, autoComplete:'off',
            onChange:(event:{target:{value:string}}) => setAccountName(event.target.value)})),
          h('button', {type:'button', disabled:accountLocked || !accountName.trim(), onClick:() => void manageAccount('account/update', {id:account.id, name:accountName.trim()})}, '确认重命名'),
          h('button', {type:'button', disabled:accountLocked, onClick:() => setRenaming(null)}, '取消重命名')) : null,
        removing === account.id ? h('div', {role:'group', 'aria-label':'确认删除账户', style:row}, h('span', null, '删除此账户？'),
          h('button', {type:'button', disabled:accountLocked, onClick:() => void manageAccount('account/remove', {id:account.id})}, '确认删除'),
          h('button', {type:'button', disabled:accountLocked, onClick:() => setRemoving(null)}, '保留账户')) : null))),
      !pool?.accounts.length ? h('div', {style:{color:secondary}}, pool ? '暂无账户，添加账户以在浏览器登录。' : quotaView(status?.account)) : null),
    draft ? h('fieldset', {disabled:locked, 'aria-label':'模型与独立委派设置', style:{minWidth:0, margin:0, padding:0, borderWidth:0}},
      h('section', {style:box, 'aria-label':'模型目录与可见性'},
      h('div', {style:head}, h('div', {style:row}, icon('models'), h('h3', null, '启用模型'), h('span', {style:badge}, `${enabledModels.length}/${models.size}`)),
        h('div', {style:row}, h('input', {type:'search', 'aria-label':'筛选模型', placeholder:'按名称或 ID 筛选', style:{width:150}, value:filter,
          onChange:(e:{target:{value:string}}) => setFilter(e.target.value)}),
          h('button', {type:'button', disabled:requestLocked, onClick:() => void load('models')}, icon('refresh'), '获取模型列表'))),
      status?.modelMessage ? h('p', {role:'status', 'aria-label':'模型发现说明'}, status.modelMessage) : null,
      h('div', {role:'group', 'aria-label':'启用模型', style:{...row, gap:'6px', marginBottom:'14px', maxHeight:230, overflowY:'auto', padding:4}},
        !visibleModels.length ? h('span', {style:caption}, '没有匹配的模型') : null,
        ...visibleModels.map(([id, label]) => {
          const enabled = enabledModels.includes(id);
          return h('button', {key:id, type:'button', 'aria-pressed':enabled, 'aria-label':`${label} (${id})`,
            title:id, style:{borderRadius:'6px', overflowWrap:'anywhere', ...(enabled ? selectedStyle : {color:secondary})},
            onClick:() => update({models:!enabled ? [...new Set([...draft.models, id])] : draft.models,
              hiddenModels:!enabled ? draft.hiddenModels.filter(hidden => hidden !== id) : [...new Set([...draft.hiddenModels, id])],
              sideModel:enabled && draft.sideModel === id ? '' : draft.sideModel,
              fallbackModels:enabled ? draft.fallbackModels.filter(model => model !== id) : draft.fallbackModels,
              defaultModel:enabled && draft.defaultModel === id ? enabledModels.find(model => model !== id) ?? '' : draft.defaultModel || id})}, enabled ? '✓ ' : '', label);
        })),
      h('div', {className:'cb-grid', style:{marginBottom:'12px'}},
        h('label', {style:field}, '默认模型', h('select', {value:draft.defaultModel, onChange:(event:{target:{value:string}}) => update({defaultModel:event.target.value})},
          h('option', {value:'', disabled:true}, '请选择默认模型'),
          !validDefault && draft.defaultModel ? h('option', {value:draft.defaultModel, disabled:true}, `${draft.defaultModel}（已禁用，请重选）`) : null,
           ...enabledModels.map(id => h('option', {key:id, value:id}, models.get(id))))),
        h('label', {style:field}, '默认推理强度', h('select', {value:levels?.reasoningEffort, onChange:(event:{target:{value:string}}) => update({reasoningEffort:event.target.value})},
          ...effortOptions(status?.modelReasoning[draft.defaultModel])))),
        h('div', {style:field}, h('span', {title:'执行模型遇到 429 时，按选择顺序尝试候选模型，使用同会话续接，不会跨进程重跑；未选择候选或候选耗尽则报错结束。'}, '候选模型'),
          h('div', {role:'group', 'aria-label':'候选模型', style:{...row, gap:'6px'}},
            ...[...draft.fallbackModels, ...enabledModels.filter(id => id !== 'default' && !draft.fallbackModels.includes(id))].map(id => {
              const index = draft.fallbackModels.indexOf(id);
              return h('button', {key:id, type:'button', 'aria-label':`候选 ${id}`, 'aria-pressed':index >= 0,
                style:{padding:'3px 8px', overflowWrap:'anywhere', ...(index >= 0 ? selectedStyle : {})},
                onClick:() => {setDraft(previous => previous ? {...previous, fallbackModels:previous.fallbackModels.includes(id)
                  ? previous.fallbackModels.filter(model => model !== id) : [...previous.fallbackModels, id]} : previous); setNotice('');}},
                index >= 0 ? `${index + 1} ${models.get(id) ?? id}` : models.get(id));
            }),
             !enabledModels.some(id => id !== 'default') ? h('span', {style:{color:secondary}}, '请先启用具体模型') : null),
          h('span', {style:caption}, '主任务遇到 HTTP 429 时按编号顺序切换。取消后重选可排到末尾。'))),
      h('section', {style:box, 'aria-label':'功能与界面'},
        h('div', {style:head}, h('h3', null, icon('sliders'), '功能与界面'), h('span', {style:badge}, '/codebuddy')),
        binary('旁路提问与通俗解释', '只发送本次输入，禁用内置工具和外部 MCP。命令结果会留在 DSH 会话记录中。', draft.sideEnabled, sideEnabled => update({sideEnabled})),
        draft.sideEnabled ? h('div', {style:{...box, background:subtle, marginBottom:6}},
          h('div', {className:'cb-grid'},
            h('label', {style:field}, '旁路模型', h('select', {value:draft.sideModel, onChange:(e:{target:{value:string}}) => update({sideModel:e.target.value})},
              h('option', {value:''}, '跟随默认模型'), ...enabledModels.map(id => h('option', {key:id, value:id}, models.get(id))))),
            h('label', {style:field}, '旁路推理强度', h('select', {value:levels?.sideEffort, onChange:(e:{target:{value:string}}) => update({sideEffort:e.target.value})},
              h('option', {value:''}, `跟随默认推理强度（${inheritedEffort}）`), ...effortOptions(sideCapabilities)))),
          h('div', {className:'cb-grid', style:{...caption, marginTop:8}}, h('code', null, '/codebuddy ask <问题>'), h('code', null, '/codebuddy explain <文本>'))) : null,
        binary('会话标题栏徽标', '显示插件授权状态或账户池数量，打开会话或刷新设置时更新。', draft.showHeaderBadge, showHeaderBadge => update({showHeaderBadge})),
        option('实时思考区', '下次主任务开始时生效，只影响插件的实时预览。', choices('实时思考区', draft.progressMode,
          [['expanded','展开'],['collapsed','折叠'],['hidden','隐藏']], progressMode => update({progressMode}))),
        draft.progressMode === 'hidden' ? null : binary('自动跟随输出', '向上滚动暂停跟随，回到底部继续。', draft.followProgress, followProgress => update({followProgress})),
        h('details', {style:{...caption, marginTop:6}}, h('summary', null, '查看快捷命令说明'),
          ...[['status','查看配置与权限'],['models','查看启用的模型'],['runs','查看最近的调用'],['help','查看帮助']].map(([cmd, desc]) =>
            h('div', {key:cmd, className:'cb-split', style:{marginTop:6}}, h('code', null, `/codebuddy ${cmd}`), desc)))),
      h('section', {style:box, 'aria-label':'运行与生态'},
        h('div', {style:{...head, position:'relative'}}, h('h3', null, icon('play'), '运行与生态'),
          h('div', {style:row}, h('span', {style:badge}, 'ACP stdio'), help('safety', '模型与独立委派安全说明', safetyHelp))),
        h('div', {style:caption}, '主任务使用 CodeBuddy 原生工具，可在 DSH 沙箱外读写文件和执行命令。仅在可信工作区使用。'),
        h('div', {className:'cb-grid', style:{marginBlock:10}},
        h('label', {style:field}, '权限模式', h('select', {value:draft.permissionMode, onChange:(event:{target:{value:string}}) => update({permissionMode:event.target.value})},
          !validMode ? h('option', {value:draft.permissionMode, disabled:true}, `未知模式：${draft.permissionMode}`) : null,
          h('option', {value:'dontAsk'}, '不询问'), h('option', {value:'plan'}, '规划模式'), h('option', {value:'acceptEdits'}, '接受编辑'))),
        h('label', {style:field}, '主任务工具策略', h('select', {value:draft.toolMode, onChange:(e:{target:{value:string}}) => update({toolMode:e.target.value})},
          h('option', {value:''}, '跟随 CLI 设置'), ...['cli','ptc','minimal','create'].map(id => h('option', {key:id, value:id}, id))))),
        h('div', {style:{...row, position:'relative', marginBottom:8}}, h('label', {style:{...row, gap:'4px'}},
          h('input', {type:'checkbox', name:'dangerouslySkipPermissions', checked:draft.dangerouslySkipPermissions,
            onChange:(event:{target:{checked:boolean}}) => update({dangerouslySkipPermissions:event.target.checked})}), '跳过 CLI 权限检查'),
          help('danger', '跳过 CLI 权限检查风险说明', dangerHelp, '危险')),
        binary('隔离外部 MCP', '主任务忽略 CLI 默认加载的 MCP 服务，内置工具仍由工具策略控制。', draft.strictMcp, strictMcp => update({strictMcp})),
        option('默认 Agent', '主任务使用的 CodeBuddy Agent 名称，留空沿用 CLI 设置。',
          h('input', {className:'cb-control', 'aria-label':'默认 Agent', 'aria-invalid':!validAgent(draft.agent), style:{width:210}, placeholder:'例如 reviewer', value:draft.agent, maxLength:64,
            onChange:(e:{target:{value:string}}) => update({agent:e.target.value})})),
        !validAgent(draft.agent) ? h('div', {role:'alert'}, 'Agent 名称须以英文字母或数字开头，仅可包含字母、数字、点、下划线和连字符。') : null,
        option('上下文自动压缩', '留空沿用 CLI 设置，auto 跟随模型窗口，也可指定 100000 至 1000000 个 token。',
          h('input', {className:'cb-control', 'aria-label':'上下文自动压缩', 'aria-invalid':!validCompact(draft.autoCompact), style:{width:210}, placeholder:'auto 或 200000', value:draft.autoCompact,
            onChange:(e:{target:{value:string}}) => update({autoCompact:e.target.value.trim()})})),
        !validCompact(draft.autoCompact) ? h('div', {role:'alert'}, '请填写 auto 或范围内的整数，也可以留空。') : null,
        option('附加工作区目录', '允许所有账户的主任务访问这些目录。每行一个主机绝对路径，最多 16 个。',
          h('button', {type:'button', 'aria-expanded':editingDirs, onClick:() => setEditingDirs(!editingDirs)}, editingDirs ? '收起目录' : `编辑目录 (${dirs.length})`)),
        editingDirs ? h('textarea', {'aria-label':'附加工作区目录', 'aria-invalid':!validDirs, rows:3, style:{...controlStyle, width:'100%', resize:'vertical'}, value:draft.addDirs.join('\n'),
          onChange:(e:{target:{value:string}}) => update({addDirs:e.target.value.split(/\r?\n/)})}) : null,
        !validDirs ? h('div', {role:'alert'}, '请检查目录数量及绝对路径格式。') : null,
        h('div', {style:{borderTop:border, marginBlock:10}}),
      h('div', {style:{...field, marginBottom:'12px'}},
        h('label', {style:{...row, width:'fit-content'}}, '无进展超时（分钟）', h('input', {
          type:'number', name:'stallWarnMinutes', min:0, max:2147483647 / 60_000, step:'any', style:{width:'90px'},
          value:stallMinutes ?? String(draft.stallWarnMs / 60_000), 'aria-invalid':!validStall,
          'aria-describedby':`${tooltipPrefix.current}-stall-help`,
          onChange:(event:{target:{value:string}}) => {setStallMinutes(event.target.value); setNotice('');},
        })),
        h('span', {id:`${tooltipPrefix.current}-stall-help`, style:{fontSize:'12px', color:secondary}},
          '达到设定时间后在运行记录中提醒，ACP 任务继续运行。填 0 关闭提醒。'),
        !validStall ? h('span', {role:'alert'}, '请输入有效分钟数。') : null)),
      h('div', {className:'cb-split', style:{...box, position:'sticky', bottom:0, zIndex:2, background:'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-base))'}},
        h('span', {style:{...caption, color:error || status?.settingsError || invalidReason ? danger : secondary}}, error || (status?.settingsError ? '配置异常，已禁止保存' : busy || invalidReason || (dirty ? '有未保存的更改' : notice || '模型、界面与运行设置统一保存'))),
        h('div', {style:row}, dirty ? h('button', {type:'button', disabled:locked, onClick:() => {
          if (status) { baseline.current = status.config; setDraft(status.config); setStallMinutes(null); setEditingDirs(false); setNotice('已撤销更改'); setError(''); }
        }}, '撤销更改') : null,
        h('button', {type:'button', style:primary, disabled:requestLocked || !!status?.settingsError || !validDefault || !validMode || !validEffort || !validStall || !validExtras, onClick:() => void load('config', draft)}, '保存设置'))),
      !validDefault || !validMode || !validEffort ? h('p', {role:'alert'}, '请选择有效的权限模式、推理强度与已启用的默认模型。') : null) : null,
    h('details', {style:box, 'aria-label':'运行记录'},
      h('summary', {style:{cursor:'pointer', fontWeight:600}}, `运行记录（${status?.runs.length ?? 0}）`),
      h('p', {style:{fontSize:'12px'}}, '当前进程内存最近 5 条，每 2 秒刷新；不保存提示词或原始输出。'),
      h('div', {style:{maxHeight:'360px', overflowY:'auto'}}, ...(status?.runs.length ? status.runs.map(renderRun) : [h('p', null, '暂无运行记录')]))));
}
const progressKind = 'codebuddy-link-progress';

type StepEvent = { seq: number; data: { turn: number; step: number } };
type PreviewOptions = {collapsed?:boolean; followProgress?:boolean};
type ProgressChunk = PreviewOptions & { type: string; blockType?: string; codebuddyProgress?: true; text?: string };
type LiveEvent = StepEvent & { type: 'assistant/live-chunk'; data: { attemptId: string; chunk: ProgressChunk } };
type SettlementEvent = StepEvent & { type: 'assistant/message'; data: { stream?: readonly { chunk?: ProgressChunk }[] } };
type ProgressMatch = { event: LiveEvent | SettlementEvent; location: { kind: string; turn?: { status: string }; step?: { status: string } } };
type ProgressState = PreviewOptions & { attemptId: string; text: string; settled: boolean };
type ProgressContext = {
  key: string;
  id: string;
  start?: ProgressMatch;
  state?: ProgressState;
  current: ReadonlyMap<string, ProgressNode>;
};
type ProgressNode = {
  key: string;
  id: string;
  kind: typeof progressKind;
  target: 'chat';
  groupTree: 'process';
  anchorSeq: number;
  location: ProgressMatch['location'];
  visibility: 'hidden' | 'visible';
  data: PreviewOptions & { text: string };
};

function progressStep(event: StepEvent): string {
  return `${event.data.turn}:${event.data.step}`;
}

function isProgressStart(chunk: ProgressChunk | undefined): boolean {
  return chunk?.type === 'block-start' && chunk.blockType === 'reasoning' && chunk.codebuddyProgress === true;
}

function startPreview(event:LiveEvent): ProgressState {
  const {attemptId, chunk} = event.data;
  return {attemptId, text:'', settled:false, collapsed:chunk.collapsed === true, followProgress:chunk.followProgress !== false};
}
const progressDefinition = {
  kind: progressKind,
  target: 'chat',
  match: {
    'assistant/live-chunk': (event: LiveEvent) => {
      if (isProgressStart(event.data.chunk)) return { id: progressStep(event), role: 'start' };
      if (event.data.chunk.type === 'reasoning-delta') return { id: progressStep(event), role: 'update' };
      return null;
    },
    // The Host may retain final live chunks until step/end. Retire the preview when the answer commits.
    'assistant/message': (event: SettlementEvent) => event.data.stream?.some(record => isProgressStart(record.chunk))
      ? { id: progressStep(event), role: 'update' } : null,
  },
  start: (_context: unknown, { event }: { event: LiveEvent }): ProgressState => startPreview(event),
  update: ({ state }: { state: ProgressState }, { event }: ProgressMatch): ProgressState => {
    if (event.type === 'assistant/message') return { ...state, settled: true };
    if (isProgressStart(event.data.chunk) && event.data.attemptId !== state.attemptId) {
      return startPreview(event);
    }
    if (state.settled || event.data.attemptId !== state.attemptId || event.data.chunk.type !== 'reasoning-delta') return state;
    return { ...state, text: state.text + (event.data.chunk.text ?? '') };
  },
  publication: (match: ProgressMatch) => match.event.type === 'assistant/live-chunk' ? 'animation-frame' : 'immediate',
  buildViewNode: (context: ProgressContext): ProgressNode | null => {
    const { start, state } = context;
    const previous = context.current.get('chat');
    if (!start || !state || state.settled || start.location.turn?.status === 'closed'
      || start.location.step?.status === 'closed' || !state.text.trim()) {
      return previous ? { ...previous, visibility: 'hidden', data: { text: '' } } : null;
    }
    return { key: context.key, id: context.id, kind: progressKind, target: 'chat', groupTree: 'process',
      anchorSeq: start.event.seq, location: start.location, visibility: 'visible',
      data: { text: state.text, collapsed:state.collapsed, followProgress:state.followProgress } };
  },
};

function progressText(raw: string): string {
  const signature = '<signature>';
  if (signature.startsWith(raw)) return '';
  if (!raw.startsWith(signature)) return raw;
  const end = raw.indexOf('</signature>', signature.length);
  return end === -1 ? '' : raw.slice(end + '</signature>'.length).trimStart();
}

type ScrollBox = { scrollHeight: number; scrollTop: number; clientHeight: number };
// Reader-intent tolerance: content this close to the end keeps following the newest reasoning.
const FOLLOW_SLACK = 24;

function ProgressRow(props?: unknown): unknown {
  const { node } = props as { node: ProgressNode };
  const text = progressText(node.data.text);
  const body = useRef<ScrollBox | null>(null);
  const following = useRef(true);
  const followLatest = () => {
    const box = body.current;
    if (node.data.followProgress !== false && box && box.clientHeight > 0 && following.current) box.scrollTop = box.scrollHeight;
  };
  useEffect(followLatest, [text]);
  if (!text) return null;
  return h('details', { open: !node.data.collapsed, onToggle: followLatest, style: { color: secondary, fontSize: '13px', lineHeight: 1.6 } },
    h('summary', { style: { cursor: 'pointer' } }, 'CodeBuddy 思考'),
    h('div', {
      ref: body,
      onScroll: (event: { currentTarget: ScrollBox }) => {
        const box = event.currentTarget;
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight <= FOLLOW_SLACK;
      },
      style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 'min(400px, 50vh)',
        overflowY: 'auto', paddingTop: '4px' },
    }, text));
}

export function apply(ctx: ClientContext): void {
  ctx.inject?.(['uiConversation'], scope => {
    scope.slots.inject('conversation.chat.node', () => {
      const disposeRow = scope.slots.register({ name: 'conversation.chat.node', key: progressKind }, ProgressRow);
      const disposeDefinition = scope.uiConversation.events.register(progressDefinition);
      return () => { disposeDefinition(); disposeRow(); };
    });
  });
  ctx.slots.inject('settings.section', () => ctx.slots.register(
    { name: 'settings.section', id: 'codebuddy-link', order: 20, label: 'CodeBuddy' }, SettingsPanel));
  const pluginPanel = (props?: unknown) => isRecord(props) && props.view === 'summary' ? null : h(SettingsPanel);
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
    { name: 'plugins.bundle.config', key: 'dsh-codebuddy-link' }, pluginPanel));
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register(
    { name: 'plugins.row.config', key: 'dsh-codebuddy-link#codebuddy-link' }, pluginPanel));
  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register(
    {name:'conversation.session.header.actions', id:'codebuddy-link-status', order:11}, HeaderBadge));
}
