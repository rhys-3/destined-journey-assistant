import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/summary/config.js';
import { CHAT_WB_VAR_KEY, MATERIAL_SELECTION_VAR_KEY } from '../src/platform/storage-keys.js';
import { buildSummaryPromptParams } from '../src/summary/prompt.js';
import { lastSentPrompts, prepareGeneration, sendPreparedGeneration, testConnection } from '../src/summary/api.js';
import { invalidate } from '../src/platform/lifecycle.js';
import { loadMaterialCatalog, readMaterialSelection, setMaterialMode, setMaterialChecked } from '../src/summary/worldMaterials.js';

const before = 'before_character_definition', after = 'after_character_definition', depth = 'at_depth';
const entry = (uid, name, type, content, enabled = true) => ({ uid, name, content, enabled, position: { type, depth: 2 } });
const settings = structuredClone(DEFAULT_SETTINGS);
function installHost() {
  const main = '命定之诗与黄昏之歌v4.3';
  const books = {
    [main]: [
      entry(0, '[本体][世界设定]世界主设定', before, '世界概括'),
      entry(3, '[本体][势力]势力概览', depth, '势力资料'),
      entry(6, '[本体][组织]组织概览', before, '组织资料'),
      entry(8, '总结1-9楼', before, '旧记录不从世界资料重复发送'),
    ],
    '港口': [entry(3, '渡船', after, '乘船人：{{user}}。', false)],
    '图鉴': [entry(1, '码头', depth, '码头资料'), entry(9, '大总结0-19楼', after, '大总结记录')],
    '地方志': [entry(3, '渡船', depth, '另一条同名资料')],
  };
  const state = { chatId: 'a', chatBook: '图鉴', scans: 0, reads: [], vars: { a: {}, b: {} } };
  globalThis.getVariables = () => structuredClone(state.vars[state.chatId]);
  globalThis.replaceVariables = vars => { state.vars[state.chatId] = structuredClone(vars); };
  globalThis.getCharWorldbookNames = () => ({ primary: main, additional: ['港口'] });
  globalThis.getChatWorldbookName = () => state.chatBook;
  globalThis.getGlobalWorldbookNames = () => ['港口', '地方志'];
  globalThis.getWorldbookNames = () => Object.keys(books);
  globalThis.getWorldbook = async name => { state.reads.push(name); return structuredClone(books[name]); };
  globalThis.SillyTavern = { getContext: () => ({
    chatId: state.chatId, characterId: 1,
    substituteParams: text => text.replaceAll('{{user}}', '访客'),
    getWorldInfoPrompt: async () => { state.scans++; return { worldInfoBefore: '自动扫描背景' }; },
  }) };
  globalThis.formatAsTavernRegexedString = text => text;
  return { main, books, state };
}

const request = (options = {}, config = settings) => prepareGeneration({
  kind: 'normal', mergedChatText: '本次正文', promptBlocks: config.promptBlocks, ...options,
}, config);

test('catalog merges every binding, keeps archive history separate and remembers exact choices per chat', async () => {
  const { main, state } = installHost();
  assert.deepEqual(readMaterialSelection(), { mode: 'auto' });
  const catalog = await loadMaterialCatalog();
  assert.deepEqual(state.reads, [main, '港口', '图鉴', '地方志']);
  assert.deepEqual(catalog.map(book => [book.name, book.sources]), [
    [main, ['角色主世界书']], ['港口', ['角色附加世界书', '全局世界书']], ['图鉴', ['聊天世界书']], ['地方志', ['全局世界书']],
  ]);
  assert.deepEqual(catalog[0].defaults, [3, 6]);
  assert.deepEqual(catalog[0].entries.map(item => item.uid), [0, 3, 6]);
  assert.deepEqual(catalog[2].entries.map(item => item.uid), [1]);
  assert.equal(catalog[1].entries[0].enabled, false);
  assert.equal(readMaterialSelection().mode, 'auto');

  setMaterialMode('manual', catalog);
  setMaterialChecked(main, 3, false);
  setMaterialChecked(main, 6, false);
  setMaterialMode('auto');
  assert.deepEqual(setMaterialMode('manual', catalog).entries, []);
  setMaterialChecked('港口', 3, true);
  setMaterialChecked('地方志', 3, true);
  assert.equal(JSON.stringify(state.vars.a).includes('另一条同名资料'), false);
  state.chatId = 'b';
  assert.deepEqual(readMaterialSelection(), { mode: 'auto' });
  state.chatId = 'a';
  assert.deepEqual(readMaterialSelection().entries, [{ book: '港口', uid: 3 }, { book: '地方志', uid: 3 }]);
});

test('generation and preview prepare the selected entries without activation, using current bindings and text', async () => {
  const { main, books, state } = installHost();
  const catalog = await loadMaterialCatalog();
  setMaterialMode('manual', catalog);
  setMaterialChecked('港口', 3, true);
  setMaterialChecked('图鉴', 1, true);
  state.reads = [];
  const normal = await request({ oldSummaryContent: '此前的有效记忆' });
  const sent = normal.config.ordered_prompts.map(message => message.content).join('\n');
  assert.deepEqual(state.reads, [main, '港口', '图鉴']);
  assert.equal(normal.macroValues['summary.world_before'], '势力资料\n组织资料\n码头资料');
  assert.equal(normal.macroValues['summary.world_after'], '乘船人：访客。');
  assert(sent.includes('此前的有效记忆') && sent.includes('本次正文') && sent.includes('乘船人：访客。'));
  assert(!sent.includes('自动扫描背景') && !sent.includes('旧记录不从世界资料') && !sent.includes('另一条同名资料'));
  assert.equal(state.scans, 0);
  books['港口'][0].name = '渡船改名';
  books['港口'][0].content = '新的船班';
  state.chatBook = null;
  books[main].splice(1, 1);
  const mega = await request({ kind: 'mega', promptBlocks: settings.megaPromptBlocks, mergedSummaryText: '本次普通总结' });
  assert.equal(mega.macroValues['summary.world_after'], '新的船班');
  assert.equal(mega.macroValues['summary.world_before'], '组织资料');
  assert.equal(mega.macroValues['summary.history'], '');
  assert.equal(state.scans, 0);
  setMaterialMode('auto');
  assert.equal((await request()).macroValues['summary.world_before'], '自动扫描背景');
  assert.equal(state.scans, 1);
});

test('an empty manual selection and prompts without world macros do not evaluate entries; custom references do', async () => {
  const { main, state } = installHost();
  setMaterialMode('manual', await loadMaterialCatalog());
  state.reads = [];
  const block = { id: 'x', type: 'prompt', enabled: true, role: 'user' };
  const config = { ...settings, customMacros: [{ name: 'lore', content: '{{summary.world_before}}' }] };
  await request({ promptBlocks: [{ ...block, content: '{{summary.material}}' }, { ...block, enabled: false, content: '{{lore}}' }] }, config);
  assert.deepEqual(state.reads, []);
  assert((await request({ promptBlocks: [{ ...block, content: '{{lore}}' }] }, config)).config.ordered_prompts[0].content.includes('势力资料'));
  setMaterialChecked(main, 3, false);
  setMaterialChecked(main, 6, false);
  state.reads = [];
  assert.equal((await request()).macroValues['summary.world_before'], '');
  assert.deepEqual(state.reads, []);
  assert.equal(state.scans, 0);
});

test('manual background is independent of sending prior history when preparing a real floor range', async () => {
  const { main, books, state } = installHost();
  state.vars.a[CHAT_WB_VAR_KEY] = main;
  books[main].push(entry(20, '总结0-1楼', depth, '此前运来的陶器。'));
  const floors = Array.from({ length: 4 }, (_, id) => ({
    message_id: id, role: id % 2 ? 'assistant' : 'user', name: '旅人', message: '本次检查港口。', is_hidden: false,
  }));
  globalThis.getLastMessageId = () => floors.length - 1;
  globalThis.getChatMessages = range => {
    const [from, to] = range.split('-').map(Number);
    return floors.slice(from, to + 1);
  };
  setMaterialMode('manual', await loadMaterialCatalog());
  for (const includeOldSummary of [true, false]) {
    const config = { ...settings, includeOldSummary };
    const prepared = await prepareGeneration(await buildSummaryPromptParams(2, 3, config), config);
    const text = prepared.config.ordered_prompts.map(msg => msg.content).join('\n');
    assert.equal(text.split('此前运来的陶器。').length - 1, includeOldSummary ? 1 : 0);
    assert(!text.includes('旧记录不从世界资料重复发送'));
    assert(text.includes('组织资料') && text.includes('本次检查港口。'));
  }
});

test('manual material loading aborts on a chat change and failed storage never reports success', async () => {
  const { main, books, state } = installHost();
  setMaterialMode('manual', await loadMaterialCatalog());
  let resume, started;
  const reading = new Promise(resolve => { started = resolve; });
  globalThis.getWorldbook = name => new Promise(resolve => { started(); resume = () => resolve(books[name]); });
  const pending = request();
  await reading;
  state.chatId = 'b';
  resume();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(state.vars.b[MATERIAL_SELECTION_VAR_KEY], undefined);
  state.chatId = 'a';
  globalThis.replaceVariables = () => {};
  assert.throws(() => setMaterialChecked(main, 6, false), /校验失败/);
  assert(readMaterialSelection().entries.some(ref => ref.uid === 6));
});

test('last sent shows the exact role and content of each kind without re-rendering, sending or persisting it', async () => {
  const { main, state } = installHost();
  setMaterialMode('manual', await loadMaterialCatalog());
  let handedToHost;
  globalThis.generateRaw = config => {
    handedToHost = structuredClone(config.ordered_prompts);
    config.ordered_prompts[0].content = '宿主后处理';
    return 'OK';
  };
  const regular = await request();
  await sendPreparedGeneration(regular, settings);
  assert.deepEqual(lastSentPrompts('normal'), handedToHost);
  const normalMessages = handedToHost;
  setMaterialChecked(main, 6, false);
  const next = await request({ kind: 'mega', promptBlocks: settings.megaPromptBlocks });
  await sendPreparedGeneration(next, settings);
  assert.deepEqual(lastSentPrompts('mega'), handedToHost);
  await testConnection(settings);
  assert.deepEqual(lastSentPrompts('normal'), normalMessages);
  assert(!JSON.stringify(state.vars).includes('组织资料'));
  state.chatId = 'b';
  assert.equal(lastSentPrompts('normal'), null);
  invalidate();
  state.chatId = 'a';
  assert.equal(lastSentPrompts('mega'), null);
});
