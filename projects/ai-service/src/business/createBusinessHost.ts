import express, { type Router } from 'express';
import type { Logger } from './types';

export interface BusinessPlugin {
  name: string;
  router: Router;
  hydrate?(): Promise<unknown>;
  dispose?(): Promise<unknown>;
}

export interface BusinessHost {
  router: Router;
  hydrate(): Promise<void>;
  dispose(): Promise<void>;
}

export function createBusinessHost(options: {
  plugins: readonly BusinessPlugin[];
  logger?: Pick<Logger, 'error'>;
}): BusinessHost {
  const plugins = [...options.plugins];
  assertUniquePluginNames(plugins);
  const router = express.Router();
  plugins.forEach((plugin) => router.use(plugin.router));

  let initializedPlugins: BusinessPlugin[] = [];
  let hydratePromise: Promise<void> | undefined;
  let disposePromise: Promise<void> | undefined;
  let disposeRequested = false;

  function hydrate(): Promise<void> {
    if (disposeRequested) {
      return Promise.reject(new Error('Cannot hydrate a disposed business host.'));
    }
    if (!hydratePromise) hydratePromise = initializePlugins();
    return hydratePromise;
  }

  async function initializePlugins() {
    for (const plugin of plugins) {
      try {
        await plugin.hydrate?.();
        initializedPlugins.push(plugin);
      } catch (error) {
        const cleanupErrors = await disposePlugins(initializedPlugins.reverse());
        initializedPlugins = [];
        if (cleanupErrors.length > 0 && error instanceof Error) {
          (error as Error & { cleanupErrors?: unknown[] }).cleanupErrors = cleanupErrors;
        }
        throw error;
      }
    }
  }

  function dispose(): Promise<void> {
    disposeRequested = true;
    if (!disposePromise) disposePromise = disposeAfterHydration();
    return disposePromise;
  }

  async function disposeAfterHydration(): Promise<void> {
    if (hydratePromise) {
      try {
        await hydratePromise;
      } catch {
        // Initialization already disposes every plugin that completed hydration.
      }
    }

    const errors = await disposePlugins([...initializedPlugins].reverse());
    initializedPlugins = [];
    if (errors.length === 0) return;
    const [first, ...rest] = errors;
    if (rest.length > 0 && first instanceof Error) {
      (first as Error & { cleanupErrors?: unknown[] }).cleanupErrors = rest;
    }
    throw first;
  }

  return { dispose, hydrate, router };
}

function assertUniquePluginNames(plugins: BusinessPlugin[]) {
  const names = new Set<string>();
  for (const plugin of plugins) {
    const name = String(plugin.name || '').trim();
    if (!name) throw new TypeError('Business plugin name is required.');
    if (names.has(name)) throw new TypeError(`Duplicate business plugin: ${name}.`);
    names.add(name);
  }
}

async function disposePlugins(plugins: BusinessPlugin[]): Promise<unknown[]> {
  const errors: unknown[] = [];
  for (const plugin of plugins) {
    try {
      await plugin.dispose?.();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}
