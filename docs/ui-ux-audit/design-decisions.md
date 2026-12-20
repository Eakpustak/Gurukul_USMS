# Design decisions

Proposed on 2026-12-20, waiting for the product owner. The phone repairs (M6a) were approved and done the same day. Decisions 3 and 4 (menu groups, bottom bar) were approved with step M6b, also on 2026-12-20.

1. **Improve the present look, don't replace it.** The audit found uneven use, not a bad design.
2. **Fix shared parts first.** Two causes explain most of the sideways scrolling.
3. **Menu in groups:** Students · Academics · People · Money · Campus · Messages · Reports · Setup, from the `group` modules already declare.
4. **Bottom bar by role,** chosen by permission, never by role name:

| Person                                    | Four places, then More                              |
| ----------------------------------------- | --------------------------------------------------- |
| Teacher                                   | Home, Attendance, Homework, Class diary             |
| Office                                    | Home, Students, Admissions, Visitors                |
| Accountant                                | Home, Fee counter, Fees, Expenses                   |
| Principal                                 | Home, Students, Attendance, Fees                    |
| Librarian / nurse / warden / store / gate | Home, their own module, Notices, Calendar or Events |
| Parent                                    | Home, Diary, Homework, Notices                      |

5. **Dashboard = what needs doing.** First line: waiting for you. Then today's numbers. Then quick actions. System tiles only for the Super Admin. Real data and present permissions only.
6. **Lists become cards on phones; marks and timetable stay grids** with the name column fixed.
7. **No change** to money, fee or sign-in rules, the API or the database. If a tile needs a new endpoint it is its own slice, agreed first.

## Tools used

- **ui-ux-pro-max 2.15.0:** searched for the direction and the table, touch and dialog rules. Kept: app shell, crisp borders, 44–48 px targets, focus return. Not used: its palette, fonts and scroll effects, which clash with DESIGN.md.
- **21st.dev:** signed in and searched for grouped sidebars, bottom bars and number counters. No code was copied. Ideas kept: folding groups ([Sidebar Nav Group](https://21st.dev/@felipemenezes098/components/collapsible-05)), a quiet sidebar with section labels ([Sidebar](https://21st.dev/@wensity/components/sidebar)), a plain counter ([Number Ticker](https://21st.dev/@danielpetho/components/basic-number-ticker)). Floating and liquid bottom bars were turned down as too playful.
