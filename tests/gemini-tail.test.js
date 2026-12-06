import test from 'node:test';
import assert from 'node:assert/strict';
import { createModels } from '../src/preset/models.js';
import { BUILTIN_MODEL_ADAPTERS, GEMINI_TAIL_MODES, isToolTailMode } from '../src/preset/definitions.js';

const gemini = BUILTIN_MODEL_ADAPTERS.Gemini;
const [prefillId, noPrefillId, toolId, toolSplitId] = gemini.tails;

function presetWith({ tool = true, enabledTail = noPrefillId, shouldStream = true, extraPrompts = [] } = {}) {
  const ids = Object.values(BUILTIN_MODEL_ADAPTERS).flatMap(adapter => [...adapter.ids, ...adapter.tails])
    .filter(id => tool || (id !== toolId && id !== toolSplitId));
  return {
    settings: { should_stream: shouldStream },
    prompts: [
      ...ids.map(id => ({ id, name: id, enabled: gemini.ids.includes(id) || id === enabledTail })),
      ...extraPrompts,
    ],
  };
}

function models(preset, tailMode = 'no-prefill', overrides = {}) {
  const getPrompt = (target, id) => target?.prompts?.find(prompt => prompt.id === id);
  const alerts = [];
  const toasts = [];
  const writes = [];
  let livePreset = structuredClone(preset);
  globalThis.getPreset = () => structuredClone(livePreset);
  const api = createModels({
    state: { preset: livePreset, config: { model_tail_modes: { Gemini: tailMode }, connection_link: { enabled: false, bindings: {} } } },
    destroyed: false,
    MODEL_ADAPTERS: BUILTIN_MODEL_ADAPTERS,
    BUILTIN_MODEL_ADAPTERS,
    clone: value => structuredClone(value),
    assertData: (condition, message) => { if (!condition) throw new Error(message); },
    getPrompt,
    requirePrompt: (target, id) => {
      const prompt = getPrompt(target, id);
      if (!prompt) throw new Error('missing ' + id);
      return prompt;
    },
    runWorkspaceOperation: async (_label, operation) => operation(() => true),
    withLinkedConnection: async (_config, _adapter, _current, operation) => operation(),
    writeWorkspace: async (nextPreset, nextConfig) => {
      writes.push({ preset: structuredClone(nextPreset), config: structuredClone(nextConfig) });
      livePreset = structuredClone(nextPreset);
    },
    dialogs: { alert: (message, title, okLabel) => { alerts.push({ message, title, okLabel }); return Promise.resolve(true); } },
    showErrorToast: error => { toasts.push(error); },
    ...overrides,
  });
  return Object.assign(api, { alerts, toasts, writes, getLivePreset: () => livePreset });
}

test('the tail modes follow the tail entry order', () => {
  assert.deepEqual(GEMINI_TAIL_MODES, ['prefill', 'no-prefill', 'tool', 'tool-split']);
  assert.equal(gemini.tails.length, 4);
});

test('each enabled tail reads as its mode', () => {
  for (const [index, mode] of GEMINI_TAIL_MODES.entries()) {
    const preset = presetWith({ enabledTail: gemini.tails[index] });
    const api = models(preset);
    assert.equal(api.getGeminiTail(preset), mode);
    assert.equal(api.detectModelAdapter(preset), 'Gemini');
  }
});

test('zero or several tails are not a valid Gemini selection', () => {
  const none = presetWith({ enabledTail: null });
  assert.equal(models(none).getGeminiTail(none), null);
  assert.equal(models(none).detectModelAdapter(none), null);
  const both = presetWith();
  both.prompts.find(prompt => prompt.id === toolId).enabled = true;
  assert.equal(models(both).getGeminiTail(both), null);
  assert.equal(models(both).detectModelAdapter(both), null);
});

test('switching back to Gemini restores the remembered tool tail', () => {
  const preset = presetWith({ enabledTail: null });
  for (const prompt of preset.prompts) prompt.enabled = BUILTIN_MODEL_ADAPTERS.Claude.ids.includes(prompt.id);
  models(preset, 'tool').applyModelToPreset(preset, 'Gemini');
  const enabled = preset.prompts.filter(prompt => prompt.enabled).map(prompt => prompt.id);
  assert.deepEqual(enabled, [...gemini.ids, toolId]);
});

test('presets without the tool tail fall back to no-prefill', () => {
  const preset = presetWith({ tool: false, enabledTail: prefillId });
  const api = models(preset, 'tool');
  assert.equal(api.geminiTailAvailable('tool', preset), false);
  assert.equal(api.geminiTailAvailable('tool-split', preset), false);
  assert.equal(api.geminiTailAvailable('prefill', preset), true);
  preset.prompts.find(prompt => prompt.id === prefillId).enabled = false;
  api.applyModelToPreset(preset, 'Gemini');
  assert.equal(api.getGeminiTail(preset), 'no-prefill');
  api.applyModelToPreset(preset, 'Claude');
  assert.equal(api.detectModelAdapter(preset), 'Claude');
  assert.equal(preset.prompts.some(prompt => prompt.id === noPrefillId && prompt.enabled), false);
});

test('isToolTailMode and usesToolOutput identify Gemini and custom tool-calling tails', () => {
  assert.equal(isToolTailMode('tool'), true);
  assert.equal(isToolTailMode('tool-split'), true);
  assert.equal(isToolTailMode('prefill'), false);
  assert.equal(isToolTailMode('no-prefill'), false);

  const geminiTool = presetWith({ enabledTail: toolId });
  assert.equal(models(geminiTool).usesToolOutput(geminiTool), true);
  const geminiSplit = presetWith({ enabledTail: toolSplitId });
  assert.equal(models(geminiSplit).usesToolOutput(geminiSplit), true);
  const geminiPlain = presetWith({ enabledTail: noPrefillId });
  assert.equal(models(geminiPlain).usesToolOutput(geminiPlain), false);

  const customIds = ['custom-head', 'custom-think', 'custom-tail'];
  const registry = {
    ...BUILTIN_MODEL_ADAPTERS,
    'model:custom-tool': { id: 'model:custom-tool', label: 'CustomTool', ids: customIds, tails: [], tailMode: 'tool', custom: true },
  };
  const customPreset = presetWith({
    enabledTail: null,
    extraPrompts: customIds.map(id => ({ id, name: id, enabled: true })),
  });
  for (const prompt of customPreset.prompts) {
    if (!customIds.includes(prompt.id)) prompt.enabled = false;
  }
  assert.equal(models(customPreset, 'no-prefill', { MODEL_ADAPTERS: registry }).usesToolOutput(customPreset, registry), true);
});

test('ensureStreamingForToolOutput respects explicit and fallback streaming state', () => {
  const toolPreset = presetWith({ enabledTail: toolId, shouldStream: false });
  const api = models(toolPreset);
  assert.equal(api.ensureStreamingForToolOutput(toolPreset), true);
  assert.equal(toolPreset.settings.should_stream, true);
  assert.equal(api.ensureStreamingForToolOutput(toolPreset), false);

  const partialOff = presetWith({ enabledTail: toolSplitId });
  delete partialOff.settings.should_stream;
  assert.equal(api.ensureStreamingForToolOutput(partialOff, BUILTIN_MODEL_ADAPTERS, true), false);
  assert.equal(Object.hasOwn(partialOff.settings, 'should_stream'), false);
  assert.equal(api.ensureStreamingForToolOutput(partialOff, BUILTIN_MODEL_ADAPTERS, false), true);
  assert.equal(partialOff.settings.should_stream, true);

  const nonTool = presetWith({ enabledTail: noPrefillId, shouldStream: false });
  assert.equal(api.ensureStreamingForToolOutput(nonTool), false);
  assert.equal(nonTool.settings.should_stream, false);
});

test('setGeminiTail auto-enables streaming and alerts only when streaming was off', async () => {
  const nonStream = presetWith({ enabledTail: noPrefillId, shouldStream: false });
  const apiOff = models(nonStream);
  await apiOff.setGeminiTail('tool');
  assert.equal(apiOff.writes.length, 1);
  assert.equal(apiOff.writes[0].preset.settings.should_stream, true);
  assert.equal(apiOff.getLivePreset().settings.should_stream, true);
  assert.equal(apiOff.alerts.length, 1);
  assert.equal(apiOff.alerts[0].title, '已自动开启流式输出');
  assert.match(apiOff.alerts[0].message, /流式输出/);

  // Switching to tool-split while streaming is now ON stays completely silent.
  await apiOff.setGeminiTail('tool-split');
  assert.equal(apiOff.writes.length, 2);
  assert.equal(apiOff.writes[1].preset.settings.should_stream, true);
  assert.equal(apiOff.alerts.length, 1);

  // Switching to non-tool tail while streaming is OFF leaves streaming OFF and stays silent.
  const stayOff = presetWith({ enabledTail: noPrefillId, shouldStream: false });
  const apiPlain = models(stayOff);
  await apiPlain.setGeminiTail('prefill');
  assert.equal(apiPlain.writes[0].preset.settings.should_stream, false);
  assert.equal(apiPlain.alerts.length, 0);

  // Write failure must not alert.
  const failing = presetWith({ enabledTail: noPrefillId, shouldStream: false });
  const apiFail = models(failing, 'no-prefill', {
    writeWorkspace: async () => { throw new Error('write failed'); },
  });
  await apiFail.setGeminiTail('tool');
  assert.equal(apiFail.alerts.length, 0);
  assert.equal(apiFail.toasts.length, 1);
});

test('selectModelAdapter auto-enables streaming when entering Gemini tool mode or a custom tool model', async () => {
  const onClaude = presetWith({ enabledTail: null, shouldStream: false });
  for (const prompt of onClaude.prompts) prompt.enabled = BUILTIN_MODEL_ADAPTERS.Claude.ids.includes(prompt.id);
  const api = models(onClaude, 'tool-split');
  await api.selectModelAdapter('Gemini');
  assert.equal(api.writes.length, 1);
  assert.equal(api.writes[0].preset.settings.should_stream, true);
  assert.equal(api.alerts.length, 1);

  // Already streaming: silent when switching back to Gemini tool mode.
  const onClaudeStreaming = presetWith({ enabledTail: null, shouldStream: true });
  for (const prompt of onClaudeStreaming.prompts) prompt.enabled = BUILTIN_MODEL_ADAPTERS.Claude.ids.includes(prompt.id);
  const apiStream = models(onClaudeStreaming, 'tool');
  await apiStream.selectModelAdapter('Gemini');
  assert.equal(apiStream.writes.length, 1);
  assert.equal(apiStream.writes[0].preset.settings.should_stream, true);
  assert.equal(apiStream.alerts.length, 0);

  // Switching to custom model with tool tail while non-streaming enables streaming & alerts.
  const customIds = ['c-head', 'c-think', 'c-tail'];
  const registry = {
    ...BUILTIN_MODEL_ADAPTERS,
    'model:custom-tool': { id: 'model:custom-tool', label: 'CustomTool', ids: customIds, tails: [], tailMode: 'tool', custom: true },
  };
  const customOff = presetWith({
    enabledTail: noPrefillId,
    shouldStream: false,
    extraPrompts: customIds.map(id => ({ id, name: id, enabled: false })),
  });
  const apiCustom = models(customOff, 'no-prefill', { MODEL_ADAPTERS: registry });
  await apiCustom.selectModelAdapter('model:custom-tool');
  assert.equal(apiCustom.writes.length, 1);
  assert.equal(apiCustom.writes[0].preset.settings.should_stream, true);
  assert.equal(apiCustom.alerts.length, 1);
});
