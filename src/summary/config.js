import { ARCHIVE_PROMPTS as PRESET_PROMPTS, PROMPT_REVISION, PROMPT_VERSION } from './archiveDefaults.js';
import { FLAVOR } from '../flavor.js';
import { CHAT_WB_VAR_KEY, MEGA_SUMMARY_VAR_KEY, SETTINGS_VAR_KEY } from '../platform/storage-keys.js';

/**
 * config.js
 * 全局配置常量、板块类型、内置提示词、默认设置
 */

const CONFIG = {
  MAIN_BUTTON_NAME: "总结设置",
  WORLDBOOK_NAME_PREFIX: FLAVOR.summaryWorldbookPrefix,
  ENTRY_START_ORDER: 100,
  ENTRY_DEPTH: 9998,
  ENTRY_ROLE: "system",
  SETTINGS_VAR_KEY,
  CHAT_WB_VAR_KEY,
  MEGA_SUMMARY_DEPTH: 9999,
  MEGA_SUMMARY_VAR_KEY,
};

const BLOCK_TYPES = {
  PROMPT: "prompt",
  BUILTIN_GROUP: "builtin_group",
  OLD_SUMMARY: "old_summary",
  CHAT_MESSAGES: "chat_messages",
};

const BUILTIN_PROMPTS = [
  "world_info_before",
  "persona_description",
  "char_description",
  "char_personality",
  "scenario",
  "world_info_after",
  "dialogue_examples",
];

const DEFAULT_EXCLUDE_TAGS = Object.freeze([
  "thinking",
  "think",
  "recorder_thinking",
  "archive_plan",
  "UpdateVariable",
  "StatusPlaceHolderImpl",
  "summary",
  "options",
  "action_options",
  "discussion_record",
  "destined_discussion",
  "appendix",
  "Disclaimer",
]);

const generateBlockId = () =>
  `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const DEFAULT_PROMPT_BLOCKS = PRESET_PROMPTS.promptBlocks;
const DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS = PRESET_PROMPTS.megaPromptBlocks;

const DEFAULT_SETTINGS = {
  behaviorVersion: 2,
  enabled: false,
  apiMode: "tavern",
  streamGeneration: true,
  tailMode: 'no-prefill',
  lockNativeThinking: false,
  inputEscapeMode: 'off',
  customApiUrl: "",
  customApiKey: "",
  customApiModel: "",
  customApiSource: "openai",
  temperature: 'same_as_preset',
  maxTokens: 'same_as_preset',
  includeTags: ["tp", "gametxt"],
  excludeTags: [...DEFAULT_EXCLUDE_TAGS],
  excludeHtmlComments: true,
  triggerFloorCount: 30,
  keepFloorCount: 10,
  batchFloorCount: 20,
  batchPreset: 'custom',
  parallelBatches: false,
  batchConcurrency: 2,
  autoMegaSummary: true,
  megaTriggerCount: 15,
  megaBatchCount: 10,
  customMacros: [],
  promptVersion: PROMPT_VERSION,
  promptRevision: PROMPT_REVISION,
  includeOldSummary: true,
  autoTriggerConfirm: false,
  autoHideSummarizedFloors: true,
  userPrefix: "{{user}}",
  assistantPrefix: "AI",
  promptBlocks: DEFAULT_PROMPT_BLOCKS.map((b) => ({ ...b })),
  megaPromptBlocks: DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS.map((b) => ({ ...b })),
};


export { CONFIG, BLOCK_TYPES, BUILTIN_PROMPTS, DEFAULT_EXCLUDE_TAGS, generateBlockId, DEFAULT_PROMPT_BLOCKS, DEFAULT_MEGA_SUMMARY_PROMPT_BLOCKS, DEFAULT_SETTINGS };
