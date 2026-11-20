# DESIGN — EakPusta Visual Language

> Vibe: **"Late-night study-group energy, but organised."** Dark-first, glowy, fast, playful — never childish. Inspired by the *patterns* of 21st.dev-style components, Linear, Vercel, Raycast, Arc, Notion & Stripe. **Original look — we do not clone anyone's UI.**

---

## 1. Design principles

1. **Calm surface, loud moments.** Neutral layered surfaces; colour and motion are reserved for *meaning* (success, urgency, delight).
2. **Fast feels good.** Optimistic updates, skeletons, <100 ms feedback, keyboard everywhere.
3. **One accent, many moods.** Brand gradient + a user-pickable accent.
4. **Dense when needed, airy when not.** Office staff get compact tables; parents get big, thumb-friendly cards.
5. **Friendly, not cringe.** Playful microcopy in low-stakes spots (empty states, success). Serious and clear in money, discipline, health.
6. **Accessible by default.** WCAG 2.2 AA, focus rings, reduced-motion respected.

## 2. Brand & colour

Name: **EakPusta Gurukul** · Brand motif: *a lit lamp / open book* → warm saffron glow on deep ink.

### 2.1 Core palette (dark-first)

| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#0A0A12` | `#FAFAFC` | App background |
| `--surface-1` | `#11111C` | `#FFFFFF` | Cards, sidebar |
| `--surface-2` | `#181826` | `#F2F2F8` | Raised / hover |
| `--surface-3` | `#222236` | `#E8E8F1` | Inputs, chips |
| `--border` | `#2A2A40` | `#E1E1EC` | Hairlines |
| `--text` | `#F4F4FA` | `#0E0E18` | Primary text |
| `--text-muted` | `#9A9AB5` | `#5E5E78` | Secondary |
| `--brand` | `#7C5CFF` (Electric Violet) | `#6A4BFF` | Primary actions |
| `--brand-2` | `#FF9F1C` (Diya Saffron) | `#F08800` | Highlights, streaks |
| `--accent-pink` | `#FF5C93` | `#F0397A` | Playful accents |
| `--accent-mint` | `#2EE6A6` | `#0FBF86` | Success, "present" |
| `--accent-sky` | `#4CC9FF` | `#1AA7E8` | Info |
| `--warning` | `#FFC247` | `#E5A100` | Late / due soon |
| `--danger` | `#FF5470` | `#E5304F` | Absent / overdue / destructive |

**Brand gradient:** `linear-gradient(135deg, #7C5CFF 0%, #FF5C93 55%, #FF9F1C 100%)` — hero moments only (login, big CTA, streak card, success).
**Glow:** `0 0 0 1px rgb(124 92 255 / .35), 0 8px 40px -8px rgb(124 92 255 / .45)` on focused/primary elements.

**Accent picker** (Settings → Appearance): Violet (default) · Saffron · Pink · Mint · Sky. Swaps `--brand`; gradient adapts.

**Semantic mapping (never rely on colour alone — add icon/text):**
Present = mint ✓ · Absent = danger ✕ · Late = warning ◔ · Leave = sky ✈ · Paid = mint · Due = warning · Overdue = danger.

### 2.2 Tokens as CSS variables (Tailwind v4 `@theme`)

```css
:root {
  --bg:#0A0A12; --surface-1:#11111C; --surface-2:#181826; --surface-3:#222236;
  --border:#2A2A40; --text:#F4F4FA; --text-muted:#9A9AB5;
  --brand:#7C5CFF; --brand-2:#FF9F1C; --accent-pink:#FF5C93; --accent-mint:#2EE6A6; --accent-sky:#4CC9FF;
  --warning:#FFC247; --danger:#FF5470;
  --radius-sm:8px; --radius-md:12px; --radius-lg:16px; --radius-xl:24px;
  --shadow-glow:0 0 0 1px rgb(124 92 255/.35),0 8px 40px -8px rgb(124 92 255/.45);
  --ease-out:cubic-bezier(.22,1,.36,1); --dur-fast:120ms; --dur:200ms; --dur-slow:360ms;
}
[data-theme="light"] { --bg:#FAFAFC; --surface-1:#fff; --surface-2:#F2F2F8; --surface-3:#E8E8F1;
  --border:#E1E1EC; --text:#0E0E18; --text-muted:#5E5E78; --brand:#6A4BFF; }
@media (prefers-reduced-motion: reduce){ *{animation-duration:.01ms!important;transition-duration:.01ms!important} }
```

## 3. Typography

| Role | Font | Notes |
|---|---|---|
| Display / headings | **Space Grotesk** (or *Cabinet Grotesk*) | Characterful, tight tracking `-0.02em` |
| UI / body | **Inter** (variable) | `font-feature-settings: "cv11","ss01"` |
| Numbers / receipts / IDs | **JetBrains Mono** or Inter tabular-nums | Fees & marks align perfectly |
| Hindi / Odia | **Noto Sans Devanagari / Noto Sans Oriya** | Self-host, subset |

Scale (px): 12 · 13 · 14 (base) · 16 · 18 · 22 · 28 · 36 · 48. Line-height 1.5 body / 1.15 display. Self-host fonts (privacy + speed).

## 4. Layout & spacing

- 4-px base grid; spacing tokens `1,2,3,4,6,8,12,16`.
- Radii: inputs 10, cards 16, modals 24, pills 999.
- **Admin shell**: collapsible left sidebar (icon-only mode), top bar with ⌘K search, breadcrumb, notifications, avatar. Content max-width 1440, fluid tables.
- **Mobile (teacher/parent)**: bottom tab bar (4–5 tabs), sticky top greeting, large 48-px tap targets, pull-to-refresh, sheet-style modals (vaul).
- Breakpoints: `sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536`. Design **360 px first** for portals.

## 5. Signature patterns ("the Gen-Z layer")

| Pattern | Description |
|---|---|
| **⌘K Command palette** | Global; search students/staff/pages; run actions ("Collect fee for Aarav"); recent items; module-aware (disabled modules vanish). |
| **Bento dashboards** | Responsive grid of tiles (1×1, 2×1, 2×2): live counters, sparklines, mini calendars. Drag-to-rearrange (P2). |
| **Glass + glow, sparingly** | Frosted top bar / sheets (`backdrop-blur-xl`, 60% surface), gradient hairline borders on hero cards. |
| **Aurora background** | Subtle animated blurred gradient blobs on login & portal home only. |
| **Streaks 🔥** | Attendance streak chip for students/classes; saffron flame, bounces on increment. |
| **Confetti** | Fee paid, result published, admission confirmed (one burst, 1.2 s, skipped if reduced-motion). |
| **Stickers / avatars** | Default avatars = gradient initials; optional emoji "sticker" avatars for students. |
| **Undo toasts** | Replace most confirm dialogs ("Receipt cancelled · Undo"). Confirm dialogs only for irreversible/financial. |
| **Inline editing** | Click-to-edit in profile cards; Enter saves, Esc cancels. |
| **Skeletons & shimmer** | Never spinners on pages; spinners only inside buttons. |
| **Spotlight cards** | Mouse-follow radial highlight on dashboard tiles (desktop only). |
| **Playful microcopy** | See §9. |
| **Keyboard hints** | `<Kbd>` chips in menus/tooltips; `?` opens shortcut sheet. |

### Motion rules
- Durations: 120 (hover) / 200 (UI) / 360 (page/sheet). Easing `--ease-out`.
- Spring for toggles & sheets (`stiffness 420, damping 32`).
- List enter: stagger 30 ms, max 8 items. Page transition: fade+8px rise.
- Never animate layout-heavy tables; never block interaction.
- **Always** honour `prefers-reduced-motion`.

## 6. Component inventory (`packages/ui`)

Build on Radix primitives + shadcn-style ownership; borrow *patterns* from 21st.dev (check each component's license before copying; credit in file header).

**Foundations:** Button (primary-gradient, soft, ghost, destructive, icon) · IconButton · Input · Textarea · Select · Combobox · MultiSelect · DatePicker (IST, Indian formats) · TimePicker · Switch · Checkbox · Radio · Slider · FileDropzone · AvatarUpload · OTPInput · SegmentedControl · Tabs · Tooltip · Popover · DropdownMenu · ContextMenu · Dialog · Sheet/Drawer (vaul) · Toast (sonner) · Skeleton · Badge/Chip · Progress/Ring · Kbd · Separator · Accordion · Breadcrumb · Pagination

**Data:** `DataTable` (server paging, sort, filters, column toggle, saved views, row actions, bulk select, sticky header, export) · KeyValueList · Timeline · Stat tile · Sparkline · Chart wrappers (bar/line/area/donut, accessible) · Calendar · Kanban board · Heatmap (attendance) · Tree

**App:** AppShell · Sidebar · TopBar · CommandPalette · NotificationBell · ModuleCard (toggle) · PermissionMatrix · EmptyState · ErrorState · NoAccess · ModuleOff · StepWizard · StickyActionBar · PrintLayout (receipt / report card)

**Domain composites (in modules):** StudentCard · AttendanceGrid (swipe) · FeeReceipt · MarksGrid (spreadsheet-like) · TimetableGrid · ClassPicker · AcademicYearSwitcher · GuardianSwitcher (parent app)

Every component ships with: Storybook story (light/dark), a11y notes, loading/empty/error variants.

## 7. Key screens (wireframe intent)

| Screen | Intent |
|---|---|
| **Login** | Split: aurora gradient left w/ tagline, glass card right. Phone-OTP tab for parents. |
| **Admin dashboard** | Bento: *Today attendance ring · Fees today · Dues · Birthdays · Notices · Quick actions · Calendar*. Tiles come from enabled modules' widgets. |
| **Modules page** | Cards grouped by category; big switch; dependency chips; impact preview sheet. |
| **Students list** | Dense DataTable, filter chips (class/section/status), saved views, bulk actions, ⌘K. |
| **Student profile** | Hero header (photo, class, streak), tabs: Overview · Guardians · Attendance · Fees · Exams · Documents · Timeline. |
| **Attendance (teacher/mobile)** | Class header, big student tiles, tap cycles P→A→L, "Mark all present", sticky Submit, progress ring. |
| **Fee counter** | Search student (⌘K) → ledger → add payment lines → receipt preview → print/share WhatsApp. Keyboard-only possible. |
| **Marks entry** | Spreadsheet grid, paste from Excel, validation inline, autosave, lock banner. |
| **Parent home (PWA)** | Child switcher chip row → "Today" card (attendance, homework due), Fees due banner w/ **Pay now**, latest notices, results. |
| **Notices** | Feed with pinned, read/unread, attachments. |
| **Settings → Appearance** | Theme, accent picker, density (comfortable/compact), language, reduce-motion. |

## 8. States & feedback

- **Empty:** illustration (simple, 2-colour), one-line friendly copy, primary CTA.
- **Loading:** skeleton matching final layout; >2 s adds "Still working…".
- **Error:** what happened + what to do + retry; show `requestId` in a copyable chip.
- **Success:** subtle toast; big moments get confetti.
- **Destructive:** type-to-confirm for irreversible money/data ops.
- **Offline:** banner "You're offline — showing saved data", queued actions flagged.

## 9. Microcopy (tone: friendly senior, never baby-talk)

| Moment | Copy |
|---|---|
| Empty students | "No students yet. Import a class in 30 seconds →" |
| Attendance done | "All marked. Class 8-B is 96% present today 🔥" |
| Fee paid | "Payment received. ₹4,500 — receipt on its way 🎉" |
| Module off | "Library is switched off. Admins can turn it on in Modules." |
| No permission | "This area is for Accountants. Ask your admin for access." |
| Error | "That didn't go through. Nothing was charged. Try again?" |
| Greeting | "Good evening, Meera 👋" (time-aware, name-aware) |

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
- Illustrations: simple SVGs in brand colours (no stock cartoons of children; avoid real child photos in marketing).
- **21st.dev usage**: use as inspiration/starting point; verify each component's licence, rewrite to our tokens, and keep attribution comments. Don't ship third-party brand assets.
- Performance budget: initial JS ≤ 180 kB gz (shell), each module chunk ≤ 80 kB gz; LCP ≤ 2.5 s on 4G.
