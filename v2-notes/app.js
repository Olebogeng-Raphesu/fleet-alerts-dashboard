/*
 * app.js — v2: live view plus operator notes. Pick a report, save a note on it
 * (blank notes are rejected), and find it again after new positions arrive or
 * after a reload.
 *
 * Known gap, fixed in v3: reports are kept in arrival order, so a late or
 * repeated message can move a bus backwards. There is no replay testing yet.
 */
(function () {
  'use strict';

  const elements = findElements();
  const storage = UI.openBrowserStorage();
  const noteStore = FleetCore.createNoteStore(storage);
  const connectionStatus = FeedConnection.createStatusTracker({ statusElement: elements.connectionStatus, bannerElement: elements.banner });

  const state = {
    vehicleStore: FleetCore.createVehicleStore({ order: 'arrival' }),
    feedConnection: null,
    routeId: '',
    maxVehicles: FleetCore.LIMITS.defaultMaxVehicles
  };

  const fleetMap = FleetMap.create(elements.map, { onVehicleSelected: (vehicleId) => selectionPanel.selectVehicle(vehicleId) });
  const tabs = UI.setUpTabs(elements.detailTabs);
  const selectionPanel = SelectionPanel.create({
    elements: elements,
    noteStore: noteStore,
    getVehicleStore: () => state.vehicleStore,
    isVehicleStale: () => false, // "back since note" arrives in v3
    onChange: () => { tabs.showTab('report'); requestRender(); },
    onNoteOpened: () => tabs.showTab('report')
  });
  const requestRender = UI.createRenderScheduler(render, elements.banner);

  function findElements() {
    const byId = (id) => document.getElementById(id);
    return {
      connectionStatus: byId('connectionStatus'), banner: byId('banner'),
      pageTitle: byId('pageTitle'), pageSubtitle: byId('pageSubtitle'), pageChips: byId('pageChips'),
      settingsForm: byId('settingsForm'), settingsError: byId('settingsError'),
      routeInput: byId('routeInput'), maxVehiclesInput: byId('maxVehiclesInput'), operatorInput: byId('operatorInput'),
      map: byId('map'), mapSubtitle: byId('mapSubtitle'),
      vehicleTable: byId('vehicleTable'), vehiclesSubtitle: byId('vehiclesSubtitle'),
      detailTabs: byId('detailTabs'),
      reportHistory: byId('reportHistory'), reportNotes: byId('reportNotes'),
      noteForm: byId('noteForm'), noteText: byId('noteText'), noteLabel: byId('noteLabel'), noteError: byId('noteError'),
      allNotes: byId('allNotes'), allNotesCount: byId('allNotesCount')
    };
  }

  // ---------- incoming messages ----------

  function isWatched(vehicleId) {
    if (state.routeId || state.vehicleStore.hasVehicle(vehicleId)) return true;
    return state.vehicleStore.countVehicles() < state.maxVehicles;
  }

  function handleMessage(topic, payload) {
    connectionStatus.recordMessage(Date.now());
    const result = FleetCore.parseMessage(topic, payload, Date.now());
    if (!result.report || !isWatched(result.report.vehicleId)) return;
    state.vehicleStore.applyReport(result.report);
    requestRender();
  }

  // ---------- starting ----------

  function startLiveFeed(routeId, maxVehicles) {
    if (state.feedConnection) state.feedConnection.stop();
    state.vehicleStore = FleetCore.createVehicleStore({ order: 'arrival' });
    state.routeId = routeId;
    state.maxVehicles = maxVehicles;
    connectionStatus.resetMessages();
    selectionPanel.clearSelection();
    fleetMap.clear();
    state.feedConnection = FeedConnection.connect({ routeId: routeId, onMessage: handleMessage, onStateChange: connectionStatus.setState });
    requestRender();
  }

  function applySettings(event) {
    event.preventDefault();
    const settings = FleetCore.validateLiveSettings(elements.routeInput.value, elements.maxVehiclesInput.value);
    elements.settingsError.textContent = settings.error || '';
    if (!settings.error) startLiveFeed(settings.routeId, settings.maxVehicles);
  }

  // ---------- rendering ----------

  function renderHeader(selection) {
    if (selection) {
      Views.showSelectedVehicleTitle(elements.pageTitle, elements.pageSubtitle, selection);
    } else {
      const count = state.vehicleStore.countVehicles();
      elements.pageTitle.textContent = 'Fleet overview';
      elements.pageSubtitle.textContent = count
        ? count + ' buses · Data last arrived ' + UI.formatTimeWithZone(connectionStatus.getLastDataTime())
        : 'Waiting for data…';
    }
    elements.pageChips.innerHTML = UI.renderChip('v2 · operator notes') + UI.renderChip('Fictional operator');
  }

  function renderVehicles(now, selection) {
    const vehicles = state.vehicleStore.listVehicles().sort((first, second) => first.latestReport.vehicleId.localeCompare(second.latestReport.vehicleId));
    elements.vehiclesSubtitle.textContent = vehicles.length + ' watched';
    elements.vehicleTable.innerHTML = Views.renderVehicleTable({
      vehicles: vehicles,
      now: now,
      selectedVehicleId: selection ? selection.vehicleId : null,
      isClickable: true,
      renderStatus: (vehicle) => UI.renderFreshnessBadge(FleetCore.isReportStale(vehicle.latestReport, now)),
      countNotes: (vehicleId) => noteStore.listNotesForVehicle(vehicleId).length,
      emptyMessage: connectionStatus.getState() === 'live' ? 'Connected. Waiting for reports…' : 'No reports yet.'
    });
    UI.revealSelectedRowOnce(elements.vehicleTable, selection ? selection.vehicleId : null);
  }

  function render() {
    const now = Date.now();
    const selection = selectionPanel.getSelection();
    Views.drawFleetMap(fleetMap, elements.mapSubtitle, state.vehicleStore.listVehicles(), selection, now);
    renderHeader(selection);
    renderVehicles(now, selection);
    selectionPanel.render(now);
    connectionStatus.show();
  }

  // ---------- start ----------

  UI.rememberOperatorName(elements.operatorInput, storage);
  UI.onRowActivated(elements.vehicleTable, '[data-vehicle-id]', (row) => selectionPanel.selectVehicle(row.dataset.vehicleId));
  elements.settingsForm.addEventListener('submit', applySettings);
  setInterval(requestRender, 1000);

  startLiveFeed('', FleetCore.LIMITS.defaultMaxVehicles);
})();
