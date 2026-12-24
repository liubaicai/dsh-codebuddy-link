import type { CommandResult } from '@deepseek-ai/dsh-commands';
import type { CallRuntime } from './runtime.ts';
import type { SettingsStore } from './settings.ts';
declare const instructions: {
    ask: string;
    explain: string;
};
export declare function runSideCommand(store: SettingsStore, runtime: CallRuntime, action: keyof typeof instructions, prompt: string, sessionId: string | undefined, signal: AbortSignal): Promise<CommandResult>;
export {};
