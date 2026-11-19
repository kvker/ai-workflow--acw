interface PersistenceState {
  latestError: unknown;
  pending: Set<Promise<void>>;
}

interface PersistenceTrackerOptions {
  logError?: (message: string, error: unknown) => void;
}

function createSessionPersistenceTracker(options: PersistenceTrackerOptions = {}) {
  const states = new Map<string, PersistenceState>();
  const logError = options.logError || console.error;

  function queue(sessionId: string, promise: PromiseLike<unknown>, message: string): void {
    const key = String(sessionId || '').trim();
    if (!key) {
      throw new Error('持久化任务缺少会话 ID。');
    }

    const state = states.get(key) || { latestError: null, pending: new Set() };
    states.set(key, state);

    let trackedPromise: Promise<void>;
    trackedPromise = Promise.resolve(promise)
      .catch((error) => {
        state.latestError = error;
        logError(message, error);
      })
      .then(() => undefined)
      .finally(() => {
        state.pending.delete(trackedPromise);
      });
    state.pending.add(trackedPromise);
  }

  async function flush(sessionId: string): Promise<void> {
    const key = String(sessionId || '').trim();
    const state = states.get(key);

    if (!state) {
      return;
    }

    while (state.pending.size > 0) {
      await Promise.all([...state.pending]);
    }

    const error = state.latestError;
    states.delete(key);

    if (error) {
      throw error;
    }
  }

  function clear(sessionId: string): void {
    states.delete(String(sessionId || '').trim());
  }

  function reset() {
    states.clear();
  }

  return {
    clear,
    flush,
    queue,
    reset,
  };
}

export { createSessionPersistenceTracker };
