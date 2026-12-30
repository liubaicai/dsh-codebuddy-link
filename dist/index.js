import '@deepseek-ai/dsh-commands';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { CodeBuddyAdapter } from "./adapter.js";
import { CODEBUDDY_EFFORTS, resolveConfig } from "./config.js";
import { resolveModelEffort } from "./effort.js";
import { CallRuntime } from "./runtime.js";
import { runSideCommand } from "./side.js";
import { SettingsStore } from "./settings.js";
import { registerSettingsRoutes } from "./web.js";
import { AccountStore, AccountAuthManager } from "./accounts.js";
import { AccountService } from "./account-service.js";
export const name = 'dsh-codebuddy-link';
export const inject = ['llm', 'commands'];
export function apply(ctx, entry = {}) {
    const store = new SettingsStore(entry);
    const config = store.config;
    const credentials = new AccountStore();
    const accounts = new AccountService(credentials, config);
    const runtime = new CallRuntime(config, accounts);
    ctx.inject(['webServer'], sub => {
        const server = sub.get('webServer');
        if (!server)
            return;
        const manager = new AccountAuthManager(credentials);
        return registerSettingsRoutes(server, store, () => { runtime.refresh(); accounts.scheduler.refresh(); ctx.emit('llm/adapters-updated'); }, () => accounts.refresh(), {
            status: async () => ({ configured: credentials.list().length > 0 }),
            start: id => manager.start(id), poll: id => manager.poll(id), cancel: id => manager.cancel(id), cancelAll: () => manager.cancelAll(),
        }, () => accounts.discover(), () => runtime.snapshots(), accounts);
    });
    const sessionCwd = (id) => {
        const sessions = ctx.get('sessions');
        return sessions?.get(id)?.header?.cwd;
    };
    if (config.enabled)
        ctx.llm.registerAdapter(['codebuddy'], new CodeBuddyAdapter(config, undefined, sessionCwd, undefined, runtime));
    ctx.commands.register({
        name: 'codebuddy', description: 'CodeBuddy 旁路问答、人话解释、模型与运行状态',
        input: { hint: 'ask <问题> | explain <文本> | status | models | runs | help' },
        // DSH records command/run before dispatch, so opt out for all subcommands.
        recordInput: false,
        handler: ({ rawInput, agent, signal }) => {
            const command = rawInput.trim() || 'help';
            const action = command.split(/\s/, 1)[0];
            if (action === 'ask' || action === 'explain') {
                return runSideCommand(store, runtime, action, command.slice(action.length).trimStart(), agent?.id, signal);
            }
            if (command === 'runs')
                return { kind: 'success', text: JSON.stringify(runtime.snapshots(), null, 2) };
            if (command === 'status')
                return { kind: 'success', text: [
                        '**CodeBuddy bridge**', ...(store.loadError ? [store.loadError] : []), `Enabled: ${config.enabled}`, `CLI: ${config.codebuddyBin || 'codebuddy (PATH)'}`,
                        `Model: ${config.defaultModel}`, `Default effort: ${config.reasoningEffort} (server reasoning unconfirmed)`,
                        `Concurrency: ${config.maxConcurrency}; queue timeout: ${config.queueTimeoutMs}ms; no-progress warning: ${config.stallWarnMs}ms`,
                        'Execution mode: autonomous (ACP stdio, fixed)',
                        `Provider transport: ACP stdio; CodeBuddy native default tools; outside DSH sandbox; skip permissions: ${config.dangerouslySkipPermissions}`,
                        `Delegation tools: ${config.tools || 'disabled'} (${config.permissionMode})`,
                        `Workspace: ${config.workspaceRoot || 'DSH session workspace'}`,
                        'Authentication: fixed account or session-affine account pool; account credentials are injected per child. CLI-local login is used only before any plugin account has been managed.',
                    ].join('\n') };
            if (command === 'models')
                return { kind: 'success', text: config.models.filter(id => !config.hiddenModels.includes(id)).map(id => `- codebuddy/${id}`).join('\n') };
            if (command !== 'help')
                return { kind: 'error', text: '未知的子命令，请使用 /codebuddy help 查看用法。' };
            return { kind: 'success', text: [
                    '/codebuddy ask <问题> — 单次提问，不切换当前模型',
                    '/codebuddy explain <文本> — 用大白话解释粘贴的内容',
                    '这两条命令只发送本次输入，不发送 DSH 历史，禁用原生工具和 MCP。DSH 会记录命令结果，请勿粘贴密钥。',
                    '/codebuddy status — 查看配置',
                    '/codebuddy models — 查看已启用的模型',
                    '/codebuddy runs — 查看本进程最近的脱敏调用记录',
                    '/codebuddy help — 查看用法',
                    '请先安装并登录官方 CodeBuddy CLI。可在 DSH 模型选择器中选择 codebuddy/default，或通过 DSH_CODEBUDDY_MODELS 添加模型。',
                ].join('\n') };
        },
    });
    if (!config.enabled || !config.askTool)
        return;
    ctx.inject(['tools'], sub => {
        const tool = defineTool({
            name: 'codebuddy_ask',
            description: 'Ask CodeBuddy CLI a standalone question without changing the current DSH model. No DSH history is sent. Built-in CLI tools are disabled unless the administrator explicitly configured them; enabled CLI tools operate outside the DSH file sandbox.',
            parameters: {
                prompt: { type: 'string', required: true, description: 'Self-contained question or task.' },
                model: { type: 'string', description: 'Exact CodeBuddy model ID, or default.' },
                reasoningEffort: { type: 'string', description: `Use only levels supported by the selected model (${CODEBUDDY_EFFORTS.filter(id => id !== 'ultracode').join(', ')}). Omit to inherit a compatible plugin default or use auto for the CLI default.` },
            },
            output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
            async execute(args, exec) {
                const agent = exec.agent;
                const cwd = config.workspaceRoot || agent?.session?.header?.cwd;
                if (config.tools && !cwd)
                    throw new Error('Set workspaceRoot before enabling CodeBuddy delegation tools; session workspace is unavailable');
                if (!args.prompt.trim())
                    throw new Error('prompt must not be empty');
                if (args.prompt.length > config.maxPromptChars)
                    throw new Error('prompt exceeds maxPromptChars');
                let text = '';
                let result = '';
                const model = args.model || config.defaultModel;
                if (!config.models.includes(model) || config.hiddenModels.includes(model))
                    throw new Error('CodeBuddy model is not enabled in settings');
                for await (const event of runtime.run({ prompt: args.prompt, cwd: cwd || process.cwd(), bin: config.codebuddyBin || undefined,
                    effort: resolveModelEffort(config, model, args.reasoningEffort),
                    model: model === 'default' ? undefined : model, permissionMode: config.permissionMode, tools: config.tools,
                    timeoutMs: config.timeoutMs, signal: exec.signal, sessionId: agent?.session?.header?.id }, 'ask')) {
                    if (event.type === 'text')
                        text += event.delta;
                    if (event.type === 'result')
                        result = event.text;
                }
                return result || text;
            },
        });
        // defineTool copies options; attach the live getter to the resulting definition.
        // Host timers cannot exceed signed 32-bit milliseconds.
        Object.defineProperty(tool, 'timeoutMs', { enumerable: true, get: () => Math.min(2147483647, config.timeoutMs + 2 * config.queueTimeoutMs + 5000) });
        sub.tools.register(tool);
    });
}
export { CodeBuddyAdapter, resolveConfig };
//# sourceMappingURL=index.js.map