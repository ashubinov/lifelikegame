import { describe, expect, it, vi } from 'vitest';
import { createEventBus, type DomainEventMap } from './bus';

function makeBus() {
  const onError = vi.fn();
  return { bus: createEventBus<DomainEventMap>({ onError }), onError };
}

describe('event bus', () => {
  it('delivers an event to subscribers of that type only', () => {
    const { bus } = makeBus();
    const settings = vi.fn();
    const theme = vi.fn();
    bus.on('settings.changed', settings);
    bus.on('theme.changed', theme);

    bus.emit({ type: 'settings.changed', key: 'general.language' });

    expect(settings).toHaveBeenCalledExactlyOnceWith({
      type: 'settings.changed',
      key: 'general.language',
    });
    expect(theme).not.toHaveBeenCalled();
  });

  it('notifies onAny subscribers for every event', () => {
    const { bus } = makeBus();
    const seen: string[] = [];
    bus.onAny((e) => seen.push(e.type));

    bus.emit({ type: 'settings.changed', key: 'a' });
    bus.emit({ type: 'theme.changed', themeId: 'paper' });

    expect(seen).toEqual(['settings.changed', 'theme.changed']);
  });

  it('calls handlers in subscription order', () => {
    const { bus } = makeBus();
    const order: number[] = [];
    bus.on('theme.changed', () => order.push(1));
    bus.on('theme.changed', () => order.push(2));
    bus.on('theme.changed', () => order.push(3));

    bus.emit({ type: 'theme.changed', themeId: 'x' });

    expect(order).toEqual([1, 2, 3]);
  });

  it('stops delivering after unsubscribe', () => {
    const { bus } = makeBus();
    const handler = vi.fn();
    const off = bus.on('theme.changed', handler);

    bus.emit({ type: 'theme.changed', themeId: 'a' });
    off();
    bus.emit({ type: 'theme.changed', themeId: 'b' });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('isolates a throwing subscriber from the others and reports it', () => {
    const { bus, onError } = makeBus();
    const boom = new Error('boom');
    const after = vi.fn();
    bus.on('theme.changed', () => {
      throw boom;
    });
    bus.on('theme.changed', after);
    bus.onAny(after);

    bus.emit({ type: 'theme.changed', themeId: 'a' });

    expect(after).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      boom,
      expect.objectContaining({ type: 'theme.changed' }),
    );
  });

  it('tolerates (un)subscribing while an event is being delivered', () => {
    const { bus } = makeBus();
    const late = vi.fn();
    const calls: string[] = [];
    const offSelf = bus.on('theme.changed', () => {
      calls.push('first');
      offSelf();
      bus.on('theme.changed', late);
    });

    bus.emit({ type: 'theme.changed', themeId: 'a' });
    expect(calls).toEqual(['first']);
    expect(late).not.toHaveBeenCalled(); // added mid-flight: next emit only

    bus.emit({ type: 'theme.changed', themeId: 'b' });
    expect(calls).toEqual(['first']); // removed itself
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('clear() removes every subscriber', () => {
    const { bus } = makeBus();
    const handler = vi.fn();
    bus.on('theme.changed', handler);
    bus.onAny(handler);

    bus.clear();
    bus.emit({ type: 'theme.changed', themeId: 'a' });

    expect(handler).not.toHaveBeenCalled();
  });
});
