/*
 * app.js — v1: live view. Shows each bus's last position and report time,
 * updates by itself, marks reports older than 60 seconds as stale, and keeps
 * the last positions on screen when the connection drops.
 *
 * Known gap, fixed in v3: reports are kept in arrival order, so a late or
 * repeated message can move a bus backwards.
 */
(function () {
  'use strict';

  const elements = {
    connectionStatus: document.getElementById('connectionStatus'),
    banner: document.getElementById('banner'),
    pageSubtitle: document.getElementById('pageSubtitle'),
    settingsForm: document.getElementById('settingsForm'),
    settingsError: document.getElementById('settingsError'),
    routeInput: document.getElementById('routeInput'),
    maxVehiclesInput: document.getElementById('maxVehiclesInput'),
    map: document.getElementById('map'),
    mapSubtitle: document.getElementById('mapSubtitle'),
    vehicleTable: document.getElementById('vehicleTable'),
    vehiclesSubtitle: document.getElementById('vehiclesSubtitle')
  };

  const connectionStatus = FeedConnection.createStatusTracker({ statusElement: elements.connectionStatus, bannerElement: elements.banner });
  const fleetMap = FleetMap.create(elements.map);
  const requestRender = UI.createRenderScheduler(render, elements.banner);

  const state = {
    vehicleStore: FleetCore.createVehicleStore({ order: 'arrival' }),
    feedConnection: null,
    routeId: '',
    maxVehicles: FleetCore.LIMITS.defaultMaxVehicles
  };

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

  function startLiveFeed(routeId, maxVehicles) {
    if (state.feedConnection) state.feedConnection.stop();
    state.vehicleStore = FleetCore.createVehicleStore({ order: 'arrival' });
    state.routeId = routeId;
    state.maxVehicles = maxVehicles;
    connectionStatus.resetMessages();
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

  function render() {
    const now = Date.now();
    const vehicles = state.vehicleStore.listVehicles().sort((first, second) => first.latestReport.vehicleId.localeCompare(second.latestReport.vehicleId));
    Views.drawFleetMap(fleetMap, elements.mapSubtitle, vehicles, null, now);
    elements.pageSubtitle.textContent = vehicles.length
      ? vehicles.length + ' buses · Data last arrived ' + UI.formatTimeWithZone(connectionStatus.getLastDataTime())
      : 'Waiting for data…';
    elements.vehiclesSubtitle.textContent = vehicles.length + ' watched';
    elements.vehicleTable.innerHTML = Views.renderVehicleTable({
      vehicles: vehicles,
      now: now,
      selectedVehicleId: null,
      isClickable: false,
      renderStatus: (vehicle) => UI.renderFreshnessBadge(FleetCore.isReportStale(vehicle.latestReport, now)),
      countNotes: () => 0,
      emptyMessage: connectionStatus.getState() === 'live' ? 'Connected. Waiting for reports…' : 'No reports yet.'
    });
    connectionStatus.show();
  }

  elements.settingsForm.addEventListener('submit', applySettings);
  setInterval(requestRender, 1000); // ages and stale badges change even without new messages
  startLiveFeed('', FleetCore.LIMITS.defaultMaxVehicles);
})();
