import { helperApi } from '../platform/ambient.js';
import { captureContext, checkContext, writeVariableKeys } from '../platform/lifecycle.js';
import { MATERIAL_SELECTION_VAR_KEY } from '../platform/storage-keys.js';
import { defaultMaterialUids, renderMaterialEntry } from './materialContent.js';
import { parseRange } from './provenance.js';
import { normalizeWorldbookEntries } from './utils.js';

export function readMaterialSelection() {
  return getVariables({ type: 'chat' })?.[MATERIAL_SELECTION_VAR_KEY] ?? { mode: 'auto' };
}

function saveSelection(selection) {
  writeVariableKeys({ [MATERIAL_SELECTION_VAR_KEY]: selection }, { type: 'chat' });
  return selection;
}

export function setMaterialMode(mode, catalog) {
  const current = readMaterialSelection();
  if (mode === 'manual' && !current.entries) {
    const entries = catalog.flatMap(book => book.defaults.map(uid => ({ book: book.name, uid })));
    return saveSelection({ mode, entries });
  }
  return saveSelection({ ...current, mode });
}

export function setMaterialChecked(book, uid, checked) {
  const current = readMaterialSelection();
  if (current.mode !== 'manual') throw new Error('请先切换到手选模式');
  const entries = current.entries.filter(ref => ref.book !== book || ref.uid !== uid);
  if (checked) entries.push({ book, uid });
  return saveSelection({ mode: 'manual', entries });
}

// A book may be bound in several places. Preserve all its labels and read it only once.
export async function getMaterialBindings(token, allowPartial = false) {
  function read(apiName, ...args) {
    const api = helperApi(apiName);
    if (api) return api(...args);
    if (!allowPartial) throw new Error('酒馆助手缺少 ' + apiName + '，无法读取世界书绑定');
  }
  const bindings = await Promise.allSettled([
    (async () => {
      const char = await read('getCharWorldbookNames', 'current');
      return [[char?.primary, '角色主世界书'], ...(char?.additional ?? []).map(name => [name, '角色附加世界书'])];
    })(),
    (async () => [[await read('getChatWorldbookName', 'current'), '聊天世界书']])(),
    (async () => (await read('getGlobalWorldbookNames') ?? []).map(name => [name, '全局世界书']))(),
  ]);
  checkContext(token);
  const books = new Map();
  for (const result of bindings) {
    if (result.status === 'rejected') {
      if (!allowPartial) throw result.reason;
      console.warn('总结资料未能读取世界书绑定', result.reason);
      continue;
    }
    for (const [name, source] of result.value) {
      if (!name) continue;
      if (!books.has(name)) books.set(name, new Set());
      books.get(name).add(source);
    }
  }
  return [...books].map(([name, sources]) => ({ name, sources: [...sources] }));
}

async function readMaterialBooks(books, token) {
  const readBook = helperApi('getWorldbook');
  if (!readBook) throw new Error('酒馆助手缺少 getWorldbook，无法读取世界书条目');
  const result = await Promise.all(books.map(async book => {
    const data = await readBook(book.name);
    return { ...book, entries: normalizeWorldbookEntries(data).filter(entry => !parseRange(entry.name)) };
  }));
  checkContext(token);
  return result;
}

export async function loadMaterialCatalog() {
  const token = captureContext();
  const books = await getMaterialBindings(token);
  const catalog = await readMaterialBooks(books, token);
  return catalog.map(({ name, sources, entries }) => ({
    name, sources,
    defaults: defaultMaterialUids(name, entries, sources.includes('角色主世界书')),
    entries: entries.map(({ uid, name, enabled }) => ({ uid, name, enabled })),
  }));
}

export async function selectedWorldInfo(selection, token) {
  const before = [], after = [];
  if (selection.entries.length) {
    const selected = new Map();
    for (const { book, uid } of selection.entries) {
      if (!selected.has(book)) selected.set(book, new Set());
      selected.get(book).add(uid);
    }
    const bindings = await getMaterialBindings(token);
    const books = await readMaterialBooks(bindings.filter(book => selected.has(book.name)), token);
    for (const book of books) {
      for (const entry of book.entries) {
        if (!selected.get(book.name).has(entry.uid)) continue;
        checkContext(token);
        const text = await renderMaterialEntry(book.name, entry);
        checkContext(token);
        if (text.trim()) {
          const group = entry.position.type === 'after_character_definition' ? after : before;
          group.push(text);
        }
      }
    }
  }
  return { worldInfoBefore: before.join('\n'), worldInfoAfter: after.join('\n') };
}
