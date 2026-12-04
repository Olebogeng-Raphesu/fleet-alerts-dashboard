/*
 * ui.js — reusable screen components shared by every version.
 * Components take data and return HTML text. Every value is escaped unless it
 * is wrapped with UI.trustedHtml(), which marks HTML that a component built.
 */
(function (root) {
  'use strict';

  // ---------- safe HTML ----------

  const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);
  }

  function trustedHtml(html) {
    return { trustedHtml: String(html) };
  }

  function toHtml(content) {
    return content && content.trustedHtml !== undefined ? content.trustedHtml : escapeHtml(content);
  }

  function buildAttributes(attributes) {
    return Object.keys(attributes || {})
      .filter((name) => attributes[name] !== null && attributes[name] !== undefined && attributes[name] !== false)
      .map((name) => ' ' + name + '="' + escapeHtml(attributes[name] === true ? '' : attributes[name]) + '"')
      .join('');
  }

  // ---------- formatting (the buses run in Helsinki, so times are Helsinki time) ----------

  const HELSINKI = 'Europe/Helsinki';
  const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: HELSINKI, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const dayMonthFormat = new Intl.DateTimeFormat('en-GB', { timeZone: HELSINKI, day: 'numeric', month: 'short' });
  const offsetFormat = new Intl.DateTimeFormat('en-US', { timeZone: HELSINKI, timeZoneName: 'shortOffset' });

  const isValidTime = (milliseconds) => typeof milliseconds === 'number' && Number.isFinite(milliseconds);

  // Finland uses EET (UTC+2) in winter and EEST (UTC+3) in summer.
  function getHelsinkiZoneName(milliseconds) {
    const offsetPart = offsetFormat.formatToParts(new Date(milliseconds)).find((part) => part.type === 'timeZoneName');
    return offsetPart && offsetPart.value === 'GMT+3' ? 'EEST' : 'EET';
  }

  function formatTime(milliseconds) {
    return isValidTime(milliseconds) ? timeFormat.format(new Date(milliseconds)) : '—';
  }

  function formatTimeWithZone(milliseconds) {
    return isValidTime(milliseconds) ? formatTime(milliseconds) + ' ' + getHelsinkiZoneName(milliseconds) : '—';
  }

  function formatDateTime(milliseconds) {
    return isValidTime(milliseconds) ? dayMonthFormat.format(new Date(milliseconds)) + ', ' + formatTimeWithZone(milliseconds) : '—';
  }

  function formatAge(milliseconds) {
    const seconds = Math.max(0, Math.round(milliseconds / 1000));
    if (seconds < 60) return seconds + 's ago';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + 'm ' + (seconds % 60) + 's ago';
    return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm ago';
  }

  function formatCoordinates(report) {
    return Number(report.latitude).toFixed(4) + '°, ' + Number(report.longitude).toFixed(4) + '°';
  }

  // "22/88" is shown as "22/088", the way the tracking team writes vehicle numbers.
  function formatVehicleId(vehicleId) {
    const parts = String(vehicleId).split('/');
    return parts.length === 2 ? parts[0] + '/' + parts[1].padStart(3, '0') : String(vehicleId);
  }

  function formatLine(report) {
    return report.lineNumber || report.routeId || '?';
  }

  // ---------- components ----------

  function renderCard(options) {
    const header = options.title === undefined ? '' :
      '<div class="card-head"><div><h2>' + toHtml(options.title) + '</h2>' +
      (options.subtitle !== undefined ? '<div class="sub">' + toHtml(options.subtitle) + '</div>' : '') +
      '</div></div>';
    return '<section class="card"' + buildAttributes({ id: options.id }) + '>' + header + toHtml(options.body) + '</section>';
  }

  function renderBadge(kind, text) {
    return '<span class="badge badge-' + escapeHtml(kind) + '">' + escapeHtml(text) + '</span>';
  }

  function renderChip(text) {
    return '<span class="chip">' + escapeHtml(text) + '</span>';
  }

  function renderFreshnessBadge(isStale) {
    return isStale ? renderBadge('stale', 'Stale') : renderBadge('fresh', 'Fresh');
  }

  function renderNoteCountBadge(count) {
    return count > 0 ? renderBadge('note', count + (count === 1 ? ' note' : ' notes')) : '';
  }

  function renderEmptyState(message) {
    return '<p class="empty">' + escapeHtml(message) + '</p>';
  }

  function renderNotice(content) {
    return '<div class="notice">' + toHtml(content) + '</div>';
  }

  function renderLineNumber(report) {
    return trustedHtml('<span class="route">' + escapeHtml(formatLine(report)) + '</span>');
  }

  function renderTimeWithAge(milliseconds, ageMilliseconds) {
    return trustedHtml(escapeHtml(formatTime(milliseconds)) + '<div class="age">' + escapeHtml(formatAge(ageMilliseconds)) + '</div>');
  }

  function renderTableRow(row, columns) {
    const className = [row.isClickable ? 'clickable' : '', row.isSelected ? 'selected' : ''].filter(Boolean).join(' ');
    const attributes = Object.assign({
      class: className || null,
      tabindex: row.isClickable ? 0 : null,
      'aria-selected': row.isSelected ? 'true' : null
    }, row.attributes);
    const cells = row.cells.map((cell, index) => '<td' + buildAttributes({ class: columns[index] && columns[index].className }) + '>' + toHtml(cell) + '</td>');
    return '<tr' + buildAttributes(attributes) + '>' + cells.join('') + '</tr>';
  }

  /**
   * renderTable({ columns: [{ label, className }], rows: [{ cells, attributes, isSelected, isClickable }], emptyMessage })
   */
  function renderTable(options) {
    if (options.rows.length === 0) return renderEmptyState(options.emptyMessage || 'Nothing to show yet.');
    const headings = options.columns.map((column) => '<th' + buildAttributes({ class: column.className }) + '>' + escapeHtml(column.label) + '</th>');
    const rows = options.rows.map((row) => renderTableRow(row, options.columns));
    return '<table class="table"><thead><tr>' + headings.join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }

  function renderReportSummary(report) {
    return '<div class="report-chip"><b>' + escapeHtml(formatVehicleId(report.vehicleId)) + ' · ' + escapeHtml(formatTimeWithZone(report.reportTime)) + '</b>' +
      '<span>' + escapeHtml(formatCoordinates(report)) + (report.lineNumber ? ' · line ' + escapeHtml(report.lineNumber) : '') +
      (report.routeId ? ' · route ID ' + escapeHtml(report.routeId) : '') + '</span></div>';
  }

  function renderNoteCard(note, options) {
    const linksToReport = Boolean(options && options.linksToReport);
    const attributes = linksToReport ? buildAttributes({ 'data-note-vehicle': note.vehicleId, 'data-note-report': note.reportId, tabindex: 0, role: 'button' }) : '';
    const reportLabel = linksToReport ? ' · on ' + formatVehicleId(note.vehicleId) + ' report ' + formatTime(note.report.reportTime) : '';
    return '<div class="note-card' + (linksToReport ? ' link' : '') + '"' + attributes + '>' +
      '<div class="meta">' + escapeHtml(note.author + ' · Saved ' + formatDateTime(note.createdAt) + reportLabel) + '</div>' +
      '<div class="text">' + escapeHtml(note.text) + '</div></div>';
  }

  // ---------- screen behaviour shared by every version ----------

  const CONNECTION_LABELS = {
    connecting: 'Connecting…', live: 'Live', reconnecting: 'Reconnecting…', down: 'Connection down',
    quiet: 'Connected, no data', replay: 'Replaying', 'replay-finished': 'Replay finished'
  };

  function getConnectionStyle(state) {
    if (state === 'live' || state === 'replay') return 'live';
    if (state === 'down' || state === 'reconnecting') return 'down';
    if (state === 'quiet') return 'quiet';
    return '';
  }

  function buildBannerText(state, detail, lastDataTime) {
    const opening = state === 'quiet' ? 'No reports for over 30 seconds' : 'Feed connection is down';
    const lastData = isValidTime(lastDataTime) ? ' (last data ' + formatTimeWithZone(lastDataTime) + ')' : '';
    return opening + '. Showing last known positions' + lastData + (detail ? ' · ' + detail : '') + '. Retrying automatically.';
  }

  /** Updates the status pill and the warning banner. */
  function showConnectionStatus(elements, status) {
    elements.statusElement.textContent = CONNECTION_LABELS[status.state] || status.state;
    elements.statusElement.className = 'status ' + getConnectionStyle(status.state);
    const needsBanner = ['down', 'reconnecting', 'quiet'].includes(status.state);
    elements.bannerElement.hidden = !needsBanner;
    if (needsBanner) elements.bannerElement.textContent = buildBannerText(status.state, status.detail, status.lastDataTime);
  }

  /** Shows a problem that is not about the connection (for example a drawing error). */
  function showProblem(bannerElement, message) {
    bannerElement.hidden = false;
    bannerElement.textContent = message;
  }

  /**
   * Turns buttons with data-tab="name" and panels with data-panel="name" inside
   * a container into tabs. Returns { showTab(name) }.
   */
  function setUpTabs(container) {
    const buttons = Array.from(container.querySelectorAll('[data-tab]'));
    const panels = Array.from(container.querySelectorAll('[data-panel]'));

    function showTab(name) {
      buttons.forEach((button) => button.setAttribute('aria-selected', String(button.dataset.tab === name)));
      panels.forEach((panel) => { panel.hidden = panel.dataset.panel !== name; });
    }

    buttons.forEach((button) => button.addEventListener('click', () => showTab(button.dataset.tab)));
    showTab(buttons.length ? buttons[0].dataset.tab : '');
    return { showTab: showTab };
  }

  /** Calls the action when a row is clicked, or when Enter or Space is pressed on it. */
  function onRowActivated(container, selector, action) {
    container.addEventListener('click', (event) => {
      const row = event.target.closest(selector);
      if (row) action(row);
    });
    container.addEventListener('keydown', (event) => {
      const row = event.target.closest(selector);
      if (row && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        action(row);
      }
    });
  }

  /**
   * Runs render() at most once per animation frame. A failed update is logged
   * and shown in the banner, and the next update tries again. Each update is
   * timed so optimisation can be based on measurements:
   * in the browser console, run dashboardRenderTimings.summary().
   */
  function createRenderScheduler(render, bannerElement) {
    const timings = { updates: 0, totalMs: 0, slowestMs: 0 };
    let isQueued = false;

    function renderSafely() {
      const startedAt = performance.now();
      try {
        render();
      } catch (error) {
        console.error('Screen update failed:', error);
        showProblem(bannerElement, 'Part of the screen could not be updated: ' + error.message);
      }
      const durationMs = performance.now() - startedAt;
      timings.updates++;
      timings.totalMs += durationMs;
      timings.slowestMs = Math.max(timings.slowestMs, durationMs);
    }

    // Browsers pause animation frames for hidden pages (a background tab or a
    // minimised window); a timer keeps the screen current for when it is shown again.
    function requestRender() {
      if (isQueued) return;
      isQueued = true;
      const runQueuedRender = () => {
        isQueued = false;
        renderSafely();
      };
      if (document.hidden) setTimeout(runQueuedRender, 0);
      else requestAnimationFrame(runQueuedRender);
    }

    root.dashboardRenderTimings = {
      summary: () => ({
        updates: timings.updates,
        averageMs: timings.updates ? Number((timings.totalMs / timings.updates).toFixed(2)) : 0,
        slowestMs: Number(timings.slowestMs.toFixed(2))
      })
    };
    return requestRender;
  }

  /** Replaces a container's HTML but keeps the scroll position of a scrolling box inside it. */
  function replaceHtmlKeepingScroll(container, html, scrollingBoxSelector) {
    const oldBox = container.querySelector(scrollingBoxSelector);
    const scrollTop = oldBox ? oldBox.scrollTop : 0;
    container.innerHTML = html;
    const newBox = container.querySelector(scrollingBoxSelector);
    if (newBox) newBox.scrollTop = scrollTop;
  }

  const revealedSelectionByContainer = new WeakMap();

  /** Scrolls the selected table row into view once per new selection, so it never fights the operator's own scrolling. */
  function revealSelectedRowOnce(container, selectionKey) {
    if (!selectionKey || revealedSelectionByContainer.get(container) === selectionKey) return;
    revealedSelectionByContainer.set(container, selectionKey);
    const selectedRow = container.querySelector('tr.selected');
    if (selectedRow) selectedRow.scrollIntoView({ block: 'nearest' });
  }

  function openBrowserStorage() {
    try {
      const testKey = '__storage_test__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return window.localStorage;
    } catch (error) {
      return null; // some private-browsing modes block storage
    }
  }

  /** Remembers the operator name in browser storage. */
  function rememberOperatorName(inputElement, storage) {
    const storageKey = 'pace.fleet.operator';
    try {
      const saved = storage && storage.getItem(storageKey);
      if (saved) inputElement.value = saved;
    } catch (error) { /* storage unavailable: keep the default name */ }
    inputElement.addEventListener('change', () => {
      try { if (storage) storage.setItem(storageKey, inputElement.value.trim()); } catch (error) { /* not critical */ }
    });
  }

  const UI = {
    escapeHtml, trustedHtml,
    formatTime, formatTimeWithZone, formatDateTime, formatAge, formatCoordinates, formatVehicleId, formatLine,
    renderCard, renderBadge, renderChip, renderFreshnessBadge, renderNoteCountBadge, renderEmptyState, renderNotice,
    renderLineNumber, renderTimeWithAge, renderTable, renderReportSummary, renderNoteCard,
    showConnectionStatus, showProblem, setUpTabs, onRowActivated, createRenderScheduler,
    replaceHtmlKeepingScroll, revealSelectedRowOnce, openBrowserStorage, rememberOperatorName
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = UI;
  else root.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
