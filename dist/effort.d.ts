import { type CodeBuddyEffort, type PluginConfig } from './config.ts';
type Catalog = PluginConfig['modelReasoning'];
type Level = Exclude<CodeBuddyEffort, 'auto' | 'ultracode'>;
export declare function modelEfforts(catalog: Catalog, model: string): Level[];
/** An explicit auto uses the CLI default; omission inherits the plugin default. */
export declare function resolveEffort(value: unknown, fallback: string): CodeBuddyEffort | undefined;
/** A stale saved preference falls back to auto. Explicit overrides must be supported. */
export declare function resolveModelEffort(config: PluginConfig, model: string, value?: unknown, fallback?: string): Level | undefined;
export {};
