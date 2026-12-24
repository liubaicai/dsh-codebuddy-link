import assert from 'node:assert/strict'
import test from 'node:test'
import { join } from 'node:path'
import { CODEBUDDY_EFFORTS, resolveConfig } from '../src/config.ts'

test('native CLI controls and side settings validate types, limits and literal values', () => {
  const dirs = Array.from({length:16}, (_, i) => join(process.cwd(), `extra ${i}`))
  const agent = '9.A_b-' + 'a'.repeat(58)
  const config = resolveConfig({agent, addDirs:dirs, sideModel:'default'}, {})
  assert.equal(config.agent, agent)
  assert.deepEqual(config.addDirs, dirs)
  assert.equal(config.sideModel, 'default')
  for (const autoCompact of ['', 'auto', '100000', '999999', '1000000']) assert.equal(resolveConfig({autoCompact}, {}).autoCompact, autoCompact)
  for (const toolMode of ['', 'cli', 'ptc', 'minimal', 'create']) assert.equal(resolveConfig({toolMode}, {}).toolMode, toolMode)
  for (const sideEffort of ['', ...CODEBUDDY_EFFORTS]) assert.equal(resolveConfig({sideEffort}, {}).sideEffort, sideEffort)
  for (const progressMode of ['expanded', 'collapsed', 'hidden']) assert.equal(resolveConfig({progressMode}, {}).progressMode, progressMode)
  const invalidBools = ['true', 'false', 1, 0, null, {}]
  for (const [key, values] of Object.entries({
    agent:[null, true, '-foo', '.file', '_name', 'a b', 'a/b', 'id\n', agent+'x'],
    addDirs:[null, dirs[0], new Array(1), [''], [1], ['../dir'], ['--agent'], [dirs[0]+'\0'], [dirs[0]+'\n'], [...dirs, process.cwd()]],
    autoCompact:[null, 100000, 'AUTO', ' 100000', '99999', '1000001', '100k', '1e5', '100000.0', '+123456', '0100000', '123456\n'],
    toolMode:[null, false, 'default', 'PTC'], strictMcp:invalidBools, sideEnabled:invalidBools, followProgress:invalidBools, showHeaderBadge:invalidBools,
    sideModel:[null, true, 'a/b', 'default\n'], sideEffort:[null, true, 'unknown', ' high'], progressMode:[null, true, 'auto'],
  })) for (const value of values) assert.throws(() => resolveConfig({[key]:value}, {}), new RegExp(key), `${key} ${JSON.stringify(value)}`)
})

test('fallback models default empty and validate strict ordered model IDs', () => {
  assert.deepEqual(resolveConfig({}, {}).fallbackModels, [])
  assert.deepEqual(resolveConfig({fallbackModels:['second', 'first', 'second']}, {}).fallbackModels, ['second', 'first'])
  assert.deepEqual(resolveConfig({fallbackModels:['m'.repeat(256)]}, {}).fallbackModels, ['m'.repeat(256)])
  for (const value of [null, false, 'first,second', {}, new Array(1), [1], [''], [' model'], ['model '], ['model\n'], ['provider/model'], ['C:model'], ['m'.repeat(257)]]) {
    assert.throws(() => resolveConfig({fallbackModels:value}, {}), /Invalid fallbackModels/)
  }
})

const modelKeys = ['defaultModel', 'models', 'hiddenModels', 'modelContext'] as const
const variables = { defaultModel: 'DSH_CODEBUDDY_DEFAULT_MODEL', models: 'DSH_CODEBUDDY_MODELS', hiddenModels: 'DSH_CODEBUDDY_HIDDEN_MODELS', modelContext: 'DSH_CODEBUDDY_MODEL_CONTEXT' }
function setting(key: typeof modelKeys[number], id: string): unknown {
  return key === 'modelContext' ? { [id]: 262144 } : key === 'defaultModel' ? id : [id]
}
function environment(key: typeof modelKeys[number], id: string): string {
  return key === 'modelContext' ? JSON.stringify(setting(key, id)) : id
}

for (const key of modelKeys) {
  test(`${key} shares the 256-character bare-ID bound for entry and environment`, () => {
    for (const length of [128, 129, 256]) {
      const id = 'm'.repeat(length)
      for (const config of [resolveConfig({ [key]: setting(key, id) }, {}), resolveConfig({}, { [variables[key]]: environment(key, id) })]) {
        if (key === 'defaultModel') assert.equal(config.defaultModel, id)
        else if (key === 'modelContext') assert.equal(config.modelContext[id], 262144)
        else assert.ok(config[key].includes(id))
      }
    }
    const invalid = ['m'.repeat(257), 'provider/model', 'https://host/model', '/tmp/model', './model', '../model', 'C:\\model', 'C:model', 'model\\name', 'model\n', 'model\r', 'model\t', 'model\0', 'model\x7f']
    for (const id of invalid) {
      assert.throws(() => resolveConfig({ [key]: setting(key, id) }, {}), /Invalid/, `${key} entry ${JSON.stringify(id)}`)
      assert.throws(() => resolveConfig({}, { [variables[key]]: environment(key, id) }), /Invalid/, `${key} environment ${JSON.stringify(id)}`)
    }
  })
}

test('configured bare IDs retain ordinary punctuation, space trimming and deduplication', () => {
  const config = resolveConfig({ defaultModel: ' vendor.model-v2:latest ', models: 'vendor.model-v2:latest, model_2', hiddenModels: ['model_2', 'model_2'], modelContext: { 'vendor.model-v2:latest': 262144 } }, {})
  assert.equal(config.defaultModel, 'vendor.model-v2:latest')
  assert.deepEqual(config.models, ['default', 'vendor.model-v2:latest', 'model_2'])
  assert.deepEqual(config.hiddenModels, ['model_2'])
})
