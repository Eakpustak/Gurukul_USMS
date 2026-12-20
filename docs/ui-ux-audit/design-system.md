# Design system

[DESIGN.md](../DESIGN.md) stays the source of truth. This is what changes; DESIGN.md is updated as each part ships.

**Stays:** Geist, the neutral palette with one blue, all themes and shades, school colours (ADR-028, ADR-029), radii 6 / 10 / 12, 1 px borders.

## Shared parts to add (`packages/ui`)

| Part                                                  | Replaces                   | Issues           |
| ----------------------------------------------------- | -------------------------- | ---------------- |
| `PageHeader`: back, title, one line, actions          | a header per page          | UX-010           |
| `TableScroll` and `DataTable` with cards under 640 px | 65 raw tables              | UX-001, 004, 026 |
| `PageTabs` (links), `Segmented` (filters)             | four tab looks in 23 files | UX-011           |
| `Select`                                              | 167 raw selects            | UX-018           |
| `DateInput`, already there                            | 75 raw date inputs         | UX-018           |
| `RowActions`                                          | hand-made button rows      | UX-003           |
| `ConfirmDialog`, `Pagination`                         | hand-made ones             | UX-015, 020      |
| `CountUp`                                             | –                          | UX-007           |

## Sizes

|               | Mouse | Touch (`pointer: coarse`)                         |
| ------------- | ----- | ------------------------------------------------- |
| Small button  | 32    | 44                                                |
| Button        | 36    | 44                                                |
| Large button  | 40    | 48                                                |
| Input, select | 40    | 48, text at least 16 px so the phone doesn't zoom |

Page title: 24 px on phones, 28 px from 1024 px. Table text 14 px. Nothing under 12 px.

## Movement

| What             | In                               | Out    |
| ---------------- | -------------------------------- | ------ |
| Button press     | 100 ms                           | 100 ms |
| Hover            | 120 ms                           | 120 ms |
| Menu             | 160 ms                           | 120 ms |
| Dialog           | 200 ms, fade and 4 px rise       | 140 ms |
| Drawer, sheet    | 240 ms, slides from its own edge | 180 ms |
| Page             | 200 ms                           | none   |
| Dashboard number | 600 ms, once per visit           | –      |

CSS only, with the present easing. No Motion or GSAP: nothing here needs them and the first load is already too big (UX-022). With reduced motion all of it is off and numbers appear at once.
