# Accessibility (WCAG 2.2 AA)

axe-core ran on 110 loaded pages at 1280 and 360 px, and for contrast in the dark theme on the 104 pages with a theme switch. Keyboard checks covered 83 dialogs. No screen reader was used.

| Finding                                  | Amount                     | Issue  |
| ---------------------------------------- | -------------------------- | ------ |
| Focus lost when a dialog closes          | 83 of 83                   | UX-008 |
| Controls in pages under 44 px at 360 px  | 1,350 of 1,499             | UX-009 |
| Controls under 24 px                     | 79                         | UX-009 |
| Upload boxes without a name (critical)   | 5 pages                    | UX-012 |
| Text too faint, light theme              | 3 pages                    | UX-013 |
| Faint blue links, dark theme (4.39:1)    | `/expenses`                | UX-013 |
| Faint calendar days, dark theme (3.39:1) | `/family`                  | UX-013 |
| Scroll areas out of keyboard reach       | 6 pages                    | UX-026 |
| Wrong attribute on rows                  | `/audit`, 30 rows          | UX-026 |
| Spoken name differs from the text        | 104 pages, mostly the bell | UX-014 |

Working today: focus moves into every dialog, Escape closes every one, a skip link exists, reduced motion is honoured.

**Not counted:** nine other pages reported 2.66:1 or 1.22:1 in dark. Those readings mix light-theme text with a dark background, so they were taken while the theme was switching; the dark picture of `/students` is fine. They need a clean re-run before dark contrast is called passed.
