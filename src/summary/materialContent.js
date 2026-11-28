import { helperApi, tavernContext } from '../platform/ambient.js';
import { captureContext, checkContext } from '../platform/lifecycle.js';

const poemWorldbookName = /^命定之诗与黄昏之歌v\d+\.\d+$/;
const poemWorldbookIdentity = '[本体][世界设定]世界主设定';
const poemDefaultEntries = new Set(['[本体][势力]势力概览', '[本体][组织]组织概览']);

export function defaultMaterialUids(bookName, entries, isPrimary) {
  if (!isPrimary || !poemWorldbookName.test(bookName) || !entries.some(entry => entry.name === poemWorldbookIdentity)) return [];
  return entries.filter(entry => poemDefaultEntries.has(entry.name) && entry.enabled && entry.content.trim()).map(entry => entry.uid);
}

function materialError(label, stage, cause) {
  if (cause?.name === 'AbortError') return cause;
  const reason = { SyntaxError: '（语法错误）', ReferenceError: '（变量或函数未定义）' };
  const detail = Object.hasOwn(reason, cause?.name) ? reason[cause.name] : '';
  return new Error(`${label}的${stage}失败${detail}`, { cause });
}

async function prepareEntryTemplate(template, book, entry, label, token) {
  const features = template?.getFeatures?.();
  if (typeof template?.prepareContext !== 'function' || typeof template.evalTemplate !== 'function' || features?.enabled === false || features?.generate_enabled === false) {
    throw new Error(`${label}需要启用提示词模板扩展的生成处理`);
  }

  let context, worldInfo;
  try {
    context = await template.prepareContext({ runType: 'generate', generateType: 'normal' });
    checkContext(token);
    if (typeof context?.getWorldInfoData === 'function') {
      worldInfo = (await context.getWorldInfoData(book)).find(item => item.uid === entry.uid);
    }
    checkContext(token);
  } catch (cause) {
    throw materialError(label, '提示词模板上下文准备', cause);
  }
  if (!worldInfo) throw new Error(`${label}未能从提示词模板扩展取得条目信息`);
  context.world_info = worldInfo;
  return context;
}

export async function renderMaterialEntry(book, entry) {
  const token = captureContext();
  const label = `世界书「${book}」条目「${entry.name}」`;
  const parent = typeof window === 'undefined' ? undefined : window.parent;
  const st = tavernContext() ?? parent?.SillyTavern;
  const host = st?.getContext?.() ?? st;
  const format = helperApi('formatAsTavernRegexedString') ?? globalThis.TavernHelper?.formatAsTavernRegexedString ?? parent?.TavernHelper?.formatAsTavernRegexedString;
  if (typeof host?.substituteParams !== 'function') throw new Error(`${label}缺少酒馆宏展开接口`);
  if (typeof format !== 'function') throw new Error(`${label}缺少酒馆世界书正则接口`);

  const template = globalThis.EjsTemplate ?? parent?.EjsTemplate;
  let context;
  let content = entry.content;
  if (typeof content !== 'string') throw new Error(`${label}正文格式无效`);
  if (content.startsWith('@@')) {
    context = await prepareEntryTemplate(template, book, entry, label, token);
    content = context.world_info.content;
  }
  const depth = entry.position?.type === 'at_depth' ? entry.position.depth : undefined;
  try {
    content = host.substituteParams(content);
  } catch (cause) {
    throw materialError(label, '酒馆宏展开', cause);
  }
  if (typeof content !== 'string') throw new Error(`${label}的酒馆宏展开未返回文本`);
  try {
    content = format(content, 'world_info', 'prompt', { depth });
  } catch (cause) {
    throw materialError(label, '酒馆世界书正则处理', cause);
  }
  if (typeof content !== 'string') throw new Error(`${label}的酒馆世界书正则未返回文本`);

  if (content.includes('<%')) {
    const source = content;
    context ??= await prepareEntryTemplate(template, book, entry, label, token);
    checkContext(token);
    try {
      content = await template.evalTemplate(content, context);
    } catch (cause) {
      throw materialError(label, 'EJS 模板展开', cause);
    }
    checkContext(token);
    if (typeof content !== 'string' || content === source) throw new Error(`${label}未能展开 EJS 模板`);
  }
  return content;
}
