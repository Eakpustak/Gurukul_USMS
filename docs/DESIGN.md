# DESIGN — EakPustak Visual Language

> Vibe: **"Quiet, precise, fast."** A monochrome workspace: black/white/neutral surfaces, hairline borders, one blue accent for the action that matters. Inspired by the _patterns_ of Vercel/Geist, shadcn/ui and 21st.dev components. **Original look — we do not clone anyone's UI.** (ADR-019)

---

## 1. Design principles

1. **Monochrome first, colour means something.** Surfaces are neutral. The brand colour (blue, or the school's own) = primary action / focus / selection. Green, amber, red = status only.
2. **Fast feels good.** Optimistic updates, skeletons, <100 ms feedback, keyboard everywhere.
3. **Structure over decoration.** Borders, spacing and type weight build hierarchy. No decorative gradients, blobs or glows.
4. **Dense when needed, airy when not.** Office staff get compact tables; parents get big, thumb-friendly cards.
5. **Friendly, not cringe.** Plain, helpful copy. Serious and clear in money, discipline, health.
6. **Accessible by default.** WCAG 2.2 AA in both themes, focus rings, reduced-motion respected.

## 2. Brand & colour

Company: **EakPustak** · Product: **Gurukul** · Shown as **EakPustak Gurukul**. Mark: the round EakPustak Gurukul emblem (`packages/ui` `Logo`; tab and phone icons in `apps/web/public`). Show it at 36 px or larger, never recoloured. In code and on the server the name stays `usms`.

### 2.1 Core palette

| Token             | Dark      | Light     | Use                                |
| ----------------- | --------- | --------- | ---------------------------------- |
| `--bg`            | `#000000` | `#ECEEF1` | App background                     |
| `--surface-1`     | `#0A0A0A` | `#F6F7F9` | Cards, sidebar, inputs             |
| `--surface-2`     | `#161616` | `#E5E8EC` | Hover                              |
| `--surface-3`     | `#1F1F1F` | `#DBDFE4` | Selected / chips                   |
| `--border`        | `#262626` | `#D5DADE` | Hairlines                          |
| `--border-strong` | `#3A3A3A` | `#B9C0C8` | Hover / emphasised borders         |
| `--text`          | `#EDEDED` | `#1C2127` | Primary text                       |
| `--text-muted`    | `#A1A1A1` | `#4F565F` | Secondary                          |
| `--brand`         | `#0A72EF` | `#0068D6` | Primary buttons, switches, focus   |
| `--brand-text`    | `#52A8FF` | `#0058B4` | Blue text / links (AA on surfaces) |
| `--success`       | `#3FB950` | `#0A6426` | Present, paid, healthy             |
| `--warning`       | `#F5A524` | `#804000` | Late, due soon                     |
| `--danger`        | `#FF5C5C` | `#B01420` | Absent, overdue, destructive       |
| `--info`          | `#52A8FF` | `#0050A8` | Informational chips                |

No gradients and no glow. Elevation is a hairline plus a soft shadow: `--shadow-card` for cards, `--shadow-pop` for popovers, dialogs and the palette. Focus is a 2 px blue outline; inputs use the `--shadow-focus` halo.

**Semantic mapping (never rely on colour alone — add icon/text):**
Present = success ✓ · Absent = danger ✕ · Late = warning ◔ · Leave = info ✈ · Paid = success · Due = warning · Overdue = danger.

### 2.2 Themes and school colours (ADR-028)

Besides Dark and Light a person can choose **Dim**, **Midnight** and **Forest** (dark) or **Sand** and **Mist** (light): `data-palette` on `<html>` changes surfaces, borders and text on top of `data-theme`. `--brand` and `--brand-text` can be a school's own primary colour; components use these, never a colour of their own:

| Token                                  | Without school colours  | With                                     |
| -------------------------------------- | ----------------------- | ---------------------------------------- |
| `--nav-active`, `--nav-active-text`    | `--surface-3`, `--text` | Secondary: the selected page in the menu |
| `--card-accent`, `--card-accent-width` | `--border`, 1 px        | Tertiary, 3 px: top of home cards        |
| `--card-icon`                          | `--text-muted`          | Tertiary: icons in card titles           |

The **Light** theme has no plain white, which glares (ADR-029). A school can have another Light background, set in the console: `data-light` on `<html>` is `soft` (the palette above), `dim` (low glare), `warm` (cream) or `white`. Sand, Mist and the dark themes don't change with it.

Cards get the top edge inside `data-accent-cards` (dashboard, parent home) only. Every theme must pass `apps/web/src/lib/themes.test.ts`.

### 2.3 Tokens

Live in `packages/ui/src/styles/tokens.css` as CSS variables, mapped to Tailwind v4 via `@theme inline` (`bg-surface-1`, `text-muted`, `border-border`, `bg-brand`, `text-brand-text`, `shadow-pop`, …). Components never use raw hex.

## 3. Typography

| Role                  | Font                                                               | Notes                                                     |
| --------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| UI, body and headings | **Geist** (variable, self-hosted via `@fontsource-variable/geist`) | Headings `-0.025em` tracking, page titles up to `-0.04em` |
| Numbers / IDs / code  | **Geist Mono**                                                     | Or Geist with `tabular-nums` for fees & marks             |
| Hindi / Odia          | **Noto Sans Devanagari / Noto Sans Oriya**                         | Self-host, subset (Phase 1+)                              |

The root size is the reader's browser size (`html { font-size: 100% }`, 16px by default; it was 14px until 2026-11-30, which read too small on phones). All type and spacing is in rem, so it follows browser zoom and the OS text size. Scale at the default (px): 12 · 14 (`text-sm`, most UI) · 15 · 16 (base) · 17 · 20 · 24 · 32 · 48 · 60. Write sizes as Tailwind steps or rem (`text-[0.929rem]`), never px. Print layouts (ID cards, receipts) keep a 14px root so paper sizes don't move. Line-height 1.5 body / 1.2 headings. Sentence case everywhere, no all-caps labels.

## 4. Layout & spacing

- 4-px base grid; spacing tokens `1,2,3,4,6,8,12,16`.
- Radii by hierarchy: controls 6, cards 10, dialogs/popovers 12, pills 999.
- **Admin shell**: collapsible left sidebar (240 px ↔ 60 px icon rail, `⌘B`) with links in foldable groups (`navGroups`: Students, Academics, People, Money, Campus, Messages, Reports, Setup); up to 12 links nothing starts folded, above that only the current group is open; 56 px top bar with ⌘K search, live status, theme toggle, activity bell, account menu. Content max-width 1400.
- **Mobile** (below `lg`): bottom tab bar with Home and three daily places chosen by permission (`bottomNav` in `app/shell/nav.ts`; a switched-off module makes room for the next), then More → full-screen menu; `/profile` is a page; 56 px tap rows, sheet-style dialogs, safe-area padding.
- **Page header**: `PageHeader` from `packages/ui` (way back, 2 rem title, one line, actions). Pages add no padding of their own; the shell gives the edges.
- Breakpoints: `sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536`. Design **360 px first** for portals.

## 5. Signature patterns

| Pattern                 | Description                                                                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **⌘K Command palette**  | Global; pages, module actions, theme, sign-out; module-aware (disabled modules vanish).                                                                                                                                           |
| **Dashboards**          | Entries come from enabled modules: `widgets` (tiles) and `dashboard.ts` (`waiting`, `numbers`), plus commands marked `quick`. Tiles keep their own height. Main numbers use `CountUp`: 600 ms, once, at once with reduced motion. |
| **Activity center**     | Bell in the top bar showing the latest audit entries (needs `audit:log:read`), unread dot per device, link to the full log.                                                                                                       |
| **Hairline grid**       | Faint 48 px grid, masked to fade out — login hero only. The one decorative element.                                                                                                                                               |
| **Undo toasts**         | Replace most confirm dialogs. Confirm dialogs only for irreversible/financial.                                                                                                                                                    |
| **Inline editing**      | Click-to-edit in profile cards; Enter saves, Esc cancels.                                                                                                                                                                         |
| **Skeletons & shimmer** | Never spinners on pages; spinners only inside buttons.                                                                                                                                                                            |
| **Spotlight cards**     | Very faint neutral mouse-follow highlight on dashboard tiles (desktop only).                                                                                                                                                      |
| **Keyboard hints**      | `<Kbd>` chips in menus/tooltips; `?` opens shortcut sheet; `g d/m/r/a` jumps.                                                                                                                                                     |

### Motion rules

- Durations: 120 (hover) / 200 (UI, popovers, page rise 4 px). Easing `--ease-out`. No springy overshoot.
- Phones on their side (`short:` variant, under 480 px tall): the top bar scrolls away with the page and the bottom bar is one row, icon beside label, so the page keeps its room.
- Short in, shorter out, from its own edge: `motion-pop` (menus, popovers, the command palette: 160 / 120 ms), `motion-dialog` (a sheet from the bottom on phones 240 / 180 ms, a 4 px rise in the middle from 640 px 200 / 140 ms), `motion-sheet` (the phone menu, 240 / 180 ms), `motion-overlay` (the dim layer). Radix waits for the closing animation. Timings: `docs/ui-ux-audit/design-system.md`.
- Motion answers an action (open, toggle, confirm); nothing loops in the background.
- Never animate layout-heavy tables; never block interaction.
- **Always** honour `prefers-reduced-motion`.

## 6. Component inventory (`packages/ui`)

Build on Radix primitives + shadcn-style ownership; borrow _patterns_ from 21st.dev (check each component's license before copying; credit in file header).

**Foundations:** Button (primary, solid, soft, outline, ghost, destructive, icon) · IconButton · Input · Textarea · Select · Combobox · MultiSelect · DatePicker (IST, Indian formats) · TimePicker · Switch · Checkbox · Radio · Slider · FileDropzone · AvatarUpload · OTPInput · SegmentedControl · Tabs · Tooltip · Popover · DropdownMenu · ContextMenu · Dialog · Sheet/Drawer (vaul) · Toast (sonner) · Skeleton · Badge/Chip · Progress/Ring · Kbd · Separator · Accordion · Breadcrumb · Pagination

**Rules for forms:** `Select` and `DateInput` are the only choosers and date fields (lint stops a raw `<select>` or `type="date"`). The buttons that end a form go in `FormActions`: in a dialog they stay in view at the bottom, on a page they are a plain row. On phones every dialog rises from the bottom edge, as tall as it needs. Sizes grow on touch screens with the `touch:` variant (`pointer: coarse`): buttons 44 px, fields 48 px with 16 px text; a mouse keeps the compact sizes.

**Tabs and filters:** `PageTabs` (links) for the pages of one module, `Segmented` for what a list shows. Longer text uses `Textarea`, never `inputClass` on a `<textarea>` (it squashes it to one line). One day at a time uses `lib/DayPicker`. A menu item lists the other addresses that belong to it in `pages`, so it stays lit there. No other tab looks; a strip that has to look different still uses `tabKeys`.

**Pages without sign-in** (`/apply`, `/verify`, `/pay`, `/delete-account`) use `lib/PublicPage`: logo and theme, one column, clear of the phone's status and gesture bars. Sign-in keeps its own two-panel layout.

**Tables:** a table sits in `TableScroll`. A list also gets the class `table-cards` and a `data-label` (its column's name) on every cell but the first, and becomes cards under 640 px. Grids that are read across and down (marks, timetable, registers) stay grids with the first column fixed. `DataTable` does all of this itself. A list that can grow long and has no server paging uses `useShowMore` (25 rows, 10 on a phone, then **Show more**); totals and files always use the whole list.

**Data:** `DataTable` (server paging, sort, filters, column toggle, saved views, row actions, bulk select, sticky header, export) · KeyValueList · Timeline · Stat tile · Sparkline · Chart wrappers (bar/line/area/donut, accessible) · Calendar · Kanban board · Heatmap (attendance) · Tree

**App:** AppShell · Sidebar · TopBar · CommandPalette · NotificationBell · ModuleCard (toggle) · PermissionMatrix · EmptyState · ErrorState · NoAccess · ModuleOff · StepWizard · StickyActionBar · PrintLayout (receipt / report card)

**Domain composites (in modules):** StudentCard · AttendanceGrid (swipe) · FeeReceipt · MarksGrid (spreadsheet-like) · TimetableGrid · ClassPicker · AcademicYearSwitcher · GuardianSwitcher (parent app)

Every component ships with: Storybook story (light/dark), a11y notes, loading/empty/error variants.

## 7. Key screens (wireframe intent)

| Screen                          | Intent                                                                                                                                                                                                                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Login**                       | Split: left panel with brand, headline and what the product does over a fading hairline grid; right a plain form with theme switch. Phone-OTP tab for parents (later).                                                                                                                        |
| **Staff dashboard**             | In this order: _Waiting for you_ (count + where to decide it), _At a glance_ (one number a tile, 2 across on phones, 4 on desktop), _Quick actions_ (six at most), then the modules' tiles in two columns. Only real data the person may see. Server, modules and activity: Super Admin only. |
| **Modules page**                | Cards grouped by category; big switch; dependency chips; impact preview sheet.                                                                                                                                                                                                                |
| **Students list**               | Dense DataTable, filter chips (class/section/status), saved views, bulk actions, ⌘K.                                                                                                                                                                                                          |
| **Student profile**             | Hero header (photo, class, streak), tabs: Overview · Guardians · Attendance · Fees · Exams · Documents · Timeline.                                                                                                                                                                            |
| **Attendance (teacher/mobile)** | Class header, big student tiles, tap cycles P→A→L, "Mark all present", sticky Submit, progress ring.                                                                                                                                                                                          |
| **Fee counter**                 | Search student (⌘K) → ledger → add payment lines → receipt preview → print/share WhatsApp. Keyboard-only possible.                                                                                                                                                                            |
| **Marks entry**                 | Spreadsheet grid, paste from Excel, validation inline, autosave, lock banner.                                                                                                                                                                                                                 |
| **Parent home (PWA)**           | Child switcher chip row → "Today" card (attendance, homework due), Fees due banner w/ **Pay now**, latest notices, results. A card with a place in the phone bar (`quick`) opens alone at `/family/$card`, same child (#87). Cards looked at now and then (`fold`: Study material, Library books, Health) are a line each at the foot of the home that opens the card alone; Attendance folds its month calendar and Diary its older notes, so the home stays near 4 phone screens (UX-020).                                                                  |
| **Notices**                     | Feed with pinned, read/unread, attachments.                                                                                                                                                                                                                                                   |
| **Settings → Appearance**       | Theme (dark/light/system), density (comfortable/compact), language, reduce-motion.                                                                                                                                                                                                            |

## 8. States & feedback

- **Empty:** illustration (simple, 2-colour), one-line friendly copy, primary CTA.
- **Loading:** skeleton matching final layout; >2 s adds "Still working…".
- **Error:** what happened + what to do + retry; show `requestId` in a copyable chip.
- **Success:** subtle toast with the result; no confetti.
- **Destructive:** type-to-confirm for irreversible money/data ops.
- **Offline:** banner "You're offline — showing saved data", queued actions flagged.

## 9. Microcopy (tone: friendly senior, never baby-talk)

| Moment          | Copy                                                         |
| --------------- | ------------------------------------------------------------ |
| Empty students  | "No students yet. Import a class in 30 seconds →"            |
| Attendance done | "All marked. Class 8-B is 96% present today."                |
| Fee paid        | "Payment received. ₹4,500 — receipt on its way."             |
| Module off      | "Library is switched off. Admins can turn it on in Modules." |
| No permission   | "This area is for Accountants. Ask your admin for access."   |
| Error           | "That didn't go through. Nothing was charged. Try again?"    |
| Greeting        | "Good evening, Meera" (time-aware, name-aware)               |

Rules: sentence case · no all-caps buttons · emojis ≤1 per message, never in money/discipline/health · amounts as `₹12,500` (Indian grouping `₹1,25,000` in lists).

## 10. Accessibility checklist

- Contrast ≥ 4.5:1 text, ≥ 3:1 UI; check **both** themes.
- Focus ring 2 px brand + offset; visible in dark.
- All interactive reachable by keyboard; dialogs trap focus; `Esc` closes.
- Tap targets ≥ 44 px (portals 48).
- Status never colour-only; charts have table fallback.
- Respect `prefers-reduced-motion`, `prefers-color-scheme`, text zoom to 200%.
- Screen-reader labels for icon buttons; live region for toasts.

## 11. Print & PDF design

Receipts, report cards, ID cards, certificates use **PrintLayout**: school letterhead, QR, serial no., watermark option, A4/A5 + thermal 80 mm receipt. Fonts embedded (incl. Devanagari/Oriya). Light theme always.

## 12. Implementation notes

- Tailwind v4 with `@theme` mapped to the CSS vars above; `packages/ui` exports the preset.
- shadcn-style CLI config in `packages/ui/components.json`; components owned in-repo.
- Storybook + Chromatic (or Playwright screenshots) for visual regression.
- Icons: **lucide-react** (consistent 1.5 px stroke).
- Illustrations: simple monochrome line SVGs (no stock cartoons of children; avoid real child photos in marketing).
- **21st.dev usage**: use as inspiration/starting point; verify each component's licence, rewrite to our tokens, and keep attribution comments. Don't ship third-party brand assets.
- Performance budget: initial JS ≤ 180 kB gz (shell), each module chunk ≤ 80 kB gz; LCP ≤ 2.5 s on 4G. Measured 2026-12-21: 167 kB JS + 17 kB CSS (from 293 + 17); see UX-022. Keep code a first page doesn't need out of the shell: permission keys come from `packages/shared/src/permission-keys/`, never a schema file; nothing in the shell imports zod (plain checks like `isSchoolColours` instead); pages (sign-in, dashboard), dialogs and popovers load apart (`lazy`, kept mounted once opened so they close with their movement); `toast` and `Tooltip` from `@usms/ui` load sonner and radix when first needed.
