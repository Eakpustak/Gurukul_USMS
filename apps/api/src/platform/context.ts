import type { ModuleManifest } from '@usms/module-kit';
import type { Scope, TwoStepState } from '@usms/shared';
import type { Config } from './config/index.js';
import type { Db, Prisma } from './db/index.js';
import type { ModuleRegistry } from './registry/registry.js';
import type { EventBus } from './events/bus.js';
import type { SseHub } from './sse/hub.js';
import type { Scheduler } from './scheduler/scheduler.js';
import type { Guards } from './auth/guards.js';
import type { Scopes } from './auth/scopes.js';
import type { Search } from './search.js';
import type { Imports } from './imports.js';
import type { Files } from '../modules/core-files/index.js';
import type { SchoolHint, Schools } from './schools.js';
import type { PersonalData } from './personal-data.js';
import type { SetupGuide } from './setup.js';
import type { Services } from './services.js';
import type { Secrets } from './secrets.js';
import type { BillingAccess } from './billing-access.js';
import type { Messaging } from './messaging.js';

export type Tx = Prisma.TransactionClient;

/** Who is making the request. Permissions are loaded per request (RBAC.md §6). */
export interface Principal {
  userId: string;
  /** The school this session belongs to; also the request's tenant (ADR-020). */
  schoolId: string;
  sessionId: string;
  name: string;
  email: string | null;
  roles: string[];
  /** Effective permissions → scope. Disabled modules' permissions are already removed. */
  permissions: Map<string, Scope>;
  theme: 'dark' | 'light' | 'system';
  locale: string;
  mustChangePassword: boolean;
  twoStep: TwoStepState;
}

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
}

/** Writes are audited in the same transaction as the change (CLAUDE.md rule 6). */
export interface AuditWriter {
  record(tx: Tx, req: AuditRequestMeta, input: AuditInput): Promise<void>;
}

export interface AuditRequestMeta {
  actorId: string | null;
  actorRole: string | null;
  ip: string | null;
  ua: string | null;
  requestId: string | null;
}

export interface PlatformContext {
  /** Unique per process; used to ignore our own NOTIFYs. */
  instanceId: string;
  config: Config;
  db: Db;
  registry: ModuleRegistry;
  audit: AuditWriter;
  events: EventBus;
  sse: SseHub;
  guards: Guards;
  /** Row-level scope providers (own class…). */
  scopes: Scopes;
  /** Uploads: store / signed link / remove (core.files). */
  files: Files;
  /** Global search providers (students, staff…). */
  search: Search;
  /** Bulk-import handlers (students, staff…) used by data-tools. */
  imports: Imports;
  /** School directory (slug/id → school), platform table. */
  schools: Schools;
  /** Daily per-school jobs (stopgap until pg-boss). Modules register in their routes. */
  scheduler: Scheduler;
  /** Seals secrets kept in the database, e.g. gateway keys (ADR-023). */
  secrets: Secrets;
  /** Setup guide steps for new schools; modules register in their routes. */
  setup: SetupGuide;
  /** What each module holds about a child: data copies and erasure (privacy.md). */
  personalData: PersonalData;
  /** Email / SMS / Google settings from the platform console, per school (ADR-025). */
  services: Services;
  /** Messages on EakPustak's account: plans, credits, usage (platform tables). */
  messaging: Messaging;
  /** What unpaid EakPustak invoices stop in a school (ADR-026 (13)–(17)). */
  billing: BillingAccess;
}

export type Manifest = ModuleManifest<PlatformContext>;

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
    /** Set by the tenant hook in app.ts. */
    schoolHint?: SchoolHint;
  }
  interface FastifyContextConfig {
    /**
     * A write that still works while its module is view only (ADR-026 (13)): money already on its
     * way, a gateway's report, a read receipt. Nothing else.
     */
    worksReadOnly?: boolean;
  }
}
