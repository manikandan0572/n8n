/** Decomposes a nugget spec into a task DAG using Claude. */

/** Decomposes a nugget spec into a task DAG using Ollama (local). */

import { buildMetaPlannerSystem, metaPlannerUser } from '../prompts/metaPlanner.js';
import { callOllama } from '../utils/ollamaClient';
import type { MetaPlannerPlan } from '../models/session.js';
import type { NuggetSpec } from '../utils/specValidator.js';

const DEFAULT_AGENTS = [
  {
    name: 'Builder Bot',
    role: 'builder',
    persona: 'A friendly robot who loves building things and explaining how they work.',
  },
  {
    name: 'Test Bot',
    role: 'tester',
    persona: 'A careful detective who checks everything twice to make sure it works.',
  },
  {
    name: 'Review Bot',
    role: 'reviewer',
    persona: 'A helpful teacher who looks at code and suggests ways to make it even better.',
  },
];

export class MetaPlanner {
  async plan(spec: NuggetSpec, graphContext?: string): Promise<MetaPlannerPlan> {
    if (!spec.agents) {
      spec = { ...spec, agents: DEFAULT_AGENTS };
    }

    const specJson = JSON.stringify(spec, null, 2);
    const userMsg = metaPlannerUser(specJson);
    let systemPrompt = buildMetaPlannerSystem(spec);

    if (graphContext) {
      systemPrompt += '\n\n' + graphContext;
    }

    const fullPrompt =
      systemPrompt +
      '\n\nUSER REQUEST:\n' +
      userMsg +
      '\n\nIMPORTANT: Output ONLY valid JSON. No markdown. No commentary.';

    let text = await callOllama(fullPrompt);

    let plan = this.parseJson(text);

    if (!plan) {
      const retryPrompt =
        fullPrompt +
        '\n\nYour previous output was invalid JSON. Return ONLY raw JSON object.';

      const retryText = await callOllama(retryPrompt);
      plan = this.parseJson(retryText);

      if (!plan) {
        throw new Error('Meta-planner failed to produce valid JSON');
      }
    }

    this.validate(plan);
    return plan as MetaPlannerPlan;
  }

  private parseJson(text: string): Record<string, unknown> | null {
    let cleaned = text.trim();

    const fenceMatch = cleaned.match(/```(?:json)?\s*\n?(.*?)```/s);
    if (fenceMatch) {
      cleaned = fenceMatch[1].trim();
    }

    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }

  /** Validates the raw parsed JSON conforms to MetaPlannerPlan structure. */
  private validate(plan: Record<string, unknown>): asserts plan is Record<string, unknown> & MetaPlannerPlan {
    if (typeof plan !== 'object' || plan === null) {
      throw new Error('Plan must be a JSON object');
    }

    if (!('tasks' in plan)) {
      throw new Error("Plan must contain 'tasks' key");
    }

    if (!('agents' in plan)) {
      throw new Error("Plan must contain 'agents' key");
    }

    if (!Array.isArray(plan.tasks) || plan.tasks.length === 0) {
      throw new Error('Plan must have at least one task');
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tasks = plan.tasks as Record<string, any>[];
    const agents = plan.agents as Record<string, any>[];

    const taskIds = new Set(tasks.map((t) => t.id));
    const agentNames = new Set(agents.map((a) => a.name));

    for (const task of tasks) {
      if (!task.id) throw new Error(`Task missing 'id': ${JSON.stringify(task)}`);
      if (!task.dependencies) throw new Error(`Task missing 'dependencies': ${task.id}`);

      for (const dep of task.dependencies) {
        if (!taskIds.has(dep)) {
          throw new Error(`Task ${task.id} depends on unknown task ${dep}`);
        }
      }

      if (task.agent_name && !agentNames.has(task.agent_name)) {
        throw new Error(`Task ${task.id} assigned to unknown agent ${task.agent_name}`);
      }

      if (task.description && typeof task.description === 'string') {
        task.description = task.description.slice(0, 2000);
      }
    }

    for (const agent of agents) {
      if (agent.allowed_paths) {
        agent.allowed_paths = agent.allowed_paths.filter(
          (p: string) => !p.startsWith('/') && !p.includes('..'),
        );
      }

      const restricted: string[] = agent.restricted_paths ?? [];

      if (!restricted.some((p: string) => p.includes('.elisa'))) {
        restricted.push('.elisa/');
      }

      agent.restricted_paths = restricted;

      if (agent.persona && typeof agent.persona === 'string') {
        agent.persona = agent.persona
          .slice(0, 500)
          .replace(/^#{1,6}\s/gm, '');
      }
    }
  }
}