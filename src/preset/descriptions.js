import { IDS, FIELD_DEFINITIONS, LANGUAGE_DEFINITIONS } from './definitions.js';

export const DESCRIPTION_LIMIT = 2000;
const numericDefaults = {
  hanzi: '正文篇幅要求，建议 1500～3000 字', dialogueRatio: '对白在正文中的占比；选「自由」则随场景',
  dialogueRounds: '交谈时大约来回几轮；启用禁止抢话时，建议设为 0', combatRounds: '每次回复推进几回合战斗',
};
const promptDefaults = {
  [IDS.nsfwGeneral]: '中性镜头，不偏重单方视角，兼顾肉体细写与双方主观感受，双方皆可主动互动。',
  [IDS.nsfwMale]: '男性凝视与插入方感官为主，着重细写承受方肉体反应与占有体验，用词粗俗直白但保留其性格。',
  [IDS.nsfwFemale]: '女性凝视，兼写男性肉体张力与承受方主观感受，重被渴望感、前戏温存与亲密呢喃。',
  [IDS.nsfwGuard]: '未主动要求时，保持普通剧情。',
  [IDS.nsfwSfw]: '在非露骨日常场景中也用男性凝视笔触，着重特写衣着、身材曲线与性感细节，增强暧昧张力。',
  [IDS.nsfwPace]: '按前戏、正戏、高潮、温存四阶段逐步写足不跳步，高潮与射精时机完全交由玩家指令决定。',
  [IDS.nsfwWords]: '禁用医学术语、网文套词（如肉刃/花穴）、翻白眼痉挛等模板反应及对性器官的生硬比喻。',
  [IDS.outputSummary]: '每次正文结束后附带 60–150 字短摘要，用于远层上下文压缩；与「总结设置」的后台世界书总结相互独立（开启此项后后台总结建议选 50/10）。若改用外部总结插件，可按插件要求关闭此项。',
  [IDS.narration]: '固定正文的叙述人称与代词指代；关闭开关则不额外限定人称。',
  [IDS.multiView]: '合适时可切镜展示玩家不在场的其他场景与人物动向，呈现群像世界，但角色间不会自动串通信息。',
  [IDS.recap]: '写作前先梳理记忆与历史中与本轮相关的事实、约定和未完事项，减少长对话中的遗忘与吃设定。',
  [IDS.selfCheck]: '写作前自查前文与变量是否违背规则，并列出本轮需要纠正的地方。',
  [IDS.bodyPool]: '身材未写明的角色按体型池取定，比例可在下方调整。',
  [IDS.sceneInfo]: '正文前输出一行时间、地点与天气栏。',
  [IDS.eventChain]: '配合世界书事件链使用；此处只切换预设条目。',
  [IDS.actionOptions]: '正文后给出以用户视角出发的行动建议。',
  [IDS.storyOutlineOptions]: '正文后给出指导下一轮走向的叙事大纲选项。',
  '841a5af6-4c0b-4e4e-8ce7-f79a4499fad3': '停留在当前场景细写言行互动与直接后果，不主动跳时、转场或插入新事件，适合细品当下。',
  '13082ca7-3935-4c4f-b47d-e0476331b5b0': '兼顾当下互动与节奏推进，略过重复等待与赶路并自然过渡，必要时引入有因果的新变化，适合常规游玩。',
  '2a8c05c6-7780-467a-9e43-fbdc44b2f5e9': '压缩过渡、略过等待赶路与平淡日常，聚焦关键抉择与局势变化快速推进。',
  '5296c1fd-da3b-4d55-9fca-3e8f8dff46b8': '把你的输入当作剧情大纲按顺序展开为正文，补足场景过渡、角色回应与直接后果，不另加主线事件。',
  '6691f61f-7fc0-4d79-8c04-f6167eeab395': '允许按人设与既有意图自然续写玩家角色的日常台词和反应，但不代作重大或不可逆决定。',
  '0354ab2d-2cc8-40cf-ad23-6a70455efec3': '严格禁止替玩家角色新增台词、心理或自主动作，需要你拿主意时自动停在选择前。',
  '2670f668-f6dc-4380-80cd-822320607e7b': '将你输入的台词、想法与动作按原顺序自然融入正文，读起来像连贯完整的小说。',
  '4ebb1755-ee24-496d-8d62-52a61a930ad2': '不再重述你刚输入的台词、心理与动作，直接从外界反应和后续变化接着往下写。',
  '500cd665-3383-4560-832d-900da674c50f': '以具体的动作或环境事实干净收尾，不做总结升华、强行转折，也不在句末抛问题催促抉择。',
  '87053b89-8f2f-4f4d-9096-9c750ecc4e27': '固定以在场其他角色的言行或环境事实收尾，不做总结升华或结尾反问，方便接着回应场面。',
  '928d98d6-2128-4f9d-8406-440fa2d70f87': '总开关：启用基础表达规则及已勾选的细则。',
};
export const DESCRIPTION_KEYS = ['description', ...Object.keys(numericDefaults), 'body', 'thinking'];

export function descriptionFields(id) {
  if (id === IDS.dialogue) return ['dialogueRatio', 'dialogueRounds'].map(key => ({key, label: FIELD_DEFINITIONS[key].label}));
  if (id === IDS.outputLength) return [
    ...['body', 'thinking'].map(key => ({key, label: LANGUAGE_DEFINITIONS[key].label})),
    ...['hanzi', 'combatRounds'].map(key => ({key, label: FIELD_DEFINITIONS[key].label})),
  ];
  return [{key: 'description', label: '条目简介'}];
}

export function promptDescription(prompt, key = 'description') {
  const ui = prompt?.extra?.destined_ui;
  // Missing means inherit; an explicitly empty string hides the description.
  if (Object.hasOwn(ui?.descriptions ?? {}, key) && typeof ui.descriptions[key] === 'string') return ui.descriptions[key];
  if (key === 'description') return (typeof ui?.description==='string'?ui.description:'') || promptDefaults[prompt?.id] || '';
  return numericDefaults[key] ?? LANGUAGE_DEFINITIONS[key]?.description ?? '';
}

export function descriptionSnapshot(prompt) {
  return Object.fromEntries(descriptionFields(prompt?.id).map(({key}) => [key, promptDescription(prompt, key)]));
}
