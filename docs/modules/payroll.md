# Module: `payroll` — Payroll

- **Status:** Slice 1 done (pay heads, salary templates, each person's salary)
- **Phase:** 8 · **Owner:** EakPustak · **Version:** 0.1.0
- **Group:** money
- **Depends on:** `staff`, `core.settings`, `core.rbac` · **Optional with:** `leave` (days without pay, slice 3)

## 1. Purpose

Monthly salaries for the school's staff: what each person earns and what is deducted, worked out the same way every month, approved by the principal, paid by bank transfer or cash, with a payslip for every staff member. Statutory deductions (PF, ESI, Professional Tax) follow the school's own settings; income-tax TDS is typed.

## 2. Users & stories

- As the **accountant**, I want the school's pay heads (Basic, DA, HRA, Transport, Staff welfare …) and a salary template per kind of post, so I set a new teacher's salary in a minute.
- As the **accountant**, I want each person's salary kept with the month it starts from, so a raise from April doesn't change March.
- As the **principal**, I want to see and approve the month's payroll before anyone is paid.
- As a **staff member**, I want my payslip every month.

## 3. Scope

**In (slice 1, salaries):** pay heads (earning or deduction; a fixed amount, or a % of Basic); **Basic** is always there, an earning with a fixed amount. Salary templates (a name such as _TGT_ or _Peon_, each head's amount or %). Each staff member's **salary from a month**: start from a template (or blank), change any line, save; the lines are copied, so changing a template later doesn't change salaries already set. A new salary from a later month keeps the old one as history; the salary in effect for a month is the latest one from that month or before. Gross, deductions and net shown for each person; % lines are worked out on Basic and rounded to the rupee.

**Later:** slice 2 statutory settings (PF, ESI, PT slabs); slice 3 the monthly run (draft → principal approves → locked; days without pay from leave; TDS typed; payslips); slice 4 paying (bank transfer CSV, cash / cheque per person; bank details sealed).

**Out (for now):** income-tax computation from declarations, arrears for past months, loans and advances, gratuity, Form 16.

## 4. Screens

| Screen                                   | Role(s)                               | Notes                                                             |
| ---------------------------------------- | ------------------------------------- | ----------------------------------------------------------------- |
| Salaries (`/payroll`)                    | accountant (change), principal (read) | Staff in use with template, gross, net, from; Set salary; history |
| Pay heads & templates (`/payroll/setup`) | accountant (change), principal (read) | Heads (earning / deduction, fixed / % of Basic); templates        |

## 5. Data

`pay_heads(name 1–40 unique per school, kind earning|deduction, calc fixed|percent, is_basic (one per school, earning + fixed), sort, active)`.

`pay_templates(name 1–40 unique per school, active)`; `pay_template_lines(template_id, head_id unique per template, amount_paise | percent_bp)`.

`pay_salaries(staff_id (no FK), from_month (1st of a month) unique per staff, template_id (no FK, for reference), note, created_by, updated_by)`; `pay_salary_lines(salary_id, head_id unique per salary, amount_paise | percent_bp)`. Each line has exactly one of `amount_paise` (0–100,000,000, a fixed head) or `percent_bp` (1–10,000 = 0.01 %–100 %, a % head). Basic must be on every salary and above 0.

All: school_id + RLS, `DELETE` revoked except template / salary lines replaced on save (history is in the audit log).

## 6. API

| Endpoint                                 | Permission              | Notes                                                                                     |
| ---------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/v1/payroll/setup`              | `payroll:salary:read`   | Heads (Basic made on first open) and templates                                            |
| `POST /heads` · `PUT /heads/:id`         | `payroll:setup:manage`  | Kind / calc fixed once a template or salary uses it                                       |
| `POST /templates` · `PUT /templates/:id` | `payroll:setup:manage`  | `{ name, active?, lines }`                                                                |
| `GET /salaries?month=YYYY-MM`            | `payroll:salary:read`   | Staff in use with the salary in effect, totals                                            |
| `GET /salaries/staff/:staffId`           | `payroll:salary:read`   | History, newest first                                                                     |
| `POST /salaries` · `PUT /salaries/:id`   | `payroll:salary:manage` | `{ staffId, fromMonth, templateId?, note?, lines }`; 409 a salary from that month already |

## 7. Permissions

| Permission              | Meaning                        | Default roles         |
| ----------------------- | ------------------------------ | --------------------- |
| `payroll:salary:read`   | See heads, templates, salaries | Accountant, principal |
| `payroll:setup:manage`  | Pay heads and templates        | Accountant            |
| `payroll:salary:manage` | Set and change salaries        | Accountant            |

The office and teachers never see salaries.

## 8. Events

**Publishes:** none. **Subscribes:** none. **Uses:** staff `staffCards`, `findActiveStaff`.

## 9. Flags & settings

| Flag/Setting | Default | Meaning                      |
| ------------ | ------- | ---------------------------- |
| module       | off     | The school turns Payroll on. |

## 10. Jobs / integrations

None yet.

## 11. Dashboard widgets & ⌘K commands

⌘K: **Salaries**, **Pay heads and templates**.

## 12. Acceptance criteria

- [x] Basic exists from the start and can't become a % or a deduction; a head name used twice is refused; a head's kind / calc can't change once used.
- [x] A template with HRA 40 % of Basic and a fixed Transport works out on a person's Basic, rounded to the rupee.
- [x] Setting a salary from a template copies its lines; changing the template later leaves it; a raise from a later month keeps the old one, and each month shows the one in effect.
- [x] Only the accountant changes; the principal reads; the office gets 403.
- [x] Toggle contract: off → `403 MODULE_DISABLED`.

## 13. Rules decided (product owner, 2026-12-18)

1. **Salary setup:** the school defines pay heads (earnings and deductions, a fixed ₹ amount or a % of Basic) and salary templates per kind of post; each person's salary starts from a template and can be changed for them.
2. **Statutory deductions:** PF and ESI worked out from rates and ceilings the school sets, Professional Tax from a state slab the school enters, TDS typed per person per month; each can be switched off per school.
3. **Days not worked:** only leave without pay from the leave module cuts pay; a day's pay = monthly gross ÷ days in the month. Staff attendance comes later.
4. **Run and pay:** the accountant prepares the month, the principal approves (then it is locked), it is marked paid; a bank transfer list as CSV, or cash / cheque per person; payslip PDFs for staff.

Chosen with slice 1 (2026-12-18), within the above:

5. Salaries are kept per month they start from; the one in effect for a month is the latest from that month or before. A template is copied into a salary, not linked.
6. % lines are worked out on Basic and rounded to the nearest rupee; Basic is required and above zero.

## 14. Changelog

- 0.1.0 — slice 1: pay heads, salary templates, each person's salary from a month.
