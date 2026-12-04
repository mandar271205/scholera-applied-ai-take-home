import { it, vi } from 'vitest';

// Drain SDK microtasks between virtual milliseconds. The real 60ms/180ms
// assertions are unchanged; module/JIT/OS scheduling no longer consumes them.
export function clockTest(name: string, work: () => void | Promise<void>) {
  it(name, async () => {
    vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout','performance']});
    let settled = false;
    let failure: unknown;
    const pending = Promise.resolve().then(work).catch(e => { failure = e; }).finally(() => { settled = true; });
    try {
      for (let tick = 0; !settled && tick < 100_000; tick++) await vi.advanceTimersByTimeAsync(1);
      if (!settled) throw new Error('Offline test failed to settle within virtual time budget');
      await pending;
      if (failure) throw failure;
    } finally { vi.useRealTimers(); }
  });
}
