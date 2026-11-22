# EakPustak Gurukul — USMS

> Unified School Management System. Modular, fast, Gen-Z-friendly. **Every feature is a module the admin can switch on/off.**

**Status:** 🟢 Phase 0 (Foundation) built — sign-in, roles, audit log, live module toggles, design system v0. Next: Phase 1 (school setup & students).

## Product
- Brand: EakPustak Gurukul · Platform: USMS
- Architecture: **Modular monolith** (microservice-ready) with runtime module & feature toggles
- Frontend: React + Vite + TypeScript + Tailwind v4 (PWA)
- Backend: Node.js + TypeScript (Fastify)
- API: REST + OpenAPI (from Zod)
- Database: PostgreSQL · ORM: Prisma · Validation: Zod
- Jobs: pg-boss · Realtime: SSE · Deployment: Docker Compose

## What's inside (modules)
Core (auth, RBAC, settings, **module toggles**, audit, files, notifications) · Students · Admissions · Certificates · Academics · Timetable · Attendance · Homework · Exams · Fees & online payments · Payroll · Expenses · Staff · Leave · Communication (notices, SMS/WhatsApp) · Events · Gallery · Helpdesk · Alumni · Library · Transport · Hostel · Inventory · Health · Visitors · Reports · Data tools.
Full list → [`docs/FEATURES.md`](docs/FEATURES.md)

## Docs (start here)
👉 [`docs/README.md`](docs/README.md) — index of PRD, Architecture, Phases, Design, Modules, DB, API, RBAC, Security, DevOps, Contributing, ADRs.

## Design direction
Dark-first, glow-and-gradient, bento dashboards, ⌘K command palette, streaks & confetti, keyboard-friendly, mobile-first PWA for parents/teachers. Inspired by *patterns* from 21st.dev-style components, Linear, Vercel, Raycast, Notion and Stripe.
**Do not clone another product's UI** — we build an original EakPustak visual language ([`docs/DESIGN.md`](docs/DESIGN.md)).

## Start
1. `cp .env.example .env`
2. `docker compose up --build` then `docker compose exec api ./node_modules/.bin/tsx prisma/seed/index.ts`
3. Web: `http://localhost:5173` (sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`) · API: `http://localhost:4000/ready` · API docs: `http://localhost:4000/api/docs`

Without Docker: see [`docs/DEVOPS.md §2`](docs/DEVOPS.md). Add a module: `pnpm gen:module <key> --group <group> --depends a,b`.

The starter intentionally keeps infrastructure simple. Redis/object storage are introduced only when a real feature requires them.

## Contributing
Small slices, shipped daily, behind flags. See [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) and [`CLAUDE.md`](CLAUDE.md).

## License
MIT — see [`LICENSE`](LICENSE).


## V2 planning update
See [`docs/USMS-V2-IMPLEMENTATION-SPEC.md`](./docs/USMS-V2-IMPLEMENTATION-SPEC.md) for bulk import/export, digital library, parent/teacher portals, daily diary, academic assessment, finance controls, privacy workflows, API/data proposals and acceptance criteria. See [`docs/FEATURES.md`](./docs/FEATURES.md) and [`docs/PHASES.md`](./docs/PHASES.md) for the full catalogue and phased delivery plan. This repository remains documentation-first; the spec describes planned work and does not imply implementation is complete.
