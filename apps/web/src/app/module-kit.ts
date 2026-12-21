import type { QueryKey } from '@tanstack/react-query';
import type { ComponentType, LazyExoticComponent } from 'react';

export interface ClientNavItem {
  label: string;
  /** lucide icon key from lib/icons.ts */
  icon: string;
  to: string;
  /** Other addresses that belong to this item; it stays lit on them and what is under them. */
  pages?: string[];
  permission?: string;
  /** Two-key jump, e.g. `g t`. Must not clash with core shortcuts (app/shell/nav.ts). */
  shortcut?: string;
  /** About the signed-in person (My payslips): listed on their profile, not in the menu (#77). */
  own?: boolean;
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
  /** Lower first. */
  order: number;
  permission?: string;
  /** About the person's own lessons: last instead of first for people who aren't teachers. */
  teaching?: boolean;
  /** Where the whole thing is, beside the heading. */
  link?: { label: string; to: string };
  component: () => Promise<{ default: ComponentType }>;
}

/** A line under "Waiting for you": how many of one thing, and where to deal with them. */
export interface WaitingRow {
  count: number;
  /** Follows the count: "leave requests to decide". */
  label: string;
  to: string;
}

/**
 * `desk: true` marks work or a number of one desk (lending a book, the store's stock). People who
 * oversee the whole school (they may read the audit log) have the permission too, but not the job,
 * so it stays off their dashboard.
 */

/**
 * What a module puts on the dashboard besides its tiles. Each entry reads one endpoint the module
 * already has, under the module's own query key, so deciding something refreshes the count. Never
 * use an endpoint that writes an audit entry per view (e.g. the sick-room register).
 */
export interface DashboardWaiting<T = unknown> {
  /** Lower first. */
  order: number;
  permission: string;
  desk?: boolean;
  queryKey: QueryKey;
  load: () => Promise<T>;
  /** Rows with a count of 0 are left out. */
  rows: (data: T) => WaitingRow[];
}

export interface DashboardNumber<T = unknown> {
  id: string;
  order: number;
  title: string;
  icon: string;
  permission: string;
  desk?: boolean;
  to: string;
  queryKey: QueryKey;
  load: () => Promise<T>;
  /** null: nothing worth a tile. */
  show: (
    data: T,
  ) => { value: number; hint: string; format?: (n: number) => string; step?: number } | null;
}

export interface ModuleDashboard {
  waiting: DashboardWaiting[];
  numbers: DashboardNumber[];
}

/** Keeps each entry's own data type while the list holds them all. */
export const waitingFor = <T>(w: DashboardWaiting<T>) => w as unknown as DashboardWaiting;
export const dashboardNumber = <T>(n: DashboardNumber<T>) => n as unknown as DashboardNumber;

/** A card on the parent home for the chosen child (DESIGN §8 "Parent home"). */
export interface ClientChildCard {
  /** Lower first. */
  order: number;
  permission?: string;
  /** Cards with the same group share one card, a tab each; alone, a card shows as usual. */
  tab?: { group: string; label: string };
  /** A place in the parent's phone bar; it opens the card on a page of its own (`/family/$card`). */
  quick?: { label: string; icon: string };
  /**
   * Looked at now and then, not every day: on the parent home it is one line that opens the card
   * on a page of its own (`/family/$card`), which keeps the home short on a phone (UX-020).
   */
  fold?: { label: string; icon: string };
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
  /** Also a button under "Quick actions" on the dashboard; lower order first. */
  quick?: {
    order: number;
    label: string;
    icon: string;
    /** When being able to open the page isn't enough reason for a button. */
    permission?: string;
    desk?: boolean;
  };
}

/** Frontend counterpart of a module manifest (MODULES.md §2). Lazy everything. */
export interface ClientModule {
  key: string;
  nav?: ClientNavItem[];
  routes?: ClientRoute[];
  publicRoutes?: ClientPublicRoute[];
  widgets?: Record<string, ClientWidget>;
  /** Loaded only on the dashboard (modules/<key>/dashboard.ts). */
  dashboard?: () => Promise<{ dashboard: ModuleDashboard }>;
  childCards?: Record<string, ClientChildCard>;
  studentPanels?: Record<string, ClientStudentPanel>;
  commands?: ClientCommand[];
}

export const defineClientModule = (m: ClientModule) => m;

export type LazyComponent = LazyExoticComponent<ComponentType>;
