// Run from the fleet-alerts folder with: node test/fleet-core.test.js   (Node 18+, no installs)
const assert = require('node:assert/strict');
const FleetCore = require('../shared/fleet-core.js');
const sampleReplay = require('../v3-tested/sample-replay.js');

let passedCount = 0;

function test(name, check) {
  try {
    check();
    passedCount++;
    console.log('  ok   ' + name);
  } catch (error) {
    console.error('  FAIL ' + name + '\n       ' + error.message);
    process.exitCode = 1;
  }
}

function createMemoryStorage() {
  const values = {};
  return {
    getItem: (key) => (key in values ? values[key] : null),
    setItem: (key, value) => { values[key] = String(value); }
  };
}

const TOPIC = '/hfp/v2/journey/ongoing/vp/bus/0022/00101/1023/1/Kamppi/10:00/1/5/60;24/19/73/45';
const START_TIME = Date.parse('2026-12-04T10:00:00.000Z');
const secondsAfterStart = (seconds) => new Date(START_TIME + seconds * 1000).toISOString();

function buildPayload(reportTimeText, overrides) {
  const position = { desi: '23', oper: 22, veh: 101, tst: reportTimeText, lat: 60.17, long: 24.94, route: '1023' };
  return JSON.stringify({ VP: Object.assign(position, overrides || {}) });
}

function reportAt(seconds, overrides) {
  return FleetCore.parseMessage(TOPIC, buildPayload(secondsAfterStart(seconds), overrides), START_TIME).report;
}

console.log('Reading messages');
test('a valid message becomes a report with a normalised vehicle ID', () => {
  const report = reportAt(0);
  assert.equal(report.vehicleId, '22/101');
  assert.equal(report.reportTime, START_TIME);
  assert.equal(report.lineNumber, '23');
});
test('missing coordinates are skipped', () => {
  const parse = (overrides) => FleetCore.parseMessage(TOPIC, buildPayload(secondsAfterStart(0), overrides), START_TIME).skipReason;
  assert.equal(parse({ lat: null }), 'no-coordinates');
  assert.equal(parse({ long: undefined }), 'no-coordinates');
  assert.equal(parse({ lat: 0, long: 0 }), 'no-coordinates');
});
test('a skipped report still names its vehicle, so unwatched buses can be ignored', () => {
  assert.equal(FleetCore.parseMessage(TOPIC, buildPayload(secondsAfterStart(0), { lat: null }), START_TIME).vehicleId, '22/101');
});
test('malformed JSON is skipped', () => {
  assert.equal(FleetCore.parseMessage(TOPIC, '{"VP": {', START_TIME).skipReason, 'bad-json');
});
test('the report time falls back to tsi when tst is missing', () => {
  const result = FleetCore.parseMessage(TOPIC, buildPayload(undefined, { tsi: START_TIME / 1000 }), START_TIME);
  assert.equal(result.report.reportTime, START_TIME);
});

console.log('Ordering');
test('a newer report replaces the position', () => {
  const store = FleetCore.createVehicleStore();
  store.applyReport(reportAt(0));
  assert.equal(store.applyReport(reportAt(1)), 'applied');
  assert.equal(store.getVehicle('22/101').latestReport.reportTime, START_TIME + 1000);
});
test('a repeated report is ignored', () => {
  const store = FleetCore.createVehicleStore();
  store.applyReport(reportAt(0));
  store.applyReport(reportAt(1));
  assert.equal(store.applyReport(reportAt(0)), 'repeat');
  assert.equal(store.getVehicle('22/101').latestReport.reportTime, START_TIME + 1000);
});
test('a late report never moves the vehicle back', () => {
  const store = FleetCore.createVehicleStore();
  store.applyReport(reportAt(0));
  store.applyReport(reportAt(5));
  assert.equal(store.applyReport(reportAt(3)), 'late');
  assert.equal(store.getVehicle('22/101').latestReport.reportTime, START_TIME + 5000);
});
test('arrival order (v1, v2) lets the last message win, as those versions did', () => {
  const store = FleetCore.createVehicleStore({ order: 'arrival' });
  store.applyReport(reportAt(5));
  store.applyReport(reportAt(3));
  assert.equal(store.getVehicle('22/101').latestReport.reportTime, START_TIME + 3000);
});
test('history keeps at most the configured number of reports', () => {
  const store = FleetCore.createVehicleStore({ historyLimit: 3 });
  for (let second = 0; second < 6; second++) store.applyReport(reportAt(second));
  assert.equal(store.getVehicle('22/101').recentReports.length, 3);
});

console.log('Staleness');
test('a report is stale only after 60 seconds', () => {
  const report = { reportTime: START_TIME };
  assert.equal(FleetCore.isReportStale(report, START_TIME + 60000), false);
  assert.equal(FleetCore.isReportStale(report, START_TIME + 60001), true);
});
test('a report time ahead of the browser clock counts as age 0', () => {
  assert.equal(FleetCore.getReportAgeMs({ reportTime: START_TIME + 5000 }, START_TIME), 0);
});

console.log('Input validation');
test('route IDs: blank allowed, letters and digits only, length limit', () => {
  assert.equal(FleetCore.validateRouteId('  ').value, '');
  assert.equal(FleetCore.validateRouteId(' 1055 ').value, '1055');
  assert.equal(FleetCore.validateRouteId('10-55').isValid, false);
  assert.equal(FleetCore.validateRouteId('12345678901').isValid, false);
});
test('max buses: whole number from 1 to 200, blank means 15', () => {
  assert.equal(FleetCore.validateMaxVehicles('').value, 15);
  assert.equal(FleetCore.validateMaxVehicles('40').value, 40);
  assert.equal(FleetCore.validateMaxVehicles('0').isValid, false);
  assert.equal(FleetCore.validateMaxVehicles('2.5').isValid, false);
  assert.equal(FleetCore.validateMaxVehicles('201').isValid, false);
});
test('operator names: required and at most 60 characters', () => {
  assert.equal(FleetCore.validateOperatorName(' Thandi M. ').value, 'Thandi M.');
  assert.equal(FleetCore.validateOperatorName('').isValid, false);
  assert.equal(FleetCore.validateOperatorName('x'.repeat(61)).isValid, false);
});

test('live settings are validated together and report the first problem', () => {
  assert.deepEqual(FleetCore.validateLiveSettings('1055', '20'), { routeId: '1055', maxVehicles: 20 });
  assert.match(FleetCore.validateLiveSettings('10-55', '20').error, /letters and numbers/);
  assert.match(FleetCore.validateLiveSettings('', '0').error, /whole number/);
});

console.log('Notes');
test('blank and over-long notes are rejected', () => {
  const noteStore = FleetCore.createNoteStore(createMemoryStorage());
  assert.match(noteStore.addNote({ report: reportAt(0), text: '   ', author: 'Thandi M.' }).error, /blank/);
  assert.match(noteStore.addNote({ report: reportAt(0), text: 'x'.repeat(1001), author: 'Thandi M.' }).error, /at most/);
  assert.equal(noteStore.listAllNotes().length, 0);
});
test('a note stays on its report after a newer position arrives', () => {
  const store = FleetCore.createVehicleStore();
  const noteStore = FleetCore.createNoteStore(createMemoryStorage());
  const firstReport = reportAt(0);
  store.applyReport(firstReport);
  noteStore.addNote({ report: firstReport, text: 'Checked with dispatch.', author: 'Thandi M.' });
  store.applyReport(reportAt(10));
  assert.equal(noteStore.listNotesForReport(FleetCore.createReportId(firstReport)).length, 1);
  assert.equal(noteStore.listNotesForReport(FleetCore.createReportId(store.getVehicle('22/101').latestReport)).length, 0);
});
test('a note is found again after a reload', () => {
  const storage = createMemoryStorage();
  const report = reportAt(0);
  FleetCore.createNoteStore(storage).addNote({ report: report, text: 'Driver confirmed detour.', author: 'Thandi M.' });
  const found = FleetCore.createNoteStore(storage).listNotesForReport(FleetCore.createReportId(report));
  assert.equal(found.length, 1);
  assert.equal(found[0].author, 'Thandi M.');
  assert.equal(found[0].report.reportTime, START_TIME);
});
test('notes saved by the first build are still read after the rename', () => {
  const storage = createMemoryStorage();
  storage.setItem(FleetCore.NOTES_STORAGE_KEY, JSON.stringify([{
    id: 'old-1', reportId: '22/101@' + START_TIME, vehicle: '22/101',
    report: { tst: START_TIME, lat: 60.17, lon: 24.94, desi: '23', route: '1023' },
    text: 'Old note', author: 'Thandi M.', createdAt: START_TIME, wasStale: true
  }]));
  const [note] = FleetCore.createNoteStore(storage).listAllNotes();
  assert.equal(note.vehicleId, '22/101');
  assert.equal(note.report.reportTime, START_TIME);
  assert.equal(note.vehicleWasStale, true);
});
test('damaged or blocked storage does not crash the notes', () => {
  const brokenStorage = { getItem: () => 'not json', setItem: () => { throw new Error('full'); } };
  const noteStore = FleetCore.createNoteStore(brokenStorage);
  noteStore.addNote({ report: reportAt(0), text: 'still works', author: 'Thandi M.' });
  assert.equal(noteStore.listAllNotes().length, 1);
  assert.equal(noteStore.lastSaveFailed(), true);
});

test('known reports include saved copies from notes, newest first', () => {
  const store = FleetCore.createVehicleStore({ historyLimit: 2 });
  const noteStore = FleetCore.createNoteStore(createMemoryStorage());
  const noted = reportAt(0);
  store.applyReport(noted);
  noteStore.addNote({ report: noted, text: 'Seen at depot.', author: 'Thandi M.' });
  store.applyReport(reportAt(1));
  store.applyReport(reportAt(2)); // pushes the noted report out of memory
  const known = FleetCore.listKnownReports(store.getVehicle('22/101'), noteStore.listNotesForVehicle('22/101'));
  assert.deepEqual(known.map((report) => report.reportTime), [START_TIME + 2000, START_TIME + 1000, START_TIME]);
  assert.equal(known[2].isSavedCopy, true);
});

console.log('Replay sample');
test('the sample replay gives the expected counts and newest positions', () => {
  const store = FleetCore.createVehicleStore();
  for (const item of sampleReplay) {
    if (item.event) continue;
    const result = FleetCore.parseMessage(item.topic, item.payload, START_TIME + item.t);
    if (result.skipReason) store.recordSkip(result.skipReason);
    else store.applyReport(result.report);
  }
  assert.equal(store.statistics.repeats, 1);
  assert.equal(store.statistics.late, 1);
  assert.equal(store.statistics.skippedByReason['no-coordinates'], 1);
  assert.equal(store.statistics.skippedByReason['bad-json'], 1);
  assert.equal(store.getVehicle('22/101').latestReport.reportTime, START_TIME + 20000);
  assert.equal(store.getVehicle('22/202').latestReport.reportTime, START_TIME + 3000);
  assert.equal(store.getVehicle('12/303').latestReport.reportTime, START_TIME + 20000);
});

console.log('Operator improvement');
test('"back since note" only after a stale vehicle reports fresh again', () => {
  const store = FleetCore.createVehicleStore();
  const noteStore = FleetCore.createNoteStore(createMemoryStorage());
  const oldReport = reportAt(0);
  store.applyReport(oldReport);
  noteStore.addNote({ report: oldReport, text: 'Waiting for a fresh position.', author: 'Thandi M.', createdAt: START_TIME + 90000, vehicleWasStale: true });
  const notesForBus = () => noteStore.listNotesForVehicle('22/101');
  assert.equal(FleetCore.isBackSinceNote(store.getVehicle('22/101'), notesForBus(), START_TIME + 90000), false);
  store.applyReport(reportAt(95));
  assert.equal(FleetCore.isBackSinceNote(store.getVehicle('22/101'), notesForBus(), START_TIME + 96000), true);
});

console.log('\n' + passedCount + ' tests passed' + (process.exitCode ? ', some FAILED' : ''));
