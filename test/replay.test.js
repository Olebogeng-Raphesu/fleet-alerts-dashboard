// Run from the fleet-alerts folder with: node test/replay.test.js
const assert = require('node:assert/strict');
const Replay = require('../v3-tested/replay.js');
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

console.log('Replay files');
test('reads a JSON array, a { messages } object and one JSON object per line', () => {
  assert.equal(Replay.parseFileText('[{"topic":"a"},{"topic":"b"}]').length, 2);
  assert.equal(Replay.parseFileText('{"messages":[{"topic":"a"}]}').length, 1);
  assert.equal(Replay.parseFileText('{"topic":"a"}\n{"topic":"b"}\n').length, 2);
});
test('keeps a broken line so it is counted as skipped', () => {
  const items = Replay.parseFileText('{"topic":"a"}\n{"VP": {\n');
  assert.equal(items.length, 2);
  assert.equal(items[1].payload, '{"VP": {');
});
test('rejects empty and oversized files', () => {
  assert.equal(Replay.validateFileSize(0).isValid, false);
  assert.equal(Replay.validateFileSize(21 * 1024 * 1024).isValid, false);
  assert.equal(Replay.validateFileSize(1024).isValid, true);
});
test('only 1x, 5x and 10x are allowed speeds', () => {
  assert.equal(Replay.validateSpeed('5').value, 5);
  assert.equal(Replay.validateSpeed('3').isValid, false);
});

console.log('Arrival timing');
test('absolute arrival times become offsets from the first message', () => {
  const items = Replay.normaliseItems([
    { receivedAt: '2026-12-04T10:00:00.000Z', topic: 'a', payload: '{}' },
    { receivedAt: '2026-12-04T10:00:02.500Z', topic: 'b', payload: '{}' }
  ]);
  assert.deepEqual(items.map((item) => item.offset), [0, 2500]);
});
test('items without a time are spaced 400 ms apart and never go back in time', () => {
  const items = Replay.normaliseItems([{ t: 1000 }, { topic: 'x' }, { t: 500 }]);
  assert.deepEqual(items.map((item) => item.offset), [1000, 1400, 1400]);
});
test('bare VP messages and outage events are understood', () => {
  const [message, outage] = Replay.normaliseItems([{ VP: { veh: 1 } }, { event: 'disconnect', t: 10 }]);
  assert.deepEqual(message.payload, { VP: { veh: 1 } });
  assert.equal(outage.event, 'disconnect');
});
test('the start time is the first valid report time in the sample', () => {
  const items = Replay.normaliseItems(sampleReplay);
  assert.equal(Replay.findStartTime(items, FleetCore.parseMessage), Date.parse('2026-12-04T10:00:00.000Z'));
});

console.log('\n' + passedCount + ' tests passed' + (process.exitCode ? ', some FAILED' : ''));
