/// <reference lib="webworker" />
/**
 * Graph layout worker: runs the force simulation off the UI thread and posts node positions about
 * 60 times a second while the layout is moving.
 */
import { createSimulationHost, type SimRequest } from './simulation';

const host = createSimulationHost((reply) => {
  // The positions buffer is handed over, not copied.
  self.postMessage(reply, [reply.positions.buffer]);
});

self.onmessage = (event: MessageEvent<SimRequest>) => {
  host.handle(event.data);
};
