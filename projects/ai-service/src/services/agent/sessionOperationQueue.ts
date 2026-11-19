function createSessionOperationQueue() {
  const queues = new Map<string, Promise<unknown>>();

  function run<T>(sessionId: string, operation: () => T | Promise<T>): Promise<T> {
    const currentQueue = queues.get(sessionId) || Promise.resolve();
    const nextQueue = currentQueue
      .catch(() => undefined)
      .then(operation);
    const cleanupQueue = nextQueue.catch(() => undefined);

    queues.set(sessionId, cleanupQueue);
    cleanupQueue.finally(() => {
      if (queues.get(sessionId) === cleanupQueue) {
        queues.delete(sessionId);
      }
    });

    return nextQueue;
  }

  return {
    reset: () => queues.clear(),
    run,
  };
}

export { createSessionOperationQueue };
