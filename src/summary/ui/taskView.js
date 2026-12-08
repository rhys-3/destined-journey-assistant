import { getTask, subscribeTask, phaseLabels, canStopTask, canDiscardPendingTask, stopTask, dismissTask, clearTaskLog, selectTaskBatch } from '../taskState.js';
import { retryTask, skipPendingTask, discardPendingTask } from '../summary.js';
import { captureContext, checkContext, getHost, isBusy, runAction, SillyTavern } from '../../platform/lifecycle.js';
import { escapeHtml } from '../utils.js';

export const TASK_STYLES = `
.sa-task-batches{margin:10px 0}.sa-task-batch-list{display:grid;gap:5px;margin:7px 0}.sa-task-batch-list button{display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left}.sa-task-batch-list button[aria-current="true"]{border-color:var(--gold);color:var(--gold)}.sa-task-batch-list small{white-space:nowrap}.sa-task-batch-pages{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
.sa-notice-layer{position:fixed;top:var(--sa-toolbar-bottom,48px);left:max(8px,env(safe-area-inset-left));right:max(8px,env(safe-area-inset-right));z-index:2147483600;pointer-events:none;display:flex;justify-content:center;padding-top:6px}
.sa-notice{pointer-events:auto;width:min(430px,100%);box-sizing:border-box;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:12px 46px 10px 14px;box-shadow:0 8px 28px var(--shadow);position:relative;line-height:1.6;overflow-wrap:anywhere}
.sa-notice[hidden],.sa-notice-layer[hidden],[data-task-widget][hidden]{display:none}
.sa-notice-title{font-weight:600}.sa-notice button,.sa-task-widget button{border:1px solid var(--line);background:var(--soft);color:var(--ink);border-radius:7px;padding:7px 10px;min-height:36px;font:inherit;cursor:pointer}.sa-notice button:focus-visible,.sa-task-widget button:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
.sa-material-guidance{margin:8px 0}.sa-material-guidance p{margin:4px 0}
.sa-notice button:disabled,.sa-task-widget button:disabled{opacity:.55;cursor:default}.sa-task-widget button[data-task-discard]{color:var(--danger)}.sa-notice-actions,.sa-task-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.sa-notice .sa-notice-close{position:absolute;right:5px;top:5px;border:0;background:transparent;min-width:36px}
.sa-summary-badge{font-size:11px;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:8px;padding:3px 7px;white-space:nowrap}.orb .sa-summary-badge{position:absolute;right:0;top:-12px;pointer-events:none}
.sa-task-widget{border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:14px;background:var(--soft);color:var(--ink)}.sa-task-heading{display:flex;gap:12px;justify-content:space-between;align-items:baseline;flex-wrap:wrap}.sa-task-heading [data-task-title]{font-weight:600}.sa-task-widget textarea{box-sizing:border-box;width:100%;min-height:180px;background:var(--input);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:12px;resize:vertical;line-height:1.7;margin-top:10px}.sa-task-result,.sa-task-details{white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto;line-height:1.8;font:inherit;background:var(--input);padding:14px;border-radius:8px}.sa-task-details{max-height:200px;font-size:12px}.sa-task-reason,.sa-next-task-note{font-size:12px;color:var(--muted);margin:6px 0}.sa-task-widget [hidden]{display:none!important}.sa-task-widget .sa-disclosure{margin-top:10px}
@media(max-width:540px){.sa-notice{padding-left:11px;font-size:13px}.sa-notice button,.sa-task-widget button{min-height:40px}.sa-task-actions{gap:6px}}
@media(prefers-reduced-motion:reduce){.sa-notice,.sa-task-widget{animation:none!important;transition:none!important}}
`;
const mutations = '#sa-start-summary,#sa-start-custom-summary,#sa-start-mega-summary,#sa-confirm-mega-summary,#sa-bind-worldbook,#sa-switch-worldbook,#sa-unbind-worldbook,#sa-delete-worldbook,#sa-reset,#sa-vis-auto-hide,[id^="sa-vis-"]:is(button),[data-discussion-mutate],[data-action="regenerate"],[data-action="regenerate-mega"],[data-action="enable-summary"],[data-action="disable-summary"],[data-action="delete"],[data-action="delete-mega"],[data-action="activate-mega"],[data-action="deactivate-mega"],[data-action="restore-excluded"],[data-action="restore-all-excluded"],[data-action="rebaseline-invalid"],[data-action-reset-blocks],[data-action-reset-mega-blocks],[data-summary-reset],[data-record-save],[data-action="configuration-apply"],[data-action="configuration-recover"],[data-action="configuration-switch"]';
export function applyBusyRules(root) {
  if (!root) return;
  const busy = isBusy();
  for (const button of root.querySelectorAll(mutations)) {
    if(button.id==='sa-vis-refresh')continue;
    if (busy) { if (!button.hasAttribute('data-task-locked')) button.dataset.wasDisabled = String(button.disabled); button.dataset.taskLocked = 'true'; button.disabled = true; button.setAttribute('aria-describedby','sa-busy-reason'); }
    else if (button.hasAttribute('data-task-locked')) { button.disabled = button.dataset.wasDisabled === 'true'; delete button.dataset.taskLocked; delete button.dataset.wasDisabled; button.removeAttribute('aria-describedby'); }
  }
  for(const button of root.querySelectorAll('[data-floor-toggle]'))button.disabled=busy;
  for (const button of root.querySelectorAll('[data-action="view-edit"],[data-action="view-edit-mega"]')) button.textContent = busy ? '查看 / 复制' : '查看 / 编辑';
  const reason = root.querySelector('#sa-busy-reason'); if (reason) { reason.hidden = !busy; reason.textContent = '当前总结任务尚未结束：记录暂时只读。提示词和连接参数的修改将在下次任务生效。'; }
}
export function describeFloorRange(spec) {
  if (!Number.isInteger(spec?.startFloor) || !Number.isInteger(spec?.endFloor)) return '';
  return `#${spec.startFloor}—#${spec.endFloor}`;
}
// Actual floor count first, then the floor range. Tasks restored from before the
// balanced planner carry no count; they must keep showing the range only instead
// of inflating the number across discussion gaps.
export function describeSpecFloors(spec, batches) {
  const range = describeFloorRange(spec);
  if (!range) return '';
  const count = specFloorCount(spec, batches);
  return count === null ? range : `${count} 楼 · ${range}`;
}
function specFloorCount(spec, batches) {
  if (Number.isInteger(spec?.floorCount) && spec.floorCount > 0) return spec.floorCount;
  const values = (Array.isArray(batches) ? batches : []).map(batch => batch?.spec?.floorCount);
  return values.length && values.every(value => Number.isInteger(value) && value > 0) ? values.reduce((sum, value) => sum + value, 0) : null;
}
// Only automatic and immediate summary plans snapshot the retained range; the
// dedicated-range dialog never derives it. The "extra" note only applies when the
// snapshot kept more floors than the user's own setting asked for.
export function describeRetention(spec) {
  if (!Number.isInteger(spec?.retainedFloorCount) || spec.retainedFloorCount <= 0) return '';
  const range = Number.isInteger(spec.retainedStartFloor) && Number.isInteger(spec.retainedEndFloor) ? ` · #${spec.retainedStartFloor}—#${spec.retainedEndFloor}` : '';
  const extra = Number.isInteger(spec.keepFloorCount) && spec.retainedFloorCount > spec.keepFloorCount ? '（按完整 AI 回复多留）' : '';
  return `保留最近 ${spec.retainedFloorCount} 楼${range}${extra}`;
}
const materialGuidance = '<p>添加旧回复实际使用的正文标签。没有匹配标签时会自动读取整楼。若正文被排除，请移除相应的排除标签，再重试。</p><p>跳过会保留原消息，之后的自动总结将跳过这段楼层。</p>';
const selectedBatch = task => task.batches?.[task.selectedBatch ?? 0];
function materialBatch(task) {
  if (task.running || task.phase !== 'pending') return null;
  const batch = selectedBatch(task) ?? task;
  return batch.phase === 'pending' && batch.errorKind === 'material' ? batch : null;
}
function taskMessage(task) {
  const batch = ['pending', 'stopped'].includes(task.phase) ? selectedBatch(task) : null;
  if (batch?.phase === 'queued') return '此批尚未开始';
  if (batch?.phase === 'stopped') return batch.message || '本次已停止，等待手动继续';
  return (batch ? batch.message : task.message) || phaseLabels[task.phase];
}
export function taskSummary(task) {
  if (!task) return '';
  const material = materialBatch(task);
  if (material) return `⚠ 第 ${(task.selectedBatch ?? 0) + 1} 批未读到 AI 正文 · ${describeSpecFloors(material.spec)}`;
  const prefix = task.running ? '◌ ' : task.phase === 'complete' ? '✓ ' : '⚠ ';
  if (!task.running && ['pending', 'stopped'].includes(task.phase) && task.batches?.length > 1) {
    const batch = selectedBatch(task);
    if (batch) {
      const floors = describeSpecFloors(batch.spec);
      return `${prefix}第 ${(task.selectedBatch ?? 0) + 1} 批：${taskMessage(task)}${floors ? ` · ${floors}` : ''}`;
    }
  }
  const floors = describeSpecFloors(task.spec, task.batches);
  return `${prefix}${task.running ? phaseLabels[task.phase] : taskMessage(task)}${floors ? ` · ${floors}` : ''}`;
}
const retryLabel = task => task.batches?.length>1?'继续未完成批次':task.errorKind === 'visibility' ? '重试隐藏' : task.errorKind === 'save' ? '重试保存' : task.phase === 'stopped' ? '继续本次' : '重试生成';
function retryFromView(mode) {
  return runAction(async () => {
    const token = captureContext();
    await getHost().flush();
    checkContext(token);
    return retryTask(mode);
  });
}
function skipFromView() {
  return runAction(() => {
    const task = getTask();
    if (!task) return false;
    return skipPendingTask(task.id, task.selectedBatch ?? 0);
  });
}
function discardFromView(widget) {
  return runAction(async () => {
    const token = captureContext();
    const task = getTask();
    if (!canDiscardPendingTask(task)) return false;
    const taskId = task.id;
    const completed = (task.batches ?? []).filter(batch => batch.phase === 'complete').length;
    const bodyEl = widget?.querySelector?.('[data-task-body]');
    const hasUnsavedDraft = !!bodyEl && !bodyEl.hidden && bodyEl.value !== (task.body ?? '');
    const lines = ['确定要取消本轮未完成的总结任务吗？'];
    lines.push(completed > 0
      ? `本轮已保存的 ${completed} 批总结会保留在世界书中；未完成批次不会加入排除名单，取消后可调整设置重新总结。`
      : '取消后将清空未完成任务队列，不会将楼层加入排除名单，可随时调整设置重新总结。');
    if (hasUnsavedDraft) lines.push('当前编辑框内有尚未保存的修改，取消后将一并放弃。');
    const confirmed = await SillyTavern.callGenericPopup(
      lines.join('\n\n'),
      SillyTavern.POPUP_TYPE.CONFIRM,
      undefined,
      { okButton: '取消本轮任务', cancelButton: '保留任务' },
    );
    if (confirmed !== SillyTavern.POPUP_RESULT.AFFIRMATIVE) return false;
    checkContext(token);
    if (!discardPendingTask(taskId)) return false;
    if (bodyEl) bodyEl.value = '';
    getHost()?.status('已取消本轮未完成任务，未排除剩余楼层', 'success');
    return true;
  });
}
function openTaskLocation(tab) {
  const host = getHost();
  const task = getTask();
  if (task && !(task.running ? task.dismissedProgress : task.dismissedFinal)) dismissTask();
  host.openSummary();
  queueMicrotask(() => {
    const root = host.getRoot();
    root.querySelector(`.sa-tab-item[data-tab="${tab}"]`)?.click();
    const reveal = (target, block) => {
      // The outer panel restores its previous scroll over two frames after switching pages.
      const view = target.ownerDocument.defaultView;
      view.requestAnimationFrame(() => view.requestAnimationFrame(() => target.scrollIntoView({ block })));
    };
    if (tab === 'settings') {
      root.querySelector('[data-sub-nav="tags"]')?.click();
      const input = root.querySelector('#sa-include-tags');
      if (input) {
        input.focus({ preventScroll: true });
        reveal(input, 'center');
      }
      return;
    }
    const widget = root.querySelector('[data-task-widget]:not([hidden])');
    if (!widget) return;
    for (const details of widget.querySelectorAll('details:not([hidden])')) details.open = true;
    widget.querySelector('[data-task-title]').focus({ preventScroll: true });
    reveal(widget, 'start');
  });
}
function renderTaskBatches(widget, task) {
  const target=widget.querySelector('[data-task-batches]'),batches=task.batches??[];
  target.hidden=batches.length<2;if(target.hidden)return;
  const pages=Math.ceil(batches.length/8),page=Math.max(0,Math.min(pages-1,task.running?Math.floor((task.selectedBatch??0)/8):Number(widget.dataset.batchPage??Math.floor((task.selectedBatch??0)/8))));
  widget.dataset.batchPage=page;
  const labels={...phaseLabels,queued:'未开始',skipped:'已跳过',paused:'未执行'};
  const roundFloors = describeSpecFloors(task.spec, batches);
  const roundMeta = roundFloors ? ` · ${roundFloors}` : '';
  target.innerHTML=`<div>本轮 ${batches.length} 批${roundMeta} · 已完成 ${batches.filter(batch=>batch.phase==='complete').length} 批</div><div class="sa-task-batch-list">${batches.slice(page*8,page*8+8).map((batch,offset)=>{const index=page*8+offset;return `<button type="button" data-task-batch="${index}" aria-current="${index===(task.selectedBatch??0)}" ${task.running||['complete','skipped','paused'].includes(batch.phase)?'disabled':''}><span>第 ${index+1} 批 · ${describeSpecFloors(batch.spec)}</span><small>${labels[batch.phase]??'待处理'}</small></button>`;}).join('')}</div>${pages>1?`<div class="sa-task-batch-pages"><button type="button" data-task-batch-page="-1" ${page===0?'disabled':''}>上一页</button><span>${page+1} / ${pages}</span><button type="button" data-task-batch-page="1" ${page+1>=pages?'disabled':''}>下一页</button></div>`:''}`;
}
export function refreshTaskWidget(panel) {
  applyBusyRules(panel);
  const widget = panel?.querySelector('[data-task-widget]'); if (!widget) return;
  const task = getTask(); widget.hidden = !task;
  if (!task) return;
  if (widget.dataset.taskId !== task.id) {
    widget.dataset.taskId = task.id;
    widget.innerHTML = `
      <div class="sa-task-heading"><div data-task-title role="status" aria-live="polite" tabindex="-1"></div><span class="sa-task-reason" data-task-elapsed></span></div>
      <ol class="sa-task-log" data-task-log aria-label="本次任务日志"></ol>
      <p class="sa-task-reason" data-task-message></p>
      <div class="sa-material-guidance" data-task-material hidden>${materialGuidance}</div>
      <p class="sa-task-reason" data-task-retention hidden></p>
      <div class="sa-task-actions" data-task-main-actions>
        <button data-task-stop>停止本次任务</button><button data-task-extraction hidden>调整提取标签</button>
        <button data-task-retry></button><button data-task-skip>跳过此批</button><button data-task-discard hidden>取消本轮任务</button>
      </div>
      <details class="sa-disclosure" data-task-details hidden>
        <summary><span>处理待完成结果</span><span class="sa-disclosure-arrow" aria-hidden="true">⌄</span></summary>
        <div class="sa-disclosure-content">
          <textarea data-task-body aria-label="待处理总结正文"></textarea>
          <div class="sa-task-actions"><button data-task-copy>复制正文</button><button data-task-save>保存编辑后的正文</button><button data-task-regenerate>重新生成</button></div>
        </div>
      </details>
      <details class="sa-disclosure" data-task-tech-section hidden>
        <summary><span>错误详情与原始返回</span><span class="sa-disclosure-arrow" aria-hidden="true">⌄</span></summary>
        <pre class="sa-task-details" data-task-tech></pre>
      </details>`;
    widget.querySelector('[data-task-stop]').onclick = stopTask;
    widget.querySelector('[data-task-extraction]').onclick = () => openTaskLocation('settings');
    widget.querySelector('[data-task-retry]').onclick = () => retryFromView();
    widget.querySelector('[data-task-regenerate]').onclick = () => retryFromView('generate');
    widget.querySelector('[data-task-save]').onclick = () => runAction(() => retryTask('save', widget.querySelector('[data-task-body]').value));
    widget.querySelector('[data-task-skip]').onclick = skipFromView;
    widget.querySelector('[data-task-discard]').onclick = () => discardFromView(widget);
    widget.querySelector('[data-task-copy]').onclick = () => panel.ownerDocument.defaultView.navigator.clipboard.writeText(widget.querySelector('[data-task-body]').value).catch(() => getHost()?.status('复制失败，可在文本框内手动选择复制','error'));
    widget.querySelector('[data-task-body]').value = task.body ?? '';
    const batches=widget.ownerDocument.createElement('div');batches.className='sa-task-batches';batches.dataset.taskBatches='';widget.querySelector('[data-task-log]').before(batches);
    delete widget.dataset.batchPage;
    batches.onclick=event=>{
      const page=event.target.closest('[data-task-batch-page]');
      if(page){widget.dataset.batchPage=Number(widget.dataset.batchPage??0)+Number(page.dataset.taskBatchPage);refreshTaskWidget(panel);return;}
      const button=event.target.closest('[data-task-batch]');if(!button)return;
      const bodyEl = widget.querySelector('[data-task-body]');
      if(!bodyEl.hidden && bodyEl.value!==(getTask()?.body??'')){getHost()?.status('请先保存当前批次的修改，再切换批次。','info');return;}
      selectTaskBatch(Number(button.dataset.taskBatch));
    };
    const clear=widget.ownerDocument.createElement('button');clear.type='button';clear.dataset.taskClearLog='';clear.textContent='清除日志';clear.title='清除日志，不删除总结记录或未完成任务';
    widget.querySelector('.sa-task-heading').append(clear);
    clear.onclick=()=>{try{clearTaskLog();getHost()?.status('日志已清除','success');}catch(error){getHost()?.status(error.message,'error');}};
  }
  const pending = canDiscardPendingTask(task);
  const currentBatch = selectedBatch(task);
  const material = !!materialBatch(task);
  const actionable = pending && (!task.batches?.length || !['queued', 'complete', 'skipped', 'paused'].includes(currentBatch?.phase));
  const canSkip = actionable && (currentBatch ? currentBatch.saved !== true : task.saved !== true);
  const editable = actionable && !material;
  widget.querySelector('[data-task-title]').textContent = taskSummary(task);
  renderTaskBatches(widget,task);
  const log = widget.querySelector('[data-task-log]');
  const logHtml = (task.log ?? [{ at: task.startedAt, phase: task.phase }]).map(item => `<li><time>${escapeHtml(new Date(item.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}))}</time><span>${escapeHtml(phaseLabels[item.phase] ?? item.phase)}</span></li>`).join('');
  if (log.innerHTML !== logHtml) log.innerHTML = logHtml;
  widget.querySelector('[data-task-clear-log]').disabled=task.phase!=='complete'&&!logHtml;
  const message = widget.querySelector('[data-task-message]');
  message.hidden = task.phase === 'complete' || material;
  message.textContent = task.running ? '关闭面板可继续聊天；本次使用开始时的设置。' : taskMessage(task);
  widget.querySelector('[data-task-material]').hidden = !material;
  const retention = widget.querySelector('[data-task-retention]');
  if (retention) { const text = describeRetention(task.spec); retention.hidden = !text; retention.textContent = text; }
  const body = widget.querySelector('[data-task-body]');
  body.readOnly = !editable;
  body.hidden = !editable;
  if (!editable) body.value = '';
  const bodyKey=task.id+':'+(task.selectedBatch??0)+':'+task.phase;
  const details = widget.querySelector('[data-task-details]');
  if (editable && widget.dataset.bodyKey !== bodyKey) {
    body.value = task.body ?? '';
    details.open = true;
  }
  widget.dataset.bodyKey=bodyKey;
  details.hidden = !editable;
  widget.querySelector('[data-task-main-actions]').hidden = task.phase === 'complete';
  widget.querySelector('[data-task-tech]').textContent = pending ? [task.details, task.raw].filter(Boolean).join('\n\n') : '';
  widget.querySelector('[data-task-tech-section]').hidden = !pending || !(task.details || task.raw);
  const stop = widget.querySelector('[data-task-stop]'); stop.hidden = !task.running; stop.disabled = !canStopTask(task);
  widget.querySelector('[data-task-retry]').hidden = !pending; widget.querySelector('[data-task-retry]').textContent = retryLabel(task);
  const extraction = widget.querySelector('[data-task-extraction]');
  extraction.hidden = extraction.disabled = !material;
  const skip = widget.querySelector('[data-task-skip]');
  skip.hidden = skip.disabled = !canSkip;
  const discard = widget.querySelector('[data-task-discard]');
  discard.hidden = discard.disabled = !pending;
  for (const action of ['save','regenerate','copy']) widget.querySelector(`[data-task-${action}]`).hidden = !editable;
  widget.querySelector('[data-task-save]').disabled = !task.sources?.length || task.saved === true;
  widget.querySelector('[data-task-elapsed]').textContent = `已用 ${Math.max(0,Math.floor(((task.endedAt ?? Date.now())-task.startedAt)/1000))} 秒${task.running && !canStopTask(task) ? ' · 正在提交，暂不能停止' : ''}`;
}
export function createTaskView(host) {
  let layer, card, seenId, timer;
  const root = () => host.getRoot?.();
  const view = () => openTaskLocation('status');
  function refresh() {
    const app = root(); if (!app) return;
    const task = getTask();
    for (const parent of app.querySelectorAll('.orb,.panel-header .panel-title,.header-title')) {
      let badge = parent.querySelector('.sa-summary-badge');
      if (task && task.phase !== 'complete') { if (!badge) { badge = app.ownerDocument.createElement('span'); badge.className = 'sa-summary-badge'; parent.append(badge); } badge.textContent = task.running ? '总结中' : '待处理'; }
      else badge?.remove();
    }
    // A persistent compact badge also remains visible while another assistant page is open.
    const panel = app.querySelector('.panel');
    if (panel) {
      let badge = panel.querySelector('[data-summary-global-status]');
      if (!badge) { badge = app.ownerDocument.createElement('button'); badge.type = 'button'; badge.className = 'sa-summary-badge'; badge.dataset.summaryGlobalStatus = ''; badge.onclick = view; panel.querySelector('header,.panel-header,.panel-head')?.append(badge); }
      badge.hidden = !task || task.phase === 'complete'; badge.textContent = task?.running ? '总结中 · 查看' : '总结待处理 · 查看';
      let reason=panel.querySelector('[data-summary-lock-reason]');
      if(!reason){reason=app.ownerDocument.createElement('span');reason.dataset.summaryLockReason='';reason.className='sa-task-reason';panel.querySelector('.configuration-shortcut')?.append(reason);}
      reason.textContent=isBusy()?'当前总结任务尚未结束，配置切换暂不可用':'';
    }
    refreshTaskWidget(app);
    if (!layer?.isConnected) { layer = app.ownerDocument.createElement('div'); layer.className = 'sa-notice-layer'; app.append(layer); }
    const visible = task && (task.running ? !task.dismissedProgress : !task.dismissedFinal && (task.phase !== 'complete' || (!task.dismissedProgress && Date.now() - task.endedAt < 4000)));
    layer.hidden = !visible; if (!visible) return;
    const toolbar = app.ownerDocument.querySelector('#top-bar,#top-settings-holder');
    layer.style.setProperty('--sa-toolbar-bottom', `${Math.max(0,toolbar?.getBoundingClientRect().bottom ?? 42)}px`);
    if (seenId !== task.id || !card?.isConnected) {
      seenId = task.id;
      layer.innerHTML = `
        <section class="sa-notice" aria-label="总结任务提示">
          <div class="sa-notice-title" role="status" aria-live="polite"></div><div data-notice-elapsed></div>
          <div class="sa-material-guidance" data-notice-material hidden>${materialGuidance}</div>
          <div class="sa-notice-actions">
            <button data-notice-view>查看</button><button data-notice-stop>停止本次</button>
            <button data-notice-extraction hidden>调整提取标签</button><button data-notice-retry></button><button data-notice-skip hidden>跳过此批</button>
          </div>
          <button class="sa-notice-close" aria-label="关闭提示，任务继续">×</button>
        </section>`;
      card = layer.firstElementChild;
      card.querySelector('.sa-notice-close').onclick = dismissTask;
      card.querySelector('[data-notice-view]').onclick = view;
      card.querySelector('[data-notice-stop]').onclick = stopTask;
      card.querySelector('[data-notice-retry]').onclick = () => retryFromView();
      card.querySelector('[data-notice-extraction]').onclick = () => openTaskLocation('settings');
      card.querySelector('[data-notice-skip]').onclick = skipFromView;
    }
    card.querySelector('.sa-notice-title').textContent = taskSummary(task);
    card.querySelector('[data-notice-elapsed]').textContent = task.running ? `已用 ${Math.floor((Date.now()-task.startedAt)/1000)} 秒` : '';
    const stop = card.querySelector('[data-notice-stop]'); stop.hidden = !task.running; stop.disabled = !canStopTask(task);
    const retry = card.querySelector('[data-notice-retry]'); retry.hidden = task.running || task.phase === 'complete'; retry.textContent = retryLabel(task);
    const material = !!materialBatch(task);
    card.querySelector('[data-notice-material]').hidden = !material;
    for (const action of ['extraction', 'skip']) {
      const button = card.querySelector(`[data-notice-${action}]`);
      button.hidden = button.disabled = !material;
    }
  }
  const off = subscribeTask(refresh); timer = setInterval(refresh, 1000);
  return { refresh, destroy() { clearInterval(timer); off(); layer?.remove(); root()?.querySelectorAll('.sa-summary-badge').forEach(badge => badge.remove()); } };
}
