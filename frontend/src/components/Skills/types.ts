export interface Skill {
  id: string;
  name: string;
  prompt: string;
  category: 'agent' | 'feature' | 'style' | 'composite';
  workspace?: Record<string, unknown>;
}

export interface Rule {
  id: string;
  name: string;
  prompt: string;
  trigger: 'always' | 'on_task_complete' | 'on_test_fail' | 'before_deploy';
}

// -- Composable Skill Plan types --

export interface AskUserStep {
  id: string;
  type: 'ask_user';
  question: string;
  header: string;
  options: string[];
  storeAs: string;
}

export interface BranchStep {
  id: string;
  type: 'branch';
  contextKey: string;
  matchValue: string;
  thenSteps: SkillStep[];
}

export interface InvokeSkillStep {
  id: string;
  type: 'invoke_skill';
  skillId: string;
  storeAs: string;
}

export interface RunAgentStep {
  id: string;
  type: 'run_agent';
  prompt: string;
  storeAs: string;
}

export interface SetContextStep {
  id: string;
  type: 'set_context';
  key: string;
  value: string;
}

export interface OutputStep {
  id: string;
  type: 'output';
  template: string;
}

export type SkillStep =
  | AskUserStep
  | BranchStep
  | InvokeSkillStep
  | RunAgentStep
  | SetContextStep
  | OutputStep;

export interface SkillPlan {
  skillId: string;
  skillName: string;
  steps: SkillStep[];
}
