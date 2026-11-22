# Module: `demo` — Thought of the day

- **Status:** Beta (demo) · **Phase:** 0 · **Version:** 0.1.0
- **Group:** engagement · **Depends on:** —

## 1. Purpose

The Phase 0 "dummy module": a daily classical verse on the dashboard. It exists to prove the whole toggle loop end-to-end (nav item, lazy page, dashboard widget, permission, flag, `403 MODULE_DISABLED`). Delete or replace once real modules land.

## 6. API

`GET /api/v1/demo/thought` — `demo:thought:read`. Same verse for the whole school per IST day.

## 9. Flags & settings

| Flag                    | Default | Meaning                                  |
| ----------------------- | ------- | ---------------------------------------- |
| `demo.show_translation` | off     | Show the English meaning under the verse |

## 11. Dashboard widgets & ⌘K commands

Widget `demo.thought` (2×1). Command "Read the thought of the day".

## 14. Changelog

- 0.1.0 — initial (Phase 0)
