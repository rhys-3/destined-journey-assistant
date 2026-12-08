import { getSettings } from './storage.js';
import { getActiveWorldbookName, ensureWorldbookExists, auditArchiveSources, applySummarizedFloorsVisibility, commitArchiveEntry, getWorldbookEntriesSafe } from './worldbook.js';
import { buildSummaryPromptParams, buildMegaSummaryPromptParams } from './prompt.js';
import { prepareGeneration, sendPreparedGeneration } from './api.js';
import { extractSummaryResult, validateResultBody, IncompleteSummaryError } from './result.js';
import { sourcesMatch, fingerprint } from './provenance.js';
import { beginTask, checkTask, updateTask, finishTask, getTask, taskRunning, waitForRetry, taskBatchFields, resolveTaskOriginBook } from './taskState.js';
import { getHost, cancelOwnRequests } from '../platform/lifecycle.js';
import { BINDING_PAUSED_VAR_KEY } from '../platform/storage-keys.js';
import { safeErrorDetails, extractHttpStatus, summaryRequestMessage, NO_AI_BODY_MESSAGE, WorldInfoContextError } from './errorHandler.js';

const finished=batch=>['complete','skipped','paused'].includes(batch.phase);
function failure(error, stage, settings) {
  if (stage === 'preparing' && error.message === NO_AI_BODY_MESSAGE) {
    return { phase: 'pending', errorKind: 'material', message: NO_AI_BODY_MESSAGE, details: NO_AI_BODY_MESSAGE };
  }
  if (error instanceof WorldInfoContextError) {
    return { phase: 'pending', errorKind: 'worldInfo', message: '整理世界书上下文失败', details: error.details };
  }
  const details = safeErrorDetails(error, [settings.customApiKey]);
  if (stage !== 'generating' && /来源|世界书已改变|原始总结|原总结条目/.test(error.message)) {
    return { phase: 'pending', errorKind: 'source', message: details, details };
  }
  let errorKind, message;
  switch (stage) {
    case 'saving':
      errorKind = 'save';
      message = '总结未保存，生成结果已保留';
      break;
    case 'visibility':
      errorKind = 'visibility';
      message = '总结已保存，楼层隐藏尚未完成';
      break;
    case 'validating':
      errorKind = 'format';
      message = '返回内容不符合结果标签或正文要求';
      if (error instanceof IncompleteSummaryError) {
        message = settings.streamGeneration
          ? '总结缺少结束标签，可能是流式传输中断、达到输出上限或模型漏写。请查看原始返回，若反复中断可关闭总结流式后重试。'
          : '总结缺少结束标签。请查看原始返回，检查最大输出 Tokens 和总结提示词。';
      }
      break;
    default:
      errorKind = 'request';
      message = summaryRequestMessage(error, settings.streamGeneration, settings.tailMode);
  }
  return { phase: 'pending', errorKind, message, details };
}
async function assertSources(task, batch) {
  checkTask(task);
  const activeBook = getActiveWorldbookName();
  const expectedBook = batch.book || task.originBook || null;
  if (expectedBook && expectedBook !== activeBook) throw new Error('本聊天的总结世界书已改变，请重新生成');
  if (!sourcesMatch(batch.sources)) throw new Error('来源楼层或回复版本已变化，请重新生成');
  const entries = await getWorldbookEntriesSafe(); checkTask(task);
  if (batch.saved) {
    const savedEntry = entries.find(entry => entry.name === batch.spec.entryName);
    if (!savedEntry || (batch.body?.trim() && String(savedEntry.content ?? '').trim() !== batch.body.trim())) {
      throw new Error('原总结条目已变化或不存在，请重新生成');
    }
  }
  if (!(batch.parents ?? []).every(parent => entries.some(entry => entry.name === parent.name && fingerprint(entry.content) === parent.fingerprint))) throw new Error('原始总结已变化，请重新生成');
}
const retryMode=batch=>batch.saved&&batch.errorKind!=='source'?'visibility':batch.body&&!['request','format','source'].includes(batch.errorKind)?'save':'generate';
async function generateBatch(task, batch, settings, advance, mode, editedBody) {
  if(mode!=='generate'){
    advance(batch.saved?'visibility':'validating',{errorKind:null});
    await assertSources(task,batch);
    if(editedBody!==undefined)advance('validating',{body:validateResultBody(editedBody,batch.resultFormat??'free'),saved:false,errorKind:null});
    return;
  }
  const spec=batch.spec;
  const wasSaved = batch.saved === true;
  const prevParents = Array.isArray(batch.parents) ? structuredClone(batch.parents) : [];
  advance('preparing',{body:'',raw:'',saved:false,errorKind:null,details:''});
  const params=spec.kind==='mega'
    ? await buildMegaSummaryPromptParams(spec.summaryNames,(spec.regenerate||wasSaved)?spec.entryName:null,settings)
    : await buildSummaryPromptParams(spec.startFloor,spec.endFloor,settings);
  checkTask(task);
  if (spec.kind === 'mega' && wasSaved && !spec.regenerate) {
    if (prevParents.length && !prevParents.every(parent => params.parents.some(item => item.name === parent.name && item.fingerprint === parent.fingerprint))) {
      throw new Error('原始总结已变化，请重新生成');
    }
    spec.regenerate = true;
  }
  const prepared=await prepareGeneration(params,settings);checkTask(task);
  const currentBook = getActiveWorldbookName();
  if (task.originBook && currentBook !== task.originBook) throw new Error('本聊天的总结世界书已改变，请重新生成');
  advance('generating',{book:task.originBook || currentBook,sources:params.sources,parents:params.parents,resultFormat:prepared.resultFormat});
  for(let attempt=0;attempt<2;attempt++){
    advance('generating',{attempt:attempt+1,raw:''});
    try{
      const response=await sendPreparedGeneration(prepared,settings);checkTask(task);
      advance('validating',{raw:response});
      const body=extractSummaryResult(response,{prefill:prepared.prefill,format:prepared.resultFormat});
      advance('validating',{body});return;
    }catch(error){
      if(error.name==='AbortError')throw error;
      if(attempt===1||[401,403].includes(extractHttpStatus(error)))throw error;
      advance('retrying',{message:'本次请求将自动重试一次'});await waitForRetry(task);checkTask(task);
    }
  }
}
async function commitBatch(task, batch, advance) {
  await assertSources(task,batch);
  if(!batch.saved){
    advance('saving',{message:''});
    await commitArchiveEntry(batch.spec.entryName,batch.body,{taskId:task.id,sources:batch.sources,parents:batch.parents,summaryNames:batch.spec.summaryNames??[],expectedBook:batch.book||task.originBook||null});checkTask(task);
    advance('visibility',{saved:true});
  }else advance('visibility');
  const targetBook = batch.book || task.originBook || null;
  if (targetBook && targetBook !== getActiveWorldbookName()) throw new Error('本聊天的总结世界书已改变，请重新生成');
  await applySummarizedFloorsVisibility({taskId:task.id});checkTask(task);
  advance('complete',{saved:true,errorKind:null,details:'',raw:'',message:'总结已保存'});
}

export async function runSummaryTask(spec, {previous=null, mode, editedBody, automatic=false}={}) {
  if(taskRunning())throw new Error('当前总结任务尚未结束');
  if(!previous&&['pending','stopped'].includes(getTask()?.phase))throw new Error('当前还有未完成的总结任务，请先在任务详情中继续、跳过或取消本轮任务');
  const initialBook=getActiveWorldbookName();
  if(!previous&&!initialBook&&getVariables({type:'chat'})?.[BINDING_PAUSED_VAR_KEY])throw new Error('本聊天已解绑，请先绑定独立总结世界书');
  if(previous){
    const {book:originBook,conflict}=resolveTaskOriginBook(previous);
    if(conflict||(originBook&&originBook!==initialBook))throw new Error('当前聊天的总结世界书已变更或解绑，请先取消本轮任务后重新开始');
  }
  const settings=getSettings(),specs=spec.kind==='batch'?spec.batches:[spec];
  const batches=previous?.batches?structuredClone(previous.batches):specs.map(item=>({spec:item,phase:'queued',...taskBatchFields(previous)}));
  const selected=previous?.selectedBatch??0;
  if(mode&&batches[selected])batches[selected].phase='queued';
  const task=beginTask(spec,previous),multiple=batches.length>1;
  if(!task.originBook&&initialBook)task.originBook=initialBook;
  let activeIndex=selected;
  const change=(index,phase,patch={},parentPhase)=>{
    activeIndex=index;Object.assign(batches[index],patch,{phase});
    return updateTask(task,{...taskBatchFields(batches[index]),batches,selectedBatch:index,phase:parentPhase??phase,message:multiple?`已完成 ${batches.filter(batch=>batch.phase==='complete').length} / ${batches.length} 批`:batches[index].message??''},{save:true});
  };
  try{
    updateTask(task,{originBook:task.originBook,batches,selectedBatch:selected},{save:true});
    await ensureWorldbookExists({taskId:task.id});checkTask(task);
    const boundBook=getActiveWorldbookName();
    if(task.originBook&&task.originBook!==boundBook)throw new Error('当前聊天的总结世界书已变更或解绑，请先取消本轮任务后重新开始');
    if(!task.originBook&&boundBook){task.originBook=boundBook;updateTask(task,{originBook:boundBook},{save:true});}
    await auditArchiveSources({taskId:task.id});checkTask(task);
    const pending=batches.map((batch,index)=>finished(batch)||mode&&index!==selected?-1:index).filter(index=>index>=0);
    const concurrency=settings.parallelBatches?settings.batchConcurrency:1;
    for(let cursor=0;cursor<pending.length;cursor+=concurrency){
      if(automatic&&!getSettings().enabled){for(const index of pending.slice(cursor))batches[index].phase='paused';break;}
      const wave=pending.slice(cursor,cursor+concurrency);
      let groupPhase = 'preparing';
      // Generate a bounded group together. All writes below remain in floor order.
      await Promise.all(wave.map(async index=>{
        const batch=batches[index],selectedMode=index===selected?mode:undefined;
        const advance = (phase, patch) => {
          if (phase === 'generating') groupPhase = phase;
          return change(index, phase, patch, wave.length > 1 ? groupPhase : phase);
        };
        try{
          await generateBatch(task,batch,settings,advance,selectedMode??retryMode(batch),index===selected?editedBody:undefined);
        }catch(error){
          if(error.name==='AbortError')throw error;
          advance('pending',failure(error,batch.phase,settings));
        }
      }));
      checkTask(task);
      for(const index of wave){
        const batch=batches[index];if(batch.phase==='pending')continue;
        try{await commitBatch(task,batch,(phase,patch)=>change(index,phase,patch,phase==='complete'?'visibility':phase));}
        catch(error){if(error.name==='AbortError')throw error;change(index,'pending',failure(error,batch.phase,settings));}
      }
      if(wave.some(index=>batches[index].phase==='pending'))break;
    }
    const incomplete=batches.findIndex(batch=>!finished(batch)),focus=incomplete>=0?incomplete:Math.max(0,batches.findLastIndex(batch=>batch.phase==='complete'));
    const message=incomplete>=0?(batches[focus].message||'还有批次待处理'):batches.some(batch=>batch.phase==='paused')?'本轮已暂停，已生成的结果已保存':multiple?`已保存 ${batches.filter(batch=>batch.phase==='complete').length} 批总结`:'总结已保存';
    finishTask(task,{...taskBatchFields(batches[focus]),batches,selectedBatch:focus,phase:incomplete>=0?'pending':'complete',message});
    return incomplete<0;
  }catch(error){
    if(error.name==='AbortError')return false;
    try{checkTask(task);}catch{return false;}
    cancelOwnRequests();
    const problem=failure(error,batches[activeIndex]?.phase,settings);
    Object.assign(batches[activeIndex],problem);
    try{finishTask(task,{...taskBatchFields(batches[activeIndex]),...problem,batches,selectedBatch:activeIndex});}
    catch{getHost()?.status('任务恢复记录暂时无法保存，请保留当前页面后重试','error');}
    return false;
  }
}
