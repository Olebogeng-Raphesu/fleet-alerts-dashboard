/*
 * feed-connection.js — connects to HSL's live bus feed (MQTT over a secure
 * WebSocket) and reports messages and connection changes. Shared by every version.
 *
 *   const connection = FeedConnection.connect({ routeId, onMessage, onStateChange });
 *   connection.stop();
 */
(function (root) {
  'use strict';

  const FEED_URL = 'wss://mqtt.hsl.fi:443/';
  const ALL_BUSES_TOPIC = '/hfp/v2/journey/ongoing/vp/bus/#';
  const RECONNECT_EVERY_MS = 3000;
  const CONNECT_TIMEOUT_MS = 10000;

  function buildTopic(routeId) {
    return routeId ? '/hfp/v2/journey/ongoing/vp/bus/+/+/' + routeId + '/#' : ALL_BUSES_TOPIC;
  }

  function describeError(error) {
    return error && error.message ? error.message : 'unknown error';
  }

  function connect(options) {
    const reportState = options.onStateChange;
    let currentState = 'connecting';
    const setState = (state, detail) => {
      currentState = state;
      reportState(state, detail || '');
    };

    if (typeof root.mqtt === 'undefined') {
      setState('down', 'The MQTT library did not load. Check the internet connection and reload.');
      return { stop: function () {}, topic: null };
    }

    const topic = buildTopic(options.routeId);
    setState('connecting');
    const client = root.mqtt.connect(FEED_URL, { reconnectPeriod: RECONNECT_EVERY_MS, connectTimeout: CONNECT_TIMEOUT_MS, clean: true });

    client.on('connect', () => {
      setState('live');
      client.subscribe(topic, { qos: 0 }, (error) => {
        if (error) setState('down', 'Could not subscribe: ' + describeError(error));
      });
    });
    client.on('reconnect', () => setState('reconnecting'));
    client.on('offline', () => setState('down', 'offline'));
    client.on('close', () => { if (currentState !== 'reconnecting') setState('down'); });
    client.on('error', (error) => setState('down', describeError(error)));
    client.on('message', options.onMessage);

    // Listeners go first, or the closing client would mark the next connection as down.
    function stop() {
      try {
        client.removeAllListeners();
        client.end(true);
      } catch (error) {
        console.warn('Feed connection did not close cleanly:', error);
      }
    }

    return { stop: stop, topic: topic };
  }

  /**
   * Keeps track of the connection state and when data last arrived, and shows
   * it in the status pill and banner. A connected feed that stays silent for
   * 30 seconds is shown as "Connected, no data".
   */
  function createStatusTracker(elements) {
    const QUIET_AFTER_MS = 30 * 1000;
    const status = { state: 'connecting', detail: '', lastMessageAt: null, lastDataTime: null };

    function getDisplayedState() {
      const isSilent = status.state === 'live' && status.lastMessageAt !== null && Date.now() - status.lastMessageAt > QUIET_AFTER_MS;
      return isSilent ? 'quiet' : status.state;
    }

    function show() {
      UI.showConnectionStatus(elements, { state: getDisplayedState(), detail: status.detail, lastDataTime: status.lastDataTime });
    }

    function setState(state, detail) {
      status.state = state;
      status.detail = detail || '';
      show();
    }

    // dataTime is the dashboard's time for the message (replay time in replay mode).
    function recordMessage(dataTime) {
      status.lastMessageAt = Date.now();
      status.lastDataTime = dataTime;
    }

    function resetMessages() {
      status.lastMessageAt = null;
      status.lastDataTime = null;
    }

    return {
      setState: setState,
      recordMessage: recordMessage,
      resetMessages: resetMessages,
      show: show,
      getState: () => status.state,
      getLastDataTime: () => status.lastDataTime
    };
  }

  root.FeedConnection = { connect: connect, buildTopic: buildTopic, createStatusTracker: createStatusTracker };
})(window);
