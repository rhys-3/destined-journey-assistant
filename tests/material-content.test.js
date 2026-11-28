import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultMaterialUids, renderMaterialEntry } from '../src/summary/materialContent.js';
import { invalidate } from '../src/platform/lifecycle.js';

const poemBook = '命定之诗与黄昏之歌v4.3';
const book = '测试世界书';
const makeEntry = (content, extra = {}) => ({ uid: 7, name: '旅行记录', enabled: true, content, ...extra });

test('only the verified primary Poem worldbook defaults to its enabled faction and organization overviews', () => {
  const identity = makeEntry('地理和历史', { uid: 40, name: '[本体][世界设定]世界主设定' });
  const factions = makeEntry('各地区的主要势力', { uid: 0, name: '[本体][势力]势力概览' });
  const organizations = makeEntry('常见跨地区组织', { uid: 98, name: '[本体][组织]组织概览' });
  const lookalike = makeEntry('第三方势力条目', { uid: 16, name: '[DLC][本体][势力]势力概览' });
  const entries = [identity, factions, organizations, lookalike];
  assert.deepEqual(defaultMaterialUids(poemBook, entries, true), [0, 98]);
  assert.deepEqual(defaultMaterialUids(poemBook, [identity, { ...factions, enabled: false }, organizations], true), [98]);
  assert.deepEqual(defaultMaterialUids(poemBook, entries, false), []);
  assert.deepEqual(defaultMaterialUids(`${poemBook}（备份）`, entries, true), []);
  assert.deepEqual(defaultMaterialUids(poemBook, [factions, organizations], true), []);
});

function mockHost(t, { expand = text => text, format = text => text, entries = [], render, features } = {}) {
  const SillyTavern = { getContext: () => ({ substituteParams: expand }) };
  const TavernHelper = { formatAsTavernRegexedString: format };
  const EjsTemplate = {
    getFeatures: () => features,
    prepareContext: async settings => ({ ...settings, getWorldInfoData: async name => {
      assert.equal(name, book);
      return entries;
    } }),
    evalTemplate: render,
  };
  Object.assign(globalThis, { SillyTavern, TavernHelper, EjsTemplate });
  t.after(() => {
    delete globalThis.SillyTavern;
    delete globalThis.TavernHelper;
    delete globalThis.EjsTemplate;
    delete globalThis.window;
  });
  return { SillyTavern, TavernHelper, EjsTemplate };
}

test('selected worldbook text uses host macros, prompt regexes at its stored depth, and EJS in that order', async t => {
  const nativeEntry = { uid: 7, comment: '旅行记录', world: book, content: '路线：{{user}} <%= location %>' };
  const entry = makeEntry(`@@preprocessing\n${nativeEntry.content}`, { position: { type: 'at_depth', depth: 2 } });
  const stages = [];
  const parent = mockHost(t, {
    entries: [{ ...nativeEntry, uid: 8 }, nativeEntry],
    expand(text) {
      stages.push('macro');
      assert.equal(text, nativeEntry.content);
      return text.replace('{{user}}', '旅行者');
    },
    format(text, source, destination, options) {
      stages.push('regex');
      assert.equal(text, '路线：旅行者 <%= location %>');
      assert.deepEqual([source, destination, options], ['world_info', 'prompt', { depth: 2 }]);
      return text.replace('路线', '目的地');
    },
    render: async (text, context) => {
      stages.push('EJS');
      assert.equal(text, '目的地：旅行者 <%= location %>');
      assert.equal(context.world_info, nativeEntry);
      assert.equal(context.runType, 'generate');
      return text.replace('<%= location %>', '旅店');
    },
  });
  globalThis.window = { parent };
  delete globalThis.SillyTavern;
  delete globalThis.TavernHelper;
  delete globalThis.EjsTemplate;
  assert.equal(await renderMaterialEntry(book, entry), '目的地：旅行者 旅店');
  assert.deepEqual(stages, ['macro', 'regex', 'EJS']);
});

test('plain worldbook text may remain unchanged when the regex engine has no matching rule', async t => {
  mockHost(t);
  assert.equal(await renderMaterialEntry(book, makeEntry('夜幕降临')), '夜幕降临');
  delete globalThis.TavernHelper;
  await assert.rejects(renderMaterialEntry(book, makeEntry('夜幕降临')), /测试世界书.*旅行记录.*缺少酒馆世界书正则接口/);
});

test('missing and disabled template engines reject EJS instead of returning its source', async t => {
  mockHost(t, { render: async text => text, features: { enabled: true, generate_enabled: false } });
  const raw = makeEntry('<%= location %>');
  await assert.rejects(renderMaterialEntry(book, raw), /测试世界书.*旅行记录.*启用提示词模板/);
  delete globalThis.EjsTemplate;
  await assert.rejects(renderMaterialEntry(book, raw), /启用提示词模板/);
});

test('template errors identify the selected entry without exposing source and preserve cancellation', async t => {
  const source = '<%= private_source %>';
  const nativeEntry = { uid: 7, comment: '旅行记录', world: book, content: source };
  const syntax = new SyntaxError(source);
  const { EjsTemplate } = mockHost(t, { entries: [nativeEntry], render: async () => { throw syntax; } });
  await assert.rejects(renderMaterialEntry(book, makeEntry(source)), error => {
    assert.match(error.message, /测试世界书.*旅行记录.*EJS 模板展开失败（语法错误）/);
    assert(!error.message.includes(source));
    assert.equal(error.cause, syntax);
    return true;
  });
  const abort = new DOMException('聊天已切换', 'AbortError');
  EjsTemplate.evalTemplate = async () => { throw abort; };
  await assert.rejects(renderMaterialEntry(book, makeEntry(source)), error => error === abort);
  EjsTemplate.evalTemplate = async text => text;
  await assert.rejects(renderMaterialEntry(book, makeEntry(source)), /未能展开 EJS 模板/);
  assert.equal(await renderMaterialEntry(book, makeEntry('示例 {{literal}} 与 <bot>')), '示例 {{literal}} 与 <bot>');
});

test('a context change while reading template metadata cancels before EJS evaluation', async t => {
  const source = '<%= location %>';
  const render = t.mock.fn(async () => '旧聊天的旅店');
  const { EjsTemplate } = mockHost(t, { render });
  EjsTemplate.prepareContext = async () => ({ getWorldInfoData: async () => {
    invalidate();
    return [{ uid: 7, content: source }];
  } });
  await assert.rejects(renderMaterialEntry(book, makeEntry(source)), { name: 'AbortError' });
  assert.equal(render.mock.callCount(), 0);
});
