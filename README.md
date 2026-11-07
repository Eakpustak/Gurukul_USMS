# EakPusta Gurukul USMS

Modern School Management System (USMS) for EakPusta Gurukul.

## Product
- Brand: EakPusta Gurukul
- Platform: USMS
- Architecture: Modular monolith
- Frontend: React + Vite + TypeScript
- Backend: Node.js + TypeScript
- API: REST + OpenAPI
- Database: PostgreSQL
- ORM: Prisma
- Validation: Zod
- Styling: Tailwind CSS + custom design system
- Deployment: Docker Compose

## Design direction
Inspired by modern SaaS products such as 21st.dev-style UI patterns, Linear, Vercel, Notion and Stripe:
clean hierarchy, excellent spacing, subtle motion, keyboard-friendly workflows, strong data tables,
clear empty/loading/error states, and responsive school-admin workflows.

Do not clone another product's UI. Build an original EakPusta visual language.

## Start
1. Copy `.env.example` to `.env`.
2. `docker compose up --build`
3. Open the web app at `http://localhost:5173`.
4. API health: `http://localhost:4000/health`.

The starter intentionally keeps infrastructure simple. Redis/object storage can be introduced when a real feature requires them.
