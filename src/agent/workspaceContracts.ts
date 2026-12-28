export type SkillCategory =
  | 'ui'
  | 'architecture'
  | 'motion'
  | 'platform'
  | 'backend'
  | 'data'
  | 'custom';

export interface FlutterSkill {
  id: string;
  name: string;
  description: string;
  category: SkillCategory;
  rules: string[];
  packages?: string[];
  requiredPackages?: Record<string, string>;
  enabled?: boolean;
  enabledByDefault?: boolean;
}

export interface ProductReview {
  sourceRevision: string;
  createdAt: number;
  compilation: 'passed' | 'failed' | 'not_verified';
  blockers: Array<{ file?: string; message: string }>;
  designSignals: Array<{ file?: string; message: string }>;
  testFiles: string[];
  behavior: 'requires_review';
  visual: 'requires_review';
  integrations: 'requires_review';
  nextActions: string[];
}
export interface ProductSpec {
  title: string;
  objective: string;
  designBrief?: {
    audience: string;
    primaryJourney: string[];
    visualDirection: string;
    contentStrategy: string;
    responsiveBehavior: string;
    accessibility: string;
    states: string[];
    assumptions: string[];
    nonGoals: string[];
  };
  screens: string[];
  designSystem: { palette: string; typography: string; spacing: string; components: string };
  acceptanceChecks: string[];
  milestones: Array<{ title: string; deliverable: string; acceptanceChecks: string[] }>;
}
