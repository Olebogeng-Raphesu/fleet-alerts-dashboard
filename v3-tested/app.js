/*
 * app.js — v3: live view, operator notes, replay testing and the operator
 * improvement (buses needing attention first). Data rules live in
 * shared/fleet-core.js; this file connects the feed, the rules and the screen.
 */
(function () {
  'use strict';

  const EVENT_LOG_LENGTH = 40;

  const elements = findElements();
  const storage = UI.openBrowserStorage();
  const noteStore = FleetCore.createNoteStore(storage);
  const clock = createClock();
  const connectionStatus = FeedConnection.createStatusTracker({ statusElement: elements.connectionStatus, bannerElement: elements.banner });

  const state = {
    mode: 'live',
    vehicleStore: FleetCore.createVehicleStore({ order: 'reportTime' }),
    feedConnection: null,
    replayPlayer: null,
    routeId: '',
    maxVehicles: FleetCore.LIMITS.defaultMaxVehicles,
    eventLog: []
  };

  const fleetMap = FleetMap.create(elements.map, { onVehicleSelected: (vehicleId) => selectionPanel.selectVehicle(vehicleId) });
  const tabs = UI.setUpTabs(elements.detailTabs);
  const selectionPanel = SelectionPanel.create({
    elements: elements,
    noteStore: noteStore,
    getVehicleStore: () => state.vehicleStore,
    isVehicleStale: isVehicleStale,
    onChange: () => { tabs.showTab('report'); requestRender(); },
    onNoteOpened: () => tabs.showTab('report')
  });
  const requestRender = UI.createRenderScheduler(render, elements.banner);

  // ---------- set-up ----------

  function findElements() {
    const byId = (id) => document.getElementById(id);
    return {
      connectionStatus: byId('connectionStatus'), banner: byId('banner'),
      pageTitle: byId('pageTitle'), pageSubtitle: byId('pageSubtitle'), pageChips: byId('pageChips'),
      settingsForm: byId('settingsForm'), settingsError: byId('settingsError'), modeSelect: byId('modeSelect'),
      routeInput: byId('routeInput'), maxVehiclesInput: byId('maxVehiclesInput'),
      speedSelect: byId('speedSelect'), replayFileInput: byId('replayFileInput'),
      operatorInput: byId('operatorInput'),
      map: byId('map'), mapSubtitle: byId('mapSubtitle'),
      vehicleTable: byId('vehicleTable'), vehiclesSubtitle: byId('vehiclesSubtitle'),
      detailTabs: byId('detailTabs'), feedChecks: byId('feedChecks'),
      reportHistory: byId('reportHistory'), reportNotes: byId('reportNotes'),
      noteForm: byId('noteForm'), noteText: byId('noteText'), noteLabel: byId('noteLabel'), noteError: byId('noteError'),
      allNotes: byId('allNotes'), allNotesCount: byId('allNotesCount')
    };
  }

  // In replay mode the clock starts at the first recorded report and runs at the replay speed.
  function createClock() {
    let replayStart = null;
    return {
      now: () => (replayStart ? replayStart.reportTime + (Date.now() - replayStart.realTime) * replayStart.speed : Date.now()),
      useLiveTime: () => { replayStart = null; },
      useReplayTime: (reportTime, speed) => { replayStart = { reportTime: reportTime, realTime: Date.now(), speed: speed }; }
    };
  }

  // ---------- vehicle helpers ----------

  function isVehicleStale(vehicleId) {
    const vehicle = state.vehicleStore.getVehicle(vehicleId);
    return Boolean(vehicle) && FleetCore.isReportStale(vehicle.latestReport, clock.now());
  }

  // Without a route, only the first N buses are followed. Buses with notes are always followed.
  function isWatched(vehicleId) {
    if (state.mode === 'replay' || state.routeId || !vehicleId) return true;
    if (state.vehicleStore.hasVehicle(vehicleId)) return true;
    if (noteStore.listNotesForVehicle(vehicleId).length > 0) return true;
    return state.vehicleStore.countVehicles() < state.maxVehicles;
  }

  function addToEventLog(text) {
    state.eventLog.unshift(UI.formatTime(Date.now()) + '  ' + text);
    if (state.eventLog.length > EVENT_LOG_LENGTH) state.eventLog.pop();
  }

  // ---------- incoming messages ----------

  function handleMessage(topic, payload) {
    connectionStatus.recordMessage(clock.now());
    const result = FleetCore.parseMessage(topic, payload, clock.now());
    const vehicleId = result.report ? result.report.vehicleId : result.vehicleId;
    if (!isWatched(vehicleId)) return;

    if (result.skipReason) {
      state.vehicleStore.recordSkip(result.skipReason);
      addToEventLog('skipped: ' + result.skipReason + (vehicleId ? ' (' + UI.formatVehicleId(vehicleId) + ')' : ''));
    } else {
      logIgnoredReport(result.report, state.vehicleStore.applyReport(result.report));
    }
    requestRender();
  }

  function logIgnoredReport(report, outcome) {
    if (outcome === 'applied') return;
    addToEventLog(outcome + ': ' + UI.formatVehicleId(report.vehicleId) + ' report ' + UI.formatTime(report.reportTime) + ' ignored');
  }

  // ---------- starting and stopping ----------

  function stopCurrentSource() {
    if (state.feedConnection) state.feedConnection.stop();
    if (state.replayPlayer) state.replayPlayer.stop();
    state.feedConnection = null;
    state.replayPlayer = null;
  }

  function resetData(mode) {
    stopCurrentSource();
    state.mode = mode;
    state.vehicleStore = FleetCore.createVehicleStore({ order: 'reportTime' });
    connectionStatus.resetMessages();
    state.eventLog = [];
    selectionPanel.clearSelection();
    fleetMap.clear();
  }

  function startLiveFeed(routeId, maxVehicles) {
    resetData('live');
    clock.useLiveTime();
    state.routeId = routeId;
    state.maxVehicles = maxVehicles;
    state.feedConnection = FeedConnection.connect({
      routeId: routeId,
      onMessage: handleMessage,
      onStateChange: connectionStatus.setState
    });
    if (state.feedConnection.topic) addToEventLog('subscribed to ' + state.feedConnection.topic);
    requestRender();
  }

  function handleReplayEvent(item) {
    if (item.label) addToEventLog('» ' + item.label);
    if (item.event === 'disconnect') connectionStatus.setState('down', 'simulated outage');
    if (item.event === 'reconnect') connectionStatus.setState('replay');
  }

  function handleReplayMessage(topic, payload, item) {
    if (item.label) addToEventLog('» ' + item.label);
    if (connectionStatus.getState() === 'down') return; // messages during an outage are lost, as in real life
    handleMessage(topic, payload);
  }

  function startReplay(rawItems, sourceName, speed) {
    const items = Replay.normaliseItems(rawItems);
    const startTime = Replay.findStartTime(items, FleetCore.parseMessage);
    if (startTime === null) {
      showSettingsError('The replay file has no readable vehicle positions.');
      return;
    }
    resetData('replay');
    clock.useReplayTime(startTime, speed);
    addToEventLog('replaying ' + items.length + ' items from ' + sourceName);
    connectionStatus.setState('replay');
    state.replayPlayer = Replay.play(items, speed, {
      onMessage: handleReplayMessage,
      onEvent: handleReplayEvent,
      onFinished: () => {
        connectionStatus.setState('replay-finished');
        addToEventLog('replay finished; the clock keeps running so stale buses show');
      }
    });
    requestRender();
  }

  // ---------- settings form ----------

  function showSettingsError(message) {
    elements.settingsError.textContent = message;
  }

  function showModeFields() {
    const isReplay = elements.modeSelect.value === 'replay';
    document.querySelectorAll('[data-live-only]').forEach((field) => { field.hidden = isReplay; });
    document.querySelectorAll('[data-replay-only]').forEach((field) => { field.hidden = !isReplay; });
  }

  function applyLiveSettings() {
    const settings = FleetCore.validateLiveSettings(elements.routeInput.value, elements.maxVehiclesInput.value);
    if (settings.error) return showSettingsError(settings.error);
    startLiveFeed(settings.routeId, settings.maxVehicles);
  }

  function readReplayFile(file, speed) {
    const size = Replay.validateFileSize(file.size);
    if (!size.isValid) return showSettingsError(size.message);
    file.text()
      .then((text) => startReplay(Replay.parseFileText(text), file.name, speed))
      .catch((error) => showSettingsError('Could not read the replay file: ' + error.message));
  }

  function applyReplaySettings() {
    const speed = Replay.validateSpeed(elements.speedSelect.value);
    if (!speed.isValid) return showSettingsError(speed.message);
    const file = elements.replayFileInput.files[0];
    if (file) readReplayFile(file, speed.value);
    else startReplay(window.SAMPLE_REPLAY, 'the built-in sample', speed.value);
  }

  function applySettings(event) {
    event.preventDefault();
    showSettingsError('');
    if (elements.modeSelect.value === 'replay') applyReplaySettings();
    else applyLiveSettings();
  }

  // ---------- rendering ----------

  // 0 = back since note, 1 = stale (longest silent first), 2 = fresh.
  function getAttentionRank(vehicle, now) {
    const notes = noteStore.listNotesForVehicle(vehicle.latestReport.vehicleId);
    if (FleetCore.isBackSinceNote(vehicle, notes, now)) return [0, 0];
    if (FleetCore.isReportStale(vehicle.latestReport, now)) return [1, -FleetCore.getReportAgeMs(vehicle.latestReport, now)];
    return [2, 0];
  }

  function sortByAttention(vehicles, now) {
    return vehicles.sort((first, second) => {
      const firstRank = getAttentionRank(first, now);
      const secondRank = getAttentionRank(second, now);
      return firstRank[0] - secondRank[0] || firstRank[1] - secondRank[1] ||
        first.latestReport.vehicleId.localeCompare(second.latestReport.vehicleId);
    });
  }

  function renderVehicleStatus(vehicle, now) {
    const notes = noteStore.listNotesForVehicle(vehicle.latestReport.vehicleId);
    if (FleetCore.isBackSinceNote(vehicle, notes, now)) return UI.renderBadge('back', 'Back since note');
    return UI.renderFreshnessBadge(FleetCore.isReportStale(vehicle.latestReport, now));
  }

  function renderVehicles(now, selection) {
    const vehicles = sortByAttention(state.vehicleStore.listVehicles(), now);
    elements.vehiclesSubtitle.textContent = 'Needs attention first · ' + vehicles.length + ' watched';
    elements.vehicleTable.innerHTML = Views.renderVehicleTable({
      vehicles: vehicles,
      now: now,
      selectedVehicleId: selection ? selection.vehicleId : null,
      isClickable: true,
      renderStatus: (vehicle) => renderVehicleStatus(vehicle, now),
      countNotes: (vehicleId) => noteStore.listNotesForVehicle(vehicleId).length,
      emptyMessage: connectionStatus.getState() === 'live' ? 'Connected. Waiting for reports…' : 'No reports yet.'
    });
    UI.revealSelectedRowOnce(elements.vehicleTable, selection ? selection.vehicleId : null);
  }

  function renderHeader(now, selection) {
    if (selection) {
      Views.showSelectedVehicleTitle(elements.pageTitle, elements.pageSubtitle, selection);
    } else {
      const vehicles = state.vehicleStore.listVehicles();
      const staleCount = vehicles.filter((vehicle) => FleetCore.isReportStale(vehicle.latestReport, now)).length;
      elements.pageTitle.textContent = 'Fleet overview';
      elements.pageSubtitle.textContent = vehicles.length
        ? vehicles.length + ' buses · ' + staleCount + ' stale · Data last arrived ' + UI.formatTimeWithZone(connectionStatus.getLastDataTime())
        : 'Waiting for data…';
    }
    elements.pageChips.innerHTML = UI.renderChip(state.mode === 'replay' ? 'Replay data' : 'Live HSL data') + UI.renderChip('Fictional operator');
  }

  function render() {
    const now = clock.now();
    const selection = selectionPanel.getSelection();
    Views.drawFleetMap(fleetMap, elements.mapSubtitle, state.vehicleStore.listVehicles(), selection, now);
    renderHeader(now, selection);
    renderVehicles(now, selection);
    selectionPanel.render(now);
    elements.feedChecks.innerHTML = Views.renderFeedChecks(state.vehicleStore.statistics, state.eventLog);
    connectionStatus.show();
  }

  // ---------- start ----------

  UI.rememberOperatorName(elements.operatorInput, storage);
  UI.onRowActivated(elements.vehicleTable, '[data-vehicle-id]', (row) => selectionPanel.selectVehicle(row.dataset.vehicleId));
  elements.modeSelect.addEventListener('change', showModeFields);
  elements.settingsForm.addEventListener('submit', applySettings);
  setInterval(requestRender, 1000); // ages and stale badges change even without new messages

  startLiveFeed('', FleetCore.LIMITS.defaultMaxVehicles);
})();
