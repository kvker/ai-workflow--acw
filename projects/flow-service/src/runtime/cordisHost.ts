import type { CordisPluginContext, RuntimeSkillRunner } from './types';
import { CordisSkillRunner, SkillRegistry } from './registry';
import { createRuntimeNodePlugin, type NodeRuntimeDeps, type NodeRuntimeSpec } from './nodes';

interface HostContext extends CordisPluginContext {
  use(plugin: unknown, config?: unknown): PromiseLike<unknown>;
  fiber: { dispose(): Promise<void> };
}

export interface CordisRuntimeHost {
  skillRunner: RuntimeSkillRunner;
  close(): Promise<void>;
}

/**
 * Real Cordis composition root.
 *
 * The engine never imports Cordis. This host creates the Context, provides the
 * SkillRegistry service, and loads one plugin per runtime node; each plugin owns
 * its in/do/out handler registrations and unregisters them via ctx.effect.
 */
export async function createCordisRuntimeHost(options: {
  registry: SkillRegistry;
  specs: NodeRuntimeSpec[];
  deps: NodeRuntimeDeps;
}): Promise<CordisRuntimeHost> {
  const cordis = await import('cordis') as unknown as {
    Context: new () => HostContext;
  };
  const ctx = new cordis.Context();

  await ctx.use(createRegistryPlugin(options.registry));
  for (const spec of options.specs) {
    await ctx.use(createRuntimeNodePlugin(spec, options.deps));
  }

  return {
    skillRunner: new CordisSkillRunner(options.registry),
    async close() {
      await ctx.fiber.dispose();
    },
  };
}

function createRegistryPlugin(registry: SkillRegistry) {
  return (ctx: CordisPluginContext) => {
    ctx.provide('skillRegistry', registry);
    ctx.effect(() => () => registry.clear());
  };
}
