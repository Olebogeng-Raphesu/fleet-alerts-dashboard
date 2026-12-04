/*
 * selection-panel.js — the "selected report" and "all notes" parts of the
 * dashboard, shared by v2 and v3: picking a report, showing its notes, saving a
 * note, and reopening a report from the list of all notes.
 *
 *   const panel = SelectionPanel.create({ elements, noteStore, getVehicleStore, getNow, isVehicleStale, onChange, onNoteOpened });
 */
(function (root) {
  'use strict';

  const REPORT_COLUMNS = [
    { label: 'Report time' },
    { label: 'Position' },
    { label: 'Status' },
    { label: 'Notes', className: 'num' }
  ];

  function create(options) {
    const elements = options.elements;
    const noteStore = options.noteStore;
    let selection = null; // { vehicleId, reportId }

    // ---------- selection state ----------

    function knownReportsForSelection() {
      if (!selection) return [];
      const vehicle = options.getVehicleStore().getVehicle(selection.vehicleId);
      return FleetCore.listKnownReports(vehicle, noteStore.listNotesForVehicle(selection.vehicleId));
    }

    /** { vehicleId, report, latestReport } for the current selection, or null. */
    function getSelection() {
      const reports = knownReportsForSelection();
      if (reports.length === 0) return null;
      const report = reports.find((candidate) => FleetCore.createReportId(candidate) === selection.reportId) || reports[0];
      selection.reportId = FleetCore.createReportId(report);
      const vehicle = options.getVehicleStore().getVehicle(selection.vehicleId);
      return { vehicleId: selection.vehicleId, report: report, latestReport: vehicle ? vehicle.latestReport : null, knownReports: reports };
    }

    function selectVehicle(vehicleId) {
      const vehicle = options.getVehicleStore().getVehicle(vehicleId);
      selection = { vehicleId: vehicleId, reportId: vehicle ? FleetCore.createReportId(vehicle.latestReport) : null };
      clearNoteError();
      options.onChange();
    }

    function selectReport(vehicleId, reportId) {
      selection = { vehicleId: vehicleId, reportId: reportId };
      clearNoteError();
      options.onChange();
    }

    function clearSelection() {
      selection = null;
    }

    // ---------- rendering ----------

    function renderReportStatus(report, latestReportId, now) {
      if (FleetCore.createReportId(report) === latestReportId) return UI.renderFreshnessBadge(FleetCore.isReportStale(report, now));
      return UI.renderBadge('neutral', report.isSavedCopy ? 'Saved' : 'Older');
    }

    function renderReportRow(report, current, now) {
      const reportId = FleetCore.createReportId(report);
      const latestReportId = current.latestReport ? FleetCore.createReportId(current.latestReport) : null;
      return {
        isClickable: true,
        isSelected: reportId === selection.reportId,
        attributes: { 'data-report-id': reportId },
        cells: [
          UI.formatTime(report.reportTime),
          UI.formatCoordinates(report),
          UI.trustedHtml(renderReportStatus(report, latestReportId, now)),
          String(noteStore.listNotesForReport(reportId).length)
        ]
      };
    }

    function renderNewerReportNotice(current) {
      if (!current.latestReport) return UI.renderNotice('No live data for this vehicle right now. Showing the saved report.');
      if (current.latestReport.reportTime === current.report.reportTime) return '';
      return UI.renderNotice(UI.trustedHtml('A newer position arrived at ' + UI.escapeHtml(UI.formatTimeWithZone(current.latestReport.reportTime)) +
        '. <button type="button" class="btn-link" data-show-latest>Show latest</button>'));
    }

    function renderReportHistory(current, now) {
      const html = '<h3 class="section-title">Reports from ' + UI.escapeHtml(UI.formatVehicleId(current.vehicleId)) + '</h3>' +
        renderNewerReportNotice(current) +
        '<div class="table-scroll">' + UI.renderTable({
          columns: REPORT_COLUMNS,
          rows: current.knownReports.map((report) => renderReportRow(report, current, now))
        }) + '</div>';
      UI.replaceHtmlKeepingScroll(elements.reportHistory, html, '.table-scroll');
      UI.revealSelectedRowOnce(elements.reportHistory, selection.reportId);
    }

    function renderReportNotes(current) {
      const notes = noteStore.listNotesForReport(selection.reportId);
      elements.reportNotes.innerHTML = '<h3 class="section-title">Notes on this report</h3>' + UI.renderReportSummary(current.report) +
        (notes.length ? notes.map((note) => UI.renderNoteCard(note)).join('') : UI.renderEmptyState('No notes on this report yet.'));
      elements.noteLabel.textContent = 'Add a note to the ' + UI.formatTime(current.report.reportTime) + ' report';
    }

    function renderNothingSelected() {
      elements.reportHistory.innerHTML = UI.renderEmptyState('Select a bus on the map or in the Vehicles list to see its reports and notes.');
      elements.reportNotes.innerHTML = '';
      elements.noteForm.hidden = true;
    }

    function renderAllNotes() {
      const notes = noteStore.listAllNotes();
      elements.allNotesCount.textContent = notes.length ? '(' + notes.length + ')' : '';
      elements.allNotes.innerHTML = notes.length
        ? notes.map((note) => UI.renderNoteCard(note, { linksToReport: true })).join('')
        : UI.renderEmptyState('No notes yet.');
    }

    function render(now) {
      const current = getSelection();
      if (current) {
        renderReportHistory(current, now);
        renderReportNotes(current);
        elements.noteForm.hidden = false;
      } else {
        renderNothingSelected();
      }
      renderAllNotes();
    }

    // ---------- saving notes ----------

    function clearNoteError() {
      elements.noteError.textContent = '';
    }

    function saveNote() {
      const current = getSelection();
      if (!current) {
        elements.noteError.textContent = 'Select a report first.';
        return;
      }
      const result = noteStore.addNote({
        report: current.report,
        text: elements.noteText.value,
        author: elements.operatorInput.value,
        vehicleWasStale: options.isVehicleStale(current.vehicleId)
      });
      if (result.error) {
        elements.noteError.textContent = result.error;
        return;
      }
      elements.noteText.value = '';
      elements.noteError.textContent = noteStore.lastSaveFailed() ? 'Saved for now, but browser storage is blocked, so this note will be lost on reload.' : '';
      options.onChange();
    }

    // ---------- events ----------

    elements.noteForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveNote();
    });
    UI.onRowActivated(elements.reportHistory, '[data-report-id]', (row) => selectReport(selection.vehicleId, row.dataset.reportId));
    elements.reportHistory.addEventListener('click', (event) => {
      if (event.target.closest('[data-show-latest]')) selectVehicle(selection.vehicleId);
    });
    UI.onRowActivated(elements.allNotes, '[data-note-report]', (card) => {
      selectReport(card.dataset.noteVehicle, card.dataset.noteReport);
      if (options.onNoteOpened) options.onNoteOpened();
    });

    return { selectVehicle: selectVehicle, getSelection: getSelection, clearSelection: clearSelection, render: render };
  }

  root.SelectionPanel = { create: create };
})(window);
