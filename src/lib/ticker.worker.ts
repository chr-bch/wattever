// Runs in a worker because browsers throttle timers in background tabs.
setInterval(() => postMessage(0), 250);
