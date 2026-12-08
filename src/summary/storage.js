import { errorCatched } from './errorHandler.js';
import { CONFIG, BLOCK_TYPES, generateBlockId, DEFAULT_PROMPT_BLOCKS, DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS, DEFAULT_SETTINGS, DEFAULT_EXCLUDE_TAGS } from './config.js';
import { getHost, setRuntimeEnabled, writeVariableKeys } from '../platform/lifecycle.js';
import { assertRecordWritable } from '../platform/lifecycle.js';
import { readStore, patchSummaryStore, readGlobalStore, patchGlobalStore, migrateGlobalSummaryState } from '../platform/store.js';
import { summarySnapshot } from './settingsSchema.js';
import {
  SUMMARY_TAIL_MODES,
  SUMMARY_INPUT_ESCAPE_MODES,
  deriveSummaryModesFromBlocks,
  syncBlocksToSummaryModes,
  PROMPT_REVISION,
  PROMPT_VERSION,
} from './archiveDefaults.js';
import { SECRETS_VAR_KEY } from '../platform/storage-keys.js';
/**
 * storage.js
 * 设置的加载、保存、迁移、重置
 * 依赖: config.js, utils.js, errorHandler.js
 */

let _cachedSettings = null;

const LEGACY_PROMPT_FIELDS = [
  'jailbreakPrompt', 'jailbreakRole', 'summaryRulesPrompt', 'summaryRulesRole',
  'oldSummaryRole', 'chatMessagesRole', 'summaryInstruction', 'summaryInstructionRole',
  'resultFormat', 'thinkingTemplate', 'prefillTemplate', 'includeDepthWorldbook',
  'noTransTag', 'noTransTagValue',
];

const cloneSettings = (settings) => ({
  ...structuredClone(settings),
  includeTags: Array.isArray(settings?.includeTags)
    ? [...settings.includeTags]
    : [...DEFAULT_SETTINGS.includeTags],
  excludeTags: Array.isArray(settings?.excludeTags)
    ? [...settings.excludeTags]
    : [...DEFAULT_SETTINGS.excludeTags],
  promptBlocks: Array.isArray(settings?.promptBlocks)
    ? settings.promptBlocks.map((b) => ({ ...b }))
    : DEFAULT_PROMPT_BLOCKS.map((b) => ({ ...b })),
  megaPromptBlocks: Array.isArray(settings?.megaPromptBlocks)
    ? settings.megaPromptBlocks.map((b) => ({ ...b }))
    : DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS.map((b) => ({ ...b })),
});

const migrateOldSettings = (raw) => {
  if(raw.behaviorVersion===undefined){
    if(JSON.stringify(raw.excludeTags)==='["think"]')raw.excludeTags=[];
    if(raw.megaTriggerCount===8&&raw.megaBatchCount===6){raw.megaTriggerCount=15;raw.megaBatchCount=10;}
    raw.behaviorVersion=1;
  }
  if (raw.behaviorVersion === 1) {
    if (Array.isArray(raw.excludeTags) && !raw.excludeTags.length) raw.excludeTags = [...DEFAULT_EXCLUDE_TAGS];
    raw.behaviorVersion = DEFAULT_SETTINGS.behaviorVersion;
  }
  const hasCurrentPrompts = raw.promptVersion === PROMPT_VERSION
    && raw.promptRevision === PROMPT_REVISION
    && Array.isArray(raw.promptBlocks)
    && Array.isArray(raw.megaPromptBlocks);

  if (!hasCurrentPrompts) {
    // Importing a newer preset or assistant always adopts the bundled summary prompts
    // instead of carrying forward legacy prompt blocks.
    const tailMode = SUMMARY_TAIL_MODES.includes(raw.tailMode) ? raw.tailMode : DEFAULT_SETTINGS.tailMode;
    const lockNativeThinking = typeof raw.lockNativeThinking === 'boolean' ? raw.lockNativeThinking : DEFAULT_SETTINGS.lockNativeThinking;
    raw.tailMode = tailMode;
    raw.lockNativeThinking = lockNativeThinking;
    raw.promptBlocks = syncBlocksToSummaryModes(structuredClone(DEFAULT_PROMPT_BLOCKS), { tailMode, lockNativeThinking });
    raw.megaPromptBlocks = syncBlocksToSummaryModes(structuredClone(DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS), { tailMode, lockNativeThinking });
  } else {
    const derived = deriveSummaryModesFromBlocks(raw.promptBlocks, raw);
    if (!SUMMARY_TAIL_MODES.includes(raw.tailMode)) raw.tailMode = derived.tailMode;
    if (typeof raw.lockNativeThinking !== 'boolean') raw.lockNativeThinking = derived.lockNativeThinking;
  }

  if (!SUMMARY_INPUT_ESCAPE_MODES.includes(raw.inputEscapeMode)) raw.inputEscapeMode = DEFAULT_SETTINGS.inputEscapeMode;
  raw.promptVersion = PROMPT_VERSION;
  raw.promptRevision = PROMPT_REVISION;
  for (const key of LEGACY_PROMPT_FIELDS) delete raw[key];
  return raw;
};

const validateBlocks = (blocks, defaultBlocks = DEFAULT_PROMPT_BLOCKS) => {
  if (!Array.isArray(blocks)) return defaultBlocks.map((b) => ({ ...b }));
  const normalized = blocks
    .map((b) => {
      if (!b || typeof b !== 'object') return null;
      if (!b.id) b.id = generateBlockId();
      if (!b.type) b.type = BLOCK_TYPES.PROMPT;
      if (!b.name) b.name = '未命名板块';
      if (b.enabled === undefined) b.enabled = true;
      if (b.type === BLOCK_TYPES.PROMPT && b.content === undefined) b.content = '';
      if (b.role === undefined && b.type !== BLOCK_TYPES.BUILTIN_GROUP) b.role = 'system';
      return b;
    })
    .filter(Boolean);
  return normalized;
};

export function getKeyForUrl(url) {
  migrateGlobalSummaryState();
  const vars=readStore(), secrets=readGlobalStore()[SECRETS_VAR_KEY] ?? {};
  const key=String(url??'').trim();
  return secrets.keysByUrl?.[key] ?? (String(vars[CONFIG.SETTINGS_VAR_KEY]?.customApiUrl??'').trim()===key ? secrets.customApiKey ?? vars[CONFIG.SETTINGS_VAR_KEY]?.customApiKey ?? '' : '');
}
const loadSettings = async () => {
  const vars = readStore();
  const raw = vars[CONFIG.SETTINGS_VAR_KEY];
  const settings = summarySnapshot(raw ? migrateOldSettings(structuredClone(raw)) : DEFAULT_SETTINGS);
  _cachedSettings = { ...settings, customApiKey: getKeyForUrl(settings.customApiUrl) };
  setRuntimeEnabled(settings.enabled);
  return cloneSettings(_cachedSettings);
};
const saveSettings = async settings => {
  const validated = summarySnapshot(settings);
  migrateGlobalSummaryState();
  const url = validated.customApiUrl.trim(), key = String(settings.customApiKey ?? '');
  const secrets = readGlobalStore()[SECRETS_VAR_KEY] ?? { keysByUrl: {} };
  const keyChanged = (secrets.keysByUrl?.[url] ?? '') !== key;
  if (keyChanged) patchGlobalStore({ [SECRETS_VAR_KEY]: { keysByUrl: { ...secrets.keysByUrl, [url]: key } } });
  try { patchSummaryStore({ [CONFIG.SETTINGS_VAR_KEY]: validated }); }
  catch (error) {
    if (keyChanged) patchGlobalStore({ [SECRETS_VAR_KEY]: secrets });
    throw error;
  }
  _cachedSettings = { ...validated, customApiKey: String(settings.customApiKey ?? '') };
  setRuntimeEnabled(validated.enabled);
  getHost()?.changed?.();
};
const getSettings = () => cloneSettings(_cachedSettings ?? DEFAULT_SETTINGS);
const updateSettings = async partial => {
  const settings = { ...getSettings(), ...partial };
  if(partial.customApiUrl !== undefined && partial.customApiUrl !== getSettings().customApiUrl && !Object.hasOwn(partial,'customApiKey')) settings.customApiKey=getKeyForUrl(partial.customApiUrl);
  await saveSettings(settings);
  return settings;
};
const resetSettings = async () => {
  assertRecordWritable();
  const settings = { ...structuredClone(DEFAULT_SETTINGS), enabled: getSettings().enabled, customApiKey: getKeyForUrl(DEFAULT_SETTINGS.customApiUrl) };
  await saveSettings(settings); return settings;
};

// ---- 大总结映射管理 ----

function mapsByBook(vars) {
  const stored = vars?.[CONFIG.MEGA_SUMMARY_VAR_KEY];
  if (!stored || stored.byBook) return stored?.byBook ?? {};
  const bound = vars[CONFIG.CHAT_WB_VAR_KEY];
  return bound ? { [bound]: stored } : {};
}

export function scopeLegacyMegaMapping(vars) {
  const stored = vars?.[CONFIG.MEGA_SUMMARY_VAR_KEY];
  if (!stored || stored.byBook) return {};
  return { [CONFIG.MEGA_SUMMARY_VAR_KEY]: { byBook: mapsByBook(vars) } };
}

const loadMegaSummaryMap = errorCatched(async book => {
  const vars = getVariables({ type: 'chat' });
  const maps = mapsByBook(vars), name = book ?? vars?.[CONFIG.CHAT_WB_VAR_KEY];
  return Object.hasOwn(maps, name) ? structuredClone(maps[name]) : {};
});

const saveMegaSummaryMap = errorCatched(async (map, book) => {
  const vars = getVariables({ type: 'chat' }), name = book ?? vars?.[CONFIG.CHAT_WB_VAR_KEY];
  if (!name) throw new Error('当前聊天没有绑定总结世界书');
  writeVariableKeys(
    { [CONFIG.MEGA_SUMMARY_VAR_KEY]: { byBook: { ...mapsByBook(vars), [name]: map } } },
    { type: 'chat' }
  );
});

const getMegaSummaryMap = errorCatched(async () => {
  return await loadMegaSummaryMap();
});

const setMegaSummaryMapping = errorCatched(async (megaSummaryName, summaryNames, book) => {
  const map = await loadMegaSummaryMap(book);
  map[megaSummaryName] = Array.isArray(summaryNames) ? [...summaryNames] : [];
  await saveMegaSummaryMap(map, book);
});

const getMegaSummaryMapping = errorCatched(async (megaSummaryName) => {
  const map = await loadMegaSummaryMap();
  return map[megaSummaryName] || null;
});

const deleteMegaSummaryMapping = errorCatched(async (megaSummaryName) => {
  const map = await loadMegaSummaryMap();
  delete map[megaSummaryName];
  await saveMegaSummaryMap(map);
});

export { _cachedSettings, cloneSettings, migrateOldSettings, validateBlocks, loadSettings, saveSettings, getSettings, updateSettings, resetSettings, loadMegaSummaryMap, saveMegaSummaryMap, getMegaSummaryMap, setMegaSummaryMapping, getMegaSummaryMapping, deleteMegaSummaryMapping };
