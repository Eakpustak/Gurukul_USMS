# Verification report

## Run on 2026-12-20

| Check                            | Result                                                              |
| -------------------------------- | ------------------------------------------------------------------- |
| Routes opened                    | 101 of 103; 2 blocked                                               |
| Page pictures at 360 and 1280 px | Looked at as contact sheets, most of them small; a few at full size |
| Page pictures at 768 px          | Taken and measured, not looked at one by one                        |
| Causes of UX-001 and UX-002      | Proven live with a CSS change, not yet in the code                  |
| UX-008                           | 83 of 83 in the crawl, repeated separately on one                   |
| Production build                 | Succeeds; 308 kB compressed on first load                           |
| API library tests (earlier work) | 24 of 24 pass                                                       |

## Not done

- Nothing is FIXED or VERIFIED: the redesign hasn't started.
- Android phone or emulator, screen reader, landscape, Safari and Firefox.
- Platform console behind its sign-in (no approved operator account), set-password screen, app-only screens.
- A filled class diary and the other day pages on a school day.
- Forms were opened, not submitted. At most three dialogs per page were opened.

## Corrected during the run

- Parent pages were first opened as staff and three pages fell back to sign-in; all were run again.
- Dark contrast was first read during the theme switch; see accessibility-audit.md for what remains open.
- Bundle size was first read from a development build; the figure above is a production build.
