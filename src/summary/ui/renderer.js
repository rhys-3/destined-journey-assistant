import { errorCatched } from '../errorHandler.js';
import { escapeHtml, compressRanges } from '../utils.js';
import { getSettings } from '../storage.js';
import { getActiveWorldbookName, isChatWorldbookBound, getAllSummaryEntriesForDisplay, getLastSummarizedFloor, getCoverage, isEntryDisabled } from '../worldbook.js';
import { normalizeExcludedRanges, parseRange, recordValid } from '../provenance.js';
import { computeSummaryPreview } from '../summary.js';
import { floorRange } from './planPreview.js';
import { formatSummaryModeSummary } from './panel.js';
/**
 * ui/renderer.js
 * 状态信息与条目列表渲染
 * 依赖: utils.js, storage.js, worldbook.js, errorHandler.js, ui/planPreview.js
 */

const renderEntryList = (entries, selectionMode = false) => {
  if (!entries || entries.length === 0) {
    return '<div class="sa-empty">暂无总结条目</div>';
  }
  return entries
    .map(
      (e) => {
        const isMega = e.selectableReason === 'mega';
        const statusBadge = selectionMode
          ? (isMega ? '<span class="sa-entry-badge sa-entry-badge-mega" title="已被大总结包含">已大总结</span>' :
             (e.selectable ? '' : (e.disabled ? '<span class="sa-entry-badge sa-entry-badge-disabled" title="条目已禁用">已禁用</span>' : '')))
          : '';
        return `
    <div class="sa-entry-item ${e.selectable ? 'sa-entry-selectable' : ''} ${selectionMode && !e.selectable ? 'sa-entry-unavailable' : ''}" data-entry-name="${escapeHtml(e.name)}">
      ${e.selectable ? `<input type="checkbox" class="sa-entry-checkbox" data-entry-name="${escapeHtml(e.name)}">` : ''}
      <span class="sa-entry-name ${e.disabled ? 'sa-entry-disabled' : ''}" title="${escapeHtml(e.name)}">
        ${escapeHtml(e.name)}
      </span>
      ${statusBadge}
      ${e.invalid ? '<span class="sa-entry-badge">来源已变化，需重生成</span>' : ''}
      <div class="sa-entry-actions">
        <button class="sa-btn sa-btn-sm" data-action="view-edit" data-name="${escapeHtml(e.name)}">查看/编辑</button>
        <button class="sa-btn sa-btn-sm" data-action="regenerate" data-name="${escapeHtml(e.name)}">重新生成</button>
        <button class="sa-btn sa-btn-sm" data-action="${e.disabled ? 'enable-summary' : 'disable-summary'}" data-name="${escapeHtml(e.name)}">${e.disabled ? '启用' : '停用'}</button>
        <button class="sa-btn sa-btn-sm sa-btn-danger" data-action="delete" data-name="${escapeHtml(e.name)}">删除</button>
      </div>
    </div>
  `;
      }
    )
    .join('');
};

const renderMegaEntryList = (entries) => {
  if (!entries || entries.length === 0) {
    return '<div class="sa-empty">暂无大总结条目</div>';
  }
  return entries
    .map(
      (e) => `
    <div class="sa-entry-item sa-mega-entry-item">
      <span class="sa-entry-name ${e.disabled ? 'sa-entry-disabled' : ''}" title="${escapeHtml(e.name)}">
        🔷 ${escapeHtml(e.name)}
      </span>
      ${e.disabled ? '<span class="sa-entry-badge sa-entry-badge-disabled" title="条目已关闭">已关闭</span>' : ''}
      ${e.invalid ? `<span class="sa-entry-badge" title="${escapeHtml(String(e.invalid))}">${String(e.invalid).startsWith('缺少') ? '来源记录缺失' : '来源已变化'}</span>` : ''}
      <div class="sa-entry-actions">
        <button class="sa-btn sa-btn-sm" data-action="view-edit-mega" data-name="${escapeHtml(e.name)}">查看/编辑</button>
        <button class="sa-btn sa-btn-sm" data-action="regenerate-mega" data-name="${escapeHtml(e.name)}">重新生成</button>
        ${e.disabled
          ? `<button class="sa-btn sa-btn-sm sa-btn-success" data-action="activate-mega" data-name="${escapeHtml(e.name)}">启用</button>`
          : `<button class="sa-btn sa-btn-sm sa-btn-warn" data-action="deactivate-mega" data-name="${escapeHtml(e.name)}">回档</button>`
        }
        <button class="sa-btn sa-btn-sm sa-btn-danger" data-action="delete-mega" data-name="${escapeHtml(e.name)}">删除</button>
      </div>
    </div>
  `
    )
    .join('');
};

const renderStatusInfo = errorCatched(async () => {
  const settings = getSettings();
  const lastId = getLastMessageId();
  const { book: coverageBook, floors, archive, entries: coverageEntries, sources: coverageSources } = await getCoverage();
  const entries = await getAllSummaryEntriesForDisplay();
  const activeBook = coverageBook || '';
  const excludedRanges = activeBook ? normalizeExcludedRanges(archive.excluded) : [];
  const disabledRanges = coverageEntries
    .filter(entry => isEntryDisabled(entry) && !archive.records[entry.name]?.invalid && archive.records[entry.name]?.committed !== false)
    .map(entry => parseRange(entry.name))
    .filter(Boolean);
  const hasDisabledOverlap = excludedRanges.some(range => disabledRanges.some(disabled => disabled.start <= range.end && disabled.end >= range.start));
  const invalidEntries = activeBook && lastId >= 0
    ? coverageEntries.filter(entry => {
        const range = parseRange(entry.name);
        const record = archive.records[entry.name];
        return range && range.end <= lastId && record?.committed !== false && (Boolean(record?.invalid) || !recordValid(entry, archive, coverageSources, coverageEntries));
      })
    : [];
  const excludedHtml = excludedRanges.length ? `
    <div class="sa-excluded-bar" data-excluded-ranges>
      <div class="sa-excluded-head">
        <span>已排除楼层（跳过或删除后暂不自动总结，共 ${excludedRanges.length} 段）</span>
        ${excludedRanges.length > 1 ? `<button type="button" class="sa-btn sa-btn-sm" data-action="restore-all-excluded" data-book="${escapeHtml(activeBook)}">全部恢复</button>` : ''}
      </div>
      <div class="sa-excluded-list">
        ${excludedRanges.map(range => `<div class="sa-excluded-item"><span class="sa-excluded-range">${escapeHtml(floorRange(range.start, range.end))}</span><button type="button" class="sa-btn sa-btn-sm" data-action="restore-excluded" data-start="${range.start}" data-end="${range.end}" data-book="${escapeHtml(activeBook)}">恢复待总结</button></div>`).join('')}
      </div>
      ${hasDisabledOverlap ? '<p class="sa-hint sa-excluded-note">对应区间存在已停用的总结条目：继续使用原总结请在下方重新启用；如需重新总结，请先删除该停用条目，再点此恢复待总结。</p>' : ''}
    </div>` : '';
  const invalidHtml = invalidEntries.length ? `
    <div class="sa-excluded-bar" data-invalid-records>
      <div class="sa-excluded-head">
        <span>有 ${invalidEntries.length} 条总结记录与当前楼层来源不一致（改名、删改旧楼等会触发）</span>
        <button type="button" class="sa-btn sa-btn-sm" data-action="rebaseline-invalid" data-count="${invalidEntries.length}" data-book="${escapeHtml(activeBook)}">按当前楼层重新校准</button>
      </div>
      <p class="sa-hint sa-excluded-note">如需重写请点对应条目的「重新生成」；若确认现有总结仍可沿用，可重新校准以解除「来源已变化」限制，不会改写总结正文或展开已隐藏楼层。</p>
    </div>` : '';
  const all = lastId < 0 ? [] : getChatMessages(`0-${lastId}`, {role:'all',hide_state:'all',include_swipes:false});
  // Same planner the trigger uses: never recount discussion or excluded floors here.
  const preview = await computeSummaryPreview(settings);
  const unsummarized = preview.unsummarizedCount;
  const triggerProgress =
    preview.triggerFloorCount > 0
      ? Math.min(100, Math.round((unsummarized / preview.triggerFloorCount) * 100))
      : 0;
  const planBatches = preview.plans.length ? `${preview.plans.length} 批 · 实际 ${preview.plannedFloorCount} 楼` : '本轮没有完整批次';
  const retainedRange = floorRange(preview.retainedStartFloor, preview.retainedEndFloor);
  const planRetained = preview.retainedFloorCount ? `${preview.retainedFloorCount} 楼${retainedRange ? `（${retainedRange}）` : ''}` : '无';
  const hiddenMsgs =
    lastId >= 0
      ? getChatMessages(`0-${lastId}`, {
          role: 'all',
          hide_state: 'hidden',
          include_swipes: false,
        })
      : [];
  const hiddenIds = hiddenMsgs.map((m) => m.message_id).filter(Number.isFinite);
  const model =
    settings.apiMode === 'custom' && settings.customApiModel
      ? `(${escapeHtml(settings.customApiModel)})`
      : '';
  return `
    <div class="sa-metrics"><div class="sa-metric"><strong>${floors.size}</strong><span>已覆盖楼层</span></div><div class="sa-metric"><strong>${unsummarized}</strong><span>未总结消息</span></div><div class="sa-metric"><strong>${entries.length}</strong><span>普通总结记录</span></div></div>
    ${excludedHtml}${invalidHtml}
    <details class="sa-disclosure" data-coverage-details><summary><span>查看覆盖范围与触发条件</span><span class="sa-disclosure-arrow" aria-hidden="true">⌄</span></summary>
    <div class="sa-status-grid">
      <span class="sa-status-label">总楼层数</span>
      <span class="sa-status-value">${all.length}（楼层编号从 0 开始）</span>
      <span class="sa-status-label">总结条目数</span>
      <span class="sa-status-value">${entries.length}</span>
      <span class="sa-status-label">有效覆盖楼层</span>
      <span class="sa-status-value">${escapeHtml(compressRanges([...floors].sort((a,b)=>a-b))) || '尚未总结'}</span>
      <span class="sa-status-label">未总结消息</span>
      <span class="sa-status-value">${unsummarized} 条</span>
      <span class="sa-status-label">触发进度</span>
      <span class="sa-status-value">
        ${unsummarized}/${preview.triggerFloorCount} (${triggerProgress}%)
        <div class="sa-progress-bar"><div class="sa-progress-fill" style="width:${triggerProgress}%"></div></div>
      </span>
      <span class="sa-status-label">本轮计划</span>
      <span class="sa-status-value">${planBatches}</span>
      <span class="sa-status-label">保留最近</span>
      <span class="sa-status-value" title="按完整 AI 回复收尾，实际保留范围可能多于设置的保留楼层数">${planRetained}</span>
      <span class="sa-status-label">本轮后未总结</span>
      <span class="sa-status-value">${preview.remainingCount} 楼</span>
      <span class="sa-status-label">API 模式</span>
      <span class="sa-status-value">${settings.apiMode === 'custom' ? '自定义API' : '酒馆主API'} ${model}</span>
      <span class="sa-status-label">发送模式</span>
      <span class="sa-status-value">${escapeHtml(formatSummaryModeSummary(settings))}</span>
      <span class="sa-status-label">绑定世界书</span>
      <span class="sa-status-value">${isChatWorldbookBound() ? `✅ ${escapeHtml(getActiveWorldbookName())}` : '❌ 未绑定'}</span>
      <span class="sa-status-label">当前隐藏楼层</span>
      <span class="sa-status-value" title="${hiddenIds.join(', ')}">${escapeHtml(compressRanges(hiddenIds)) || '无'}</span>
    </div>
    </details>
  `;
});

export { renderEntryList, renderMegaEntryList, renderStatusInfo };
