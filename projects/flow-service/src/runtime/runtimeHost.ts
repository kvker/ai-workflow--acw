import type { RuntimeSkillRunner } from './types';
import { RegistrySkillRunner, SkillRegistry } from './registry';
import { registerNodeHandlers, type NodeRuntimeDeps, type NodeRuntimeSpec } from './nodes';

export interface RuntimeHost {
  skillRunner: RuntimeSkillRunner;
  close(): Promise<void>;
}

/**
 * Plain composition root.
 *
 * Registers one handler per node action and returns a runner over the registry.
 * The engine never imports this module; it only sees RuntimeSkillRunner.
 */
export function createRuntimeHost(options: {
  registry: SkillRegistry;
  specs: NodeRuntimeSpec[];
  deps: NodeRuntimeDeps;
}): RuntimeHost {
  for (const spec of options.specs) {
    registerNodeHandlers(options.registry, spec, options.deps);
  }

  return {
    skillRunner: new RegistrySkillRunner(options.registry),
    async close() {
      options.registry.clear();
    },
  };
}
