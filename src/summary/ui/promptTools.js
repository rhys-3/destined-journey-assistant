import { captureContext, checkContext, getHost } from '../../platform/lifecycle.js';
import { summarySnapshot } from '../settingsSchema.js';
import { migrateOldSettings } from '../storage.js';
import { buildSummaryPromptParams, buildMegaSummaryPromptParams } from '../prompt.js';
import { prepareGeneration, lastSentPrompts } from '../api.js';
import { computeSummaryPlan, computeMegaPlan } from '../summary.js';
import { FLAVOR } from '../../flavor.js';
import { PROMPT_VERSION } from '../archiveDefaults.js';

const legacyPromptFields = ['jailbreakPrompt','jailbreakRole','summaryRulesPrompt','summaryRulesRole','oldSummaryRole','chatMessagesRole','summaryInstruction','summaryInstructionRole'];
const formatMessages = messages => messages.map((message,index)=>'['+(index+1)+' · '+message.role+']\n'+message.content).join('\n\n');

export function readPromptFile(raw, settings) {
  if (raw?.format !== 'destined-summary-prompts') throw new Error('请选择总结提示词导出文件');
  const version = raw.version ?? 1;
  if (!Number.isInteger(version) || version < 1 || version > PROMPT_VERSION) throw new Error('不支持的总结提示词文件版本');
  const fields = ['promptBlocks','megaPromptBlocks','customMacros','resultFormat','thinkingTemplate','prefillTemplate',...legacyPromptFields];
  const prompts = Object.fromEntries(fields.filter(field => Object.hasOwn(raw, field)).map(field => [field, raw[field]]));
  if (!Object.hasOwn(prompts, 'promptBlocks') && !legacyPromptFields.some(field => Object.hasOwn(prompts, field))) prompts.promptBlocks = settings.promptBlocks;
  if (!Object.hasOwn(prompts, 'megaPromptBlocks')) prompts.megaPromptBlocks = settings.megaPromptBlocks;
  if (!Object.hasOwn(prompts, 'customMacros')) prompts.customMacros = settings.customMacros;
  const migrated = migrateOldSettings({ ...structuredClone(prompts), promptVersion: version });
  return summarySnapshot({ ...settings, promptBlocks: migrated.promptBlocks, megaPromptBlocks: migrated.megaPromptBlocks, customMacros: migrated.customMacros });
}

export function collectCustomMacros(panel) { return structuredClone(panel._customMacros??[]); }
export function bindPromptTools(panel, settings, {collect,rerender}) {
  panel._customMacros=structuredClone(settings.customMacros??[]);
  const changed=()=>panel.dispatchEvent(new Event('summary-blocks-changed'));
  const report=error=>getHost().status(error.message,'error');
  panel.querySelector('[data-edit-macros]').onclick=async()=>{
    try{
      const raw=await getHost().popup('自定义变量使用名称与内容组成的列表；在条目里通过“插入变量”使用。\n示例：[{"name":"archive_style","content":"简洁中文"}]',globalThis.SillyTavern.POPUP_TYPE.INPUT,JSON.stringify(collectCustomMacros(panel),null,2),{rows:12,okButton:'保存变量'});
      if(typeof raw!=='string')return;
      const value=summarySnapshot({...collect(panel),customMacros:JSON.parse(raw)});panel._customMacros=value.customMacros;changed();
    }catch(error){report(error);}
  };
  panel.querySelector('[data-prompts-export]').onclick=()=>{
    try{
      const value=summarySnapshot(collect(panel));
      const data={format:'destined-summary-prompts',version:PROMPT_VERSION,promptBlocks:value.promptBlocks,megaPromptBlocks:value.megaPromptBlocks,customMacros:value.customMacros};
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),link=panel.ownerDocument.createElement('a');link.href=url;link.download=FLAVOR.exportLabel+'总结提示词.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){report(error);}
  };
  const file=panel.querySelector('[data-prompts-file]');panel.querySelector('[data-prompts-import]').onclick=()=>file.click();
  file.onchange=async()=>{
    try{
      if(!file.files?.[0])return;
      const value = readPromptFile(JSON.parse(await file.files[0].text()), collect(panel));
      rerender(panel,value.promptBlocks);rerender(panel,value.megaPromptBlocks,'#sa-mega-blocks-container');panel._customMacros=value.customMacros;changed();
    }catch(error){report(error);}finally{file.value='';}
  };
  for(const button of panel.querySelectorAll('[data-prompt-preview]'))button.onclick=async()=>{
    const token=captureContext();
    try{
      const value=summarySnapshot(collect(panel)),kind=button.dataset.promptPreview;
      let params,previewOnly=false;
      if(kind==='normal'){const plan=await computeSummaryPlan();if(plan)params=await buildSummaryPromptParams(plan.startFloor,plan.endFloor,value);}
      else{const plan=await computeMegaPlan();if(plan)params=await buildMegaSummaryPromptParams(plan.summaryNames,null,value);}
      checkContext(token);
      if(!params){previewOnly=true;params={kind,promptBlocks:kind==='normal'?value.promptBlocks:value.megaPromptBlocks,mergedChatText:'（尚无可生成批次；此处会填入本次实际材料）',scanText:''};}
      const request=await prepareGeneration(params,value);
      checkContext(token);
      const note=previewOnly?'当前展示启用条目的结构预览，材料用占位说明表示。':'下面是当前批次展开后的消息，预览不会发送。';
      await getHost().viewText('展开后的总结请求（不会发送）',note+'\n\n'+formatMessages(request.config.ordered_prompts));
    }catch(error){if(error.name!=='AbortError')report(error);}
  };
  for(const button of panel.querySelectorAll('[data-prompt-last]'))button.onclick=async()=>{
    const kind=button.dataset.promptLast;
    const messages=lastSentPrompts(kind);
    const title=kind==='mega'?'上次发送的大总结请求':'上次发送的普通总结请求';
    await getHost().viewText(title,messages ? formatMessages(messages) : '当前聊天本次打开后还没有发送过这种总结请求。');
  };
}
