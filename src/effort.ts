import { isCodeBuddyEffort, type CodeBuddyEffort, type PluginConfig } from './config.ts'

type Catalog = PluginConfig['modelReasoning']
type Level = Exclude<CodeBuddyEffort, 'auto' | 'ultracode'>

export function modelEfforts(catalog: Catalog, model: string): Level[] {
  if (model === 'default' || !Object.hasOwn(catalog, model)) return []
  return catalog[model]!.supportedEfforts.filter((id): id is Level => isCodeBuddyEffort(id) && id !== 'auto' && id !== 'ultracode')
}

/** An explicit auto uses the CLI default; omission inherits the plugin default. */
export function resolveEffort(value: unknown, fallback: string): CodeBuddyEffort | undefined {
  const selected = value === undefined ? fallback : value
  if (selected === 'auto') return undefined
  if (!isCodeBuddyEffort(selected)) throw new Error('Unsupported reasoning effort')
  return selected
}

/** A stale saved preference falls back to auto. Explicit overrides must be supported. */
export function resolveModelEffort(config: PluginConfig, model: string, value?: unknown, fallback = config.reasoningEffort): Level | undefined {
  const selected = resolveEffort(value, fallback)
  if (!selected) return undefined
  const levels = modelEfforts(config.modelReasoning, model)
  const match = levels.find(id => id === selected)
  if (match) return match
  if (value !== undefined) throw new Error(`Unsupported reasoning effort for this model. Available: ${['auto', ...levels].join(', ')}`)
  return undefined
}
