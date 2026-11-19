import type {
  RuntimeSkillInput,
  RuntimeSkillResult,
  RuntimeSkillRunner,
} from './types';

export type RuntimeSkillHandler = (input: RuntimeSkillInput) => Promise<RuntimeSkillResult>;

/**
 * Plain registry behind the Cordis service. Cordis owns registration/cleanup;
 * the engine only sees RuntimeSkillRunner.
 */
export class SkillRegistry {
  private readonly handlers = new Map<string, RuntimeSkillHandler>();

  register(name: string, handler: RuntimeSkillHandler): void {
    this.handlers.set(name, handler);
  }

  unregister(name: string): void {
    this.handlers.delete(name);
  }

  resolve(name: string | undefined): RuntimeSkillHandler | undefined {
    return name ? this.handlers.get(name) : undefined;
  }

  clear(): void {
    this.handlers.clear();
  }

  names(): string[] {
    return [...this.handlers.keys()];
  }
}

export class CordisSkillRunner implements RuntimeSkillRunner {
  constructor(private readonly registry: SkillRegistry) {}

  async run(input: RuntimeSkillInput): Promise<RuntimeSkillResult> {
    const skill = input.node[`${input.action}Skill`];
    const handler = this.registry.resolve(skill);
    if (!handler) {
      return {
        result: 'error',
        summary: `no Cordis handler registered for ${input.node.id}/${input.action} (${skill ?? 'missing skill'})`,
      };
    }
    return handler(input);
  }
}
