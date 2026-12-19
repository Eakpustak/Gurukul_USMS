# Payroll

**Payroll** keeps every staff member's salary: what they earn and what is deducted, month after month. Your school turns it on in **Modules** when it's ready. The **accountant** sets it up and keeps salaries up to date; the **principal** can see everything. Nobody else sees salaries.

Set up pay heads and salaries once; then each month the accountant prepares the payroll, the principal approves it, and everyone gets a payslip.

## Pay heads

Open **Payroll → Pay heads & templates**. A **pay head** is one line of a salary, such as DA, HRA, Transport allowance or Staff welfare fund.

- **Basic** is always there. It is an earning with a fixed amount.
- Click **+ Head** to add one. Say whether it is an **earning** or a **deduction**, and whether it is **a fixed amount** or **a % of Basic**. DA and HRA are usually a % of Basic.

A % of Basic is worked out on each person's Basic and rounded to the nearest rupee. Once a head is used in a template or a salary, you can still rename it or stop using it, but not change how it is worked out; add a new head instead.

![Pay heads and salary templates](../images/payroll-setup.png)

## Salary templates

A **template** is the usual salary for a kind of post, for example _PGT_, _TGT_, _PRT_ or _Office staff_. Click **+ Template**, give it a name and fill in each head: rupees for a fixed head, a % for a % of Basic. The gross, deductions and net are worked out as you type.

Changing a template later doesn't change salaries already set from it.

## PF, ESI and Professional Tax

At the bottom of **Pay heads & templates**, turn on what your school deducts and click **Save**. Each stays off until you turn it on.

- **Provident Fund:** the staff share and the school's share (12 % each to start), the heads that make up PF wages (tick Basic, and DA if your school includes it), and the most wages counted in a month (₹15,000 to start; leave it empty for no limit). PF is rounded to the nearest rupee.
- **ESI:** the staff share and the school's share (0.75 % and 3.25 % to start), taken only when a person's monthly gross is up to the limit (₹21,000 to start). ESI is rounded up to the rupee.
- **Professional Tax:** type your state's monthly slabs: from what gross, how much tax. Click **+ Slab** for each row. The highest slab a person's gross reaches applies; below the first slab, nothing is taken.

Check the rates and limits against the current government rules before you turn them on; the software doesn't change them by itself.

Salaries then show PF, ESI and PT in the deductions and net. When you set or change a salary, the window shows what will be taken off and what the school pays on top, and the boxes under **Applies to this person** leave someone out, for example a person not covered by ESI.

## Setting a salary

Open **Payroll**. Every staff member in use is listed with their salary for the month at the top right; **No salary** shows who still needs one.

1. Click **Set salary** beside a person.
2. Choose the **month** it starts from.
3. Pick a **template** to fill in the amounts, then change any line for this person.
4. Click **Save salary**.

![Salaries for the month](../images/payroll-salaries.png)

## Raises and corrections

Click **Change** beside a person:

- To give a **raise from a later month**, change the month to when it starts. The old salary stays for the months before, so earlier months are not changed.
- To **correct a mistake**, keep the same month and fix the amounts.

Click the clock beside a person to see every salary they have had, from which month, and who set it. Every change is recorded.

> **Tip:** Choose a different month at the top right to see the salaries in effect then, for example next month after giving raises.

## Each month's payroll

Open **Payroll → Monthly payroll** and choose the month.

1. The accountant clicks **Prepare**. Everyone with a salary that month gets a line. Staff without a salary are listed underneath; they are not paid by the payroll.
2. **Days without pay** come from approved leave in **Staff leave**: leave beyond a person's balance. Each earning is cut by those days (a day is the monthly amount ÷ days in the month). PF, ESI and Professional Tax are worked out on what is earned.
3. Click **TDS** beside a person to type their income tax for the month. You can also type **Professional Tax for this month** when it differs from your slabs, for example in February, and a note.
4. If a salary or leave changes, click **Work out again**. What you typed is kept.
5. The **principal** opens the same page and clicks **Approve**. The month is now locked, and staff are told their payslip is ready.

![A month's payroll waiting for approval](../images/payroll-run.png)

If something was wrong, the principal clicks **Reopen** and writes why. The accountant corrects it and the principal approves again.

## Payslips

Once a month is approved, click **Payslip** beside a person, or **All payslips** for everyone, to open the PDFs to print.

Every staff member sees their own under **My payslips** in the menu, with each month's net pay and a **Payslip** button to download it.

![My payslips](../images/payroll-my.png)

## Bank details

Open **Payroll → Bank accounts**. Click **Add** beside a person and type the account holder's name, the account number and the IFSC (11 characters, like SBIN0001234). The account number is kept sealed: afterwards only its last 4 digits are shown. To change anything, type the full number again.

![Bank accounts](../images/payroll-bank.png)

## Paying staff

After the principal approves a month, the accountant opens it in **Monthly payroll**:

1. Click **Bank file** to download a CSV of everyone not yet paid who has bank details: name, account number, IFSC and amount. Copy the columns into your bank's bulk transfer sheet. Every download is recorded.
2. When the money has gone, click **Mark paid**. Choose the date, tick the people, and for each say **Bank transfer** (type the UTR), **Cheque** (type the cheque number) or **Cash**.
3. The **Paid** column shows how and when each person was paid. When everyone is paid, the month shows **Paid**.

> **Note:** Once anyone in a month is marked paid, the month can't be reopened. Check the payroll before you pay.
