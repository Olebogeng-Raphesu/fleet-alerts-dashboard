/*
 * fleet-core.js — the dashboard's data rules, with no screen code, so they can
 * be tested in Node (test/fleet-core.test.js) and shared by every version.
 */
(function (root) {
  'use strict';

  const STALE_AFTER_MS = 60 * 1000;

  const LIMITS = {
    defaultMaxVehicles: 15,
    maxVehicles: 200,
    reportsKeptPerVehicle: 20,
    maxNoteLength: 1000,
    maxOperatorNameLength: 60,
    maxRouteIdLength: 10
  };

  const NOTES_STORAGE_KEY = 'pace.fleet.notes.v1';

  // ---------- small helpers ----------

  function toFiniteNumber(value) {
    const number = typeof value === 'string' ? parseFloat(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : null;
  }

  // The topic writes "0022" where the message writes 22; both mean operator 22.
  function removeLeadingZeros(value) {
    if (value === undefined || value === null || value === '') return null;
    const number = parseInt(value, 10);
    return Number.isNaN(number) ? String(value) : String(number);
  }

  function decodePayload(payload) {
    if (typeof payload === 'string') return payload;
    if (payload && typeof payload.byteLength === 'number') return new TextDecoder().decode(payload);
    return null;
  }

  function validResult(value) {
    return { isValid: true, value: value, message: '' };
  }

  function invalidResult(message) {
    return { isValid: false, value: null, message: message };
  }

  // ---------- reading feed messages ----------

  function readMessageBody(payload) {
    const text = decodePayload(payload);
    if (text === null) return payload;
    return JSON.parse(text); // throws on malformed JSON; the caller turns that into a skip
  }

  function readVehicleId(topic, position) {
    const topicParts = typeof topic === 'string' ? topic.split('/') : [];
    // Topic: /hfp/v2/journey/ongoing/vp/bus/<operator>/<vehicle>/<route>/...
    const operatorId = removeLeadingZeros(topicParts[7]) || removeLeadingZeros(position.oper);
    const vehicleNumber = removeLeadingZeros(topicParts[8]) || removeLeadingZeros(position.veh);
    return operatorId && vehicleNumber ? operatorId + '/' + vehicleNumber : null;
  }

  function readReportTime(position) {
    const fromIsoText = Date.parse(position.tst);
    if (Number.isFinite(fromIsoText)) return fromIsoText;
    const secondsSince1970 = toFiniteNumber(position.tsi);
    return secondsSince1970 === null ? null : secondsSince1970 * 1000;
  }

  // Null, missing, or the 0,0 "null island" placeholder all mean no usable position.
  function hasUsablePosition(latitude, longitude) {
    return latitude !== null && longitude !== null && !(latitude === 0 && longitude === 0);
  }

  function buildReport(position, vehicleId, reportTime, receivedAt, topic) {
    const topicParts = typeof topic === 'string' ? topic.split('/') : [];
    return {
      vehicleId: vehicleId,
      reportTime: reportTime,
      receivedAt: receivedAt,
      latitude: toFiniteNumber(position.lat),
      longitude: toFiniteNumber(position.long),
      routeId: position.route != null ? String(position.route) : (topicParts[9] || ''),
      lineNumber: position.desi != null ? String(position.desi) : '',
      speed: toFiniteNumber(position.spd),
      heading: toFiniteNumber(position.hdg),
      delaySeconds: toFiniteNumber(position.dl)
    };
  }

  /**
   * Turns one HSL vehicle-position message into a report.
   * Returns { report } or { skipReason, vehicleId? }.
   */
  function parseMessage(topic, payload, receivedAt) {
    let body;
    try {
      body = readMessageBody(payload);
    } catch (error) {
      return { skipReason: 'bad-json' };
    }

    const position = body && (body.VP || body.vp);
    if (!position || typeof position !== 'object') return { skipReason: 'not-a-position' };

    const vehicleId = readVehicleId(topic, position);
    if (!vehicleId) return { skipReason: 'no-vehicle-id' };

    const reportTime = readReportTime(position);
    if (reportTime === null) return { skipReason: 'no-report-time', vehicleId: vehicleId };

    const report = buildReport(position, vehicleId, reportTime, receivedAt, topic);
    if (!hasUsablePosition(report.latitude, report.longitude)) {
      return { skipReason: 'no-coordinates', vehicleId: vehicleId };
    }
    return { report: report };
  }

  // ---------- reports and staleness ----------

  function createReportId(report) {
    return report.vehicleId + '@' + report.reportTime;
  }

  // A vehicle clock slightly ahead of ours would give a negative age; show 0 instead.
  function getReportAgeMs(report, now) {
    return Math.max(0, now - report.reportTime);
  }

  function isReportStale(report, now) {
    return getReportAgeMs(report, now) > STALE_AFTER_MS;
  }

  // ---------- vehicle store ----------

  /**
   * Keeps the latest report and recent history per vehicle.
   * order 'reportTime' (v3): a late or repeated report never replaces a newer one.
   * order 'arrival' (v1, v2): the last message to arrive wins, as those versions did.
   */
  function createVehicleStore(options) {
    const order = (options && options.order) || 'reportTime';
    const historyLimit = (options && options.historyLimit) || LIMITS.reportsKeptPerVehicle;
    const vehiclesById = new Map();
    const statistics = { applied: 0, repeats: 0, late: 0, skippedByReason: {} };

    function addToHistory(vehicle, report) {
      vehicle.latestReport = report;
      vehicle.recentReports.unshift(report);
      if (vehicle.recentReports.length > historyLimit) vehicle.recentReports.pop();
    }

    function classifyReport(vehicle, report) {
      if (order === 'arrival') return 'applied';
      const isRepeat = vehicle.recentReports.some((known) => known.reportTime === report.reportTime);
      if (isRepeat) return 'repeat';
      return report.reportTime < vehicle.latestReport.reportTime ? 'late' : 'applied';
    }

    function applyReport(report) {
      const vehicle = vehiclesById.get(report.vehicleId);
      if (!vehicle) {
        vehiclesById.set(report.vehicleId, { latestReport: report, recentReports: [report] });
        statistics.applied++;
        return 'applied';
      }
      const outcome = classifyReport(vehicle, report);
      if (outcome === 'applied') addToHistory(vehicle, report);
      if (outcome === 'repeat') statistics.repeats++;
      if (outcome === 'late') statistics.late++;
      if (outcome === 'applied') statistics.applied++;
      return outcome;
    }

    function recordSkip(reason) {
      statistics.skippedByReason[reason] = (statistics.skippedByReason[reason] || 0) + 1;
    }

    return {
      applyReport: applyReport,
      recordSkip: recordSkip,
      statistics: statistics,
      getVehicle: (vehicleId) => vehiclesById.get(vehicleId),
      hasVehicle: (vehicleId) => vehiclesById.has(vehicleId),
      countVehicles: () => vehiclesById.size,
      listVehicles: () => Array.from(vehiclesById.values())
    };
  }

  // ---------- input validation ----------

  function validateRouteId(text) {
    const routeId = String(text == null ? '' : text).trim();
    if (routeId === '') return validResult('');
    if (routeId.length > LIMITS.maxRouteIdLength) return invalidResult('A route ID is at most ' + LIMITS.maxRouteIdLength + ' characters.');
    if (!/^[A-Za-z0-9]+$/.test(routeId)) return invalidResult('A route ID can only contain letters and numbers.');
    return validResult(routeId);
  }

  function validateMaxVehicles(text) {
    const trimmed = String(text == null ? '' : text).trim();
    if (trimmed === '') return validResult(LIMITS.defaultMaxVehicles);
    const number = Number(trimmed);
    if (!Number.isInteger(number) || number < 1 || number > LIMITS.maxVehicles) {
      return invalidResult('Max buses must be a whole number from 1 to ' + LIMITS.maxVehicles + '.');
    }
    return validResult(number);
  }

  function validateNoteText(text) {
    const note = String(text == null ? '' : text).trim();
    if (note === '') return invalidResult('A note cannot be blank.');
    if (note.length > LIMITS.maxNoteLength) return invalidResult('A note can be at most ' + LIMITS.maxNoteLength + ' characters.');
    return validResult(note);
  }

  function validateOperatorName(text) {
    const name = String(text == null ? '' : text).trim();
    if (name === '') return invalidResult('Enter an operator name.');
    if (name.length > LIMITS.maxOperatorNameLength) return invalidResult('An operator name can be at most ' + LIMITS.maxOperatorNameLength + ' characters.');
    return validResult(name);
  }

  /** Validates the live settings together. Returns { routeId, maxVehicles } or { error }. */
  function validateLiveSettings(routeText, maxVehiclesText) {
    const route = validateRouteId(routeText);
    if (!route.isValid) return { error: route.message };
    const maxVehicles = validateMaxVehicles(maxVehiclesText);
    if (!maxVehicles.isValid) return { error: maxVehicles.message };
    return { routeId: route.value, maxVehicles: maxVehicles.value };
  }

  // ---------- note store ----------

  function copyReportForNote(report) {
    return {
      reportTime: report.reportTime,
      latitude: report.latitude,
      longitude: report.longitude,
      routeId: report.routeId,
      lineNumber: report.lineNumber,
      receivedAt: report.receivedAt
    };
  }

  // Notes saved by the first build used short field names; read them as the current shape.
  function upgradeSavedNote(saved) {
    if (!saved || typeof saved !== 'object' || !saved.report) return null;
    const oldReport = saved.report;
    const report = oldReport.reportTime !== undefined ? oldReport : {
      reportTime: oldReport.tst, latitude: oldReport.lat, longitude: oldReport.lon,
      routeId: oldReport.route, lineNumber: oldReport.desi, receivedAt: oldReport.receivedAt
    };
    const vehicleId = saved.vehicleId || saved.vehicle;
    if (!vehicleId || !Number.isFinite(report.reportTime) || typeof saved.text !== 'string') return null;
    return {
      id: saved.id,
      reportId: vehicleId + '@' + report.reportTime,
      vehicleId: vehicleId,
      report: report,
      text: saved.text,
      author: String(saved.author || ''),
      createdAt: saved.createdAt,
      vehicleWasStale: Boolean(saved.vehicleWasStale !== undefined ? saved.vehicleWasStale : saved.wasStale)
    };
  }

  function loadSavedNotes(storage, storageKey) {
    try {
      const raw = storage && storage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(upgradeSavedNote).filter(Boolean) : [];
    } catch (error) {
      return []; // damaged storage must not stop the dashboard
    }
  }

  /**
   * Operator notes, kept in browser storage. Each note stores its report's ID and
   * a copy of the report, so it can be shown on that exact report after newer
   * positions arrive or after a reload.
   */
  function createNoteStore(storage, storageKey) {
    const key = storageKey || NOTES_STORAGE_KEY;
    const notes = loadSavedNotes(storage, key);
    let lastSaveFailed = false;

    function saveAll() {
      try {
        if (!storage) throw new Error('No browser storage');
        storage.setItem(key, JSON.stringify(notes));
        lastSaveFailed = false;
      } catch (error) {
        lastSaveFailed = true;
      }
    }

    // Returns { note } or { error }.
    function addNote(details) {
      const text = validateNoteText(details.text);
      if (!text.isValid) return { error: text.message };
      const author = validateOperatorName(details.author);
      if (!author.isValid) return { error: author.message };
      if (!details.report) return { error: 'Select a report first.' };

      const createdAt = details.createdAt || Date.now();
      const note = {
        id: createdAt + '-' + Math.random().toString(36).slice(2, 8),
        reportId: createReportId(details.report),
        vehicleId: details.report.vehicleId,
        report: copyReportForNote(details.report),
        text: text.value,
        author: author.value,
        createdAt: createdAt,
        vehicleWasStale: Boolean(details.vehicleWasStale)
      };
      notes.push(note);
      saveAll();
      return { note: note };
    }

    const newestFirst = (first, second) => second.createdAt - first.createdAt;

    return {
      addNote: addNote,
      listAllNotes: () => notes.slice().sort(newestFirst),
      listNotesForReport: (reportId) => notes.filter((note) => note.reportId === reportId).sort(newestFirst),
      listNotesForVehicle: (vehicleId) => notes.filter((note) => note.vehicleId === vehicleId).sort(newestFirst),
      lastSaveFailed: () => lastSaveFailed
    };
  }

  /**
   * Operator improvement (v3): a vehicle whose newest note was written while it
   * was stale, and which has since sent a fresh, newer report, is "back since note".
   */
  function isBackSinceNote(vehicle, vehicleNotes, now) {
    if (!vehicle || vehicleNotes.length === 0) return false;
    const newestNote = vehicleNotes[0];
    return newestNote.vehicleWasStale &&
      vehicle.latestReport.reportTime > newestNote.report.reportTime &&
      !isReportStale(vehicle.latestReport, now);
  }

  /**
   * A vehicle's reports that the operator can pick from: the recent ones in memory
   * plus any older ones kept as copies on notes, newest first.
   */
  function listKnownReports(vehicle, vehicleNotes) {
    const reportsById = new Map();
    if (vehicle) vehicle.recentReports.forEach((report) => reportsById.set(createReportId(report), report));
    vehicleNotes.forEach((note) => {
      if (!reportsById.has(note.reportId)) {
        reportsById.set(note.reportId, Object.assign({ vehicleId: note.vehicleId, isSavedCopy: true }, note.report));
      }
    });
    return Array.from(reportsById.values()).sort((first, second) => second.reportTime - first.reportTime);
  }

  const FleetCore = {
    STALE_AFTER_MS: STALE_AFTER_MS,
    LIMITS: LIMITS,
    NOTES_STORAGE_KEY: NOTES_STORAGE_KEY,
    parseMessage: parseMessage,
    createReportId: createReportId,
    getReportAgeMs: getReportAgeMs,
    isReportStale: isReportStale,
    createVehicleStore: createVehicleStore,
    createNoteStore: createNoteStore,
    isBackSinceNote: isBackSinceNote,
    listKnownReports: listKnownReports,
    validateRouteId: validateRouteId,
    validateMaxVehicles: validateMaxVehicles,
    validateNoteText: validateNoteText,
    validateOperatorName: validateOperatorName,
    validateLiveSettings: validateLiveSettings
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FleetCore;
  else root.FleetCore = FleetCore;
})(typeof window !== 'undefined' ? window : globalThis);
