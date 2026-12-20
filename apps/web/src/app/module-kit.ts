import type { ComponentType, LazyExoticComponent } from 'react';

export interface ClientNavItem {
  label: string;
  /** lucide icon key from lib/icons.ts */
  icon: string;
  to: string;
  permission?: string;
  /** Two-key jump, e.g. `g t`. Must not clash with core shortcuts (app/shell/nav.ts). */
  shortcut?: string;
}

export interface ClientRoute {
  path: string;
  title: string;
  permission?: string;
  component: () => Promise<{ default: ComponentType }>;
}

/**
 * A page anyone can open without signing in (e.g. the admissions form), outside the app shell.
 * The page itself asks its public API whether it is open: the module may be off for the school.
 */
export interface ClientPublicRoute {
  path: string;
  component: () => Promise<{ default: ComponentType }>;
}

export interface ClientWidget {
  title: string;
  /** Bento footprint (DESIGN §5): 1×1, 2×1, 2×2. */
  size: '1x1' | '2x1' | '2x2';
  permission?: string;
  component: () => Promise<{ default: ComponentType }>;
}

/** A card on the parent home for the chosen child (DESIGN §8 "Parent home"). */
export interface ClientChildCard {
  /** Lower first. */
  order: number;
  permission?: string;
  /** Cards with the same group share one card, a tab each; alone, a card shows as usual. */
  tab?: { group: string; label: string };
  /** A place in the parent's phone bar that opens the home at this card. */
  quick?: { label: string; icon: string };
  component: () => Promise<{ default: ComponentType<ChildCardProps> }>;
}
export interface ChildCardProps {
  studentId: string;
  firstName: string;
  /** Inside a shared card with tabs: no frame or heading of its own. */
  embedded?: boolean;
}

/** A panel on a staff member's view of a student profile (`/students/$id`). */
export interface ClientStudentPanel {
  /** Lower first. */
  order: number;
  permission?: string;
  component: () => Promise<{ default: ComponentType<StudentPanelProps> }>;
}
export interface StudentPanelProps {
  studentId: string;
}

export interface ClientCommand {
  id: string;
  label: string;
  to: string;
  permission?: string;
}

/** Frontend counterpart of a module manifest (MODULES.md §2). Lazy everything. */
export interface ClientModule {
  key: string;
  nav?: ClientNavItem[];
  routes?: ClientRoute[];
  publicRoutes?: ClientPublicRoute[];
  widgets?: Record<string, ClientWidget>;
  childCards?: Record<string, ClientChildCard>;
  studentPanels?: Record<string, ClientStudentPanel>;
  commands?: ClientCommand[];
}

export const defineClientModule = (m: ClientModule) => m;

export type LazyComponent = LazyExoticComponent<ComponentType>;
