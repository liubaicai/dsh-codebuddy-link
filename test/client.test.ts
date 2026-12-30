import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';


type Element = { type: unknown; props: Record<string, any>; children: unknown[] };
type Reply = { ok?: boolean; status?: number; value?: unknown; error?: Error; wait?: Promise<void> };
// Normal runs exercise the shipped classic script. Source mode permits isolated UI
// tests while another worker owns dist, using the same wrapper/compiler options.
const code = process.env.DSH_CODEBUDDY_TEST_CLIENT_SOURCE === '1'
  ? `window.__ModuleLoader__.load({id:"dsh-codebuddy-link",factory:(require)=>{var module={exports:{}};var exports=module.exports;${ts.transpileModule(readFileSync(new URL('../src/client.ts', import.meta.url), 'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.CommonJS}}).outputText}\nreturn module.exports;}});`
  : readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8');
const payload = () => ({
  config: { enabled: true, permissionMode: 'dontAsk', models: ['basic', 'hidden', 'custom'], hiddenModels: ['hidden'], defaultModel: 'basic', tools: 'Read,Edit' },
  account: { status: 'ok' },
  accountPool: { mode: 'fixed', selectedAccountId: 'account-1', accounts: [{ id: 'account-1', name: '主账户', enabled: true, authState: 'ready', createdAt: '2026-10-29T00:00:00.000Z', quota: { status: 'ok' } }] },
  catalogModels: [{ id: 'basic', name: '基础模型' }, { id: 'hidden', name: '隐藏模型' }],
});

function harness(replies: Reply[] = [{ value: payload() }], withConversation = false) {
  let cursor = 0;
  const state: any[] = [];
  const effects: (() => void | (() => void))[] = [];
  const setups: (() => void | (() => void))[] = [];
  const cleanup: (() => void)[] = [];
  const calls: { url: string; init: any }[] = [];
  const registrations: { options: any; component: (props?: unknown) => unknown }[] = [];
  const disposers: (() => void)[] = [];
  let disposed = 0;
  let exported: any;
  let factory: any;
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let now = Date.now();
  const sandbox = {
    Date: class extends Date { static override now() { return now; } },
    setInterval: (callback: () => void, delay: number) => { assert.equal(delay, 2000); const id = ++nextTimer; timers.set(id, callback); return id; },
    clearInterval: (id: number) => { timers.delete(id); },
    window: { __ModuleLoader__: { load: (entry: any) => {
      assert.equal(entry.id, 'dsh-codebuddy-link');
      assert.equal(typeof entry.factory, 'function');
      factory = entry.factory;
    } } },
    Error,
    URL,
    require: (id: string) => {
      assert.equal(id, 'react');
      return {
        createElement: (type: unknown, props: Record<string, any> | null, ...children: unknown[]): Element => ({ type, props: props ?? {}, children: children.flat() }),
        useState: (initial: unknown) => {
          const index = cursor++;
          if (!(index in state)) state[index] = initial;
          return [state[index], (next: unknown) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
        },
        useRef: (initial: unknown) => {
          const index = cursor++;
          if (!(index in state)) state[index] = { current: initial };
          return state[index];
        },
        useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
          const index = cursor++;
          const previous = state[index] as unknown[] | undefined;
          if (previous?.length === deps.length && deps.every((value, i) => Object.is(value, previous[i]))) return;
          state[index] = deps;
          effects.push(effect);
          setups.push(effect);
        },
      };
    },
    AbortSignal: { timeout: (ms: number) => ({ timeout: ms }) },
    fetch: async (url: string, init: any) => {
      calls.push({ url, init });
      const reply = replies.shift();
      if (!reply) throw new Error('Unexpected request');
      if (reply.wait) await reply.wait;
      if (reply.error) throw reply.error;
      return { ok: reply.ok ?? true, status: reply.status ?? 200, json: async () => reply.value };
    },
  };
  runInNewContext(code, { ...sandbox, require: undefined });
  assert.equal(typeof factory, 'function');
  exported = factory(sandbox.require);
  assert.equal(typeof exported.apply, 'function');
  const slots = {
    inject: (_slot: string, register: () => () => void) => disposers.push(register()),
    register: (options: any, component: (props?: unknown) => unknown) => { registrations.push({ options, component }); return () => { disposed++; }; },
  };
  let definition: any;
  exported.apply({ slots, ...(withConversation ? {
    inject: (services: string[], callback: (scope: unknown) => void) => {
      assert.equal(services.join(','), 'uiConversation');
      callback({ slots, uiConversation: { events: { register: (entry: unknown) => {
        definition = entry;
        return () => { definition = undefined; };
      } } } });
    },
  } : {}) });
  function render(): Element {
    return renderComponent(registrations[0]!.component) as Element;
  }
  function renderComponent(component: () => unknown, attach?: (tree: unknown) => void): unknown {
    cursor = 0;
    const tree = component();
    attach?.(tree);
    while (effects.length) { const dispose = effects.shift()!(); if (dispose) cleanup.push(dispose); }
    return tree;
  }
  return { exported, registrations, disposers, calls, state, render, renderComponent, cleanup, timers, definition: () => definition,
    remount: () => { cleanup.splice(0).forEach(dispose => dispose()); for (const setup of setups) { const dispose = setup(); if (dispose) cleanup.push(dispose); } },
    tick: () => { now += 2000; for (const callback of timers.values()) callback(); }, disposed: () => disposed };
}
// Successful default account: mount reads status, refreshes account, then models.
function mounted(replies: Reply[] = [{ value: payload() }]) {
  const [initial, ...rest] = replies;
  return harness([initial!, initial!, initial!, ...rest]);
}
function nodes(tree: unknown): Element[] {
  if (!tree || typeof tree !== 'object' || !('children' in tree)) return [];
  const element = tree as Element;
  return [element, ...element.children.flatMap(nodes)];
}
function content(tree: unknown): string {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  return nodes(tree).flatMap(node => node.children.filter(value => typeof value === 'string' || typeof value === 'number')).join(' ');
}
function button(tree: Element, title: string): Element { return nodes(tree).find(node => node.type === 'button' && content(node).includes(title))!; }
function control(tree: Element, label: string, type: string): Element {
  const parent = nodes(tree).find(node => node.type === 'label' && node.children.includes(label));
  assert.ok(parent, label);
  return nodes(parent).find(node => node.type === type)!;
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred() {
  let release!: () => void;
  return {wait:new Promise<void>(resolve => {release = resolve;}), release:() => release()};
}

function accountRow(tree: Element, name = '主账户'): Element {
  return nodes(tree).find(node => node.props['aria-label'] === `账户 ${name}`)!;
}
function modelChip(tree: Element, id: string): Element {
  return nodes(tree).find(node => node.type === 'button' && String(node.props['aria-label']).endsWith(`(${id})`))!;
}
function withQuota(quota: Record<string, unknown>) {
  const result = payload();
  return {...result, accountPool:{...result.accountPool, accounts:result.accountPool.accounts.map(account => ({...account, quota}))}};
}
const startReply = (verificationUri = 'https://www.codebuddy.cn/oauth/authorize?state=example') => ({
  flowId: 'private-flow-id', verificationUri, expiresIn: 599, interval: 2, token: 'SHOULD-NOT-RENDER',
});

test('registers all native slots with exact keys and disposer propagation', () => {
  const app = harness();
  assert.equal(app.exported.name, 'dsh-codebuddy-link-client');
  assert.deepEqual(Array.from(app.exported.inject), ['slots']);
  assert.deepEqual(app.registrations.map(item => [item.options.name, item.options.id ?? item.options.key]), [
    ['settings.section', 'codebuddy-link'], ['plugins.bundle.config', 'dsh-codebuddy-link'], ['plugins.row.config', 'dsh-codebuddy-link#codebuddy-link'],
    ['conversation.session.header.actions', 'codebuddy-link-status'],
  ]);
  for (const registration of app.registrations.slice(1,3)) {
    assert.equal(registration.component({ view: 'summary' }), null);
    assert.equal((registration.component({ view: 'detail' }) as Element).type, app.registrations[0]!.component);
  }
  app.disposers.forEach(dispose => dispose()); assert.equal(app.disposed(), 4); assert.equal(app.calls.length, 0);
});

test('compact account list shows quota precisely and has no removed controls or prose', async () => {
  const response = withQuota({status:'ok', remaining:12.3456, total:20, used:7.6544});
  const app = mounted([{value:response}]); app.render(); await settle(); const tree = app.render();
  assert.match(content(accountRow(tree)), /剩余：12\.35.*总额：20\.00.*已用：7\.65/);
  assert.equal(response.accountPool.accounts[0]!.quota.remaining, 12.3456);
  assert.ok(button(tree, '添加账户')); assert.ok(button(tree, '固定账户')); assert.ok(button(tree, '账户池'));
  for (const action of ['使用', '重命名', '停用', '重新授权', '刷新', '删除']) assert.ok(button(accountRow(tree), action));
  assert.doesNotMatch(content(tree), /JSON|WorkBuddy|地区|最大并发|排队等待上限|无进展提醒|工具配置|自定义模型|手动添加|·/);
  assert.equal(nodes(tree).filter(node => node.type === 'textarea').length, 0);
  assert.equal(nodes(tree).filter(node => node.type === 'input' && node.props.type === 'checkbox').length, 1);
  assert.doesNotMatch(code, /auth\/(?:import|clear)|authContent|customModel/);
});

test('fallback buttons preserve click order, re-add last, prune hidden models and save the order', async () => {
  const response = payload();
  response.config.models.push('default');
  const app = mounted([{value:response}, {value:response}]); app.render(); await settle();
  const candidate = (id:string) => nodes(app.render()).find(node => node.props['aria-label'] === `候选 ${id}`)!;
  assert.equal(candidate('hidden'), undefined); assert.equal(candidate('default'), undefined);
  assert.equal(nodes(app.render()).some(node => node.type === 'select' && node.props.multiple), false);
  const help = nodes(app.render()).find(node => node.children.includes('候选模型') && node.props.title)!;
  assert.match(help.props.title, /429.*选择顺序.*同会话续接.*不会跨进程重跑.*未选择.*耗尽.*报错结束/);
  candidate('custom').props.onClick(); candidate('basic').props.onClick();
  assert.equal(content(candidate('custom')), '1 custom'); assert.equal(content(candidate('basic')), '2 基础模型');
  candidate('custom').props.onClick(); candidate('custom').props.onClick();
  assert.equal(content(candidate('basic')), '1 基础模型'); assert.equal(content(candidate('custom')), '2 custom');
  button(app.render(), '保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body).fallbackModels, ['basic', 'custom']);
  candidate('custom').props.onClick(); modelChip(app.render(), 'custom').props.onClick();
  assert.equal(candidate('custom'), undefined);
  modelChip(app.render(), 'custom').props.onClick();
  assert.equal(candidate('custom').props['aria-pressed'], false);
});

test('fallback DTO validates IDs, defaults older servers and removes stale choices', async () => {
  for (const value of [null, 'basic', ['bad/path'], [' basic'], [1]]) {
    const app = mounted([{value:{...payload(), config:{...payload().config, fallbackModels:value}}}]);
    app.render(); await settle(); assert.match(content(app.render()), /服务端状态格式无效/);
  }
  const app = mounted([{value:{...payload(), config:{...payload().config, fallbackModels:['hidden', 'missing', 'custom', 'custom', 'basic']}}}]);
  app.render(); await settle();
  const selected = nodes(app.render()).filter(node => String(node.props['aria-label']).startsWith('候选 ') && node.props['aria-pressed']);
  assert.deepEqual(selected.map(node => content(node)), ['1 custom', '2 基础模型']);
});

test('settings use semantic theme with Radix fallbacks, compact borders and legible fonts', async () => {
  const app = mounted(); app.render(); await settle(); const tree = app.render();
  assert.equal(tree.props.style.color, 'var(--dsw-alias-label-primary, var(--gray-12, inherit))');
  for (const title of ['账户', '启用模型']) {
    const heading = nodes(tree).find(n => n.type === 'h3' && content(n) === title)!;
    assert.equal(heading.props.style.margin, 0);
    assert.equal(nodes(tree).find(n => n.children.includes(heading))!.props.style.alignItems, 'center');
  }
  for (const node of nodes(tree)) {
    const style = node.props.style;
    if (style?.fontSize) assert.ok(parseInt(style.fontSize) >= 12);
    for (const key of ['border', 'borderTop']) if (style?.[key]) assert.match(style[key], /^0\.5px /);
  }
  const styles = JSON.stringify(nodes(tree).map(n => n.props.style));
  assert.match(styles, /--dsw-alias-bg-layer-1/); assert.match(styles, /--gray-6/); assert.match(styles, /--accent-3/);
});

test('safety and danger help are real hover and focus tooltips, dismissible with Escape', async () => {
  const app = mounted(); app.render(); await settle();
  assert.equal(nodes(app.render()).filter(node => node.props.role === 'tooltip').length, 0);
  const findHelp = (label: string) => nodes(app.render()).find(node => node.props['aria-label'] === label)!;
  let trigger = findHelp('模型与独立委派安全说明');
  assert.equal(content(trigger), '?');
  trigger.props.onFocus();
  let tree = app.render(); let tooltip = nodes(tree).find(node => node.props.role === 'tooltip')!;
  assert.match(content(tooltip), /ACP 原生工具绕过 DSH 文件沙箱与确认流程/);
  assert.match(content(tooltip), /继承含凭据的环境变量或读取当前用户的文件/);
  assert.equal(findHelp('模型与独立委派安全说明').props['aria-describedby'], tooltip.props.id);
  trigger.props.onKeyDown({key:'Escape'}); assert.equal(nodes(app.render()).filter(node => node.props.role === 'tooltip').length, 0);
  trigger.props.onBlur();
  trigger = findHelp('跳过 CLI 权限检查风险说明');
  assert.equal(content(trigger), '危险');
  const wrapper = nodes(app.render()).find(node => node.children.some(child => child && typeof child === 'object' && (child as Element).props['aria-label'] === '跳过 CLI 权限检查风险说明'))!;
  wrapper.props.onMouseEnter();
  tree = app.render(); tooltip = nodes(tree).find(node => node.props.role === 'tooltip')!;
  assert.match(content(tooltip), /默认关闭.*dangerously-skip-permissions.*不会隐式应用到独立委派/);
  assert.match(content(tooltip), /单次允许选项.*不会选择永久授权/);
  wrapper.props.onMouseLeave(); assert.equal(nodes(app.render()).filter(node => node.props.role === 'tooltip').length, 0);
});

test('mount refreshes accounts then models, with same-origin bounded requests and no automatic OAuth', async () => {
  const app = mounted(); assert.match(content(app.render()), /加载中/); await settle(); app.render();
  assert.deepEqual(app.calls.map(call => call.url), ['/plugins/codebuddy-link/status', '/plugins/codebuddy-link/refresh', '/plugins/codebuddy-link/models']);
  assert.equal(app.calls[0]!.init.method, 'GET');
  for (const call of app.calls) { assert.equal(call.init.credentials, 'same-origin'); assert.equal(call.init.mode, 'same-origin'); assert.equal(call.init.signal.timeout, 20000); }
  for (const call of app.calls.slice(1)) { assert.equal(call.init.method, 'POST'); assert.equal(call.init.body, '{}'); }
  assert.match(content(accountRow(app.render())), /剩余：未知.*总额：未知.*已用：未知/);
});

test('managed ready account supersedes legacy quota gate; empty and unauthenticated pools skip discovery', async () => {
  const ready = {...payload(), account:{status:'auth-required'}};
  const app = mounted([{value:ready}]); app.render(); await settle(); assert.equal(app.calls.length, 3);
  for (const accounts of [[], [{...payload().accountPool.accounts[0]!, enabled:false}], [{...payload().accountPool.accounts[0]!, authState:'auth-required'}]]) {
    const result = {...payload(), accountPool:{mode:'pool', accounts}};
    const empty = harness([{value:result}, {value:result}]); empty.render(); await settle();
    assert.equal(empty.calls.length, 2);
  }
});

test('discovered model chips toggle visibility and save only changed settings', async () => {
  const discovered = {...payload(), config:{...payload().config, modelReasoning:{'discovered-id':{supportedEfforts:['low','high']}}},
    catalogModels:[...payload().catalogModels, {id:'discovered-id', name:'Discovered'}]};
  const app = mounted([{value:payload()}, {value:discovered}, {value:discovered}]); app.render(); await settle();
  button(app.render(), '获取模型列表').props.onClick(); await settle();
  assert.equal(modelChip(app.render(), 'discovered-id').props['aria-pressed'], false);
  modelChip(app.render(), 'discovered-id').props.onClick();
  modelChip(app.render(), 'basic').props.onClick();
  assert.equal(control(app.render(), '默认模型', 'select').props.value, 'discovered-id');
  control(app.render(), '默认模型', 'select').props.onChange({target:{value:'discovered-id'}});
  control(app.render(), '权限模式', 'select').props.onChange({target:{value:'acceptEdits'}});
  control(app.render(), '默认推理强度', 'select').props.onChange({target:{value:'high'}});
  const save = button(app.render(), '保存设置'); save.props.onClick(); save.props.onClick(); await settle();
  assert.equal(app.calls.length, 5);
  assert.deepEqual(JSON.parse(app.calls[4]!.init.body), {permissionMode:'acceptEdits',
    models:['basic','hidden','custom','discovered-id'], hiddenModels:['hidden','basic'], defaultModel:'discovered-id', reasoningEffort:'high'});
  assert.match(content(app.render()), /设置已保存/);
});

test('main and side selectors follow their own model, including inherited and hidden model changes', async () => {
  const modelReasoning = {basic:{supportedEfforts:['low','high','high','ultracode','PRIVATE'],defaultEffort:'high'},
    custom:{supportedEfforts:['max'],defaultEffort:'max'}};
  const data = {...payload(), config:{...payload().config, modelReasoning,reasoningEffort:'high',sideEffort:'low'}};
  const app = mounted([{value:data},{value:data}]); app.render(); await settle();
  const select = (label:string) => control(app.render(),label,'select');
  const levels = (label:string) => nodes(select(label)).filter(n => n.type === 'option').map(n => n.props.value);
  assert.deepEqual(levels('默认推理强度'),['auto','low','high']);
  assert.deepEqual(levels('旁路推理强度'),['','auto','low','high']);
  assert.match(content(select('默认推理强度')), /官方默认 high/);
  assert.match(content(select('旁路推理强度')), /跟随默认推理强度（high）/);
  assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE|ultracode/);
  select('默认模型').props.onChange({target:{value:'custom'}});
  assert.deepEqual(levels('默认推理强度'),['auto','max']);
  assert.equal(select('默认推理强度').props.value,'auto');
  assert.equal(select('旁路推理强度').props.value,'auto');
  select('旁路模型').props.onChange({target:{value:'basic'}});
  select('旁路推理强度').props.onChange({target:{value:'high'}});
  assert.deepEqual(levels('旁路推理强度'),['','auto','low','high']);
  assert.match(content(select('默认推理强度')), /官方默认 max/);
  assert.match(content(select('旁路推理强度')), /跟随默认推理强度（auto）/);
  modelChip(app.render(),'basic').props.onClick();
  assert.equal(select('旁路模型').props.value,'');
  assert.equal(select('旁路推理强度').props.value,'auto');
  button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body),{defaultModel:'custom',hiddenModels:['hidden','basic'],reasoningEffort:'auto',sideEffort:'auto'});
});

test('refresh uses latest model capabilities with pending edits and sends no metadata', async () => {
  const data = {...payload(), config:{...payload().config,modelReasoning:{basic:{supportedEfforts:['high','max']}}}};
  const refreshed = {...payload(), config:{...payload().config,modelReasoning:{basic:{supportedEfforts:['low'], defaultEffort:'PRIVATE'}}}};
  const app = mounted([{value:data},{value:refreshed},{value:refreshed}]); app.render(); await settle();
  const select = (label:string) => control(app.render(),label,'select');
  select('权限模式').props.onChange({target:{value:'plan'}});
  select('默认推理强度').props.onChange({target:{value:'max'}});
  select('旁路推理强度').props.onChange({target:{value:'high'}});
  button(app.render(),'获取模型列表').props.onClick(); await settle();
  assert.equal(select('默认推理强度').props.value,'auto');
  assert.equal(select('旁路推理强度').props.value,'auto');
  assert.deepEqual(nodes(select('默认推理强度')).filter(n => n.type === 'option').map(n => n.props.value),['auto','low']);
  assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE/);
  button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body),{permissionMode:'plan',sideEffort:'auto'});
});

test('missing model capabilities show only auto, tolerate legacy efforts and preserve unrelated edits', async () => {
  const data = {...payload(),config:{...payload().config,reasoningEffort:'ultracode',sideEffort:'high'}};
  const app = mounted([{value:data},{value:data},{value:data}]); app.render(); await settle();
  for (const label of ['默认推理强度','旁路推理强度']) {
    const select = control(app.render(),label,'select');
    assert.equal(select.props.value,'auto');
    assert.deepEqual(nodes(select).filter(n => n.type === 'option').map(n => n.props.value),label === '默认推理强度' ? ['auto'] : ['','auto']);
    assert.match(content(select), /未声明可调档位/);
  }
  control(app.render(),'权限模式','select').props.onChange({target:{value:'plan'}});
  app.tick(); await settle(); button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body),{permissionMode:'plan'});
});

test('removed runtime settings and tools survive save by being omitted, not reset to defaults', async () => {
  const response = {...payload(), config:{...payload().config, tools:'CustomTool', maxConcurrency:7, queueTimeoutMs:12345, stallWarnMs:800, reasoningEffort:'high', executionMode:'bridge'}};
  const app = mounted([{value:response}, {value:response}]); app.render(); await settle();
  button(app.render(), '保存设置').props.onClick(); await settle();
  const saved = JSON.parse(app.calls[3]!.init.body);
  assert.deepEqual(saved, {});
  assert.equal(app.state[1].reasoningEffort, 'high');
  assert.equal(app.state[1].tools, 'CustomTool'); assert.equal(app.state[1].maxConcurrency, 7);
});

test('inactivity threshold defaults to ten minutes and saves an edited duration in milliseconds', async () => {
  const response = {...payload(), config:{...payload().config, stallWarnMs:915000}};
  const app = mounted([{value:payload()}, {value:response}]); app.render(); await settle();
  const input = () => control(app.render(), '无进展超时（分钟）', 'input');
  assert.equal(input().props.value, '10');
  assert.match(content(app.render()), /在运行记录中提醒，ACP 任务继续运行/);
  for (const value of ['', '-1', '999999']) {
    input().props.onChange({target:{value}});
    assert.equal(input().props['aria-invalid'], true);
    assert.equal(button(app.render(), '保存设置').props.disabled, true);
  }
  input().props.onChange({target:{value:'15.25'}});
  button(app.render(), '保存设置').props.onClick(); await settle();
  assert.equal(JSON.parse(app.calls.at(-1)!.init.body).stallWarnMs, 915000);
  assert.equal(input().props.value, '15.25');
  assert.match(content(app.render()), /设置已保存/);
});

test('hiding all models prevents save until an enabled default is chosen', async () => {
  const app = mounted(); app.render(); await settle();
  assert.equal(modelChip(app.render(), 'hidden').props['aria-pressed'], false);
  modelChip(app.render(), 'basic').props.onClick(); modelChip(app.render(), 'custom').props.onClick();
  assert.equal(control(app.render(), '默认模型', 'select').props.value, '');
  assert.equal(button(app.render(), '保存设置').props.disabled, true);
  modelChip(app.render(), 'basic').props.onClick();
  assert.equal(control(app.render(), '默认模型', 'select').props.value, 'basic');
  control(app.render(), '默认模型', 'select').props.onChange({target:{value:'basic'}});
  assert.equal(button(app.render(), '保存设置').props.disabled, false);
});

test('per-account rename, enable-disable, refresh and removal use exact minimal contracts and preserve drafts', async () => {
  const renamed = {...payload(), accountPool:{...payload().accountPool, accounts:[{...payload().accountPool.accounts[0]!, name:'项目账户'}]}};
  const disabled = {...renamed, accountPool:{...renamed.accountPool, accounts:[{...renamed.accountPool.accounts[0]!, enabled:false}]}};
  const removed = {...payload(), accountPool:{mode:'pool', accounts:[]}};
  const app = mounted([{value:payload()}, {value:renamed}, {value:disabled}, {value:renamed}, {value:renamed}, {value:removed}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  button(accountRow(app.render()), '重命名').props.onClick();
  control(app.render(), '账户名称', 'input').props.onChange({target:{value:'  项目账户  '}});
  button(app.render(), '确认重命名').props.onClick(); await settle();
  button(accountRow(app.render(), '项目账户'), '停用').props.onClick(); await settle();
  assert.match(content(accountRow(app.render(), '项目账户')), /已停用/);
  button(accountRow(app.render(), '项目账户'), '启用').props.onClick(); await settle();
  button(accountRow(app.render(), '项目账户'), '刷新').props.onClick(); await settle();
  button(accountRow(app.render(), '项目账户'), '删除').props.onClick();
  assert.equal(app.calls.length, 7); // Deletion requires an explicit second click.
  button(app.render(), '确认删除').props.onClick(); await settle();
  assert.deepEqual(app.calls.slice(3).map(call => [call.url, JSON.parse(call.init.body)]), [
    ['/plugins/codebuddy-link/account/update', {id:'account-1', name:'项目账户'}],
    ['/plugins/codebuddy-link/account/update', {id:'account-1', enabled:false}],
    ['/plugins/codebuddy-link/account/update', {id:'account-1', enabled:true}],
    ['/plugins/codebuddy-link/account/refresh', {id:'account-1'}],
    ['/plugins/codebuddy-link/account/remove', {id:'account-1'}],
  ]);
  assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  assert.match(content(app.render()), /暂无账户/);
});

test('pool and fixed-account selection use separate minimal requests', async () => {
  const pooled = {...payload(), accountPool:{...payload().accountPool, mode:'pool'}};
  const app = mounted([{value:payload()}, {value:pooled}, {value:payload()}, {value:payload()}]); app.render(); await settle();
  assert.equal(button(app.render(), '固定账户').props['aria-pressed'], true);
  button(app.render(), '账户池').props.onClick(); await settle();
  assert.equal(button(app.render(), '账户池').props['aria-pressed'], true);
  button(accountRow(app.render()), '使用').props.onClick(); await settle();
  button(app.render(), '固定账户').props.onClick(); await settle();
  assert.deepEqual(app.calls.slice(3).map(call => JSON.parse(call.init.body)), [{mode:'pool'}, {mode:'fixed', accountId:'account-1'}, {mode:'fixed', accountId:'account-1'}]);
  assert.ok(app.calls.slice(3).every(call => call.url === '/plugins/codebuddy-link/account/select'));
});

test('account failure is private, retains rename draft and serializes overlapping actions', async () => {
  let release!: () => void; const wait = new Promise<void>(resolve => {release = resolve;});
  const app = mounted([{value:payload()}, {ok:false, status:400, value:{error:'PRIVATE-TOKEN'}, wait}]); app.render(); await settle();
  button(accountRow(app.render()), '重命名').props.onClick();
  control(app.render(), '账户名称', 'input').props.onChange({target:{value:'New name'}});
  button(app.render(), '确认重命名').props.onClick(); app.tick(); button(accountRow(app.render()), '停用').props.onClick();
  assert.equal(app.calls.length, 4); release(); await settle();
  assert.match(content(app.render()), /HTTP 400/); assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-TOKEN/);
  assert.equal(control(app.render(), '账户名称', 'input').props.value, 'New name');
});

test('status parsing whitelists nested account and run data, rejecting malformed pool fields', async () => {
  const response = {...payload(), token:'PRIVATE-TOKEN', account:{status:'ok', token:'PRIVATE-TOKEN', message:'PRIVATE-MESSAGE'},
    accountPool:{...payload().accountPool, token:'PRIVATE-TOKEN', accounts:[{...payload().accountPool.accounts[0]!, token:'PRIVATE-TOKEN', credentials:{token:'PRIVATE-TOKEN'},
      quota:{status:'ok', token:'PRIVATE-TOKEN', message:'PRIVATE-MESSAGE', remaining:0}, catalogModels:[{id:'basic', name:'Basic', token:'PRIVATE-TOKEN'}]}]}};
  const app = mounted([{value:response}]); app.render(); await settle();
  assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/); assert.doesNotMatch(JSON.stringify(app.render()), /PRIVATE-/);
  for (const pool of [null, {}, {mode:'other', accounts:[]}, {...payload().accountPool, selectedAccountId:42},
    {...payload().accountPool, accounts:[{...payload().accountPool.accounts[0]!, enabled:'yes'}]},
    {...payload().accountPool, accounts:[{...payload().accountPool.accounts[0]!, authState:'unknown'}]}]) {
    const invalid = harness([{value:{...payload(), accountPool:pool}}]); invalid.render(); await settle();
    assert.match(content(invalid.render()), /服务端状态格式无效/); assert.equal(invalid.calls.length, 1);
  }
});

const recoveryBanner = 'CodeBuddy 配置无法加载，模型调用已停用。请修复插件 settings.json 或管理员配置后重启 DSH；原文件未修改。';
const recoveryPayload = () => ({...payload(), config:{...payload().config, enabled:false}, settingsError:'PRIVATE-SETTINGS-PATH-AND-CREDENTIAL'});

test('settings recovery shows a fixed private banner and blocks save independently of notices and edits', async () => {
  const app = mounted([{value:recoveryPayload()}, {value:recoveryPayload()}, {value:recoveryPayload()}, {ok:false, status:503}]);
  app.render(); await settle(); let tree = app.render();
  assert.equal(app.state[0].settingsError, true);
  assert.ok(nodes(tree).some(node => node.props.role === 'alert' && content(node) === recoveryBanner));
  assert.equal(button(tree, '保存设置').props.disabled, true);
  const count = app.calls.length;
  button(tree, '保存设置').props.onClick(); await settle(); assert.equal(app.calls.length, count);
  button(tree, '刷新账户').props.onClick(); await settle();
  assert.match(content(app.render()), /账户状态已刷新/);
  control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  tree = app.render(); assert.ok(content(tree).includes(recoveryBanner)); assert.doesNotMatch(content(tree), /账户状态已刷新/);
  button(tree, '获取模型列表').props.onClick(); await settle(); tree = app.render();
  assert.match(content(tree), /HTTP 503/); assert.ok(content(tree).includes(recoveryBanner));
  button(tree, '保存设置').props.onClick(); await settle();
  assert.ok(app.calls.every(call => !/\/(?:config|reset)$/.test(call.url)));
  assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/); assert.doesNotMatch(JSON.stringify(tree), /PRIVATE-/);
});

test('recovery status immediately guards captured save handlers and malformed polls cannot clear it', async () => {
  const app = mounted([{value:payload()}, {value:recoveryPayload()}, {value:{...payload(), settingsError:false}}, {value:{...payload(), settingsError:''}}]);
  app.render(); await settle(); const capturedSave = button(app.render(), '保存设置').props.onClick;
  app.tick(); await settle(); capturedSave(); await settle();
  assert.equal(app.calls.length, 4); assert.equal(button(app.render(), '保存设置').props.disabled, true);
  app.tick(); await settle(); capturedSave(); await settle();
  assert.equal(app.calls.length, 5); assert.ok(content(app.render()).includes(recoveryBanner));
  app.tick(); await settle();
  assert.equal(app.state[0].settingsError, false); assert.equal(button(app.render(), '保存设置').props.disabled, false);
  assert.ok(!content(app.render()).includes(recoveryBanner));
});

test('settings recovery flag accepts only absent or string fields and never retains arbitrary text', async () => {
  for (const value of ['', ' ', 'PRIVATE-SETTINGS']) {
    const app = mounted([{value:{...payload(), settingsError:value}}]); app.render(); await settle();
    assert.equal(app.state[0].settingsError, value.length > 0);
    assert.equal(button(app.render(), '保存设置').props.disabled, value.length > 0);
    assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-SETTINGS/);
  }
  for (const settingsError of [null, true, false, 1, {}, []]) {
    const app = harness([{value:{...payload(), settingsError}}]); app.render(); await settle();
    assert.match(content(app.render()), /服务端状态格式无效/); assert.equal(app.calls.length, 1);
    assert.equal(button(app.render(), '保存设置'), undefined);
  }
});

const unsafeModelIds = ['', 'https://example.com/model', 'file:///tmp/model', '/tmp/model', './model', '../model',
  'C:/model', 'C:\\model', 'C:model', 'provider/name/extra', 'provider//name', 'provider/../name',
  'provider:/name', 'model\n', 'model\r', 'model\t', 'model\u0000', 'model\u007f', 'model name'];

test('config and all catalog model IDs use bare request validation through 256 characters', async () => {
  const values = [...[128,129,256,257].map(length => 'm'.repeat(length)), 'model:version-1.2_3', 'provider/name', ...unsafeModelIds];
  for (const id of values) {
    const valid = (id.startsWith('m') && /^m+$/.test(id) && id.length <= 256) || id === 'model:version-1.2_3';
    const base = payload();
    const responses = [
      {...base, config:{...base.config, models:[id]}},
      {...base, config:{...base.config, hiddenModels:[id]}},
      {...base, config:{...base.config, defaultModel:id}},
      {...base, catalogModels:[{id, name:'Model'}]},
      {...base, accountPool:{...base.accountPool, accounts:[{...base.accountPool.accounts[0]!, catalogModels:[{id, name:'Model'}]}]}},
    ];
    for (const [source, response] of responses.entries()) {
      const app = valid ? mounted([{value:response}]) : harness([{value:response}]); app.render(); await settle();
      assert.equal(app.state[0] !== null, valid, `${source}: ${JSON.stringify(id)}`);
      if (!valid) {
        assert.match(content(app.render()), /服务端状态格式无效/); assert.equal(app.calls.length, 1);
        assert.equal(button(app.render(), '保存设置'), undefined);
      }
    }
  }
});

test('run model metadata distinguishes bare requests from returned provider/name at 128/129/256/257', async () => {
  const values = [
    ...[128,129,256,257].flatMap(length => [
      {id:'m'.repeat(length), request:length <= 256, returned:length <= 256},
      {id:`provider/${'m'.repeat(length - 9)}`, request:false, returned:length <= 256},
    ]),
    {id:'model:version-1.2_3', request:true, returned:true},
    {id:'provider/name', request:false, returned:true},
    ...unsafeModelIds.map(id => ({id, request:false, returned:false})),
  ];
  for (const {id, request, returned} of values) {
    const run = {id:'run', source:'model', state:'completed', queuedAt:1, requestedModel:id, returnedModel:id, requestedEffort:'high'};
    const app = mounted([{value:{...payload(), runs:[run]}}]); app.render(); await settle();
    assert.equal(app.state[0].runs[0].requestedModel, request ? id : 'unknown', JSON.stringify(id));
    assert.equal(app.state[0].runs[0].returnedModel, returned ? id : undefined, JSON.stringify(id));
    const history = nodes(app.render()).find(node => node.props['aria-label'] === '运行记录')!;
    assert.ok(content(history).includes(`请求模型：${request ? id : 'unknown'}；返回模型：${returned ? id : '未知'}`));
  }
});

test('initial status surfaces only the exact safe account-store repair diagnostic', async () => {
  const safe = 'Cannot read CodeBuddy accounts; repair the account store before continuing';
  for (const value of [{error:safe}, {error:safe + ' PRIVATE-TOKEN'}, {error:'PRIVATE-TOKEN'}, null]) {
    const app = harness([{ok:false, status:400, value}]); app.render(); await settle();
    const tree = app.render();
    assert.match(content(tree), value?.error === safe ? /账户存储无法读取.*修复账户存储.*不会回退本机登录/ : /HTTP 400/);
    assert.ok(button(tree, '重试加载'));
    assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/);
  }
});

test('model discovery diagnostics survive parsing and polling but arbitrary upstream prose is discarded', async () => {
  const message = '中国区：官方模型配置需要有效授权。 国际区公开目录未能获取，可能需要国际区独立授权；当前候选不代表完整国际目录，未向国际域名发送中国区凭据。 模型候选未验证账户可用权限；实际调用仍受地区、账户权限与余额限制。';
  const response = {...payload(), modelMessage:message};
  const app = mounted([{value:response}, {value:response}, {value:{...payload(), modelMessage:''}}]);
  app.render(); await settle();
  assert.equal(app.state[0].modelMessage, message);
  assert.ok(nodes(app.render()).some(node => node.props['aria-label'] === '模型发现说明' && content(node) === message));
  control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  app.tick(); await settle(); assert.ok(content(app.render()).includes(message));
  app.tick(); await settle(); assert.ok(!content(app.render()).includes(message));
  assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  for (const modelMessage of ['PRIVATE-TOKEN', message + ' PRIVATE-TOKEN', 1, {}, null]) {
    const invalid = mounted([{value:{...payload(), modelMessage}}]); invalid.render(); await settle();
    assert.equal(invalid.state[0].modelMessage, '');
    assert.doesNotMatch(JSON.stringify(invalid.state), /PRIVATE-/);
  }
});

test('HTTP and network errors are private and preserve unsaved edits', async () => {
  const app = mounted([{value:payload()}, {ok:false, status:403, value:{error:'PRIVATE-TOKEN'}}, {error:new Error('PRIVATE-NETWORK')}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  for (const expected of [/HTTP 403/, /请求失败，请重试/]) {
    button(app.render(), '保存设置').props.onClick(); await settle();
    assert.match(content(app.render()), expected); assert.doesNotMatch(content(app.render()), /PRIVATE-|设置已保存/);
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  }
});

test('invalid initial response exposes retry and recovers', async () => {
  const app = harness([{value:{config:{}}}, {error:new Error('PRIVATE')}, {value:payload()}, {value:payload()}, {value:payload()}]);
  app.render(); await settle(); assert.match(content(app.render()), /服务端状态格式无效/);
  button(app.render(), '重试加载').props.onClick(); await settle(); assert.match(content(app.render()), /请求失败，请重试/);
  button(app.render(), '重试加载').props.onClick(); await settle(); assert.ok(button(app.render(), '保存设置')); assert.equal(app.calls.length, 5);
});

test('browser login starts on click, validates official link, polls manually and preserves dirty config', async () => {
  const app = mounted([{value:payload()}, {value:startReply()}, {value:{status:'pending'}}, {value:{status:'ok', token:'SHOULD-NOT-RENDER'}}, {value:payload()}, {value:payload()}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  button(app.render(), '添加账户').props.onClick(); await settle();
  let tree = app.render(); const link = nodes(tree).find(node => node.type === 'a')!;
  assert.equal(link.props.href, startReply().verificationUri); assert.equal(link.props.target, '_blank'); assert.equal(link.props.rel, 'noopener noreferrer');
  assert.equal(app.calls[3]!.init.body, '{}'); assert.doesNotMatch(JSON.stringify(tree), /SHOULD-NOT-RENDER|private-flow-id/);
  button(tree, '检查登录结果').props.onClick(); await settle(); assert.match(content(app.render()), /尚未完成登录/);
  button(app.render(), '检查登录结果').props.onClick(); await settle();
  assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  assert.equal(nodes(app.render()).filter(node => node.type === 'a').length, 0);
  assert.equal(app.calls.length, 8); assert.deepEqual(JSON.parse(app.calls[4]!.init.body), {flowId:'private-flow-id'});
  assert.deepEqual(app.calls.slice(-2).map(call => call.url), ['/plugins/codebuddy-link/refresh', '/plugins/codebuddy-link/models']);
  assert.doesNotMatch(JSON.stringify(app.state), /SHOULD-NOT-RENDER/);
});

test('opening the login link starts one automatic check per tick and refreshes after success', async () => {
  const app = mounted([{value:payload()}, {value:startReply()}, {value:payload()}, {error:new Error('offline')},
    {value:{status:'pending'}}, {value:{status:'ok'}}, {value:payload()}, {value:payload()}, {value:payload()}]);
  app.render(); await settle(); button(app.render(),'添加账户').props.onClick(); await settle();
  app.tick(); await settle(); assert.equal(app.calls.at(-1)?.url, '/plugins/codebuddy-link/status');
  const link = nodes(app.render()).find(node => node.type === 'a')!;
  link.props.onClick(); link.props.onClick();
  assert.match(content(app.render()), /正在自动检查/);
  app.tick(); await settle(); assert.match(content(app.render()), /自动重试/);
  app.tick(); await settle(); assert.match(content(app.render()), /正在自动检查/);
  app.tick(); await settle(); assert.match(content(app.render()), /登录信息已更新/);
  app.tick(); await settle();
  assert.deepEqual(app.calls.slice(5).map(call => call.url.split('/').pop()), ['poll','poll','poll','refresh','models','status']);
  for (const call of app.calls.slice(5,8)) assert.deepEqual(JSON.parse(call.init.body), {flowId:'private-flow-id'});
});

test('automatic checks never overlap and late results cannot undo cancellation or unmount', async () => {
  for (const cancel of [true,false]) {
    const slow = deferred();
    const app = mounted([{value:payload()}, {value:startReply()}, {wait:slow.wait,value:{status:'ok'}}, {value:{status:'cancelled'}}, {value:payload()}]);
    app.render(); await settle(); button(accountRow(app.render()),'重新授权').props.onClick(); await settle();
    nodes(app.render()).find(node => node.type === 'a')!.props.onClick();
    app.tick(); app.tick(); assert.equal(app.calls.length,5);
    const tree = app.render();
    assert.equal(button(tree,'取消登录').props.disabled,false);
    assert.equal(button(tree,'保存设置').props.disabled,true);
    assert.equal(button(tree,'检查登录结果').props.disabled,true);
    assert.match(content(tree), /正在自动检查/);
    if (cancel) { button(app.render(),'取消登录').props.onClick(); await settle(); }
    else app.cleanup.forEach(dispose => dispose());
    slow.release(); await settle(); app.tick(); await settle();
    assert.deepEqual(app.calls.slice(4).map(call => call.url.split('/').pop()), cancel ? ['poll','cancel','status'] : ['poll']);
    if (cancel) assert.match(content(app.render()), /登录已取消/);
  }
});

test('expired browser login releases account controls and does not poll the OAuth service', async () => {
  const app = mounted([{value:payload()}, {value:{...startReply(),expiresIn:1}}, {value:payload()}]);
  app.render(); await settle(); button(app.render(),'添加账户').props.onClick(); await settle();
  assert.equal(button(app.render(),'添加账户').props.disabled,true);
  nodes(app.render()).find(node => node.type === 'a')!.props.onClick();
  app.tick(); await settle();
  const tree = app.render();
  assert.match(content(tree),/登录链接已过期/);
  assert.equal(button(tree,'添加账户').props.disabled,false);
  assert.equal(nodes(tree).filter(node=>node.type==='a').length,0);
  assert.deepEqual(app.calls.slice(3).map(c=>c.url),['/plugins/codebuddy-link/auth/start','/plugins/codebuddy-link/status']);
});

test('reauthorization targets one account and cancel preserves existing accounts', async () => {
  const app = mounted([{value:payload()}, {value:startReply()}, {value:{status:'cancelled'}}]); app.render(); await settle();
  button(accountRow(app.render()), '重新授权').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls[3]!.init.body), {accountId:'account-1'});
  assert.equal(app.calls[3]!.url, '/plugins/codebuddy-link/auth/start');
  assert.equal(button(app.render(), '添加账户').props.disabled, true);
  button(app.render(), '取消登录').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls[4]!.init.body), {flowId:'private-flow-id'});
  assert.equal(app.calls[4]!.url, '/plugins/codebuddy-link/auth/cancel');
  assert.ok(accountRow(app.render())); assert.equal(app.calls.length, 5);
});

test('unsafe OAuth URLs never become links', async () => {
  for (const url of ['http://www.codebuddy.cn/auth', 'https://www.codebuddy.cn.evil.test/', 'javascript:alert(1)', 'https://evil.test/', 'https://user:pass@www.codebuddy.cn/', 'https://www.codebuddy.cn:444/']) {
    const app = mounted([{value:payload()}, {value:startReply(url)}]); app.render(); await settle();
    button(app.render(), '添加账户').props.onClick(); await settle();
    assert.equal(nodes(app.render()).filter(node => node.type === 'a').length, 0, url); assert.match(content(app.render()), /授权链接不安全/);
  }
});

test('auth failures never expose response bodies or network secrets', async () => {
  const app = mounted([{value:payload()}, {ok:false, status:400, value:{error:'PRIVATE-TOKEN'}}, {error:new Error('PRIVATE-NETWORK')}, {value:{token:'PRIVATE-TOKEN'}}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  for (const expected of [/HTTP 400/, /登录请求失败/, /登录响应格式无效/]) {
    button(app.render(), '添加账户').props.onClick(); await settle();
    assert.match(content(app.render()), expected); assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/);
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  }
});

test('successful auth ends flow even if refresh fails, with private diagnostics', async () => {
  const app = mounted([{value:payload()}, {value:startReply()}, {value:{status:'ok'}}, {error:new Error('PRIVATE-TOKEN')}]);
  app.render(); await settle(); button(app.render(), '添加账户').props.onClick(); await settle();
  button(app.render(), '检查登录结果').props.onClick(); await settle();
  assert.equal(nodes(app.render()).filter(node => node.type === 'a').length, 0);
  assert.match(content(app.render()), /状态刷新失败/); assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/);
});

test('danger toggle serializes explicit opt-in and malformed values fail closed', async () => {
  const response = {...payload(), config:{...payload().config, dangerouslySkipPermissions:true, executionMode:'bridge'}};
  const app = mounted([{value:payload()}, {value:response}]); app.render(); await settle();
  const danger = () => nodes(app.render()).find(node => node.props.name === 'dangerouslySkipPermissions')!;
  assert.equal(danger().props.checked, false); danger().props.onChange({target:{checked:true}});
  button(app.render(), '保存设置').props.onClick(); await settle();
  assert.equal(JSON.parse(app.calls[3]!.init.body).dangerouslySkipPermissions, true); assert.equal(danger().props.checked, true);
  assert.doesNotMatch(content(app.render()), /执行模式|bridge/);
  for (const value of ['true', 1, null]) {
    const invalid = harness([{value:{...payload(), config:{...payload().config, dangerouslySkipPermissions:value}}}]); invalid.render(); await settle();
    assert.match(content(invalid.render()), /服务端状态格式无效/); assert.equal(button(invalid.render(), '保存设置'), undefined);
  }
});

test('run records default collapsed, cap latest five, include account name, and whitelist metadata', async () => {
  const raw = {source:'model', requestedModel:'requested', requestedEffort:'high', contextWindow:128000, contextSource:'fallback',
    contextOverrideSent:true, reasoningConfirmed:true, warning:true, queuePosition:0, totalCostUsd:0,
    accountId:'account-1', accountName:'主账户', prompt:'PRIVATE-PROMPT', rawOutput:'PRIVATE-OUTPUT', error:'PRIVATE-ERROR', path:'PRIVATE-PATH', token:'PRIVATE-TOKEN'};
  const runs = Array.from({length:25}, (_, i) => ({...raw, id:`run-${i}`, state:['completed','failed','waiting','responding','queued'][i % 5], queuedAt:i}));
  const app = mounted([{value:{...payload(), runs:[null, {id:'invalid'}, ...runs]}}]); app.render(); await settle(); const tree = app.render();
  const history = nodes(tree).find(node => node.props['aria-label'] === '运行记录')!;
  assert.equal(history.type, 'details'); assert.notEqual(history.props.open, true); assert.equal(tree.children.at(-1), history);
  assert.deepEqual(nodes(history).filter(node => node.type === 'article').map(node => node.props.key), ['run-24','run-23','run-22','run-21','run-20']);
  assert.match(content(history), /主账户/); assert.match(content(history), /请求推理强度：high（服务端未确认）/);
  assert.match(content(history), /DSH 上下文预算：128000.*回退配置.*未向 CLI 覆盖/);
  assert.match(content(history), /积分：未知；费用（USD）：0\.00/); assert.match(content(history), /长时间无进展/);
  assert.ok(app.state[0].runs.every((run:any) => run.contextOverrideSent === false && run.reasoningConfirmed === false));
  assert.doesNotMatch(JSON.stringify(app.state), /PRIVATE-/); assert.doesNotMatch(content(tree), /·/);
});

test('two-second status polling preserves drafts, coalesces reads and ignores late results after unmount', async () => {
  const poll = deferred();
  const app = mounted([{value:payload()}, {value:{...payload(), config:{...payload().config, permissionMode:'acceptEdits'}}, wait:poll.wait}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  app.tick(); app.tick();
  assert.equal(button(app.render(), '刷新账户').props.disabled, false);
  assert.equal(app.calls.length, 4); assert.equal(app.calls[3]!.url, '/plugins/codebuddy-link/status');
  poll.release(); await settle(); assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  assert.equal(app.state[0].config.permissionMode, 'acceptEdits');
  app.cleanup.forEach(dispose => dispose()); app.tick(); assert.equal(app.calls.length, 4);
  const latePoll = deferred();
  const late = mounted([{value:payload()}, {value:withQuota({status:'ok', remaining:123}), wait:latePoll.wait}]);
  late.render(); await settle(); late.tick();
  late.cleanup.forEach(dispose => dispose()); const before = JSON.stringify(late.state);
  latePoll.release(); await settle(); assert.equal(JSON.stringify(late.state), before);
});

test('enabled save, refresh, model, account and login clicks reserve the lock and wait for polling', async () => {
  for (const action of ['save', 'refresh', 'models', 'account', 'login']) {
    const poll = deferred(); const operation = deferred(); const discovery = deferred();
    const saved = {...payload(), config:{...payload().config, permissionMode:'plan'}};
    const endpoint = {save:'config', refresh:'refresh', models:'models', account:'account/update', login:'auth/start'}[action]!;
    const app = mounted([{value:payload()}, {value:withQuota({status:'ok', remaining:999}), wait:poll.wait},
      {value:action === 'login' ? startReply() : saved, wait:operation.wait}, {value:saved, wait:discovery.wait}]);
    app.render(); await settle();
    control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
    app.tick(); app.tick(); const before = app.state[0];
    const tree = app.render();
    const click = action === 'account' ? button(accountRow(tree), '停用')
      : button(tree, {save:'保存设置', refresh:'刷新账户', models:'获取模型列表', login:'添加账户'}[action]!);
    assert.equal(click.props.disabled, false, action);
    click.props.onClick(); click.props.onClick();
    // Even handlers captured before the lock cannot start a competing mutation.
    button(tree, '保存设置').props.onClick(); button(tree, '刷新账户').props.onClick();
    button(tree, '添加账户').props.onClick(); button(accountRow(tree), '停用').props.onClick(); app.tick();
    assert.equal(app.calls.length, 4, action);
    assert.equal(button(app.render(), '保存设置').props.disabled, true, action);
    assert.match(content(app.render()), action === 'login' ? /登录操作中/ : action === 'save' ? /保存中/ : action === 'refresh' ? /刷新中/ : action === 'account' ? /更新中/ : /加载中/);
    poll.release(); await settle();
    assert.equal(app.calls.length, 5, action);
    assert.equal(app.calls[4]!.url, `/plugins/codebuddy-link/${endpoint}`);
    assert.equal(app.state[0], before, 'superseded poll cannot publish its stale snapshot');
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
    if (action === 'save') assert.equal(JSON.parse(app.calls[4]!.init.body).permissionMode, 'plan');
    if (action === 'account') assert.deepEqual(JSON.parse(app.calls[4]!.init.body), {id:'account-1', enabled:false});
    app.tick(); button(tree, '添加账户').props.onClick(); assert.equal(app.calls.length, 5);
    operation.release(); await settle();
    if (action === 'refresh') {
      assert.equal(app.calls[5]!.url, '/plugins/codebuddy-link/models');
      app.tick(); button(tree, '保存设置').props.onClick(); assert.equal(app.calls.length, 6);
      assert.equal(button(app.render(), '保存设置').props.disabled, true);
      discovery.release(); await settle();
    }
    assert.equal(button(app.render(), '保存设置').props.disabled, false, action);
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
    assert.match(content(app.render()), action === 'login' ? /官方页面授权/ : action === 'save' ? /设置已保存/ : action === 'refresh' ? /账户状态已刷新/ : action === 'account' ? /账户已更新/ : /CodeBuddy/);
  }
});

test('manual login check and cancellation wait for status polls without losing their flow', async () => {
  for (const action of ['poll', 'cancel']) {
    const poll = deferred();
    const app = mounted([{value:payload()}, {value:startReply()}, {value:payload(), wait:poll.wait},
      {value:{status:action === 'poll' ? 'ok' : 'cancelled'}}, {value:payload()}, {value:payload()}]);
    app.render(); await settle(); button(app.render(), '添加账户').props.onClick(); await settle();
    control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
    app.tick(); const click = button(app.render(), action === 'poll' ? '检查登录结果' : '取消登录');
    assert.equal(click.props.disabled, false); click.props.onClick(); app.tick(); assert.equal(app.calls.length, 5);
    poll.release(); await settle();
    assert.equal(app.calls[5]!.url, `/plugins/codebuddy-link/auth/${action}`);
    assert.deepEqual(JSON.parse(app.calls[5]!.init.body), {flowId:'private-flow-id'});
    assert.equal(nodes(app.render()).filter(node => node.type === 'a').length, 0);
    assert.equal(app.calls.length, action === 'poll' ? 8 : 6);
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
  }
});

test('failed status polls release waiting save, refresh and login operations without leaking errors', async () => {
  for (const failure of [{error:new Error('PRIVATE-POLL')}, {ok:false, status:503}, {value:{invalid:true}}]) {
    for (const [label, endpoint] of [['保存设置', 'config'], ['刷新账户', 'refresh'], ['添加账户', 'auth/start']]) {
      const poll = deferred();
      const app = mounted([{value:payload()}, {...failure, wait:poll.wait},
        {value:endpoint === 'auth/start' ? startReply() : payload()}, {value:payload()}]);
      app.render(); await settle(); app.tick(); button(app.render(), label!).props.onClick();
      assert.equal(app.calls.length, 4); poll.release(); await settle();
      assert.equal(app.calls[4]!.url, `/plugins/codebuddy-link/${endpoint}`);
      assert.equal(app.calls.length, endpoint === 'refresh' ? 6 : 5);
      assert.equal(button(app.render(), '保存设置').props.disabled, false);
      assert.doesNotMatch(content(app.render()), /PRIVATE-|HTTP 503|服务端状态格式无效|请求失败/);
    }
  }
});

test('disposal cancels operations waiting for a poll, including when the poll fails', async () => {
  for (const failed of [false, true]) {
    for (const label of ['保存设置', '刷新账户', '添加账户', '停用']) {
      const poll = deferred();
      const app = mounted([{value:payload()}, {value:payload(), ...(failed ? {error:new Error('PRIVATE-POLL')} : {}), wait:poll.wait}]);
      app.render(); await settle(); app.tick(); button(app.render(), label).props.onClick();
      app.cleanup.forEach(dispose => dispose()); const before = JSON.stringify(app.state);
      poll.release(); await settle(); app.tick();
      assert.equal(app.calls.length, 4, label); assert.equal(app.timers.size, 0);
      assert.equal(JSON.stringify(app.state), before, label);
    }
  }
});

test('a stale poll and waiting operation cannot publish or unlock a remounted generation', async () => {
  for (const label of ['保存设置', '刷新账户', '添加账户', '停用']) {
    const oldPoll = deferred(); const newPoll = deferred();
    const app = mounted([{value:payload()}, {value:withQuota({status:'ok', remaining:999}), wait:oldPoll.wait},
      {value:payload()}, {value:payload()}, {value:payload()}, {value:payload(), wait:newPoll.wait}, {value:payload()}]);
    app.render(); await settle(); app.tick(); button(app.render(), label).props.onClick();
    app.remount(); await settle(); app.tick(); assert.equal(app.calls.length, 8);
    const before = JSON.stringify(app.state); oldPoll.release(); await settle(); app.tick();
    assert.equal(JSON.stringify(app.state), before); assert.equal(app.calls.length, 8);
    // The old poll's finally must not clear the new generation's poll promise.
    button(app.render(), '保存设置').props.onClick(); assert.equal(app.calls.length, 8);
    newPoll.release(); await settle(); assert.equal(app.calls.length, 9);
    assert.equal(app.calls[8]!.url, '/plugins/codebuddy-link/config');
    assert.equal(button(app.render(), '保存设置').props.disabled, false);
  }
});

test('runtime polling and auth requests never overlap or poll OAuth automatically', async () => {
  let release!: () => void; const wait = new Promise<void>(resolve => {release = resolve;});
  const app = mounted([{value:payload()}, {value:startReply(), wait}, {value:payload()}]);
  app.render(); await settle(); button(app.render(), '添加账户').props.onClick(); app.tick(); assert.equal(app.calls.length, 4);
  release(); await settle(); app.tick(); await settle();
  assert.deepEqual(app.calls.map(call => call.url), ['/plugins/codebuddy-link/status', '/plugins/codebuddy-link/refresh', '/plugins/codebuddy-link/models', '/plugins/codebuddy-link/auth/start', '/plugins/codebuddy-link/status']);
});

test('mount serializes status, account and models, blocks overlaps, and preserves drafts throughout', async () => {
  const gates = Array.from({length:3}, () => { let release!: () => void; return {wait:new Promise<void>(resolve => {release = resolve;}), release:() => release()}; });
  const discovered = {...payload(), config:{...payload().config, permissionMode:'acceptEdits'}, catalogModels:[{id:'found', name:'Found'}]};
  const app = harness([{value:payload(), wait:gates[0]!.wait}, {value:payload(), wait:gates[1]!.wait},
    {value:discovered, wait:gates[2]!.wait}, {value:discovered}, {value:discovered}]);
  app.render(); app.tick(); assert.deepEqual(app.calls.map(call => call.url), ['/plugins/codebuddy-link/status']);
  gates[0]!.release(); await settle(); assert.equal(app.calls[1]!.url, '/plugins/codebuddy-link/refresh');
  control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  app.tick(); button(app.render(), '刷新账户').props.onClick(); button(app.render(), '添加账户').props.onClick(); assert.equal(app.calls.length, 2);
  gates[1]!.release(); await settle(); assert.equal(app.calls[2]!.url, '/plugins/codebuddy-link/models');
  app.tick(); button(app.render(), '获取模型列表').props.onClick(); assert.equal(app.calls.length, 3);
  gates[2]!.release(); await settle(); assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan'); assert.match(content(app.render()), /Found/);
  app.tick(); await settle(); app.tick(); await settle();
  assert.deepEqual(app.calls.slice(3).map(call => call.url), ['/plugins/codebuddy-link/status', '/plugins/codebuddy-link/status']);
  assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan');
});

test('refresh failures stay visible and polling never retries external account or model services', async () => {
  for (const failedStage of ['refresh', 'models']) {
    const replies: Reply[] = [{value:payload()}];
    if (failedStage === 'models') replies.push({value:withQuota({status:'ok', remaining:12})});
    replies.push({ok:false, status:503}, {value:payload()});
    const app = harness(replies); app.render(); await settle();
    assert.match(content(app.render()), /HTTP 503/); assert.equal(app.calls.at(-1)!.url, `/plugins/codebuddy-link/${failedStage}`);
    assert.equal(button(app.render(), '保存设置').props.disabled, false);
    if (failedStage === 'models') assert.match(content(app.render()), /剩余：12\.00/);
    control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}}); app.tick(); await settle();
    assert.equal(app.calls.at(-1)!.url, '/plugins/codebuddy-link/status');
    assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan'); assert.match(content(app.render()), /HTTP 503/);
  }
});

test('unmount at each mount-chain stage ignores late responses and starts no follow-up', async () => {
  for (const stage of [0, 1, 2]) {
    let release!: () => void; const wait = new Promise<void>(resolve => {release = resolve;});
    const app = harness(Array.from({length:3}, (_, index) => ({value:payload(), ...(index === stage ? {wait} : {})})));
    app.render(); await settle(); assert.equal(app.calls.length, stage + 1);
    app.cleanup.forEach(dispose => dispose()); const before = JSON.stringify(app.state); release(); await settle();
    assert.equal(JSON.stringify(app.state), before); assert.equal(app.calls.length, stage + 1); assert.equal(app.timers.size, 0);
  }
});

test('stale mount generation cannot publish results, request models, or unlock the new mount', async () => {
  let oldRelease!: () => void; const oldWait = new Promise<void>(resolve => {oldRelease = resolve;});
  let newRelease!: () => void; const newWait = new Promise<void>(resolve => {newRelease = resolve;});
  const empty = {...payload(), accountPool:{mode:'pool', accounts:[]}};
  const app = harness([{value:payload()}, {value:withQuota({status:'ok', remaining:999}), wait:oldWait}, {value:payload(), wait:newWait}, {value:empty}]);
  app.render(); await settle(); control(app.render(), '权限模式', 'select').props.onChange({target:{value:'plan'}});
  app.remount(); const before = JSON.stringify(app.state); oldRelease(); await settle(); app.tick();
  assert.equal(JSON.stringify(app.state), before); assert.equal(app.calls.length, 3); newRelease(); await settle();
  assert.deepEqual(app.calls.map(call => call.url), ['/plugins/codebuddy-link/status', '/plugins/codebuddy-link/refresh', '/plugins/codebuddy-link/status', '/plugins/codebuddy-link/refresh']);
  assert.equal(control(app.render(), '权限模式', 'select').props.value, 'plan'); assert.equal(app.timers.size, 1);
});

test('auth refresh chain holds lock and ignores each late follow-up after unmount', async () => {
  for (const stage of ['refresh', 'models']) {
    let release!: () => void; const wait = new Promise<void>(resolve => {release = resolve;});
    const app = mounted([{value:payload()}, {value:startReply()}, {value:{status:'ok'}},
      {value:payload(), ...(stage === 'refresh' ? {wait} : {})}, {value:payload(), ...(stage === 'models' ? {wait} : {})}]);
    app.render(); await settle(); button(app.render(), '添加账户').props.onClick(); await settle();
    button(app.render(), '检查登录结果').props.onClick(); await settle(); const count = stage === 'refresh' ? 6 : 7;
    app.tick(); button(app.render(), '刷新账户').props.onClick(); button(app.render(), '保存设置').props.onClick(); assert.equal(app.calls.length, count);
    app.cleanup.forEach(dispose => dispose()); const before = JSON.stringify(app.state); release(); await settle();
    assert.equal(JSON.stringify(app.state), before); assert.equal(app.calls.length, count);
  }
});

test('unmounted account mutation cannot update state', async () => {
  let release!: () => void; const wait = new Promise<void>(resolve => {release = resolve;});
  const app = mounted([{value:payload()}, {value:withQuota({status:'ok', remaining:999}), wait}]); app.render(); await settle();
  button(accountRow(app.render()), '刷新').props.onClick(); app.cleanup.forEach(dispose => dispose());
  const before = JSON.stringify(app.state); release(); await settle(); assert.equal(JSON.stringify(app.state), before); assert.equal(app.calls.length, 4);
});

test('settings cards validate and save CLI and display controls without disturbing model selection', async () => {
  const expected = {agent:'reviewer', addDirs:['/project A','/project B'], autoCompact:'200000', toolMode:'minimal', strictMcp:true,
    sideModel:'custom', sideEffort:'high', progressMode:'collapsed', followProgress:false, showHeaderBadge:true};
  const initial = {...payload(), config:{...payload().config,modelReasoning:{custom:{supportedEfforts:['high']}}}};
  const saved = {...payload(), config:{...initial.config,...expected}};
  const app = mounted([{value:initial},{value:saved}]); app.render(); await settle();
  const named = (label:string) => nodes(app.render()).find(n => n.props['aria-label'] === label)!;
  const choose = (name:string,title:string) => button(named(name),title).props.onClick();
  const type = (label:string,value:string) => named(label).props.onChange({target:{value}});
  assert.ok(named('运行与生态')); assert.ok(named('功能与界面'));
  assert.ok(!nodes(app.render()).some(n => n.props.role === 'tab'));
  type('筛选模型','基础'); assert.ok(modelChip(app.render(),'basic')); assert.ok(!modelChip(app.render(),'custom'));
  type('筛选模型','no-such-model'); assert.match(content(app.render()), /没有匹配/);
  assert.equal(control(app.render(),'默认模型','select').props.value, 'basic');
  for (const [label,value] of [['旁路模型','custom'],['旁路推理强度','high'],['主任务工具策略','minimal']] as const) {
    control(app.render(),label,'select').props.onChange({target:{value}});
  }
  choose('会话标题栏徽标','开启'); choose('实时思考区','折叠'); choose('自动跟随输出','关闭'); choose('隔离外部 MCP','开启');
  button(app.render(),'编辑目录').props.onClick();
  for (const [label,invalid,valid] of [['默认 Agent','-invalid','reviewer'],['上下文自动压缩','99999','200000'],['附加工作区目录','../bad','/project A\n/project B\n/project A\n']] as const) {
    type(label,invalid); assert.equal(named(label).props['aria-invalid'],true);
    const save = button(app.render(),'保存设置'); assert.equal(save.props.disabled,true); save.props.onClick(); assert.equal(app.calls.length,3);
    type(label,valid); assert.equal(button(app.render(),'保存设置').props.disabled,false);
  }
  button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body), expected);
  assert.ok(!button(app.render(),'撤销更改'));
  type('筛选模型','custom'); modelChip(app.render(),'custom').props.onClick();
  assert.equal(control(app.render(),'旁路模型','select').props.value,'');
  choose('旁路提问与通俗解释','关闭'); choose('实时思考区','隐藏'); assert.ok(!named('自动跟随输出'));
  button(app.render(),'撤销更改').props.onClick();
  assert.equal(control(app.render(),'旁路模型','select').props.value,'custom');
  assert.equal(button(named('实时思考区'),'折叠').props['aria-pressed'],true);
});

test('another panel can update permissions without losing a pending side change or having them reverted', async () => {
  const remote = {...payload(), config:{...payload().config,permissionMode:'plan',dangerouslySkipPermissions:true}};
  const saved = {...payload(), config:{...payload().config,sideEnabled:false}};
  const app = mounted([{value:payload()},{value:remote},{value:payload()},{value:saved}]); app.render(); await settle();
  app.tick(); await settle(); app.render(); assert.equal(control(app.render(),'权限模式','select').props.value,'plan');
  const side = nodes(app.render()).find(n => n.props['aria-label'] === '旁路提问与通俗解释')!;
  button(side,'关闭').props.onClick(); app.tick(); await settle();
  button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body), {sideEnabled:false});
  assert.equal(control(app.render(),'权限模式','select').props.value,'dontAsk');
});

test('unrelated changes leave existing directory permissions including spaces untouched', async () => {
  const initial = {...payload(),config:{...payload().config,addDirs:['/data/with space ','/data/other']}};
  const app = mounted([{value:initial},{value:initial}]); app.render(); await settle();
  control(app.render(),'权限模式','select').props.onChange({target:{value:'plan'}});
  button(app.render(),'保存设置').props.onClick(); await settle();
  assert.deepEqual(JSON.parse(app.calls.at(-1)!.init.body), {permissionMode:'plan'});
});

test('optional header reads local status once, supports mobile and does not start polling', async () => {
  for (const showHeaderBadge of [true,false]) {
    const app = harness([{value:{...payload(),config:{...payload().config,showHeaderBadge}}}]);
    const header = app.registrations.find(r => r.options.name === 'conversation.session.header.actions')!;
    const render = (mobile:boolean) => app.renderComponent(() => header.component({useMobile:()=>mobile}));
    assert.equal(render(false),null); await settle();
    assert.equal(content(render(true)), showHeaderBadge ? 'CB' : '');
    assert.equal(content(render(false)), showHeaderBadge ? 'CodeBuddy 固定账户已授权' : '');
    assert.equal(app.timers.size,0); assert.deepEqual(app.calls.map(c => c.url),['/plugins/codebuddy-link/status']);
    app.cleanup.forEach(dispose => dispose());
  }
});

test('collapsed preview and disabled scrolling survive live chunks and opening the row', () => {
  const app = harness([],true), def = app.definition();
  const row = app.registrations.find(r => r.options.key === def.kind)!;
  const live = (chunk:object) => ({type:'assistant/live-chunk',seq:1,data:{turn:1,step:1,attemptId:'a',chunk}});
  const start = {event:live({type:'block-start',blockType:'reasoning',codebuddyProgress:true,collapsed:true,followProgress:false}),location:{kind:'step'}};
  const ctx = {key:'a',id:'a',start,state:def.start(null,start),current:new Map()};
  const box = {clientHeight:100,scrollHeight:1000,scrollTop:10};
  for (const text of ['first','second']) {
    ctx.state = def.update(ctx,{event:live({type:'reasoning-delta',text})});
    const node = def.buildViewNode(ctx);
    const tree = app.renderComponent(() => row.component({node}), tree => { ((tree as Element).children[1] as Element).props.ref.current = box; }) as Element;
    assert.equal(tree.props.open,false); tree.props.onToggle(); assert.equal(box.scrollTop,10);
  }
});

test('CodeBuddy progress row opens on marked live reasoning and retires when the answer commits', () => {
  const app = harness([], true);
  const definition = app.definition();
  const renderer = app.registrations.find(entry => entry.options.name === 'conversation.chat.node');
  assert.equal(renderer?.options.key, definition.kind);
  const marker = { type: 'block-start', blockType: 'reasoning', codebuddyProgress: true };
  const live = (seq: number, chunk: object, attemptId = 'session:1') => ({
    type: 'assistant/live-chunk', seq, data: { turn: 1, step: 2, attemptId, chunk },
  });
  const start = live(3.5, marker);
  assert.equal(definition.match['assistant/live-chunk'](live(3.5, {type: 'block-start', blockType: 'reasoning'})), null);
  const identity = definition.match['assistant/live-chunk'](start);
  assert.equal(identity.role, 'start');
  assert.equal(identity.id, '1:2');
  const location = { kind: 'step', turn: { status: 'open' }, step: { status: 'open' } };
  const context = { key: 'progress-1', id: identity.id, start: { event: start, location },
    state: definition.start(undefined, { event: start }), current: new Map() };
  assert.equal(definition.buildViewNode(context), null);
  for (const event of [live(3.6, {type: 'reasoning-delta', text: '检查文件'}),
    live(3.7, {type: 'reasoning-delta', text: '\n[CodeBuddy 完成: Read]'}),
    live(3.8, {type: 'reasoning-delta', text: '其他尝试'}, 'session:2')]) {
    context.state = definition.update(context, { event });
  }
  const node = definition.buildViewNode(context);
  assert.equal(node.visibility, 'visible');
  assert.equal(node.groupTree, 'process');
  const row = renderer!.component({ node }) as Element;
  assert.equal(row.type, 'details');
  assert.equal(row.props.open, true);
  assert.match(content(row), /CodeBuddy 思考.*检查文件\s+\[CodeBuddy 完成: Read\]/s);
  assert.doesNotMatch(content(row), /其他尝试/);
  context.current.set('chat', node);
  const result = { type: 'assistant/message', seq: 4, data: { turn: 1, step: 2, stream: [{ chunk: marker }] } };
  assert.equal(definition.match['assistant/message'](result).role, 'update');
  context.state = definition.update(context, { event: result });
  const hidden = definition.buildViewNode(context);
  assert.equal(hidden.visibility, 'hidden');
  assert.equal(hidden.data.text, '');
  app.disposers.forEach(dispose => dispose());
  assert.equal(app.definition(), undefined);
  assert.equal(app.disposed(), 5);
});

test('CodeBuddy thinking follows new content until the reader scrolls back', () => {
  const app = harness([], true);
  const row = app.registrations.find(entry => entry.options.key === 'codebuddy-link-progress')!;
  let top = 0;
  const box = {
    scrollHeight: 1_000,
    clientHeight: 100,
    get scrollTop() { return top; },
    set scrollTop(value: number) { top = Math.min(value, this.scrollHeight - this.clientHeight); },
  };
  const body = (tree: unknown) => ((tree as Element).children[1] as Element).props;
  const renderRow = (text: string) => app.renderComponent(() => row.component({ node: { data: { text } } }), tree => {
    if (tree) body(tree).ref.current = box;
  }) as Element | null;

  assert.equal(renderRow('<signature>opaque'), null);
  const first = renderRow('<signature>opaque</signature>\n第一段思考')!;
  assert.doesNotMatch(content(first), /opaque/);
  assert.equal(box.scrollTop, 900, 'the first visible output can already overflow');
  box.scrollHeight = 1_400;
  const second = renderRow('第一段思考\n第二段')!;
  assert.equal(box.scrollTop, 1_300);

  box.scrollTop = 200;
  body(second).onScroll({ currentTarget: box });
  box.scrollHeight = 1_800;
  const third = renderRow('第一段思考\n第二段\n第三段')!;
  assert.equal(box.scrollTop, 200);

  box.scrollTop = 1_700;
  body(third).onScroll({ currentTarget: box });
  box.scrollHeight = 2_000;
  const fourth = renderRow('第一段思考\n第二段\n第三段\n第四段')!;
  assert.equal(box.scrollTop, 1_900);

  box.clientHeight = 0;
  box.scrollTop = 0;
  box.scrollHeight = 2_400;
  const reopened = renderRow(`${content(fourth)}\n第五段`)!;
  assert.equal(box.scrollTop, 0);
  box.clientHeight = 100;
  reopened.props.onToggle();
  assert.equal(box.scrollTop, 2_300);
});

test('client has no unsafe HTML, persistence, logging or direct DOM access and clears polling', async () => {
  const app = harness(); app.render(); app.cleanup.forEach(dispose => dispose()); await settle();
  assert.equal(app.state[0], null); assert.equal(app.timers.size, 0); app.tick(); assert.equal(app.calls.length, 1);
  assert.doesNotMatch(code.replace('window.__ModuleLoader__', '__ModuleLoader__'), /\b(?:document|window|innerHTML|createPortal|localStorage|console|dangerouslySetInnerHTML)\b/);
});
