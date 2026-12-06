import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareGeneration, sendPreparedGeneration, lastSentPrompts, cleanPreviewMessages } from '../src/summary/api.js';
import { DEFAULT_SETTINGS } from '../src/summary/config.js';
import { buildArchivePromptBlocks, syncBlocksToSummaryModes } from '../src/summary/archiveDefaults.js';
import {
  SUMMARY_TOOL_OUTPUT_MARKER,
  SUMMARY_LOW_REASONING_MARKER,
  SUMMARY_TOOL_OUTPUT_NAME,
  installToolOutputTransport,
} from '../src/preset/tool-output.js';
import { applyGeminiRequestTransforms } from '../src/preset/input-escape.js';
import { configureRuntime, invalidate, cancelOwnRequests } from '../src/platform/lifecycle.js';

const prompts = [{ role: 'system', content: '归档规则' }, { role: 'system', content: '背景' }, { role: 'user', content: '第 0 楼材料' }, { role: 'user', content: '第 1 楼材料' }, { role: 'assistant', content: '<summary_result>' }];
const prepared = () => ({ config: { ordered_prompts: structuredClone(prompts), max_chat_history: 0, overrides: { chat_history: { prompts: [], with_depth_entries: false } } } });
const settings = { apiMode: 'tavern', customApiKey: '' };
let chat, stopped;
test.beforeEach(() => {
  configureRuntime({}); invalidate(); chat = 'a'; stopped = [];
  globalThis.SillyTavern = { getContext: () => ({ chatId: chat }), chatCompletionSettings: { custom_prompt_post_processing: 'strict', stop: ['KEEP'] } };
  globalThis.getLoadedPresetName = () => 'test';
  globalThis.stopGenerationById = id => stopped.push(id);
  globalThis.eventMakeLast = () => { throw new Error('Summary must not register a serialization hook'); };
  globalThis.eventRemoveListener = globalThis.eventMakeLast;
});

test('summary sends exact natural roles and content directly through generateRaw without request hooks', async () => {
  const input = prepared(), before = structuredClone(input), active = structuredClone(SillyTavern.chatCompletionSettings);
  globalThis.generateRaw = async config => {
    assert.deepEqual(config.ordered_prompts, prompts);
    assert.deepEqual(config.overrides, input.config.overrides);
    assert.equal(config.max_chat_history, 0);
    assert.match(config.generation_id, /^destined-summary-/);
    assert(!Object.hasOwn(config, 'toJSON'));
    assert(!Object.hasOwn(config, 'stop'));
    assert(!Object.hasOwn(config, 'custom_prompt_post_processing'));
    assert(!JSON.stringify(config.ordered_prompts).includes('no-trans'));
    assert(!JSON.stringify(config.ordered_prompts).includes('destined-summary'));
    config.ordered_prompts[0].content = 'host modification';
    return ' 完成 ';
  };
  assert.equal(await sendPreparedGeneration(input, settings), '完成');
  assert.deepEqual(input, before);
  assert.deepEqual(SillyTavern.chatCompletionSettings, active);
  assert.deepEqual(stopped, []);
});

for (const missingUuid of [false, true]) test(`parallel summary requests use independent snapshots and cancellation targets only their own ids (missing UUID: ${missingUuid})`, async t => {
  if (missingUuid) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues } });
    t.after(() => Object.defineProperty(globalThis, 'crypto', original));
  }
  const calls = [], input = prepared();
  globalThis.generateRaw = config => new Promise(resolve => calls.push({ config, resolve }));
  const one = sendPreparedGeneration(input, settings), two = sendPreparedGeneration(input, settings);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].config.generation_id, calls[1].config.generation_id);
  assert.notEqual(calls[0].config.ordered_prompts, calls[1].config.ordered_prompts);
  const results = Promise.allSettled([one, two]);
  cancelOwnRequests();
  const cancelled = await results;
  assert(cancelled.every(result => result.status === 'rejected' && result.reason.name === 'AbortError'));
  assert.deepEqual(stopped, calls.map(call => call.config.generation_id));
  calls.forEach(call => call.resolve('late response'));
  assert.deepEqual(input.config.ordered_prompts, prompts);
});

test('a changed chat rejects a late response even when generateRaw finishes normally', async () => {
  let finish;
  globalThis.generateRaw = () => new Promise(resolve => { finish = resolve; });
  const result = sendPreparedGeneration(prepared(), settings);
  chat = 'b'; finish('旧聊天结果');
  await assert.rejects(result, error => error.name === 'AbortError' && /已变化/.test(error.message));
});

test('all 6 combinations of tailMode and lockNativeThinking emit consistent transport markers and clean previews', async () => {
  const GENERATE = '/api/backends/chat-completions/generate';
  for (const tailMode of ['no-prefill', 'prefill', 'tool']) {
    for (const lockNativeThinking of [false, true]) {
      const blocks = syncBlocksToSummaryModes(buildArchivePromptBlocks(false), { tailMode, lockNativeThinking });
      const activeSettings = { ...structuredClone(DEFAULT_SETTINGS), tailMode, lockNativeThinking, promptBlocks: blocks };
      const prep = await prepareGeneration({ kind: 'normal', promptBlocks: blocks, macroValues: { 'summary.material': '剧情测试' } }, activeSettings);
      const rawJoined = prep.config.ordered_prompts.map(m => m.content).join('\n');
      assert.equal(rawJoined.includes(SUMMARY_TOOL_OUTPUT_MARKER), tailMode === 'tool', `${tailMode}/${lockNativeThinking} tool marker`);
      assert.equal(rawJoined.includes(SUMMARY_LOW_REASONING_MARKER), lockNativeThinking, `${tailMode}/${lockNativeThinking} low reasoning marker`);
      if (tailMode === 'prefill') assert.equal(prep.config.ordered_prompts.at(-1).role, 'assistant');
      else assert.notEqual(prep.config.ordered_prompts.at(-1).role, 'assistant');

      // Clean previews never expose internal markers.
      const previewJoined = cleanPreviewMessages(prep.config.ordered_prompts).map(m => m.content).join('\n');
      assert.ok(!previewJoined.includes(SUMMARY_TOOL_OUTPUT_MARKER));
      assert.ok(!previewJoined.includes(SUMMARY_LOW_REASONING_MARKER));

      // End-to-end through installToolOutputTransport + input-escape transformRequest.
      const sent = [];
      const host = {
        fetch: async (_url, init) => {
          sent.push(JSON.parse(init.body));
          if (tailMode === 'tool') {
            return new Response(JSON.stringify({
              choices: [{
                index: 0,
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [{ id: 'c1', type: 'function', function: { name: SUMMARY_TOOL_OUTPUT_NAME, arguments: JSON.stringify({ content: '<summary_result>完成</summary_result>' }) } }],
                },
                finish_reason: 'tool_calls',
              }],
            }), { headers: { 'content-type': 'application/json' } });
          }
          return new Response(JSON.stringify({
            choices: [{ index: 0, message: { role: 'assistant', content: '<summary_result>完成</summary_result>' } }],
          }), { headers: { 'content-type': 'application/json' } });
        },
      };
      installToolOutputTransport({
        host,
        transformRequest: body => applyGeminiRequestTransforms(body, { escapeSettings: { enabled: true, mode: 'light' }, lowReasoning: false }),
      });
      const response = await host.fetch(GENERATE, {
        method: 'POST',
        body: JSON.stringify({ messages: prep.config.ordered_prompts, reasoning_effort: 'high', stream: false }),
      });
      const json = await response.json();
      assert.equal(sent.length, 1);
      assert.ok(!JSON.stringify(sent[0]).includes(SUMMARY_TOOL_OUTPUT_MARKER));
      assert.ok(!JSON.stringify(sent[0]).includes(SUMMARY_LOW_REASONING_MARKER));
      assert.equal(sent[0].reasoning_effort, lockNativeThinking ? 'low' : 'high');
      if (tailMode === 'tool') {
        assert.equal(sent[0].tools.at(-1).function.name, SUMMARY_TOOL_OUTPUT_NAME);
        assert.equal(sent[0].tools.at(-1).function.description.includes('"Ready"'), lockNativeThinking);
      } else {
        assert.equal(sent[0].tools, undefined);
      }
      assert.equal(json.choices[0].message.content, '<summary_result>完成</summary_result>');
    }
  }
});

test('sendPreparedGeneration defensively unwraps GenerateDetailedResult objects and keeps lastSent clean', async () => {
  const blocks = syncBlocksToSummaryModes(buildArchivePromptBlocks(false), { tailMode: 'tool', lockNativeThinking: true });
  const activeSettings = { ...structuredClone(DEFAULT_SETTINGS), tailMode: 'tool', lockNativeThinking: true, promptBlocks: blocks };
  const prep = await prepareGeneration({ kind: 'normal', promptBlocks: blocks, macroValues: { 'summary.material': '材料' } }, activeSettings);
  globalThis.generateRaw = async () => ({
    content: '',
    tool_calls: [{ id: 't1', type: 'function', function: { name: SUMMARY_TOOL_OUTPUT_NAME, arguments: JSON.stringify({ content: '<summary_result>工具解包结果</summary_result>' }) } }],
  });
  const text = await sendPreparedGeneration(prep, activeSettings);
  assert.equal(text, '<summary_result>工具解包结果</summary_result>');
  const last = lastSentPrompts('normal');
  assert.ok(last && !JSON.stringify(last).includes(SUMMARY_TOOL_OUTPUT_MARKER) && !JSON.stringify(last).includes(SUMMARY_LOW_REASONING_MARKER));
});
