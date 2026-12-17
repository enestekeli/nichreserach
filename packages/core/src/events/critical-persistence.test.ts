import { describe, expect, it } from 'vitest';
import { FakeClock } from '../testing/fakes.js';
import { TypedEventBus } from './bus.js';

describe('critical event persistence', () => {
  it('does not publish an event when its critical subscriber fails', () => {
    const bus = new TypedEventBus(new FakeClock());
    const delivered: unknown[] = [];
    bus.subscribe((event) => delivered.push(event));
    const remove = bus.subscribeCritical(() => {
      throw new Error('disk full');
    });
    const event = { type: 'engine_error', message: 'test', fatal: true } as const;
    expect(() => bus.emit('run', event)).toThrow('disk full');
    expect(delivered).toHaveLength(0);
    remove();
    bus.emit('run', event);
    expect(delivered).toHaveLength(1);
  });
});
