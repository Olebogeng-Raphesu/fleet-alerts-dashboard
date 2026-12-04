/*
 * map.js — one map component for every version.
 *
 *   const fleetMap = FleetMap.create(element, { onVehicleSelected });
 *   fleetMap.draw({ reports, isStale, selectedVehicleId, selectedReport, latestOfSelected });
 *   fleetMap.focusOn(report);  fleetMap.clear();
 *
 * Navy dot = fresh bus, grey dot = stale bus. For the selected bus, the picked
 * report is orange, with a dashed line to its latest position.
 */
(function (root) {
  'use strict';

  const COLOURS = { navy: '#0b3a5e', orange: '#f07c1e', grey: '#9aa8b6', line: '#7d8fa1', white: '#ffffff' };
  const HELSINKI_CENTRE = [60.1699, 24.9384];
  const FILE_PAGE_HINT = 'Map pictures need the local server: run "node serve.js" in the fleet-alerts folder, ' +
    'then open http://localhost:8080. Everything else works without it.';

  // A map that does nothing, used when the map library failed to load.
  function createUnavailableMap(element) {
    element.textContent = 'The map could not load (check the internet connection). The vehicle list and notes still work.';
    element.classList.add('map-unavailable');
    const doNothing = function () {};
    return { draw: doNothing, focusOn: doNothing, clear: doNothing };
  }

  function addFilePageHint(map) {
    const hint = L.control({ position: 'topright' });
    hint.onAdd = () => {
      const box = L.DomUtil.create('div', 'map-hint');
      box.textContent = FILE_PAGE_HINT;
      return box;
    };
    hint.addTo(map);
  }

  function createBaseMap(element) {
    const map = L.map(element).setView(HELSINKI_CENTRE, 12);
    // OpenStreetMap's servers need a Referer header, which browsers only send for served pages.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    if (root.location.protocol === 'file:') addFilePageHint(map);
    return map;
  }

  function dotStyle(isStale, isSelected) {
    return {
      radius: isSelected ? 9 : 7,
      weight: isSelected ? 3 : 2,
      color: COLOURS.white,
      fillColor: isStale ? COLOURS.grey : COLOURS.navy,
      fillOpacity: isStale ? 0.85 : 1
    };
  }

  function describeDot(report, isStale) {
    return 'Bus ' + UI.formatLine(report) + ' · ' + UI.formatVehicleId(report.vehicleId) + ' · ' + UI.formatTime(report.reportTime) + (isStale ? ' · stale' : '');
  }

  function pinnedLabel(text, side) {
    return [UI.escapeHtml(text), { permanent: true, direction: side, className: 'pin', offset: [side === 'left' ? -12 : 12, 0] }];
  }

  function create(element, options) {
    if (typeof root.L === 'undefined') return createUnavailableMap(element);

    const onVehicleSelected = (options && options.onVehicleSelected) || function () {};
    const map = createBaseMap(element);
    const dotsByVehicleId = new Map();
    const selectionLayer = L.layerGroup().addTo(map);
    let hasFittedFleet = false;
    let lastPickedReportKey = null;

    function drawVehicleDot(report, isStale, isSelected) {
      let dot = dotsByVehicleId.get(report.vehicleId);
      if (!dot) {
        dot = L.circleMarker([report.latitude, report.longitude], dotStyle(isStale, isSelected)).addTo(map);
        dot.on('click', () => onVehicleSelected(report.vehicleId));
        dot.bindTooltip('', { direction: 'top', className: 'pin' });
        dotsByVehicleId.set(report.vehicleId, dot);
      }
      dot.setLatLng([report.latitude, report.longitude]).setStyle(dotStyle(isStale, isSelected));
      dot.setTooltipContent(UI.escapeHtml(describeDot(report, isStale)));
    }

    function drawSelection(pickedReport, latestReport) {
      selectionLayer.clearLayers();
      if (!pickedReport) return;
      const pickedIsLatest = Boolean(latestReport) && latestReport.reportTime === pickedReport.reportTime;
      if (latestReport && !pickedIsLatest) {
        const pair = [[pickedReport.latitude, pickedReport.longitude], [latestReport.latitude, latestReport.longitude]];
        L.polyline(pair, { color: COLOURS.line, weight: 2, dashArray: '5 6' }).addTo(selectionLayer);
        L.circleMarker([latestReport.latitude, latestReport.longitude], { radius: 9, weight: 3, color: COLOURS.white, fillColor: COLOURS.navy, fillOpacity: 1 })
          .bindTooltip(...pinnedLabel(UI.formatTime(latestReport.reportTime) + ' · Latest', 'right')).addTo(selectionLayer);
      }
      // Labels go on opposite sides so they never cover each other.
      L.circleMarker([pickedReport.latitude, pickedReport.longitude], { radius: 9, weight: 3, color: COLOURS.orange, fillColor: COLOURS.orange, fillOpacity: 0.9 })
        .bindTooltip(...pinnedLabel(
          UI.formatTime(pickedReport.reportTime) + (pickedIsLatest ? ' · Latest, selected' : ' · Selected'),
          pickedIsLatest ? 'right' : 'left'))
        .addTo(selectionLayer);
    }

    // When a new report is picked, zoom so the picked and latest points sit apart.
    function zoomToNewSelection(pickedReport, latestReport) {
      const pickedKey = pickedReport ? pickedReport.vehicleId + '@' + pickedReport.reportTime : null;
      if (pickedKey && pickedKey !== lastPickedReportKey && latestReport && latestReport.reportTime !== pickedReport.reportTime) {
        const pair = [[pickedReport.latitude, pickedReport.longitude], [latestReport.latitude, latestReport.longitude]];
        map.fitBounds(L.latLngBounds(pair).pad(1.5), { maxZoom: 17 });
        hasFittedFleet = true;
      }
      lastPickedReportKey = pickedKey;
    }

    function fitFleetOnce(reports) {
      if (hasFittedFleet || reports.length < 3) return;
      map.fitBounds(L.latLngBounds(reports.map((report) => [report.latitude, report.longitude])).pad(0.3), { maxZoom: 14 });
      hasFittedFleet = true;
    }

    function draw(view) {
      view.reports.forEach((report) => drawVehicleDot(report, view.isStale(report), view.selectedVehicleId === report.vehicleId));
      drawSelection(view.selectedReport, view.latestOfSelected);
      zoomToNewSelection(view.selectedReport, view.latestOfSelected);
      fitFleetOnce(view.reports);
    }

    function focusOn(report) {
      if (report) map.panTo([report.latitude, report.longitude]);
    }

    function clear() {
      dotsByVehicleId.forEach((dot) => map.removeLayer(dot));
      dotsByVehicleId.clear();
      selectionLayer.clearLayers();
      hasFittedFleet = false;
      lastPickedReportKey = null;
    }

    return { draw: draw, focusOn: focusOn, clear: clear };
  }

  root.FleetMap = { create: create };
})(window);
