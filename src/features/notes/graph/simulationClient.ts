/**
 * The main-thread end of the graph layout: sends requests to `simulation.worker.ts` and hands the
 * replies to a listener. Where workers are unavailable (or fail to start) the same host runs inline.
 */
import { createSimulationHost, type SimReply, type SimRequest } from './simulation';

export interface SimulationClient {
  send(request: SimRequest): void;
  dispose(): void;
}

export function createInlineSimulation(onReply: (reply: SimReply) => void): SimulationClient {
  let disposed = false;
  const host = createSimulationHost((reply) => {
    if (!disposed) onReply(reply);
  });
  return {
    send: (request) => {
      if (!disposed) host.handle(request);
    },
    dispose: () => {
      disposed = true;
      host.handle({ type: 'stop' });
    },
  };
}

export function createSimulationClient(onReply: (reply: SimReply) => void): SimulationClient {
  if (typeof Worker === 'undefined') return createInlineSimulation(onReply);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return createInlineSimulation(onReply);
  }
  // If the worker dies, the layout carries on inline from what was last sent.
  let fallback: SimulationClient | null = null;
  // Enough to rebuild the simulation elsewhere: the last request of each kind that shapes it.
  const setup: Partial<Record<'init' | 'update' | 'forces' | 'animate', SimRequest>> = {};
  worker.onmessage = (event: MessageEvent<SimReply>) => {
    onReply(event.data);
  };
  worker.onerror = () => {
    worker.terminate();
    fallback = createInlineSimulation(onReply);
    for (const kind of ['init', 'update', 'forces', 'animate'] as const) {
      const request = setup[kind];
      if (request) fallback.send(request);
    }
  };
  return {
    send(request) {
      if (request.type === 'init') {
        setup.init = request;
        setup.update = undefined;
        setup.forces = undefined;
        setup.animate = undefined;
      } else if (
        request.type === 'update' ||
        request.type === 'forces' ||
        request.type === 'animate'
      ) {
        setup[request.type] = request;
      }
      if (fallback) fallback.send(request);
      else worker.postMessage(request);
    },
    dispose() {
      fallback?.dispose();
      worker.terminate();
    },
  };
}
