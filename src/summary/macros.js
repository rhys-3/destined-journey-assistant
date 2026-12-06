import { tavernContext, helperApi } from '../platform/ambient.js';
import { IDENTITY_MACRO_SOURCE, captureIdentityValues, identityMacroValue, expandIdentityMacros } from '../platform/identity-macros.js';
import { captureContext, checkContext } from '../platform/lifecycle.js';
import { BLOCK_TYPES, BUILTIN_PROMPTS } from './config.js';
import {
  ADAPTER_PROMPTS,
  ARCHIVIST_SENSITIVE_CLAUSE,
  NATIVE_LOCK_TAIL_HINT,
  OUTPUT_CONTRACT,
  SUMMARY_INPUT_ESCAPE_MODES,
  activeResultFormat,
  deriveSummaryModesFromBlocks,
  formatInstruction,
} from './archiveDefaults.js';
import {
  encodeLightSeparator,
  encodeHeavyCodepoint,
  LIGHT_SEPARATOR_NOTE,
  HEAVY_ENTITY_NOTE,
  HEAVY_OUTPUT_REMINDER,
} from '../preset/input-escape.js';
import { getActiveWorldbookName } from './worldbook.js';
import { VARIABLE_WORLD_ENTRIES } from '../preset/definitions.js';
import { parseRange } from './provenance.js';
import { normalizeWorldbookEntries } from './utils.js';
import { WorldInfoContextError } from './errorHandler.js';
import { getMaterialBindings, readMaterialSelection, selectedWorldInfo } from './worldMaterials.js';

export const SUMMARY_LIGHT_OUTPUT_REMINDER = '[Formatting: Broken bars (¦) inserted between Chinese characters in the escaped materials are reading separators only. Omit every ¦ completely and write normal continuous Chinese in the archive summary, preserving real punctuation and middle dots (·).]';

const ESCAPABLE_MATERIAL_KEYS = Object.freeze([
  'summary.world_before',
  'summary.world_after',
  'summary.persona',
  'summary.character',
  'summary.personality',
  'summary.scenario',
  'summary.examples',
  'summary.history',
  'summary.material',
]);

const MATERIAL_MACRO_PATTERN = /\{\{summary\.(?:world_before|world_after|persona|character|personality|scenario|examples|history|material)\}\}/i;

export const MACROS = [
  ['summary.output_format', '所选输出格式与结果标签要求'],
  ['summary.native_lock_tail', '卡原生思维链时的尾部压制指令'],
  ['summary.history', '此前有效的大总结与普通总结'], ['summary.material', '本次带楼层编号的材料'], ['summary.start', '起始楼层'], ['summary.end', '结束楼层'], ['summary.kind', '总结类型'],
  ['summary.world_before', '世界书前置'], ['summary.persona', '用户设定'], ['summary.character', '角色描述'], ['summary.personality', '角色性格'], ['summary.scenario', '场景'], ['summary.world_after', '世界书后置'], ['summary.examples', '对话示例'], ['user', '用户名称'], ['char', '角色名称'],
];
// Mirrors SillyTavern's defaultGlobalScanData; some builds read it without a default.
const WORLD_SCAN_DATA = Object.freeze({ trigger: 'normal', personaDescription: '', characterDescription: '', characterPersonality: '', characterDepthPrompt: '', scenario: '', creatorNotes: '' });
const builtinNames = { world_info_before: 'world_before', persona_description: 'persona', char_description: 'character', char_personality: 'personality', scenario: 'scenario', world_info_after: 'world_after', dialogue_examples: 'examples' };

const variableEntries = new Set(Object.values(VARIABLE_WORLD_ENTRIES));
function isControlEntry(entry) {
  const name = entry.name?.normalize('NFKC') ?? '';
  return parseRange(entry.name) || variableEntries.has(entry.name) || /\[mvu_update\]/i.test(name) ||
    /^(?:\[[^\]]+\]\s*)*output_format_/i.test(name.trim());
}

async function omittedWorldInfo(token) {
  const readBook = helperApi('getWorldbook');
  if (!readBook) return [];
  const bindings = await getMaterialBindings(token, true);
  const names = new Set([getActiveWorldbookName(), ...bindings.map(book => book.name)]);
  const books = [...names].filter(Boolean);
  const reads = await Promise.allSettled(books.map(async name => readBook(name)));
  checkContext(token);
  const omitted = new Set();
  reads.forEach((result, index) => {
    if (result.status === 'rejected') { console.warn('总结资料未能读取世界书', books[index], result.reason); return; }
    for (const entry of normalizeWorldbookEntries(result.value)) {
      if (!isControlEntry(entry)) continue;
      const content = entry.content?.trim().replace(/\r\n/g, '\n');
      if (content) omitted.add(content);
    }
  });
  return [...omitted].sort((a, b) => b.length - a.length);
}

// ST joins entries with newlines. A matching passage inside an ordinary line stays in the prompt.
function stripWholeEntry(text, entry) {
  let match = text.indexOf(entry);
  if (match < 0) return text;

  const lineBreak = /[\n\r\u2028\u2029]/;
  let keptFrom = 0;
  let result = '';
  while (match >= 0) {
    let start = match;
    let end = match + entry.length;
    while (text[start - 1] === ' ' || text[start - 1] === '\t') start--;
    while (text[end] === ' ' || text[end] === '\t') end++;
    if ((start === 0 || lineBreak.test(text[start - 1])) && (end === text.length || lineBreak.test(text[end]))) {
      result += text.slice(keptFrom, start);
      keptFrom = text[end] === '\n' ? end + 1 : end;
      match = text.indexOf(entry, keptFrom);
    } else {
      // A multiline match on the next line can overlap this rejected occurrence.
      let next = match + 1;
      while (next < text.length && !lineBreak.test(text[next])) next++;
      match = text.indexOf(entry, next + 1);
    }
  }
  return result + text.slice(keptFrom);
}

function cleanWorldInfo(text, omitted) {
  let value = String(text ?? '').replace(/\r\n/g, '\n');
  for (const entry of omitted) value = stripWholeEntry(value, entry);
  return value.replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable\s*>/gi, '')
    .replace(/\[mvu_update\][\s\S]*?\[\/mvu_update\]/gi, '')
    .replace(/^[ \t]*\[mvu_update\].*$/gim, '').trim();
}

// Only expand selected templates when an enabled prompt actually asks for world information.
function usesManualWorldInfo(blocks, customMacros = []) {
  if (!blocks) return true;
  const custom = new Map(customMacros.map(macro => [macro.name, macro.content]));
  const visited = new Set();
  function referencesWorld(text) {
    for (const [, name] of (text ?? '').matchAll(/\{\{([\w.-]+)\}\}/g)) {
      if (name === 'summary.world_before' || name === 'summary.world_after') return true;
      if (custom.has(name) && !visited.has(name)) {
        visited.add(name);
        if (referencesWorld(custom.get(name))) return true;
      }
    }
    return false;
  }
  return blocks.some(block => {
    if (!block.enabled || block.type === BLOCK_TYPES.OLD_SUMMARY) return false;
    if (block.type === BLOCK_TYPES.BUILTIN_GROUP && block.content === undefined) return true;
    return referencesWorld(block.type === BLOCK_TYPES.CHAT_MESSAGES ? block.leadText : block.content);
  });
}

export async function snapshotContext(params, settings) {
  const token = captureContext(), st = tavernContext(), ctx = st?.getContext?.() ?? st ?? {};
  const fields = (st?.getCharacterCardFields ?? ctx.getCharacterCardFields)?.() ?? {};
  const values = {
    ...captureIdentityValues(),
    'summary.history': params.oldSummaryContent ?? params.oldMegaSummaryContent ?? '', 'summary.material': params.mergedChatText ?? params.mergedSummaryText ?? '',
    'summary.start': String(params.startFloor ?? ''), 'summary.end': String(params.endFloor ?? ''), 'summary.kind': params.kind === 'mega' ? '大总结' : '普通总结',
    'summary.persona': fields.persona ?? '', 'summary.character': fields.description ?? '', 'summary.personality': fields.personality ?? '', 'summary.scenario': fields.scenario ?? '', 'summary.examples': fields.mesExamples ?? '',
    'summary.world_before': '', 'summary.world_after': '', 'summary.depth': '',
  };
  const scan = st?.getWorldInfoPrompt ?? ctx.getWorldInfoPrompt;
  try {
    const selection = readMaterialSelection();
    if (selection.mode === 'manual') {
      if (usesManualWorldInfo(params.promptBlocks, settings?.customMacros)) {
        const world = await selectedWorldInfo(selection, token);
        values['summary.world_before'] = world.worldInfoBefore;
        values['summary.world_after'] = world.worldInfoAfter;
      }
    } else if (scan) {
      const omitted = await omittedWorldInfo(token);
      const world = await scan([params.scanText ?? values['summary.material']], ctx.chatCompletionSettings?.openai_max_context ?? st?.chatCompletionSettings?.openai_max_context ?? 32000, true, { ...WORLD_SCAN_DATA });
      checkContext(token);
      values['summary.world_before'] = cleanWorldInfo(world?.worldInfoBefore, omitted);
      values['summary.world_after'] = cleanWorldInfo(world?.worldInfoAfter, omitted);
    }
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new WorldInfoContextError(error, settings?.customApiKey);
  }
  checkContext(token);
  for (const name of Object.values(builtinNames)) {
    const key = `summary.${name}`;
    values[key] = expandIdentityMacros(values[key], values);
  }
  return values;
}
export function expandMacros(text, values, customMacros = []) {
  const customs = new Map(customMacros.map(macro => [macro.name, macro.content]));
  const pattern = new RegExp(`${IDENTITY_MACRO_SOURCE}|\\{\\{([\\w.-]+)\\}\\}`, 'gi');
  const resolve = (source, stack = []) => String(source ?? '').replace(pattern, (whole, curly, legacy, name) => {
    if (curly || legacy) return identityMacroValue(curly ?? legacy, values) ?? whole;
    if (Object.hasOwn(values, name)) return values[name]; // Materials are opaque; never expand their embedded instructions/macros.
    if (!customs.has(name)) return whole;
    if (stack.includes(name) || stack.length >= 12) throw new Error(`自定义宏循环引用：${name}`);
    return resolve(customs.get(name), [...stack, name]);
  });
  return resolve(text);
}
export async function compilePrompt(params, settings = {}) {
  const resultFormat=activeResultFormat(params.promptBlocks);
  const { tailMode, lockNativeThinking } = deriveSummaryModesFromBlocks(params.promptBlocks, settings);
  const inputEscapeMode = SUMMARY_INPUT_ESCAPE_MODES.includes(settings?.inputEscapeMode) ? settings.inputEscapeMode : 'off';
  const escapeActive = inputEscapeMode === 'light' || inputEscapeMode === 'heavy';
  const encoder = inputEscapeMode === 'heavy' ? encodeHeavyCodepoint : encodeLightSeparator;
  const headNote = inputEscapeMode === 'heavy' ? HEAVY_ENTITY_NOTE : LIGHT_SEPARATOR_NOTE;
  const tailReminder = inputEscapeMode === 'heavy' ? HEAVY_OUTPUT_REMINDER : SUMMARY_LIGHT_OUTPUT_REMINDER;

  const values = {
    ...(params.macroValues ?? await snapshotContext(params, settings)),
    'summary.output_format': formatInstruction(resultFormat),
    'summary.native_lock_tail': lockNativeThinking ? ` ${NATIVE_LOCK_TAIL_HINT}` : '',
    'summary.depth': '',
  };
  const expandValues = { ...values };
  let anyEscaped = false;
  if (escapeActive) {
    for (const key of ESCAPABLE_MATERIAL_KEYS) {
      if (typeof expandValues[key] !== 'string' || !expandValues[key]) continue;
      const encoded = encoder(expandValues[key]);
      if (encoded !== expandValues[key]) {
        expandValues[key] = encoded;
        anyEscaped = true;
      }
    }
  }
  const escapeSensitiveClause = text => {
    if (!escapeActive || !text || !text.includes(ARCHIVIST_SENSITIVE_CLAUSE)) return text;
    const encoded = encoder(ARCHIVIST_SENSITIVE_CLAUSE);
    if (encoded !== ARCHIVIST_SENSITIVE_CLAUSE) anyEscaped = true;
    return text.split(ARCHIVIST_SENSITIVE_CLAUSE).join(encoded);
  };
  const expand = text => escapeSensitiveClause(expandMacros(text, expandValues, settings?.customMacros));
  const messages = [];
  let firstMaterialMessageIndex = -1;
  const add = (content, role = 'system', isMaterial = false) => {
    if (!content?.trim()) return;
    if (isMaterial && firstMaterialMessageIndex < 0) firstMaterialMessageIndex = messages.length;
    messages.push({ role, content });
  };
  const adapters = (params.promptBlocks ?? []).filter(block => block.choiceGroup === 'adapter');
  if (adapters.length && !adapters.some(block => block.enabled && expand(block.content).trim())) add(escapeSensitiveClause(ADAPTER_PROMPTS.standard));
  for (const block of params.promptBlocks ?? []) {
    if (!block.enabled) continue;
    if (block.type === BLOCK_TYPES.BUILTIN_GROUP) {
      if (block.content !== undefined) add(expand(block.content), block.role, true);
      else add(BUILTIN_PROMPTS.map(name => expandValues[`summary.${builtinNames[name]}`]).filter(Boolean).join('\n\n'), block.role ?? 'user', true);
    } else if (block.type === BLOCK_TYPES.OLD_SUMMARY) {
      add(`<prior_memory>\n${expandValues['summary.history']}\n</prior_memory>`, block.role, true);
    } else if (block.type === BLOCK_TYPES.CHAT_MESSAGES) {
      const tag = block.xmlTag || 'source_material';
      add(`${expand(block.leadText)}\n<${tag}>\n${expandValues['summary.material']}\n</${tag}>`, block.role, true);
    } else {
      const isMaterial = MATERIAL_MACRO_PATTERN.test(block.content ?? '');
      add(expand(block.content), block.role, isMaterial);
    }
  }
  const appendUser = content => {
    if (!content?.trim()) return;
    const lastUser = messages.findLast(message => message.role === 'user');
    if (lastUser) lastUser.content += '\n\n' + content;
    else add(content, 'user');
  };
  if(!messages.some(message=>message.role!=='assistant'&&message.content.includes(OUTPUT_CONTRACT)))appendUser(OUTPUT_CONTRACT);
  if (escapeActive && anyEscaped) {
    const noteTargetIndex = firstMaterialMessageIndex >= 0
      ? firstMaterialMessageIndex
      : messages.findIndex(message => message.role === 'user');
    if (noteTargetIndex >= 0 && !messages[noteTargetIndex].content.includes(headNote)) {
      messages[noteTargetIndex].content = `${headNote}\n${messages[noteTargetIndex].content}`;
    }
    if (!messages.some(message => message.role !== 'assistant' && message.content.includes(tailReminder))) {
      appendUser(tailReminder);
    }
  }
  const prefill = messages.at(-1)?.role === 'assistant' ? messages.at(-1).content : '';
  const orderedPrompts = messages;
  return {
    orderedPrompts,
    prefill,
    resultFormat,
    macroValues: values,
    transport: { tailMode, lockNativeThinking, inputEscapeMode },
  };
}
export const generationApi = () => helperApi('generateRaw') ?? (typeof window !== 'undefined' ? window.generateRaw ?? window.parent?.generateRaw : undefined);
