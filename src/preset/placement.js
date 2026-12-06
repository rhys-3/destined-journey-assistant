// Dependencies use live accessors so asynchronous operations share the current state.
import { promptDescription } from './descriptions.js';
import { NSFW_GROUP, NSFW_EXTRA, INPUT_OPTIONS_GROUP, normalizeBlockId } from './definitions.js';

export function createPlacement(ctx) {
  function migrateAuthorLayout(value) {
    const layout = ctx.clone(value);
    if (layout?.version !== 1 || !Array.isArray(layout.pages) || !Array.isArray(layout.blocks)) return layout;
    const move = layout.blocks.filter(block => block.page === 'style' && ((block.id === 'preference' && ['长期叙事偏好', '全局设定'].includes(block.label)) || (block.id === 'user-additional' && block.label === '用户附加设定')));
    if (move.length && !layout.pages.some(page => page.id === 'custom-settings')) {
      const pages = [...layout.pages].sort((a, b) => a.order - b.order);
      const after = pages.findIndex(page => page.id === 'daily');
      pages.splice(after + 1, 0, { id: 'custom-settings', label: '自定义设定', order: 0, hidden: false });
      pages.forEach((page, order) => { page.order = order; });
      layout.pages = pages;
    }
    for (const block of move) block.page = 'custom-settings';
    const style = layout.pages.find(page => page.id === 'style');
    if (style?.label === '文风与偏好') style.label = '文风与表达';
    const preference = layout.blocks.find(block => block.id === 'preference');
    if (preference?.label === '长期叙事偏好') preference.label = '全局设定';
    const adult = layout.blocks.find(block => normalizeBlockId(block.id) === NSFW_GROUP);
    if (adult) {
      if (adult.id !== NSFW_GROUP) { adult.id = NSFW_GROUP; adult.label = 'NSFW模式'; }
      else if (adult.label === '成人内容适配' || adult.label === '成人模式') adult.label = 'NSFW模式';
    }
    if (adult && !layout.blocks.some(block => normalizeBlockId(block.id) === NSFW_EXTRA)) {
      layout.blocks.splice(layout.blocks.indexOf(adult) + 1, 0, {
        id: NSFW_EXTRA, page: adult.page, label: 'NSFW可选', kind: 'toggles',
        order: adult.order + 0.5, hidden: false, allowNone: false, defaultId: '',
      });
    }
    for (const block of layout.blocks) if (block.id === 'adult-extra') block.id = NSFW_EXTRA;
    if (!layout.blocks.some(block => block.id === INPUT_OPTIONS_GROUP)) {
      const afterBody = layout.blocks.find(block => block.id === 'after-body');
      const index = afterBody ? layout.blocks.indexOf(afterBody) : layout.blocks.length;
      layout.blocks.splice(index, 0, {
        id: INPUT_OPTIONS_GROUP,
        page: afterBody?.page ?? 'daily',
        label: '输入选项',
        kind: 'single',
        order: afterBody ? afterBody.order - 0.5 : 9.5,
        hidden: false,
        allowNone: true,
        defaultId: '',
      });
    }
    layout.blocks = layout.blocks.filter(block => block.id !== 'cache' || block.kind !== 'builtin');
    // v4 placed discussion-only prompt controls on their own page. v5 keeps
    // the native switch hidden and folds the actual prompt contracts back into
    // the shared model/native entries. Preserve user-created blocks by moving
    // them to the ordinary tools page before removing that retired page.
    const retiredPage = layout.pages.some(page => page.id === 'discussion');
    if (retiredPage) {
      layout.blocks = layout.blocks.filter(block => block.id !== 'discussion-prompts');
      for (const block of layout.blocks) if (block.page === 'discussion') block.page = 'tools';
      layout.pages = layout.pages.filter(page => page.id !== 'discussion');
    }
    const afterBody = layout.blocks.find(block => block.id === 'after-body');
    if (afterBody && afterBody.page === 'daily' && afterBody.label === '正文后附加内容') {
      afterBody.label = '回复摘要';
      const variableBlock = layout.blocks.find(block => block.id === 'variable' && block.page === 'daily');
      const replyBlock = layout.blocks.find(block => block.id === 'reply' && block.page === 'daily');
      if (variableBlock && replyBlock && afterBody.order > replyBlock.order) {
        afterBody.order = (variableBlock.order + replyBlock.order) / 2;
      }
    }
    return layout;
  }

  function defaultAuthorLayout() {
    const pages = [['daily', '日常调整'], ['custom-settings', '自定义设定'], ['style', '文风与表达'], ['tools', '模型与工具']].map(([id, label], order) => ({ id, label, order, hidden: false }));
    const definitions = [
      ['variable', 'daily', '变量处理模式', 'builtin'], ['after-body', 'daily', '回复摘要', 'toggles'],
      ['reply', 'daily', '回复篇幅与对话', 'builtin'],
      ['plot-pace', 'daily', '剧情推进', 'single'], ['person', 'daily', '叙事人称', 'builtin'],
      ['actor-control', 'daily', '抢话控制', 'single'], ['retelling', 'daily', '输入转述', 'single'],
      ['ending', 'daily', '结尾方式', 'single'], ['narrative-extra', 'daily', '叙事增强', 'toggles'],
      ['event-chain', 'daily', '配合世界书事件链', 'builtin'], ['input-options', 'daily', '输入选项', 'single'],
      ['base-tone', 'style', '基调', 'single'], ['main-style', 'style', '主文风', 'single'],
      ['style-extra', 'style', '风格增强', 'toggles'], ['beautify', 'style', '美化', 'toggles'],
      ['preference', 'custom-settings', '全局设定', 'builtin'], ['user-additional', 'custom-settings', '用户附加设定', 'builtin'],
      ['nsfw-mode', 'style', 'NSFW模式', 'single'], ['nsfw-extra', 'style', 'NSFW可选', 'toggles'],
      ['content-extra', 'style', '内容偏好与表达约束', 'toggles'],
      ['models', 'tools', '模型与连接', 'builtin'], ['streaming', 'tools', '流式输出', 'builtin'],
      ['helpers', 'tools', '回复辅助', 'toggles'],
      ['entry-points', 'tools', '设置入口', 'builtin'], ['unclassified', 'tools', '未分类条目', 'toggles'],
    ];
    return {
    version: 1,
    pages,
    blocks: definitions.map(([id,
    page,
    label,
    kind],
    order) => ({ id,
    page,
    label,
    kind,
    order,
    hidden: false,
    allowNone: id === INPUT_OPTIONS_GROUP,
    defaultId: ctx.DEFAULT_GROUP_OPTION_IDS[id] ?? '' })),
    trash: []
  };
  }

  function validateAuthorLayout(value) {
    value = migrateAuthorLayout(value);
    ctx.assertData(ctx.plainObject(value) && value.version === 1, '不支持的作者布局版本');
    ctx.assertData(Array.isArray(value.pages) && value.pages.length <= 40 && Array.isArray(value.blocks) && value.blocks.length <= 200, '页面或板块数量无效');
    const base = defaultAuthorLayout();
    const ids = new Set();
    const text = (v, max = 100) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
    const common = item => {
      ctx.assertData(ctx.plainObject(item) && text(item.id) && /^[a-zA-Z0-9:_-]+$/u.test(item.id) && !['__proto__','constructor','prototype','advanced','author','configurations','settings','hidden','guide'].includes(item.id) && !ids.has(item.id), '页面或板块 ID 无效或重复');
      ids.add(item.id);
      ctx.assertData(text(item.label) && Number.isFinite(item.order) && typeof item.hidden === 'boolean', '页面或板块名称、顺序或隐藏状态无效');
      return { id: item.id, label: item.label.trim(), order: item.order, hidden: item.hidden };
    };
    const pages = value.pages.map(common);
    ctx.assertData(pages.some(p => !p.hidden), '至少保留一个可见页面');
    // Separate namespaces allow a page and a block to share a legacy identifier.
    ids.clear();
    const blocks = value.blocks.map(item => {
      const result = common(item);
      ctx.assertData(pages.some(p => p.id === item.page) && ['builtin','toggles','single'].includes(item.kind), '板块页面或类型无效');
      const original = base.blocks.find(b => b.id === item.id);
      ctx.assertData(item.kind !== 'builtin' || original?.kind === 'builtin', '不能创建未知的专用控件');
      ctx.assertData(!original || original.kind === item.kind, '不能改变内置板块类型');
      ctx.assertData(typeof item.allowNone === 'boolean' && typeof item.defaultId === 'string', '单选组设置无效');
      return { ...result, page: item.page, kind: item.kind, allowNone: item.allowNone, defaultId: item.defaultId };
    });
    // Current presets may omit the retired content-preference section; old layouts still load.
    for (const block of base.blocks) if(block.id!=='content-extra') ctx.assertData(blocks.some(b => b.id === block.id), '内置板块可以隐藏，不能删除：' + block.label);
    ctx.assertData(Array.isArray(value.trash ?? []) && (value.trash ?? []).length <= 100, '回收站最多保留 100 项，请先清理');
    const trashIds = new Set();
    const trash = (value.trash ?? []).map(item => {
      ctx.assertData(ctx.plainObject(item) && typeof item.included === 'boolean' && Number.isSafeInteger(item.ordinal) && item.ordinal >= 1 && typeof item.deletedAt === 'string', '回收站记录无效');
      const prompt = ctx.snapshotPrompt(item.prompt);
      ctx.assertData(!trashIds.has(prompt.id), '回收站包含重复条目'); trashIds.add(prompt.id);
      return { prompt, included: item.included, ordinal: item.ordinal, deletedAt: item.deletedAt };
    });
    return { version: 1, pages, blocks, trash };
  }

  function authorLayout(preset = ctx.state.preset) {
    try { return preset?.extensions?.destined_author ? validateAuthorLayout(preset.extensions.destined_author) : defaultAuthorLayout(); }
    catch { return defaultAuthorLayout(); } // Read-only fallback; mutations below reject malformed source data.
  }

  function ensureDiscussionAuthorLayout(preset) {
    if (!preset?.extensions?.destined_author) return;
    preset.extensions.destined_author = validateAuthorLayout(preset.extensions.destined_author);
  }

  function authorDependency(prompt) {
    if (!prompt) return '';
    if (ctx.PROTECTED_IDS.has(prompt.id)) return '基础结构依赖：必须保留并启用，可编辑正文；动态占位符正文由酒馆填入。';
    if (Object.values(ctx.BUILTIN_MODEL_ADAPTERS).some(a => [...a.ids, ...a.tails].includes(prompt.id))) return '内置模型适配依赖：通过模型控件切换，不能单独删除。';
    if (ctx.MODEL_IDS?.has(prompt.id)) return '自定义模型依赖：请在模型与工具中删除整套模型。';
    if (ctx.GROUPS['variable-mode'].options.some(([id]) => id === prompt.id)) return '变量模式依赖：通过变量模式控件切换。';
    if ([ctx.IDS.dialogue, ctx.IDS.outputLength, ctx.IDS.narration, ctx.IDS.globalPreference, ctx.IDS.userAdditional].includes(prompt.id)) return '数值或文本控件依赖：请保留条目与受管短宏；可以调整显示位置或不显示。';
    if (['main','nsfw','jailbreak','enhanceDefinitions'].includes(prompt.id)) return '酒馆内置条目：可编辑，不能在这里删除。';
    return '';
  }

  function legacyAuthorBlock(prompt) {
    if (ctx.PROTECTED_IDS.has(prompt.id)) return 'hidden';
    if (ctx.MODEL_IDS.has(prompt.id)) return 'models';
    if (ctx.ID_TO_GROUP.has(prompt.id)) return ctx.ID_TO_GROUP.get(prompt.id) === 'variable-mode' ? 'variable' : ctx.ID_TO_GROUP.get(prompt.id);
    const special = { [ctx.IDS.dialogue]: 'reply', [ctx.IDS.outputLength]: 'reply', [ctx.IDS.narration]: 'person', [ctx.IDS.globalPreference]: 'preference', [ctx.IDS.userAdditional]: 'user-additional', [ctx.IDS.eventChain]: 'event-chain', [ctx.IDS.resetCache]: 'hidden', [ctx.IDS.antiEmpty]: 'hidden' };
    if (special[prompt.id]) return special[prompt.id];
    if ([ctx.IDS.nsfwSfw, ctx.IDS.nsfwPace, ctx.IDS.nsfwWords].includes(prompt.id)) return NSFW_EXTRA;
    if (ctx.AFTER_BODY_IDS.includes(prompt.id)) return 'after-body';
    if (ctx.BEAUTIFY_IDS.includes(prompt.id)) return 'beautify';
    for (const [section, list] of Object.entries(ctx.CURATED_TOGGLES)) if (list.includes(prompt.id)) return { narrative:'narrative-extra', style:'style-extra', content:'content-extra', system:'helpers' }[section];
    const meta = ctx.inferPromptMeta(prompt);
    if (meta.control === 'single-option' && Object.hasOwn(ctx.GROUPS, meta.group) && meta.group !== 'variable-mode') return meta.group;
    return 'unclassified';
  }

  function placementEntry(prompt, preset = ctx.state.preset) {
    const meta = prompt?.extra?.destined_ui;
    let original = prompt ? legacyAuthorBlock(prompt) : 'unclassified';
    if(prompt&&original==='unclassified')original=inferNativePlacement(prompt,preset).block;
    let block = [2,3].includes(meta?.version) ? normalizeBlockId(meta.block) : original;
    // Keep custom content from the retired discussion page reachable through
    // the standard native-entry area. Its text stays untouched until edited.
    if (block === 'discussion-prompts') block = 'unclassified';
    if (block !== 'hidden' && !authorLayout(preset).blocks.some(b=>b.id===block)) block='unclassified';
    return {
    block,
    order: Number.isFinite(meta?.order) && [2,3].includes(meta.version) ? meta.order : 1000,
    label: typeof meta?.label==='string'?meta.label:'',
    description:typeof meta?.description==='string'?meta.description:''
  };
  }

  function placementMembers(block, preset=ctx.state.preset) {
    return (preset?.prompts??[]).filter(p=>placementEntry(p,preset).block===block);
  }

  function placementSnapshot(preset,id) {
    const prompt=ctx.findEditorPrompt(preset,id), entry=placementEntry(prompt,preset);
    const members=placementMembers(entry.block,preset);
    const index=members.findIndex(p=>p.id===id);
    return {block:entry.block,before:index<0?'':members[index+1]?.id??''};
  }

  function writePlacement(prompt,block,order,preset) {
    ctx.assertData(block==='hidden'||authorLayout(preset).blocks.some(b=>b.id===block),'所选板块已不存在，请重新选择');
    const group=ctx.getPromptGroupId(prompt,preset), previous=prompt.extra?.destined_ui??{};
    prompt.extra??={};
    prompt.extra.destined_ui={version:3,block,order,group:group??'',label:previous.label??'',description:previous.description??'',...(previous.descriptions?{descriptions:ctx.clone(previous.descriptions)}:{}),...(previous.created_by?{created_by:previous.created_by}:{})};
  }

  function inferNativePlacement(prompt,preset) {
    const list=preset?.prompts??[],index=list.findIndex(p=>p.id===prompt.id);
    const fallback={block:'unclassified',group:null};
    if(index<0)return fallback;
    const anchor=p=>{
      if(p.id==='3201a47c-47a4-4120-9360-445b4a399c14')return {block:'base-tone',group:'base-tone'};
      if(p.id==='a1acb123-3786-41d4-9287-ff3499d7895a')return {block:'event-chain',group:null};
      const meta=p.extra?.destined_ui;
      const block=[2,3].includes(meta?.version)?meta.block:legacyAuthorBlock(p);
      if(block==='hidden'||block==='models'||ctx.PROTECTED_IDS.has(p.id)||ctx.MODEL_IDS.has(p.id))return fallback;
      if(block==='unclassified'&&!meta)return null;
      const inferred=ctx.inferPromptMeta(p);
      const group=meta?.version===3?meta.group||null:meta?.version===2?authorLayout(preset).blocks.find(b=>b.id===block)?.kind==='single'?block:null:ctx.ID_TO_GROUP.get(p.id)??(inferred.control==='single-option'?inferred.group:null);
      return {block,group:group==='variable-mode'?null:group};
    };
    for(let i=index-1;i>=0;i--){const result=anchor(list[i]);if(result)return result;}
    // At the beginning of the list, use the first following recognizable entry.
    for(let i=index+1;i<list.length;i++){const result=anchor(list[i]);if(result)return result;}
    return fallback;
  }

  function nativePlacementIndex(preset,block,before,id) {
    const list=preset.prompts.filter(p=>p.id!==id);
    if(before){
      const index=list.findIndex(p=>p.id===before);
      ctx.assertData(index>=0&&placementEntry(list[index],preset).block===block,'目标条目已移动或删除，请重新载入');
      return index;
    }
    const members=placementMembers(block,preset).filter(p=>p.id!==id);
    if(members.length)return list.findIndex(p=>p.id===members.at(-1).id)+1;
    // Empty sections reuse the closest surviving section on the same page.
    const blocks=authorLayout(preset).blocks,home=blocks.find(b=>b.id===block);
    if(home&&block!=='hidden'&&block!=='unclassified'){
      const siblings=blocks.filter(b=>b.page===home.page).sort((a,b)=>Math.abs(a.order-home.order)-Math.abs(b.order-home.order));
      for(const sibling of siblings){
        const candidates=list.filter(p=>placementEntry(p,preset).block===sibling.id&&!ctx.PROTECTED_IDS.has(p.id)&&!ctx.MODEL_IDS.has(p.id));
        if(candidates.length)return sibling.order<home.order?list.indexOf(candidates.at(-1))+1:list.indexOf(candidates[0]);
      }
    }
    return list.length;
  }

  function savePlacement(preset,prompt,entry,move=true) {
    const group=ctx.getPromptGroupId(prompt,preset);
    const included=preset.prompts.some(p=>p.id===prompt.id);
    const index=entry.block!=='hidden'&&move?nativePlacementIndex(preset,entry.block,entry.before,prompt.id):-1;
    writePlacement(prompt,entry.block,0,preset);prompt.extra.destined_ui.group=group??'';
    if(included&&index>=0){preset.prompts=preset.prompts.filter(p=>p.id!==prompt.id);preset.prompts.splice(index,0,prompt);}
  }

  function renderPlacementFields(editor,locked) {
    const value=editor.draft.authorUi,layout=authorLayout(),attr=locked?'disabled':'';
    const options=layout.pages.slice().sort((a,b)=>a.order-b.order).map(page=>`<optgroup label="${ctx.escapeHtml(page.label)}${page.hidden?'（页面已隐藏）':''}">${layout.blocks.filter(b=>b.page===page.id).sort((a,b)=>a.order-b.order).map(b=>`<option value="${ctx.escapeHtml(b.id)}" ${b.id===value.block?'selected':''}>${ctx.escapeHtml(b.label)}${b.hidden?'（板块已隐藏）':''}</option>`).join('')}</optgroup>`).join('');
    const others=placementMembers(value.block).filter(p=>p.id!==editor.id);
    return `<div class="placement-fields"><label class="field-label"><span>显示在哪个板块</span><select data-action="placement-field" data-field="block" ${attr}><option value="hidden" ${value.block==='hidden'?'selected':''}>不在设置页显示</option>${options}</select></label><label class="field-label"><span>板块内的位置</span><select data-action="placement-field" data-field="before" ${locked||value.block==='hidden'?'disabled':''}><option value="">放在最后</option>${others.map(p=>`<option value="${ctx.escapeHtml(p.id)}" ${p.id===value.before?'selected':''}>在「${ctx.escapeHtml(p.name)}」前面</option>`).join('')}</select></label><p class="subtle">位置会同步到原生发送列表。选择“不显示”只隐藏界面，开关与原有单选关系保持不变。</p></div>`;
  }

  function setPlacementField(field,value) {
    const editor=ctx.state.promptEditor;
    if(!editor||!ctx.state.editorUnlocked||editor.saving||editor.contextChanged)return;
    const expressionMaster=!editor.id&&field==='block'&&['expression-constraints','expression-planning'].includes(value)?placementMembers(value).find(p=>p.id==='928d98d6-2128-4f9d-8406-440fa2d70f87'):null;
    ctx.setEditorField('authorUi',{...editor.draft.authorUi,[field]:value,...(field==='block'?{before:expressionMaster?.id??''}:{})});
    if(!editor.id&&field==='block'){
      const special=['hidden','base-tone','main-style'].includes(value);
      if(special)editor.draft.controlType='toggle';
      else if(!editor.controlTypeChosen)editor.draft.controlType=authorLayout().blocks.find(b=>b.id===value)?.kind==='single'?'single':'toggle';
    }
    editor.placementRequested=true;
    if(!editor.id)editor.draft.ordinal=nativePlacementIndex(ctx.state.preset,editor.draft.authorUi.block,editor.draft.authorUi.before,'')+1;
    editor.dirty=JSON.stringify(editor.draft)!==JSON.stringify(editor.initialDraft??editor.base);
    ctx.renderStyleEditorLayer();
  }

  function renderPlacementNavigation() {
    const pages=authorLayout().pages.filter(p=>!p.hidden).sort((a,b)=>a.order-b.order);
    return [...pages,{id:'summary',label:'总结设置'},{id:'settings',label:'设置'},{id:'guide',label:'使用指南'}].map((p,index)=>`<button type="button" data-action="tab" data-tab="${ctx.escapeHtml(p.id)}" class="${ctx.state.activeTab===p.id?'active':''}" aria-current="${ctx.state.activeTab===p.id?'page':'false'}"><span class="nav-index" aria-hidden="true">${String(index+1).padStart(2,'0')}</span><strong>${ctx.escapeHtml(p.label)}</strong></button>`).join('');
  }

  function placementEdit(prompt) {
    if(!ctx.state.editorUnlocked)return '';
    return `<button type="button" class="text-button placement-edit" data-action="entry-edit" data-id="${ctx.escapeHtml(prompt.id)}" aria-label="编辑 ${ctx.escapeHtml(prompt.name)}" title="编辑内容与显示位置">编辑</button>`;
  }

  function renderPlacedPrompt(prompt, options = {}) {
    const meta=placementEntry(prompt),title=meta.label||(prompt.id===ctx.IDS.outputSummary&&ctx.normalizeName(prompt.name)==='回复摘要'?'是否开启摘要':prompt.name),group=ctx.getPromptGroupId(prompt);
    const description=promptDescription(prompt);
    const edit=placementEdit(prompt);
    if(prompt.id===ctx.IDS.dialogue||prompt.id===ctx.IDS.outputLength){
      const keys=prompt.id===ctx.IDS.dialogue?ctx.MANAGED_CONTROLS.dialogue:ctx.MANAGED_CONTROLS.length;
      const languageKeys=ctx.MANAGED_CONTROLS.languages;
      const languages=prompt.id===ctx.IDS.outputLength&&languageKeys.length?'<div class="language-grid">'+languageKeys.map(ctx.renderLanguageControl).join('')+'</div>':'';
      return '<div class="placed-fields" data-placement-id="'+ctx.escapeHtml(prompt.id)+'">'+(edit?'<div class="numeric-edit">'+edit+'</div>':'')+languages+'<div class="field-grid">'+keys.map(ctx.renderNumericControl).join('')+'</div></div>';
    }
    let control='',content='';
    if(group===NSFW_GROUP&&normalizeBlockId(meta.block)===NSFW_GROUP)return `<article class="placed-choice" data-placement-id="${ctx.escapeHtml(prompt.id)}"><button type="button" data-action="group" data-group="${NSFW_GROUP}" data-value="${ctx.escapeHtml(prompt.id)}" aria-pressed="${prompt.enabled}" class="${prompt.enabled?'selected':''}"><strong>${ctx.escapeHtml(title)}</strong>${description?`<small>${ctx.escapeHtml(description)}</small>`:''}</button>${edit}</article>`;
    if(ctx.PROTECTED_IDS.has(prompt.id))control='<span class="badge">必需</span>';
    else if(ctx.MODEL_IDS.has(prompt.id)||group==='variable-mode')control='<span class="badge">联动管理</span>';
    else if(group)return '<article class="placed-choice" data-placement-id="'+ctx.escapeHtml(prompt.id)+'">'+ctx.choiceButton('group',prompt.id,title,prompt.enabled,false,group)+edit+(description?'<small class="entry-description">'+ctx.escapeHtml(description)+'</small>':'')+'</article>';
    else control=ctx.toggleHtml('prompt:'+prompt.id,prompt.enabled,options.disabled===true);
    if(prompt.id===ctx.IDS.narration)content='<div class="segmented">'+[['first','第一人称'],['second','第二人称'],['third','第三人称']].map(([v,l])=>ctx.choiceButton('person',v,l,ctx.state.config.managed_values.narration_person===v,!ctx.hasManagedMacro(ctx.IDS.narration,ctx.MANAGED_MACROS.narrationPerson)||!ctx.hasManagedMacro(ctx.IDS.narration,ctx.MANAGED_MACROS.narrationRequirement))).join('')+'</div>';
    else if(prompt.id===ctx.IDS.globalPreference)content=ctx.renderSettingList('global_settings');
    else if(prompt.id===ctx.IDS.userAdditional)content=ctx.renderSettingList('user_additional_settings');
    else if(prompt.id===ctx.IDS.bodyPool&&prompt.enabled)content=ctx.renderBodyPoolControls();
    return '<article class="placed-prompt '+(content?'placed-wide':'')+'" data-placement-id="'+ctx.escapeHtml(prompt.id)+'"><div class="placed-head"><div class="placed-label"><strong>'+ctx.escapeHtml(title)+'</strong>'+(description?'<small>'+ctx.escapeHtml(description)+'</small>':'')+'</div><div class="placed-actions">'+control+edit+'</div></div>'+content+'</article>';
  }

  function renderPlacementBlock(block) {
    if(block.hidden)return '';
    let prompts=placementMembers(block.id).filter(prompt => prompt.id !== ctx.IDS.resetCache);
    let dedicated='';
    if(block.id==='variable'){
      if(prompts.some(p=>ctx.getPromptGroupId(p)==='variable-mode'))dedicated=`<div class="variable-slot">${ctx.renderVariablePanel()}</div>`;
      prompts=prompts.filter(p=>ctx.getPromptGroupId(p)!=='variable-mode');
    }
    if(block.id==='models'){dedicated=ctx.renderModelTab();prompts=prompts.filter(p=>!ctx.MODEL_IDS.has(p.id));}
    if(block.id==='streaming')dedicated=`<article class="card streaming-card"><div class="card-title"><div><h4>流式输出</h4><p>建议保持开启；搭配工具输出或反代「假流式」模型时必须开启。</p></div>${ctx.toggleHtml('streaming',ctx.state.preset.settings.should_stream===true)}</div></article>`;
    if(block.id==='entry-points')dedicated=ctx.renderEntryPointSettings();
    const style=['base-tone','main-style'].includes(block.id);
    if(!dedicated&&!prompts.length&&!style&&!ctx.state.editorUnlocked)return '';
    const canAddEntry = !['models', 'streaming', 'entry-points'].includes(block.id);
    const add=!ctx.state.editorUnlocked||!canAddEntry?'':style?`<button class="text-button" data-action="new-style" data-group="${block.id}">＋ 新增${block.id==='base-tone'?'基调':'主文风'}</button>`:`<button class="text-button" data-action="entry-new-here" data-block="${ctx.escapeHtml(block.id)}">＋ 新增条目</button>`;
    const expressionMaster=['expression-constraints','expression-planning'].includes(block.id)&&prompts.find(p=>p.id==='928d98d6-2128-4f9d-8406-440fa2d70f87');
    if(expressionMaster){
      const children=prompts.filter(p=>p!==expressionMaster);
      const disabled=!expressionMaster.enabled;
      // Presentation order does not move the variable writers behind their reader.
      return `<section class="placement-section" data-placement-block="${ctx.escapeHtml(block.id)}" data-anchor="${ctx.escapeHtml(block.id)}"><div class="card-title"><h4>${ctx.escapeHtml(block.label)}</h4>${add}</div><div class="expression-master">${renderPlacedPrompt(expressionMaster)}</div>${children.length?`<fieldset class="expression-options" aria-describedby="expression-help" ${disabled?'disabled':''}><legend>可选细则</legend><p id="expression-help">${disabled?'表达约束已关闭，以下选择保留但不生效。':'以下细则随表达约束一同生效。'}</p><div class="placement-list">${children.map(p=>renderPlacedPrompt(p,{disabled})).join('')}</div></fieldset>`:''}</section>`;
    }
    const nsfwClass = block.id === NSFW_GROUP ? ' nsfw-modes' : block.id === NSFW_EXTRA ? ' nsfw-options' : '';
    const label = block.id === NSFW_EXTRA && ['成人可选描写','附加描写'].includes(block.label) ? 'NSFW可选' : block.label;
    const allowNoneChoices = block.kind === 'single' && block.allowNone ? prompts.filter(p => ctx.getPromptGroupId(p) === block.id) : [];
    const noneSelected = allowNoneChoices.length > 0 && allowNoneChoices.every(p => !p.enabled);
    const hasConflict = allowNoneChoices.filter(p => p.enabled).length > 1;
    const noneCard = allowNoneChoices.length > 0
      ? `<article class="placed-choice placed-choice-none" data-placement-none="${ctx.escapeHtml(block.id)}">${ctx.choiceButton('group', '', '关闭', noneSelected, false, block.id)}${block.id === INPUT_OPTIONS_GROUP ? '<small class="entry-description">不在正文后生成输入选项。</small>' : ''}</article>`
      : '';
    const optionCount = (noneCard ? 1 : 0) + prompts.length;
    const listClass = block.id === INPUT_OPTIONS_GROUP ? 'placement-list input-options-list' : 'placement-list';
    const listAttr = block.id === INPUT_OPTIONS_GROUP ? ` data-option-count="${optionCount}"` : '';
    const help = block.id === NSFW_GROUP
      ? '选择一种模式，切换后自动保存。'
      : block.id === NSFW_EXTRA
        ? '各项独立开关，切换模式时保留选择。'
        : block.id === 'base-tone'
          ? (ctx.state.editorUnlocked
            ? '点击右上角「＋ 新增基调」即可添加，直接写规则正文，保存时自动包裹 <base_tone> 标签。'
            : '单选，决定整体叙述方式。想新增或修改自定义基调，打开顶部「编辑模式」即可操作，无需手写 XML 标签。')
          : block.id === 'main-style'
            ? (ctx.state.editorUnlocked
              ? '点击右上角「＋ 新增主文风」即可添加，直接写规则正文，保存时自动包裹 <main_writing_style> 标签。'
              : '单选，决定题材笔调。想新增或修改自定义主文风，打开顶部「编辑模式」即可操作，无需手写 XML 标签。')
            : hasConflict
              ? '当前同时启用了多个选项，点击下方任一项即可恢复单选。'
              : '';
    return `<section class="placement-section${nsfwClass}" data-placement-block="${ctx.escapeHtml(block.id)}" data-anchor="${ctx.escapeHtml(block.id)}"><div class="card-title"><h4>${ctx.escapeHtml(label)}</h4>${add}</div>${help?`<p class="nsfw-section-help">${ctx.escapeHtml(help)}</p>`:''}${dedicated}${prompts.length?`<div class="${listClass}"${listAttr}>${noneCard}${prompts.map(renderPlacedPrompt).join('')}</div>`:''}</section>`;
  }

  function nsfwSelectionSummary(includeExtras) {
    const selected = ctx.getGroupOptions(NSFW_GROUP).map(([id]) => ctx.getPrompt(ctx.state.preset, id)).filter(p => p.enabled);
    const title = selected.length === 1
      ? placementEntry(selected[0]).label || ctx.GROUPS[NSFW_GROUP].options.find(([id]) => id === selected[0].id)?.[1] || selected[0].name
      : selected.length ? '已选多个模式，请重新选择' : '请选择模式';
    if (!includeExtras) return title;
    const extra = placementMembers(NSFW_EXTRA);
    return `${title} · 附加描写 ${extra.filter(p => p.enabled).length}/${extra.length}`;
  }

  function refreshNsfwSummary() {
    const mode = ctx.shadow?.querySelector(`[data-disclosure="${NSFW_GROUP}"]`);
    const summary = mode?.querySelector('summary small');
    if (summary) summary.textContent = nsfwSelectionSummary(!!mode.querySelector('.nsfw-options'));
    const extraSummary = ctx.shadow?.querySelector(`[data-disclosure="${NSFW_EXTRA}"] summary small`);
    if (extraSummary) {
      const extra = placementMembers(NSFW_EXTRA);
      extraSummary.textContent = `已开启 ${extra.filter(p => p.enabled).length}/${extra.length}`;
    }
  }

  function renderPlacementPage(pageId) {
    const layout=authorLayout(),page=layout.pages.find(p=>p.id===pageId);
    if(!page)return '';
    let html=ctx.renderSectionHeader(page.label,ctx.state.editorUnlocked?'编辑模式已开启 · 可点击条目右侧「编辑」修改正文与简介，或点板块右上角「＋ 新增条目」':'');
    if (pageId === 'custom-settings') html += ctx.renderCustomSettingsTransferCard();
    const blocks=layout.blocks.filter(b=>b.page===pageId&&b.id!=='entry-points'&&!b.hidden).sort((a,b)=>a.order-b.order);
    for(let index=0;index<blocks.length;index++){
      const block=blocks[index];
      let content=renderPlacementBlock(block);
      if(block.id===NSFW_GROUP&&content){
        const extra=blocks[index+1]&&normalizeBlockId(blocks[index+1].id)===NSFW_EXTRA?blocks[index+1]:null;
        const extraContent=extra?renderPlacementBlock(extra):'';
        if(extra){content+=extraContent;index++;}
        const title=['成人模式','成人内容适配','NSFW模式'].includes(block.label)?'NSFW内容':block.label;
        html+=ctx.renderFold(NSFW_GROUP,title,nsfwSelectionSummary(!!extraContent),`<div class="nsfw-content-panel">${content}</div>`);
      }else if(normalizeBlockId(block.id)===NSFW_EXTRA&&content){
        const extra=placementMembers(block.id);
        html+=ctx.renderFold(block.id,block.label,`已开启 ${extra.filter(p=>p.enabled).length}/${extra.length}`,content);
      }else html+=['content-extra','entry-points','helpers'].includes(block.id)&&content?ctx.renderFold(block.id==='content-extra'?'content-options':block.id,block.label,'按需展开',content):content;
    }
    return html;
  }

  function repairPlacementGroup(preset,groupId) {
    if(!groupId||groupId==='variable-mode')return;
    const options=ctx.getGroupOptions(groupId,preset).map(([id])=>ctx.getPrompt(preset,id));
    if(options.some(p=>p.enabled))return;
    const legacy=authorLayout(preset).blocks.find(b=>b.id===groupId);
    if(legacy?.allowNone)return;
    const fallback=options.find(p=>p.id===(legacy?.defaultId||ctx.DEFAULT_GROUP_OPTION_IDS[groupId]))??options[0];
    if(fallback)fallback.enabled=true;
  }

  async function editEntryAction(action) {
    const editor=ctx.state.promptEditor;
    if(!editor||!ctx.state.editorUnlocked||editor.saving||editor.contextChanged)return;
    if(editor.dirty){editor.message='请先保存修改，再'+(action==='entry-copy'?'复制':'删除')+'。';return ctx.renderStyleEditorLayer();}
    if(action==='entry-delete'&&authorDependency(ctx.findEditorPrompt(ctx.state.preset,editor.id))){editor.message=authorDependency(ctx.findEditorPrompt(ctx.state.preset,editor.id));return ctx.renderStyleEditorLayer();}
    if(action==='entry-delete'&&!await ctx.dialogs.confirm('删除这个条目？','删除条目'))return;
    if(ctx.state.promptEditor!==editor||editor.dirty||editor.saving||editor.contextChanged||!ctx.state.editorUnlocked)return;
    editor.saving=true;ctx.renderStyleEditorLayer();
    const presetName=editor.presetName,id=editor.id;let newId='';
    const task=ctx.saveChain.then(async()=>{
      ctx.assertData(getLoadedPresetName()===presetName&&ctx.state.promptEditor===editor&&ctx.state.editorUnlocked,'预设或编辑状态已变化');
      const latest=getPreset('in_use'),prompt=ctx.findEditorPrompt(latest,id);ctx.assertData(prompt,'条目已不存在');
      const expected=ctx.fingerprintPresetValue(latest);
      if(action==='entry-delete')ctx.assertData(!authorDependency(prompt),authorDependency(prompt));
      else ctx.assertData(!ctx.PLACEHOLDER_IDS.has(id),'动态占位符不能复制');
      newId=action==='entry-copy'?ctx.createPromptId():'';
      await ctx.commitPresetMutation(action==='entry-copy'?'复制条目':'删除条目',preset=>{
        const current=ctx.findEditorPrompt(preset,id),index=preset.prompts.findIndex(p=>p.id===id),group=ctx.getPromptGroupId(current,preset);
        if(action==='entry-copy'){
          const copy=ctx.snapshotPrompt(current);copy.id=newId;copy.name+=' · 副本';copy.enabled=false;
          // Copy content and display location, but do not inherit a model adapter identity.
          writePlacement(copy,placementEntry(current,preset).block,placementEntry(current,preset).order+0.5,preset);
          copy.extra.destined_ui.group=ctx.MODEL_IDS.has(id)||group==='variable-mode'?'':group??'';
          copy.extra.destined_ui.label='';
          if(index>=0)preset.prompts.splice(index+1,0,copy);else(preset.prompts_unused??=[]).push(copy);
        }else{
          preset.prompts=preset.prompts.filter(p=>p.id!==id);preset.prompts_unused=(preset.prompts_unused??[]).filter(p=>p.id!==id);
          repairPlacementGroup(preset,group);
          for(const b of preset.extensions?.destined_author?.blocks??[])if(b.defaultId===id)b.defaultId='';
        }
      },()=>getLoadedPresetName()===presetName&&ctx.state.promptEditor===editor&&ctx.state.editorUnlocked&&ctx.fingerprintPresetValue(getPreset('in_use'))===expected,true);
    });
    ctx.saveChain=task.catch(()=>{});
    try{await ctx.trackPresetOperation(task);ctx.state.promptEditor=null;ctx.renderActiveContent(true);if(newId)ctx.openPromptEditor(newId);}
    catch(error){editor.message=error.message;}
    finally{editor.saving=false;ctx.renderStyleEditorLayer();ctx.renderStatus();}
  }

  return {
    defaultAuthorLayout,
    validateAuthorLayout,
    authorLayout,
    ensureDiscussionAuthorLayout,
    authorDependency,
    legacyAuthorBlock,
    placementEntry,
    placementMembers,
    placementSnapshot,
    writePlacement,
    inferNativePlacement,
    nativePlacementIndex,
    savePlacement,
    renderPlacementFields,
    setPlacementField,
    renderPlacementNavigation,
    placementEdit,
    renderPlacedPrompt,
    renderPlacementBlock,
    renderPlacementPage,
    refreshNsfwSummary,
    repairPlacementGroup,
    editEntryAction
  };
}
