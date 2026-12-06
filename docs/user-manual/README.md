# User manual for schools

The manual we send to customer schools: what EakPustak Gurukul does and how to use it, written for school staff and parents rather than developers. It lists **only finished features** that a school can use; work behind a default-off flag joins the manual when it ships.

| Path | What |
| --- | --- |
| `chapters/NN-*.md` | One chapter per area, in file-name order. Plain Markdown: `#` chapter title (once), `##` / `###` sections, lists, tables, `> **Tip:**` / `> **Note:**` boxes, `![caption](../images/name.png)` screenshots on their own line (relative to the chapter, so they show on GitHub too). |
| `images/*.png` | Screenshots from the real app with a made-up school, made by `pnpm manual:shots`. Committed. |
| `EakPustak-Gurukul-User-Manual.pdf` | The built A4 manual to send to schools. Committed: rebuild and commit it with every manual change. |
| `dist/` | Built HTML (not committed): `EakPustak-Gurukul-User-Manual.html`, one self-contained file. |

## Commands

- `pnpm manual:shots` retakes every screenshot. It builds the demo school (`tools/manual/demo-school.ts`) in a fresh `manual_demo` schema of the **test** database, starts the API (port 4317) and web app (5317) against it, and drives headless Chrome (light theme, reduced motion). `pnpm manual:shots fee-counter receipt` retakes only those. Needs Postgres up, `TEST_DATABASE_URL` and Chrome (`CHROME_PATH` to override).
- `pnpm manual:build` builds the HTML and PDF. A screenshot not taken yet shows as a labelled box and is listed in the output.

## Keeping it current (every slice)

When a slice changes what a school sees:

1. Update the chapter: new feature → a short task-shaped section (what it's for, the steps, a tip). Changed screen → fix the words. Removed → delete.
2. New screen worth showing → add a line to `SHOTS` in `tools/manual/shots.ts` (who signs in, path, optional page actions), and data for it in `demo-school.ts` if the screen would be empty.
3. `pnpm manual:shots <names>` and `pnpm manual:build`; look at the PDF.

Writing style: second person, plain words, sentence case, the app's own button names in **bold**, no internal terms (no "module", "flag", "slice", endpoint or permission names), ₹ and Indian date order. Features a school must ask to switch on say so.
