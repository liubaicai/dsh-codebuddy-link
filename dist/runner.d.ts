import { type ChildProcess } from 'node:child_process';
import type { AcpOptions } from './config.ts';
import { type BridgeEvent } from './protocol.ts';
export type { BridgeEvent } from './protocol.ts';
/** Print ignores native ACP settings except an explicit strictMcp for side commands. */
export interface CodeBuddyRequest extends Partial<AcpOptions> {
    prompt: string;
    /** DSH session affinity only; never passed to the CLI. */
    sessionId?: string;
    systemPrompt?: string;
    appendSystemPrompt?: string;
    dangerouslySkipPermissions?: boolean;
    cwd: string;
    model?: string;
    /** Ordered, explicit ACP fallback targets; used only for terminal HTTP 429. */
    fallbackModels?: string[];
    effort?: string;
    /** Internal lifecycle notification; never passed to the CLI. */
    onSpawn?: () => void;
    /** Validated ACP task activity, including updates that are not streamed to DSH. */
    onProgress?: () => void;
    permissionMode?: 'dontAsk' | 'plan' | 'acceptEdits';
    tools?: string;
    bin?: string;
    /** ACP setup/model-switch RPC budget and print-mode total execution budget. Excludes queues. */
    timeoutMs?: number;
    signal?: AbortSignal;
    jsonSchema?: Record<string, unknown>;
    /** Bearer token forwarded as CODEBUDDY_AUTH_TOKEN; overrides the CLI's own stored login. */
    authToken?: string;
}
/** Resolve npm's Windows launchers without ever invoking cmd.exe or PowerShell. */
export declare function resolveCodeBuddyBin(bin?: string, cwd?: string): Promise<{
    command: string;
    args: string[];
}>;
/**
 * Children must run as plain Node. When the DSH host is an Electron app,
 * process.execPath is the GUI binary: spawning it with a script argument would
 * start a second GUI instance that never answers and hangs the request until
 * timeout. ELECTRON_RUN_AS_NODE makes an Electron binary behave as plain Node;
 * a real Node executable simply ignores the variable.
 */
export declare function childEnv(authToken?: string): NodeJS.ProcessEnv;
export declare function killTree(child: ChildProcess): Promise<void>;
/** One fresh CLI process per call; the complete conversation belongs in prompt. */
export declare function runCodeBuddy(request: CodeBuddyRequest): AsyncGenerator<BridgeEvent>;
