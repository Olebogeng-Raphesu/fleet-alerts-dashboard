/*
 * sample-replay.js — a small hand-made replay in the same shape as the HSL
 * feed (topic + HFP v2 payload), with the awkward cases built in.
 * "t" is when each message arrives, in ms from the start of the replay.
 *
 *   Bus 23 (22/101)  reports every second; one repeat and one late message
 *   Bus 24 (22/202)  stops reporting after 3 s, so it goes stale at about 63 s
 *   Bus 55 (12/303)  first report has no coordinates and must be skipped
 *   one malformed message, and a 5-second feed outage at 7 s
 *
 * You can also load the replay data from the Pace pack with "Load file".
 */
(function (root) {
  const BASE = Date.parse('2026-12-04T10:00:00.000Z');
  const iso = function (s) { return new Date(BASE + s * 1000).toISOString(); };

  function topic(oper, veh, route) {
    return '/hfp/v2/journey/ongoing/vp/bus/' + String(oper).padStart(4, '0') + '/' +
      String(veh).padStart(5, '0') + '/' + route + '/1/Kamppi/10:00/1130446/5/60;24/19/73/45';
  }

  function vp(oper, veh, route, desi, s, lat, lon) {
    return {
      topic: topic(oper, veh, route),
      payload: JSON.stringify({ VP: {
        desi: desi, dir: '1', oper: oper, veh: veh, tst: iso(s), tsi: Math.floor((BASE + s * 1000) / 1000),
        spd: 7.4, hdg: 90, lat: lat, long: lon, acc: 0, dl: 0, route: route
      } })
    };
  }

  const A = function (s) { return vp(22, 101, '1023', '23', s, 60.1699 + s * 0.0004, 24.9384 + s * 0.0006); };
  const B = function (s) { return vp(22, 202, '1024', '24', s, 60.1620 - s * 0.0003, 24.9100 + s * 0.0002); };
  const C = function (s) { return vp(12, 303, '1055', '55', s, 60.1840 + s * 0.0002, 24.9560 - s * 0.0004); };

  const items = [];
  const at = function (sec, msg, label) { items.push(Object.assign({ t: sec * 1000, label: label || '' }, msg)); };

  at(0, A(0)); at(0, B(0));
  at(1, A(1)); at(1, B(1));
  const noCoords = C(1); noCoords.payload = noCoords.payload.replace(/"lat":[0-9.]+/, '"lat":null');
  at(1, noCoords, 'missing coordinates: skip');
  at(2, A(2)); at(2, B(2)); at(2, C(2));
  at(3, A(3)); at(3, B(3), 'last report from bus 24'); at(3, C(3));
  at(4, A(4)); at(4, C(4));
  at(5, A(5)); at(5, C(5));
  at(5.2, { topic: topic(22, 101, '1023'), payload: '{"VP": {"desi": "23", "tst": ' }, 'malformed JSON: skip');
  at(5.5, A(4), 'repeat of the bus 23 report from 4 s into the sample: ignore');
  at(6, A(6)); at(6, C(6));
  at(6.5, A(5.5), 'late bus 23 report from 5.5 s into the sample (never seen before): must not move the bus back');
  items.push({ t: 7000, event: 'disconnect', label: 'feed drops' });
  items.push({ t: 12000, event: 'reconnect', label: 'feed back' });
  for (let s = 12; s <= 20; s++) { at(s, A(s)); at(s, C(s)); }

  if (typeof module !== 'undefined' && module.exports) module.exports = items;
  else root.SAMPLE_REPLAY = items;
})(typeof window !== 'undefined' ? window : globalThis);
