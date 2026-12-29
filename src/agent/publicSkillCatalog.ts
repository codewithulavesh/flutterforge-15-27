// Public display metadata only; engine rules remain on the server.
import type { FlutterSkill } from './workspaceContracts';
export const SKILL_DEFINITIONS: FlutterSkill[] = [
  {
    "id": "modern-ui",
    "name": "Modern Flutter UI",
    "description": "Current Material 3 styling, theme tokens, responsive layouts",
    "category": "ui",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "clean-architecture",
    "name": "Feature-First Architecture",
    "description": "Clean feature-based structure with separated screens, widgets, and state",
    "category": "architecture",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "animations-motion",
    "name": "Motion & Animations",
    "description": "Hero transitions, smooth route navigation, and micro-interactions",
    "category": "motion",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "desktop-web-parity",
    "name": "Desktop & Web Parity",
    "description": "Adaptive keyboard shortcuts, scrolling behavior, and responsive widths",
    "category": "platform",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "supabase-production",
    "name": "Supabase Backend",
    "description": "PostgreSQL tables, Row-Level Security, auth states, and queries",
    "category": "backend",
    "enabled": false,
    "enabledByDefault": false,
    "rules": []
  },
  {
    "id": "accessibility",
    "name": "Accessible interactions",
    "description": "Keyboard navigation, descriptive labels, and readable text at larger sizes",
    "category": "ui",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "superpowers-craft",
    "name": "Superpowers & Production Craft",
    "description": "Swarm planning, controller lifecycle hygiene, TDD verification, and root-cause repair",
    "category": "architecture",
    "enabled": true,
    "enabledByDefault": true,
    "rules": []
  },
  {
    "id": "regression-tests",
    "name": "Behavioral tests",
    "description": "Exercise a requested change through its visible controls and verify the result",
    "category": "architecture",
    "enabledByDefault": true,
    "rules": []
  }
];
