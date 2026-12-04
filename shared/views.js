/*
 * views.js — dashboard sections built from the UI components and shared by
 * every version: the vehicle table and the feed checks panel.
 */
(function (root) {
  'use strict';

  const VEHICLE_COLUMNS = [
    { label: 'Line' },
    { label: 'Vehicle' },
    { label: 'Report time' },
    { label: 'Status', className: 'num' }
  ];

  function renderVehicleRow(vehicle, options) {
    const report = vehicle.latestReport;
    return {
      isClickable: options.isClickable,
      isSelected: options.selectedVehicleId === report.vehicleId,
      attributes: { 'data-vehicle-id': report.vehicleId },
      cells: [
        UI.renderLineNumber(report),
        UI.formatVehicleId(report.vehicleId),
        UI.renderTimeWithAge(report.reportTime, FleetCore.getReportAgeMs(report, options.now)),
        UI.trustedHtml('<span class="tags">' + options.renderStatus(vehicle) + UI.renderNoteCountBadge(options.countNotes(report.vehicleId)) + '</span>')
      ]
    };
  }

  /**
   * options: { vehicles, now, selectedVehicleId, isClickable, renderStatus(vehicle), countNotes(vehicleId), emptyMessage }
   */
  function renderVehicleTable(options) {
    return UI.renderTable({
      columns: VEHICLE_COLUMNS,
      emptyMessage: options.emptyMessage,
      rows: options.vehicles.map((vehicle) => renderVehicleRow(vehicle, options))
    });
  }

  function renderStatistic(value, label) {
    return '<div class="stat"><b>' + UI.escapeHtml(value) + '</b><span>' + UI.escapeHtml(label) + '</span></div>';
  }

  function countSkipped(skippedByReason) {
    return Object.keys(skippedByReason).reduce((total, reason) => total + skippedByReason[reason], 0);
  }

  function describeSkips(skippedByReason) {
    const reasons = Object.keys(skippedByReason);
    if (reasons.length === 0) return 'Late, repeated and broken messages are counted here.';
    return 'Skipped: ' + reasons.map((reason) => reason + ' ' + skippedByReason[reason]).join(', ');
  }

  function renderFeedChecks(statistics, eventLog) {
    return '<p class="sub">' + UI.escapeHtml(describeSkips(statistics.skippedByReason)) + '</p>' +
      '<div class="stats">' +
      renderStatistic(statistics.applied, 'Applied') +
      renderStatistic(statistics.repeats, 'Repeats ignored') +
      renderStatistic(statistics.late, 'Late ignored') +
      renderStatistic(countSkipped(statistics.skippedByReason), 'Skipped') +
      '</div><ul class="log">' + eventLog.map((line) => '<li>' + UI.escapeHtml(line) + '</li>').join('') + '</ul>';
  }

  /** Draws every watched bus, plus the selected report and the bus's latest position. */
  function drawFleetMap(fleetMap, subtitleElement, vehicles, selection, now) {
    fleetMap.draw({
      reports: vehicles.map((vehicle) => vehicle.latestReport),
      isStale: (report) => FleetCore.isReportStale(report, now),
      selectedVehicleId: selection ? selection.vehicleId : null,
      selectedReport: selection ? selection.report : null,
      latestOfSelected: selection ? selection.latestReport : null
    });
    subtitleElement.textContent = selection ? 'Selected report in orange, latest position in navy' : 'Latest position of each bus';
  }

  /**
   * Page title for a selected bus: "Vehicle 22/088" and
   * "Line 55 · route ID 1055 · Last update 11:42:21 EET". The route ID is shown
   * because it is what the Route ID filter needs.
   */
  function showSelectedVehicleTitle(titleElement, subtitleElement, selection) {
    titleElement.textContent = 'Vehicle ' + UI.formatVehicleId(selection.vehicleId);
    const lastUpdate = selection.latestReport ? UI.formatTimeWithZone(selection.latestReport.reportTime) : 'not in the feed right now';
    const routeId = selection.report.routeId ? ' · route ID ' + selection.report.routeId : '';
    subtitleElement.textContent = 'Line ' + UI.formatLine(selection.report) + routeId + ' · Last update ' + lastUpdate;
  }

  root.Views = {
    renderVehicleTable: renderVehicleTable,
    renderFeedChecks: renderFeedChecks,
    drawFleetMap: drawFleetMap,
    showSelectedVehicleTitle: showSelectedVehicleTitle
  };
})(window);
