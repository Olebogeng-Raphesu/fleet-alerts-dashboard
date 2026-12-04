/*
 * replay.js — plays saved feed messages back as if they were arriving live, so
 * rare cases (late, repeated or broken messages, outages) can be tested on demand.
 *
 * Accepted item shapes: { t, topic, payload }, { receivedAt, topic, payload },
 * a bare { VP: {...} } message, or { event: 'disconnect' | 'reconnect' }.
 * The order in the file is the arrival order, which is what makes a late message late.
 */
(function (root) {
  'use strict';

  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const DEFAULT_GAP_MS = 400;
  const ALLOWED_SPEEDS = [1, 5, 10];

  function validateSpeed(value) {
    const speed = Number(value);
    return ALLOWED_SPEEDS.includes(speed)
      ? { isValid: true, value: speed, message: '' }
      : { isValid: false, value: null, message: 'Replay speed must be 1×, 5× or 10×.' };
  }

  function validateFileSize(byteCount) {
    if (byteCount === 0) return { isValid: false, message: 'The replay file is empty.' };
    if (byteCount > MAX_FILE_BYTES) return { isValid: false, message: 'The replay file is larger than 20 MB.' };
    return { isValid: true, message: '' };
  }

  // A JSON array, an object with a "messages" array, or one JSON object per line.
  function parseFileText(text) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.messages)) return parsed.messages;
      return [parsed];
    } catch (error) {
      return text.split(/\r?\n/).filter((line) => line.trim() !== '').map(parseLine);
    }
  }

  // A broken line is kept as a raw payload so the dashboard counts it as skipped.
  function parseLine(line) {
    try {
      return JSON.parse(line);
    } catch (error) {
      return { topic: '', payload: line };
    }
  }

  function readArrivalTime(item) {
    if (!item || typeof item !== 'object') return NaN;
    if (item.t !== undefined) return Number(item.t);
    if (item.offsetMs !== undefined) return Number(item.offsetMs);
    const absolute = item.receivedAt || item.received_at || item.arrivedAt || item.timestamp;
    if (absolute === undefined) return NaN;
    return typeof absolute === 'number' ? absolute : Date.parse(absolute);
  }

  const isAbsoluteTime = (milliseconds) => Number.isFinite(milliseconds) && milliseconds > 1e12;

  function toReplayItem(item, arrivalOffset) {
    if (item && item.event) return { offset: arrivalOffset, event: item.event, label: item.label || '' };
    if (item && (item.VP || item.vp)) return { offset: arrivalOffset, topic: '', payload: item, label: '' };
    const hasPayload = item && typeof item === 'object' && 'payload' in item;
    return { offset: arrivalOffset, topic: (item && item.topic) || '', payload: hasPayload ? item.payload : item, label: (item && item.label) || '' };
  }

  /** Converts any accepted shape into { offset, topic, payload, event, label }, in arrival order. */
  function normaliseItems(items) {
    const arrivalTimes = items.map(readArrivalTime);
    const firstAbsolute = arrivalTimes.find(isAbsoluteTime);
    let previousOffset = 0;
    return items.map((item, index) => {
      let offset = arrivalTimes[index];
      if (isAbsoluteTime(offset)) offset -= firstAbsolute;
      if (!Number.isFinite(offset)) offset = previousOffset + DEFAULT_GAP_MS;
      offset = Math.max(offset, previousOffset); // never go back in arrival order
      previousOffset = offset;
      return toReplayItem(item, offset);
    });
  }

  /** The first valid report time, used as the replay clock's starting point. */
  function findStartTime(items, parseMessage) {
    for (const item of items) {
      if (item.event) continue;
      const result = parseMessage(item.topic, item.payload, 0);
      if (result.report) return result.report.reportTime;
    }
    return null;
  }

  /**
   * Plays items at the given speed. handlers: { onMessage(topic, payload), onEvent(item), onFinished() }.
   * Returns { stop() }.
   */
  function play(items, speed, handlers) {
    const startedAt = Date.now();
    let nextIndex = 0;
    let timer = null;

    function playDueItems() {
      while (nextIndex < items.length) {
        const item = items[nextIndex];
        const waitMs = startedAt + item.offset / speed - Date.now();
        if (waitMs > 0) {
          timer = setTimeout(playDueItems, waitMs);
          return;
        }
        nextIndex++;
        if (item.event) handlers.onEvent(item);
        else handlers.onMessage(item.topic, item.payload, item);
      }
      handlers.onFinished();
    }

    playDueItems();
    return { stop: () => clearTimeout(timer) };
  }

  const Replay = { validateSpeed, validateFileSize, parseFileText, normaliseItems, findStartTime, play, ALLOWED_SPEEDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Replay;
  else root.Replay = Replay;
})(typeof window !== 'undefined' ? window : globalThis);
