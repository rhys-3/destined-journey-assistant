(async () => {
const fs = require('node:fs');
const {spawn} = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const variableMerge = require('../helpers/tavern-variables.cjs').mergeTavernVariables.toString();
fs.mkdirSync('.ui-review',{recursive:true});
const modernLength = process.argv.includes('--modern-length');
const raw=JSON.parse(fs.readFileSync('tests/fixtures/preset.json','utf8'));
const convert=(p,enabled)=>({...p,id:p.identifier,enabled,role:p.role??'system',position:p.injection_position===1?{type:'in_chat',depth:p.injection_depth,order:p.injection_order}:{type:'relative'}});
const prompts=raw.prompt_order[0].order.map(o=>{const p=raw.prompts.find(p=>p.identifier===o.identifier);return p?convert(p,o.enabled):null}).filter(Boolean);
const preset={settings:{should_stream:raw.stream_openai},prompts,prompts_unused:raw.prompts.filter(p=>!prompts.some(q=>q.id===p.identifier)).map(p=>convert(p,p.enabled)),extensions:{}};
if (modernLength) {
  const outputLength = preset.prompts.find(prompt => prompt.id === '31f1341f-e48c-415e-b917-207d46ea5e77');
  assert(outputLength, 'Missing output-length fixture prompt');
  outputLength.content = outputLength.content
    .replace(/<length_control\b[^>]*>/u, '<length_control scene="non_combat" count_scope="narrative_and_dialogue">')
    .replace(/普通叙事与角色对白不少于<\|字数\|>个可见文字字符；不统计空白、HTML\/XML标签、代码，也不统计面板、美化组件及其内部文字、字段和数值。/u, '<|字数要求|>');
  assert(outputLength.content.includes('<|字数要求|>') && !/\bmin_characters=/u.test(outputLength.content), 'Modern fixture must use only the new length macro');
}
const script=fs.readFileSync('src/preset/assistant.js','utf8');
const marker='  try {\n    const version = await getTavernHelperVersion();';
assert(script.includes(marker));
let injected=script.slice(0,script.indexOf(marker))+`
  window.ui = { summary, captureCombined: captureConfiguration, captureConfiguration: capturePresetConfiguration, validateSnapshot: validatePresetSnapshot, validateLibrary, loadScriptConfig, emptyLibrary, rebuildModelRegistry, configLibrary, modelRegistry, getGeminiTail, geminiTailAvailable, setGeminiTail, setStreaming, detectModelAdapter, flushPendingSaves, addCustomModel, renameCustomModel, deleteCustomModel, setCustomTail, saveNamedConfiguration, renameConfiguration, deleteConfiguration, applyConfiguration, validateCombined: validateSnapshot, resetConfigurationLibrary, enqueueScriptConfigSave, reloadScriptConfig(){state.config=loadScriptConfig();savedScriptConfig=clone(state.config);rebuildModelRegistry();}, resolveBoundProfile, configurationIsDirty, runWorkspaceOperation, writeWorkspace, state, IDS, GROUPS, MODEL_ADAPTERS, PROTECTED_IDS, worldLink, worldWrites, variablePresetMode, scanWorldbookMode, scheduleWorldbookScan, selectVariableMode, render, renderActiveContent, openPanel, closePanel, applyGroup, selectModelAdapter, setNumericField, setLengthMode, setLengthValue, setLanguageField, readLanguageField, managedMacroValues, setNarrationPerson, setGlobalPreference, setUserAdditionalSetting, togglePrompt, updateEntryPoint, reconcilePreset, expandManagedMacros, openStyleEditor, saveStyleEditor, deleteUserStyle, getGroupOptions, readUserAdditionalSetting, openPromptEditor, savePromptEditor, closePromptEditor, setEditorField, get shadow(){return shadow;}, async settle(){await new Promise(r=>setTimeout(r,400));await saveChain;} };
  Object.assign(window.ui, {defaultAuthorLayout,validateAuthorLayout,authorLayout,placementEntry,placementMembers,placementSnapshot,setPlacementField,editEntryAction,getPromptGroupId});
  window.uiTaskState = await import('../summary/taskState.js');
`+script.slice(script.indexOf(marker))+'\nstartPresetAssistant().then(() => { window.ui.openPanel(); window.testReady=true; });';
injected=require('esbuild').buildSync({stdin:{contents:injected,resolveDir:path.resolve('src/preset'),sourcefile:'assistant.js'},bundle:true,format:'iife',platform:'browser',target:'es2022',write:false}).outputFiles[0].text;
const mock=`window.mergeTavernVariables=${variableMerge};window.getWorldbookNames=async()=>[];window.getGlobalWorldbookNames=()=>[];window.rebindGlobalWorldbooks=async()=>{};window.getLastMessageId=()=>-1;window.getChatMessages=()=>[];window.insertOrAssignVariables=(v,o)=>{const next=mergeTavernVariables(getVariables(o),v);replaceVariables(next,o);return next;};window.data=${JSON.stringify(preset)};window.stored=structuredClone(data);window.vars={managed_values_version:1,style_structure_version:1};window.errors=[];window.addEventListener('error',e=>errors.push(e.message));window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
window.getScriptId=()=> 'a980269e-8d77-4f5e-bad7-b2fe0a2cd470';window.getVariables=()=>vars;window.replaceVariables=v=>{vars=structuredClone(v)};
window.getPreset=n=>structuredClone(n==='in_use'?data:stored);window.getLoadedPresetName=()=> 'test';window.replacePreset=async(n,v)=>{if(window.failWrite===n){window.failWrite=null;throw Error('simulated save failure')} if(n==='in_use')data=structuredClone(v);else stored=structuredClone(v)};
window.handlers=new Map();window.tavern_events=Object.fromEntries(['MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','PRESET_CHANGED','OAI_PRESET_CHANGED_AFTER','SETTINGS_UPDATED','CHAT_COMPLETION_PROMPT_READY','GENERATE_AFTER_DATA','CONNECTION_PROFILE_LOADED','CONNECTION_PROFILE_CREATED','CONNECTION_PROFILE_DELETED','CONNECTION_PROFILE_UPDATED','CHAT_CHANGED','CHARACTER_PAGE_LOADED','CHARACTER_EDITED','WORLDINFO_SETTINGS_UPDATED','WORLDINFO_UPDATED'].map(s=>[s,s]));window.eventOn=(name,fn)=>{const list=handlers.get(name)||[];list.push(fn);handlers.set(name,list);return {stop(){}}};window.eventMakeLast=eventOn;window.getButtonEvent=n=>n;window.registerMacroLike=()=>({});window.getTavernHelperVersion=async()=> '4.0.0';window.SillyTavern={getContext:()=>({})};window.triggerSlash=async()=> '[]';window.updateScriptButtonsWith=()=>{};window.toastr={error:m=>errors.push(String(m)),warning:()=>{},success:()=>{},info:()=>{}};for(const name of ['confirm','prompt','alert'])window[name]=()=>{throw Error('Native browser dialog used: '+name)};`;
const isolationMock=`window.tavern_events.CHAT_COMPLETION_SETTINGS_READY='CHAT_COMPLETION_SETTINGS_READY';window.eventRemoveListener=(name,fn)=>handlers.set(name,(handlers.get(name)||[]).filter(listener=>listener!==fn));window.eventMakeLast=(name,fn)=>{eventRemoveListener(name,fn);return eventOn(name,fn);};`;
fs.writeFileSync('.ui-review/preview.html','<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>命定预设助手 · 本地交互验证</title><body style="margin:0;background:#0c1210"><script>'+(mock+isolationMock).replaceAll('</script','<\\/script')+'</script><script>'+injected.replaceAll('</script','<\\/script')+'</script></body></html>');
// Keep the spawned process attached when Windows launches Chrome from an elevated test runner.
const browser=spawn(process.env.CHROME_PATH || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome'),['--headless=new',...(process.platform==='win32'?['--do-not-de-elevate']:[]),...(process.env.CI&&process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]),'--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-allow-origins=*','--user-data-dir='+path.resolve('.ui-review/chrome-profile'),'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let ws;
let stage='starting Chrome';
const watchdog=setTimeout(()=>{console.error('Browser verification timed out: '+stage);ws?.close();browser.kill();process.exitCode=1;},180000);
try{
const endpoint=awaitPromise();
function awaitPromise(){return new Promise((resolve,reject)=>{browser.once('error',reject);let log='';browser.stderr.on('data',v=>{log+=v;const m=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});browser.once('exit',code=>reject(Error('Chrome exited '+code+': '+log.slice(-2000))));setTimeout(()=>reject(Error('Chrome startup timeout: '+log.slice(-2000))),30000).unref();});}
const browserUrl=new URL(await endpoint);
stage='listing browser pages';
const pages=await (await fetch('http://'+browserUrl.host+'/json/list')).json();
stage='connecting to browser';
ws=new WebSocket(pages.find(p=>p.type === 'page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Browser connection timeout')),10000);ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Browser connection failed'));},{once:true});});
let id=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
const cdp=(method,params={})=>new Promise((resolve,reject)=>{stage=method;const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(Error('Browser command timed out: '+method));},60000);pending.set(key,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});ws.send(JSON.stringify({id:key,method,params}));});
const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result.value;};
await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:960,screenWidth:1280,screenHeight:960,deviceScaleFactor:1,mobile:false});
await cdp('Page.navigate',{url:'file:///'+path.resolve('.ui-review/preview.html').replaceAll('\\','/')});
for(let i=0;i<50;i++){if(await evaluate('window.testReady && !!window.ui?.shadow?.querySelector(".panel")'))break;await new Promise(r=>setTimeout(r,100));}
console.log(await evaluate('({errors:window.errors,ready:!!window.ui,url:location.href})')); const result=await evaluate(`(async()=>{
const modernLength=${JSON.stringify(modernLength)};const results=[];const check=(name,ok)=>{if(!ok)throw Error(name);results.push(name)};const q=s=>ui.shadow.querySelector(s);const click=s=>{const e=q(s);if(!e)throw Error('Missing '+s);e.click()};await ui.settle();
check('默认日常页与七个主导航（末尾为使用指南）',ui.state.activeTab==='daily'&&ui.shadow.querySelectorAll('.tabs button').length===7&&ui.shadow.querySelector('.tabs button:last-child')?.dataset.tab==='guide'&&ui.shadow.querySelector('.tabs button:last-child .nav-index')?.textContent==='07'&&[...ui.shadow.querySelectorAll('.tabs button')].slice(0,6).map(b=>b.dataset.tab).join(',')==='daily,custom-settings,style,tools,summary,settings'&&!ui.shadow.querySelector('.tabs [data-tab="discussion"]'));
  if (modernLength) check('现代字数预设启动无错误并显示三模式',window.errors.length===0&&vars.managed_values_version===4&&q('[data-length-mode]')?.querySelectorAll('[data-action="length-mode"]').length===3&&q('[data-action="length-number"][data-boundary="minimum"]')?.value==='1500');
  else check('四项数值设置完整',ui.shadow.querySelectorAll('[data-action="field-number"]').length===4);
  check('正文与思维链语言设置完整',ui.shadow.querySelectorAll('[data-action="language-input"]').length===2&&vars.managed_values_version===4&&vars.managed_values.body_language==='简体中文'&&vars.managed_values.thinking_language==='简体中文');
  click('[data-action="language-preset"][data-language="body"][data-value="English"]');await ui.settle();check('正文语言快捷选择自动保存',vars.managed_values.body_language==='English');
  let language=q('[data-action="language-input"][data-language="thinking"]');language.value='Deutsch';language.dispatchEvent(new Event('input',{bubbles:true}));await ui.settle();check('思维链语言支持自定义并自动保存',vars.managed_values.thinking_language==='Deutsch');
  check('语言短宏分别展开',ui.expandManagedMacros('<|正文语言|>|<|思维链语言|>')==='English|Deutsch');
const structuralMarkers=['正文开始','历史开始','深度900分界','深度2分界','历史结束','正文结束','记忆区','参考区','运行规则区'].map(name=>'<|命定_'+name+'|>');
const guardedMessages=[{role:'system',content:structuralMarkers.join(' ')+' <|字数|>'}],noticesBefore=window.errors.length;
check('两个请求阶段均已注册宏处理',(handlers.get('CHAT_COMPLETION_PROMPT_READY')??[]).length>0&&(handlers.get('GENERATE_AFTER_DATA')??[]).length>0);
for(const handler of handlers.get('CHAT_COMPLETION_PROMPT_READY')??[])await handler({chat:guardedMessages});
for(const handler of handlers.get('GENERATE_AFTER_DATA')??[])await handler({prompt:guardedMessages});
check('实际请求回调保留九个中文结构标签',structuralMarkers.every(token=>guardedMessages[0].content.includes(token)));
check('实际请求回调继续展开设置短宏',guardedMessages[0].content.endsWith(' 1500'));
check('结构标签不产生未知宏通知',window.errors.length===noticesBefore);
if (!modernLength) {
  click('[data-action="field-preset"][data-field="hanzi"][data-value="2500"]');await ui.settle();check('档位自动保存',vars.managed_values.min_hanzi==='2500');
  let input=q('[data-action="field-number"][data-field="hanzi"]');input.focus();input.value='-';input.dispatchEvent(new Event('input',{bubbles:true}));ui.renderActiveContent(true);check('无效输入刷新后保留且不保存',q('[data-field="hanzi"][data-action="field-number"]').value==='-'&&vars.managed_values.min_hanzi==='2500');
  await ui.setNumericField('hanzi','1500');ui.renderActiveContent();
  const lengthPrompt = data.prompts.find(prompt=>prompt.id===ui.IDS.outputLength); const activeLengthPrompt = ui.state.preset.prompts.find(prompt=>prompt.id===ui.IDS.outputLength); lengthPrompt.content += '\\n<|字数要求|>'; activeLengthPrompt.content += '\\n<|字数要求|>'; ui.renderActiveContent();
}
  check('新字数宏显示三种长度模式',q('[data-length-mode]').querySelectorAll('[data-action="length-mode"]').length===3&&q('[data-action="length-number"][data-boundary="minimum"]').value==='1500');
  click('[data-action="length-mode"][data-value="maximum"]');await ui.settle();check('不多于模式自动保存',vars.managed_values.length_mode==='maximum'&&q('[data-action="length-number"][data-boundary="maximum"]').value==='2500');
  click('[data-action="length-mode"][data-value="range"]');await ui.settle();let minimum=q('[data-action="length-number"][data-boundary="minimum"]');minimum.focus();minimum.value='1800';minimum.dispatchEvent(new Event('input',{bubbles:true}));await ui.settle();check('范围下限保存、展开且保留输入焦点',vars.managed_values.min_hanzi==='1800'&&ui.expandManagedMacros('<|字数要求|>')==='1800—2500'&&ui.shadow.activeElement?.dataset.action==='length-number'&&ui.shadow.activeElement?.dataset.boundary==='minimum');
  let maximum=q('[data-action="length-number"][data-boundary="maximum"]');maximum.focus();maximum.value='1700';maximum.dispatchEvent(new Event('input',{bubbles:true}));await ui.settle();ui.renderActiveContent(true);check('范围反转保留行内草稿且不保存',vars.managed_values.max_hanzi==='2500'&&q('[data-action="length-number"][data-boundary="maximum"]').value==='1700'&&q('[data-length-error]').textContent.includes('不能大于'));
  maximum=q('[data-action="length-number"][data-boundary="maximum"]');maximum.value='2500';maximum.dispatchEvent(new Event('input',{bubbles:true}));await ui.settle();
  minimum=q('[data-action="length-number"][data-boundary="minimum"]');minimum.focus();minimum.value='0';minimum.dispatchEvent(new Event('input',{bubbles:true}));ui.renderActiveContent(true);check('非法字数刷新后保留草稿与行内错误',q('[data-action="length-number"][data-boundary="minimum"]').value==='0'&&q('[data-length-error]').textContent.includes('有效的正整数'));
  const previousPresetName=window.getLoadedPresetName,previousLengthValues=structuredClone(ui.state.config.managed_values);window.getLoadedPresetName=()=> 'length-context-B';ui.state.config.managed_values.min_hanzi='2100';ui.renderActiveContent(true);check('切换上下文不把旧字数输入草稿灌入新控件',q('[data-action="length-number"][data-boundary="minimum"]').value==='2100');window.getLoadedPresetName=previousPresetName;ui.state.config.managed_values=previousLengthValues;ui.renderActiveContent(true);
  minimum=q('[data-action="length-number"][data-boundary="minimum"]');minimum.focus();minimum.value='';minimum.dispatchEvent(new Event('input',{bubbles:true}));await ui.runWorkspaceOperation('重新加载字数设置',async()=>{});check('配置操作清除旧字数输入草稿',q('[data-action="length-number"][data-boundary="minimum"]').value==='1800');
  minimum=q('[data-action="length-number"][data-boundary="minimum"]');minimum.value='1800';minimum.dispatchEvent(new Event('input',{bubbles:true}));await ui.settle();
  const savedLength=structuredClone(vars.managed_values),originalReplaceVariables=window.replaceVariables;window.replaceVariables=()=>{throw Error('字数保存失败')};await ui.setLengthValue('minimum','1600').catch(()=>{});check('字数保存失败回滚内存和持久值',vars.managed_values.min_hanzi===savedLength.min_hanzi&&ui.state.config.managed_values.min_hanzi===savedLength.min_hanzi);window.replaceVariables=originalReplaceVariables;
  await ui.setLengthMode('maximum');await ui.setLengthValue('maximum','800');ui.renderActiveContent();click('[data-action="length-mode"][data-value="range"]');await ui.settle();check('反向范围进入可编辑行内错误状态',q('[data-action="length-number"][data-boundary="minimum"]')&&q('[data-action="length-number"][data-boundary="maximum"]')&&q('[data-length-error]').textContent.includes('先调整'));
  await ui.setLengthValue('minimum','800');await ui.setLengthValue('maximum','2400');await ui.setLengthValue('minimum','1800');ui.renderActiveContent();
click('[data-action="person"][data-value="second"]');await ui.settle();check('叙事人称保存',vars.managed_values.narration_person==='second');
const pace=ui.GROUPS['plot-pace'].options[0][0];ui.applyGroup('plot-pace',pace);await ui.settle();check('剧情单选互斥并保存双份',data.prompts.filter(p=>ui.GROUPS['plot-pace'].options.some(([id])=>id===p.id)&&p.enabled).length===1&&stored.prompts.find(p=>p.id===pace).enabled);
click('[data-tab="custom-settings"]');check('两种设定位于独立分类',!!q('[data-setting-list="global_settings"]')&&!!q('[data-setting-list="user_additional_settings"]'));
click('[data-tab="style"]');check('文风页不再放置自定义设定',!q('[data-setting-list]'));
const fold=q('[data-disclosure="content-options"]');fold.open=true;ui.renderActiveContent(true);check('异步刷新保留展开',q('[data-disclosure="content-options"]').open);
await ui.setGlobalPreference('测试设定');await ui.setUserAdditionalSetting('测试附加要求');await ui.settle();check('两种设定保存为条目列表',vars.managed_values.global_settings[0].text==='测试设定'&&ui.readUserAdditionalSetting().value==='- 测试附加要求');
ui.state.editorUnlocked=true;ui.openStyleEditor('','main-style');q('[data-action="style-title"]').value='回归测试风格';q('[data-action="style-content"]').value='克制地描写。';await ui.saveStyleEditor();await ui.settle();const created=data.prompts.find(p=>p.name.includes('回归测试风格'));check('自建文风保留 XML 包装',created&&created.content.includes('<main_writing_style>'));
const styleDeletion=ui.deleteUserStyle(created.id);check('自建文风删除使用前端确认',!!q('.dj-dialog'));click('.dj-dialog-actions button:first-child');await styleDeletion;await ui.settle();ui.state.editorUnlocked=false;check('自建文风删除',!data.prompts.some(p=>p.id===created.id));
click('[data-tab="tools"]');check('模型卡片完整',ui.shadow.querySelectorAll('[data-action="model"]').length===3);
for(const model of Object.keys(ui.MODEL_ADAPTERS)){await ui.selectModelAdapter(model);await ui.settle();check(model+' 互斥切换',Object.entries(ui.MODEL_ADAPTERS).every(([name,a])=>a.ids.every(id=>data.prompts.find(p=>p.id===id).enabled===(name===model))));}
const toolStreamFixture={data:structuredClone(data),stored:structuredClone(stored),vars:structuredClone(vars),unlocked:ui.state.editorUnlocked};
try{
  const toolPrompts=[
    {id:'22349298-676f-4e54-b9d5-1804242dd414',name:'🔌 Gemini工具一次调用',enabled:false,role:'system',position:{type:'relative'},content:'<|命定_工具输出|>\\nTool once'},
    {id:'9439d30d-d279-4fdc-be8e-d81ef68bb31b',name:'🔌 Gemini工具两次调用',enabled:false,role:'system',position:{type:'relative'},content:'<|命定_工具输出|>\\nTool split'},
  ];
  for(const target of [data,stored]){
    const anchor=target.prompts.findIndex(p=>p.id==='8f1a8391-1cb6-46fc-bc47-11bcb0fc256f');
    target.prompts.splice(anchor+1,0,...structuredClone(toolPrompts));
    target.settings.should_stream=false;
  }
  ui.reconcilePreset('tool stream fixture');
  await ui.selectModelAdapter('Gemini');await ui.settle();
  ui.renderActiveContent();
  check('Gemini 尾部说明已明确流式要求',q('.content').textContent.includes('工具调用需开启流式输出（切换时若未开启会自动打开）'));
  check('流式初始关闭',data.settings.should_stream===false&&q('[data-key="streaming"]').checked===false);
  click('[data-action="gemini-tail"][data-value="tool"]');await ui.settle();
  check('非流切换工具一次调用自动打开流式并弹窗提示',data.settings.should_stream===true&&stored.settings.should_stream===true&&q('[data-key="streaming"]').checked===true&&q('.dj-dialog h3')?.textContent==='已自动开启流式输出'&&q('.dj-dialog-actions button')?.textContent==='我知道了');
  click('.dj-dialog-actions button');
  check('弹窗点击我知道了关闭',!q('.dj-dialog'));
  click('[data-action="gemini-tail"][data-value="tool-split"]');await ui.settle();
  check('流式已开时切换工具两次调用保持静默',data.settings.should_stream===true&&!q('.dj-dialog'));
  await ui.selectModelAdapter('Claude');await ui.settle();
  click('[data-key="streaming"]');await ui.settle();
  check('切到 Claude 后手动关闭流式生效',data.settings.should_stream===false&&q('[data-key="streaming"]').checked===false);
  click('[data-action="model"][data-model="Gemini"]');await ui.settle();
  check('切回记住工具尾部的 Gemini 自动打开流式并弹窗',data.settings.should_stream===true&&q('.dj-dialog h3')?.textContent==='已自动开启流式输出');
  q('.dj-dialog-backdrop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  check('Escape 关闭自动开启流式弹窗',!q('.dj-dialog'));
  await ui.setGeminiTail('no-prefill');ui.setStreaming(false);await ui.settle();
  window.failWrite='in_use';await ui.setGeminiTail('tool');await ui.settle();
  check('工具尾部保存失败回滚且不弹窗',data.settings.should_stream===false&&!q('.dj-dialog'));
  // Active vs inactive custom model tail switch
  ui.state.editorUnlocked=true;
  const customId=await ui.addCustomModel('工具测试模型','no-prefill');
  await ui.setCustomTail(customId,'tool');await ui.settle();
  check('未激活的自定义模型改为工具尾部不改动流式也不弹窗',data.settings.should_stream===false&&!q('.dj-dialog'));
  await ui.selectModelAdapter(customId);await ui.settle();
  check('切到工具尾部自定义模型自动打开流式并弹窗',data.settings.should_stream===true&&q('.dj-dialog h3')?.textContent==='已自动开启流式输出');
  click('.dj-dialog-actions button');
  await ui.setCustomTail(customId,'no-prefill');ui.setStreaming(false);await ui.settle();
  await ui.setCustomTail(customId,'tool-split');await ui.settle();
  check('已激活的自定义模型改为工具尾部自动打开流式并弹窗',data.settings.should_stream===true&&q('.dj-dialog h3')?.textContent==='已自动开启流式输出');
  click('.dj-dialog-actions button');
  // Named configuration vs recovery point
  ui.setStreaming(false);await ui.settle();
  const cfgId=await ui.saveNamedConfiguration('非流工具配置','',{preset:true,summary:false});
  await ui.selectModelAdapter('Claude');await ui.settle();
  const claudeOnlyId=await ui.saveNamedConfiguration('纯Claude','',{preset:true,summary:false});
  await ui.applyConfiguration(cfgId);await ui.settle();
  check('应用含工具调用的非流命名配置自动打开流式并弹窗',data.settings.should_stream===true&&q('.dj-dialog h3')?.textContent==='已自动开启流式输出');
  click('.dj-dialog-actions button');
  // Recovery point restores verbatim without mutating should_stream or alerting
  ui.setStreaming(false);await ui.settle();
  await ui.applyConfiguration(claudeOnlyId);await ui.settle();
  check('切换到纯Claude前恢复点保留非流工具状态',ui.configLibrary().recovery.snapshot.preset.settings.should_stream===false);
  await ui.applyConfiguration('__recovery__');await ui.settle();
  check('恢复点原样恢复非流状态且不弹窗',data.settings.should_stream===false&&!q('.dj-dialog'));
}finally{
  if(q('.dj-dialog')) q('.dj-dialog-actions button')?.click();
  data=toolStreamFixture.data;stored=toolStreamFixture.stored;vars=toolStreamFixture.vars;
  ui.state.editorUnlocked=toolStreamFixture.unlocked;
  ui.reloadScriptConfig();ui.reconcilePreset('tool stream fixture restored');ui.renderActiveContent();
}
ui.state.config.entry_points={floating_orb:true,input_button:false,wand_menu:false};ui.updateEntryPoint('floating_orb',false);check('至少保留一个入口',ui.state.config.entry_points.floating_orb===true);
ui.state.config.connection_link.enabled=true;ui.state.profiles=[];ui.renderActiveContent();check('连接配置丢失仍可关闭联动',!q('[data-key="connection-link"]').disabled);
click('[data-tab="advanced"]');const total=ui.shadow.querySelectorAll('.advanced-item').length;check('全部条目数量不丢失',total===data.prompts.length);
click('[data-action="entry-filter"][data-value="enabled"]');check('已启用筛选',ui.shadow.querySelectorAll('.advanced-item').length===data.prompts.filter(p=>p.enabled).length);
input=q('[data-action="search"]');input.value='不存在的测试项xyz';input.dispatchEvent(new Event('input',{bubbles:true}));check('搜索空结果',!!q('.empty'));input=q('[data-action="search"]');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));click('[data-action="entry-filter"][data-value="all"]');
const searchFixture={data:structuredClone(data),stored:structuredClone(stored),filter:ui.state.entryFilter,search:ui.state.search,searchFields:structuredClone(ui.state.searchFields),unlocked:ui.state.editorUnlocked};
try{
  const addSearchPrompt=(id,name,content,description,enabled=true)=>data.prompts.push({id,name,content,enabled,role:'system',position:{type:'relative'},extra:{destined_ui:{descriptions:{description}}}});
  addSearchPrompt('search-name-needle','名称检索针','普通正文','普通简介');
  addSearchPrompt('search-id-needle','普通名称','普通正文','普通简介');
  addSearchPrompt('search-content-needle','普通名称','全文检索正文针','普通简介');
  addSearchPrompt('search-description-needle','普通名称','普通正文','简介检索说明针');
  addSearchPrompt('search-cross-fields','月光条目','海岸正文','普通简介');
  addSearchPrompt('search-width-needle','ＡＢＣ１２３ 名称','普通正文','普通简介');
  addSearchPrompt('search-compose-needle','普通名称','中文组合命中','普通简介');
  addSearchPrompt('search-disabled-needle','关闭筛选针','普通正文','普通简介',false);
  stored=structuredClone(data);ui.reconcilePreset('search test fixtures');ui.state.entryFilter='all';ui.state.search='';ui.state.searchFields=['name'];ui.state.editorUnlocked=true;ui.renderActiveContent();
  const resultIds=()=>[...q('[data-entry-results]').querySelectorAll('[data-action="prompt-open"]')].map(item=>item.dataset.id);
  const enterSearch=(value,event={})=>{const field=q('[data-action="search"]');field.focus();field.value=value;field.dispatchEvent(new InputEvent('input',{bubbles:true,...event}));return field;};
  const searchField=value=>q('[data-action="search-field"][data-value="'+value+'"]');
  const selectedSearchFields=()=>['name','content','description','id'].filter(value=>searchField(value).getAttribute('aria-pressed')==='true');
  check('搜索结果提供稳定容器和计数',!!q('[data-entry-results]')&&!!q('.search-results-count'));
  check('搜索字段默认仅名称',JSON.stringify(ui.state.searchFields)===JSON.stringify(['name'])&&JSON.stringify(selectedSearchFields())===JSON.stringify(['name'])&&['content','description','id'].every(value=>searchField(value).getAttribute('aria-pressed')==='false'&&!searchField(value).classList.contains('selected'))&&searchField('name').classList.contains('selected'));
  let searchInput=enterSearch('名称检索针');check('名称搜索命中',resultIds().length===1&&resultIds()[0]==='search-name-needle');
  check('搜索输入不重建且保留焦点',q('[data-action="search"]')===searchInput&&ui.shadow.activeElement===searchInput);
  enterSearch('search-id-needle');check('默认名称搜索排除 ID',resultIds().length===0);
  enterSearch('全文检索正文针');check('默认名称搜索排除正文',resultIds().length===0);
  enterSearch('简介检索说明针');check('默认名称搜索排除简介',resultIds().length===0);
  const stableSearchInput=q('[data-action="search"]');const contentButton=searchField('content');contentButton.focus();contentButton.click();
  check('点击字段立即重筛选并保留输入和按钮焦点',q('[data-action="search"]')===stableSearchInput&&stableSearchInput.value==='简介检索说明针'&&ui.shadow.activeElement===contentButton&&resultIds().length===0&&contentButton.getAttribute('aria-pressed')==='true'&&contentButton.classList.contains('selected'));
  searchField('name').click();enterSearch('全文检索正文针');check('单独正文搜索命中',JSON.stringify(selectedSearchFields())===JSON.stringify(['content'])&&resultIds().length===1&&resultIds()[0]==='search-content-needle');
  searchField('description').click();searchField('content').click();enterSearch('简介检索说明针');check('单独简介搜索命中',JSON.stringify(selectedSearchFields())===JSON.stringify(['description'])&&resultIds().length===1&&resultIds()[0]==='search-description-needle');
  searchField('id').click();searchField('description').click();enterSearch('search-id-needle');check('单独 ID 搜索命中',JSON.stringify(selectedSearchFields())===JSON.stringify(['id'])&&resultIds().length===1&&resultIds()[0]==='search-id-needle');
  searchField('name').click();searchField('content').click();searchField('id').click();enterSearch('月光 海岸');check('多字段 OR 与分词 AND 跨字段命中',JSON.stringify(selectedSearchFields())===JSON.stringify(['name','content'])&&resultIds().length===1&&resultIds()[0]==='search-cross-fields');
  searchField('content').click();enterSearch('abc123');check('NFKC 与大小写归一',resultIds().length===1&&resultIds()[0]==='search-width-needle');
  check('最后一个搜索字段不可取消',selectedSearchFields().length===1&&searchField('name').disabled);
  searchField('name').click();check('禁用的最后字段不改变选择',JSON.stringify(selectedSearchFields())===JSON.stringify(['name'])&&searchField('name').disabled);
  searchField('content').click();check('字段选择在切换标签后保留',JSON.stringify(ui.state.searchFields)===JSON.stringify(['name','content']));click('[data-tab="daily"]');click('[data-tab="advanced"]');check('字段选择在标签切换后保留',JSON.stringify(selectedSearchFields())===JSON.stringify(['name','content']));
  ui.closePanel();ui.openPanel();check('字段选择在重开面板后保留',JSON.stringify(ui.state.searchFields)===JSON.stringify(['name','content']));ui.state.editorUnlocked=true;ui.renderActiveContent();
  searchField('name').click();
  enterSearch(' \u3000 ');check('纯空白视为无搜索并恢复完整列表',resultIds().length===data.prompts.length&&[...q('[data-entry-results]').querySelectorAll('.sort-handle')].every(handle=>!handle.disabled));
  enterSearch('不存在搜索针');check('搜索空结果显示零计数',!!q('.empty')&&/0/.test(q('.search-results-count').textContent));
  const composingInput=enterSearch('名称检索针');const beforeCompositionIds=resultIds().join(',');composingInput.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));composingInput.value='中文组合命中';composingInput.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  ui.renderActiveContent(true);
  check('组合输入中暂缓刷新并保留输入节点',q('[data-action="search"]')===composingInput&&ui.shadow.activeElement===composingInput&&resultIds().join(',')===beforeCompositionIds);
  composingInput.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));check('组合结束后中文搜索刷新',resultIds().length===1&&resultIds()[0]==='search-compose-needle');
  enterSearch('全文检索正文针');check('组合结束后普通输入继续刷新',resultIds().length===1&&resultIds()[0]==='search-content-needle');
  searchField('name').click();ui.state.entryFilter='disabled';ui.renderActiveContent();enterSearch('筛选针');check('搜索与状态筛选组合',ui.state.entryFilter==='disabled'&&resultIds().length===1&&resultIds()[0]==='search-disabled-needle');
  ui.state.entryFilter='all';ui.renderActiveContent();searchField('content').click();enterSearch('普通名称');const expectedOrder=data.prompts.filter(prompt=>prompt.name==='普通名称').map(prompt=>prompt.id);check('搜索保持原有发送列表顺序',JSON.stringify(resultIds())===JSON.stringify(expectedOrder));
  check('搜索时保持排序保护',[...q('[data-entry-results]').querySelectorAll('.sort-handle')].every(handle=>handle.disabled)&&!!q('[data-action="sort-show-all"]'));
}finally{
  data=searchFixture.data;stored=searchFixture.stored;ui.state.entryFilter=searchFixture.filter;ui.state.search=searchFixture.search;ui.state.searchFields=searchFixture.searchFields;ui.state.editorUnlocked=searchFixture.unlocked;ui.reconcilePreset('search test fixtures restored');ui.renderActiveContent();
}
check('核心保护开关不暴露',[...ui.PROTECTED_IDS].every(id=>!q('[data-key="prompt:'+id+'"]')));
const before=structuredClone(stored);window.failWrite='in_use';ui.applyGroup('plot-pace',ui.GROUPS['plot-pace'].options[1][0]);await ui.settle();check('保存失败回滚持久预设',JSON.stringify(stored)===JSON.stringify(before)&&ui.state.saveState==='error');
check('所有开关可访问名称完整',[...ui.shadow.querySelectorAll('input[type="checkbox"]')].every(e=>e.getAttribute('aria-label')));
ui.state.activeTab='daily';ui.state.disclosures.clear();ui.state.saveState='idle';ui.state.saveMessage='修改后自动保存，下次生成时使用';ui.render();return results;
})()`);
console.log(JSON.stringify(result,null,2));fs.writeFileSync('.ui-review/test-results.json',JSON.stringify(result,null,2));
if (!modernLength) {
const worldResults=await evaluate(fs.readFileSync('tests/ui/worldbook-tests.txt','utf8'));console.log(JSON.stringify(worldResults,null,2));fs.writeFileSync('.ui-review/worldbook-test-results.json',JSON.stringify(worldResults,null,2));
const editorResults=await evaluate(fs.readFileSync('tests/ui/editor-tests.txt','utf8'));console.log(JSON.stringify(editorResults,null,2));fs.writeFileSync('.ui-review/editor-test-results.json',JSON.stringify(editorResults,null,2));
const sortResults=await require('./sort-tests.cjs')(cdp,evaluate);console.log(JSON.stringify(sortResults,null,2));fs.writeFileSync('.ui-review/sort-test-results.json',JSON.stringify(sortResults,null,2));
const orbResults=await require('./orb-tests.cjs')(cdp,evaluate);console.log(JSON.stringify(orbResults,null,2));fs.writeFileSync('.ui-review/orb-test-results.json',JSON.stringify(orbResults,null,2));
const configurationResults=await evaluate(fs.readFileSync('tests/ui/configuration-tests.txt','utf8'));console.log(JSON.stringify(configurationResults,null,2));fs.writeFileSync('.ui-review/configuration-test-results.json',JSON.stringify(configurationResults,null,2));
const placementResults=await evaluate(fs.readFileSync('tests/ui/placement-tests.txt','utf8'));console.log(JSON.stringify(placementResults,null,2));fs.writeFileSync('.ui-review/placement-test-results.json',JSON.stringify(placementResults,null,2));
console.log(await require('./placement-layout-tests.cjs')(cdp,evaluate));
const descriptionResults=await evaluate(fs.readFileSync('tests/ui/description-tests.txt','utf8'));console.log(descriptionResults);fs.writeFileSync('.ui-review/description-results.json',JSON.stringify(descriptionResults,null,2));
console.log(await require('./description-layout-tests.cjs')(cdp,evaluate));
const controlResults=await evaluate(fs.readFileSync('tests/ui/new-entry-control-tests.txt','utf8'));console.log(controlResults);fs.writeFileSync('.ui-review/new-entry-control-results.json',JSON.stringify(controlResults,null,2));
console.log(await require('./new-entry-control-layout.cjs')(cdp,evaluate));
console.log(await require('./search-fields-layout.cjs')(cdp,evaluate));
const syncResults=await evaluate(fs.readFileSync('tests/ui/entry-sync-tests.txt','utf8'));console.log(syncResults);fs.writeFileSync('.ui-review/entry-sync-results.json',JSON.stringify(syncResults,null,2));
console.log(await require('./nsfw-tests.cjs')(cdp,evaluate));
for(const [name,width,height,tab] of [['desktop',1280,960,'daily'],['desktop-style',1280,960,'style'],['mobile',390,844,'daily'],['mobile-tools',390,844,'tools'],['desktop-configurations',1280,960,'configurations'],['mobile-configurations',320,640,'configurations'],['small-mobile',320,640,'style'],['desktop-entries',1280,960,'advanced'],['mobile-entries',390,844,'advanced'],['desktop-editor',1280,960,'editor'],['mobile-editor',390,844,'editor'],['small-editor',320,640,'editor']]){
await cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:height,deviceScaleFactor:1,mobile:width<720});await evaluate(`ui.closePromptEditor(true);ui.state.activeTab=${JSON.stringify(tab==='editor'?'advanced':tab)};ui.render();${tab==='editor'?'ui.openPromptEditor(ui.IDS.resetCache);':''}`);await new Promise(r=>setTimeout(r,150));
const overflow=await evaluate(`(()=>{const root=ui.shadow;const c=root.querySelector('.content');const p=root.querySelector('.panel').getBoundingClientRect();return {overflow:c.scrollWidth>c.clientWidth+1,panelOutside:p.left<0||p.right>innerWidth+1||p.bottom>innerHeight+1}})()`);assert(!overflow.overflow&&!overflow.panelOutside,name+JSON.stringify(overflow));
if(tab==='editor'){const layout=await evaluate(`(()=>{const p=ui.shadow.querySelector('.prompt-editor');const b=p.getBoundingClientRect();const body=p.querySelector('.prompt-editor-body');return {overflow:body.scrollWidth>body.clientWidth+1,outside:b.left<0||b.right>innerWidth+1||b.bottom>innerHeight+1}})()`);assert(!layout.overflow&&!layout.outside,name+JSON.stringify(layout));}
const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync('.ui-review/'+name+'.png',Buffer.from(shot.data,'base64'));console.log(name+' layout OK');}
const lifecycleResults=await evaluate(fs.readFileSync('tests/ui/configuration-lifecycle-tests.txt','utf8'));console.log(JSON.stringify(lifecycleResults,null,2));fs.writeFileSync('.ui-review/configuration-lifecycle-results.json',JSON.stringify(lifecycleResults,null,2));
}
await cdp('Browser.close');
}catch(e){console.error(e);process.exitCode=1;}finally{clearTimeout(watchdog);ws?.close();browser.kill();}
})().catch(e => { console.error(e); process.exitCode = 1; });
