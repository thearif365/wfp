# User manual

Every page of the program, for everyone who uses it. You see only the pages your rights allow. Next to this manual, **Help** has short
guides: the **Timekeeper guide** (English and اردو), the **HR guide** and, for the Super Administrator, the **Go-live checklist**.
Open **User manual** in the menu, then pick one at the top. Print or save any of them as PDF.

## What's new

**Version 1.1.1.** The HR guide on Help explains the new business rules where HR meets them: the dashboard on its own page, notification choices, the language of slips, marking the whole payroll paid, and timekeepers signing in with a PIN or without internet.

**Version 1.1.0.** Choices made while the program was built are now business rules you can change (Company, Business rules):
whether people may switch off notifications, the language of wage slips and payslips, marking pay per person or for the whole payroll,
the dashboards on Home or on their own page, Urdu screens for timekeepers, and attendance without internet. The platform owner decides
how a demo company is marked and how a new company starts, and can copy the setup of one company into a new one. Timekeepers may sign in
with their **mobile number and a PIN** where the company allows it (see **Signing in**).

**Version 1.0.0.** The first full version: workers and staff, daily attendance, leave and medical leave, labor and staff payroll,
dashboards and reports, backups, the server kit and the desktop version.

## Signing in

Type your User ID and password and choose **Sign in**. After several wrong passwords in a row the account locks for a
short time. If you forget your password, ask your Super Administrator for a new one.

### Mobile number and PIN

Where the company allows it, a timekeeper can sign in with their **mobile number** and a **6-digit PIN** instead: choose
**Sign in with mobile number and PIN** under the Sign in button. The phone remembers the way used last. The number can be written
any way (0300 1234567, +92 300 1234567). Wrong PINs lock the account like wrong passwords, and the phone code, if they use one,
still comes after the PIN. The User ID and password keep working.

**For the Super Administrator:** **Company**, **Business rules**, **Sign-in**, *How do timekeepers sign in?* User ID and password
(the default), or also with mobile number and PIN. Then open the person in **Users**: under **PIN sign-in** type the mobile number
and a PIN, and choose **Set PIN** (later **Change PIN** or **Take PIN away**); tell them the PIN in person. A PIN is never shown again.
It cannot be one digit again and again or a run like 123456, a mobile number signs in only one person on the whole installation, and
a Super Administrator never has a PIN. A PIN is easier to guess than a password: give one only to people who enter attendance.
Switching the rule back off stops every PIN at once; the PINs stay and work again if it is switched on.

### Phone code

A phone code is a second step after the password: six digits from an authenticator app on your phone, such as Google
Authenticator or Microsoft Authenticator. The app needs no internet.

- **Switch on:** **My profile**, **Phone code at sign-in**, **Switch on**. Type your password, scan the picture with the app and
  type the code it shows. Then save the eight recovery codes somewhere safe, not only on your phone.
- **Phone lost:** choose **I do not have my phone** at sign-in and type a recovery code. Each works once. Without recovery codes, ask
  your Super Administrator to open your name in **Users** and choose **Switch off their phone code**.
- **New phone:** on My profile choose **Switch off or change phone**, then switch it on again with the new phone.
- **The code is refused:** each code works once, so wait for the next one. If it is still refused, let the phone set its time automatically.

On **Company profile**, a Super Administrator decides who must use it: each person decides (the start setting), Super Administrators,
or everyone. People who must use it set it up at their next sign-in, before they can go on.

Your name at the bottom of the menu opens **My profile and theme**, where you change your password, colours and text size.
**Site Office** is the standard look. **High Contrast** is made for bright sunlight, **Midnight** and **Dark Amber** for night work.

### English or Urdu

The timekeeper's screens can be read in **اردو**, right to left: the menu, Home, Daily Attendance, Attendance History, Pending Submissions,
Corrections, Notifications and the sign-in page. Pick the language once, in the menu under your name (or at the top of the sign-in page, the
register or Notifications); the phone keeps it for every screen, also after signing out. Office screens (workers, rules, settings) stay
in English, and so do Excel files, so the office can read them. Messages from the server, such as a refused password, are in English.

**For the owner:** **Company**, **Business rules**, **Language**, *May timekeepers read their screens in Urdu?* Yes (the default), or
No: every screen in English and the language pickers are gone. The pick each phone made is kept, for when Urdu is allowed again.

The Urdu words are listed, beside the English, in **docs/urdu-words.md** for someone at the company to check. The Urdu timekeeper guide
(**docs/guide-timekeeper-ur.md**, on Help) needs the same check.

## Home

Home shows a board for each of your sites: the project, the place and who runs it. A yellow line says what a site still needs,
such as a timekeeper. Click a board to open the site.
A timekeeper starts on **Daily Attendance** instead.

**HR sees its dashboard on Home** (anyone who may see Reports and approve attendance). The boards then show only the sites that
still need setting up, under **Sites to set up**, and none once nothing is missing.

- **Today at your sites**: projects, sites, labor and staff, how many are present, absent and on leave, and how many attendance
  sheets are not sent yet (and how many of those are late). Pick another **Day** to look back; a later day cannot be picked.
- **What waits**: corrections, overtime to approve, medical leave reports and payrolls waiting for approval. Click a line to open the list.
- **Cost of the day**: labor and staff pay, overtime, and the day's total (the three add up), and the month so far. It is an **estimate** from the attendance entered,
  worked out as in **Daily cost** below; it is not payroll.
- **Payroll**: the last labor pay period and the last salary month, how much they pay and whether they are finalized; what is finalized
  but not yet paid; and what was paid this month. These come from payroll only.
- **Sites**: a row for each site you may see, with its project, timekeeper, people, labor and staff present, absent, whether each
  attendance sheet is sent, the estimated cost and what waits there. Click a row to open that site's attendance of the day.

You see only the sites you are allowed to see. Timekeepers keep the simple Home.

**Getting ready** (Super Administrator, in a new company): a list of what the company still needs before people start using it —
company profile (address and phone), a project, a site besides the Head Office, a timekeeper at every open site, users, employees,
this year's public holidays and a first backup. Each line ticks itself once it is done; click a line to open its page. **Hide this
list** puts it away; **Company → Show "Getting ready" on Home** brings it back. **Go-live checklist** opens the longer list, up to the first real payroll.

**Management sees a read-only Home** (anyone who may see Reports but not approve attendance): the same day at the sites, the cost
estimate, payroll figures and site rows as HR, without the lines that lead to decisions. Below them, **Payroll by site, last six months**
shows what finalized payroll cost at each site, month by month. **Site Comparison** opens the full report.

**Dashboard on Home or on its own page.** **Company**, **Business rules**, **Home**, *Where are the HR and management dashboards?*
On Home (the default), or on a page of their own: then Home keeps the site boards, and **Reports**, **Dashboard** opens the dashboard.

## Finding things

Press **Ctrl K**, or use the box at the top, and type a name or a page. The star next to a menu item puts it under
Favourites.

## Codes

When a form asks for a code or a User ID, a suggestion shows in grey. Press **Tab** to use it, tap **Use** on a phone, or type your own.

## Print, PDF and Excel

Every list has the same buttons at the top. They take what the list shows, so filter it first to get only some lines.

- **Print:** opens the print window.
- **PDF:** saves a PDF file in your Downloads folder. A list with Urdu names opens the print window instead: pick **Save as PDF** there.
- **Excel:** saves an Excel file, with each detail in its own column.
- **Email:** makes the PDF and opens your email or share window with it.

The paper shows the company, the list, the filter, the date and who printed it. The audit log prints every change in the dates you
picked, up to 5,000 at a time.

## Projects and sites

A **project** is the job, such as a housing scheme. A **site** is a place where people work for that job. One project can have
several sites. Workers, timekeepers and attendance belong to a site; costs add up per site and per project.

Under **Workforce > Projects and Sites** you see the Head Office first, then each project with its sites. Click a line to open it.

1. Choose **Add project**: a name, a short code, dates and a status.
2. Choose **Add site**, pick the project, and fill in the code, name and location. Only projects where you may add at every one of its sites
   are offered: seeing a project through one of its sites is not the right to add a site to it.
3. Under **Who runs it**, add the project manager, site supervisor and timekeepers. A manager or supervisor can be typed in.
   A timekeeper must be a user who can sign in.

- **Needs rights** beside a timekeeper means they cannot enter attendance there yet. The Super Administrator opens the site and
  chooses **Give timekeeper rights**.
- When someone is replaced, the earlier person stays under **Earlier people** with their dates.
- A site that is finished is **switched off**, not deleted. Only a site or project that was never used can be deleted.
- You see only the sites you were given. To change a project you need the right in all its sites.

## Workers and staff

**Labor** is for people on a daily wage, **Staff** for people on a monthly salary. Both are under **Workforce**. The lists show who is
working now. Use the boxes above the list to see one site or designation, or people who left.

**To add someone:** choose **Add worker** or **Add staff member**.

1. Type the name and the CNIC. The dashes come by themselves. If someone working here already has that CNIC, you are told who.
2. Pick the designation, the site and the joining date.
3. Leave the employee number empty to get the next one, such as L-0001, or type your own.
4. Fill in the wage and how they are paid. You see this part only if you may see wages.

Click a name to open the person's page.

- **Change wage** or **Change salary:** type the new amount, the date it starts and the reason. The old amount stays in the list, so earlier
  days keep the pay of their time. Use the bin only for an amount entered by mistake.
- **Left work:** give the last day and the reason. The record stays.
- **Came back:** give the first day back and the site. The days between do not count as work.
- **From labor to staff, or back:** choose **Left work** on the old record, then add the person to the other list.
- **Delete this record** is only for someone added by mistake.

### Adding many people from Excel

On **Labor** or **Staff**, choose **Add from Excel**.

1. Choose **Get the empty sheet** and fill in one row for each person, 1,000 at most in one file. The second sheet, **Choices**, shows your
   designations, departments and sites as they must be written. Your own list works too, when its headings are like ours.
2. Choose **Pick the Excel file**. If the sheet does not name the site, pick one in **Site for rows without one**.
3. Look at the check. **Ready** rows can go in. **Look** means something to think about, such as no wage yet, or a name that is already
   here. **Problem** rows cannot go in: the reason stands beside each one.
4. Choose **Add**. Only the rows without a problem are added. Until then nothing is saved.

Correct the others in your file and pick it again, or choose **Save the rows with a problem**: you get a sheet with only those rows and the
reason in the last column. Picking a file twice adds nobody twice, because a CNIC can work here only once. People without a CNIC are only
warned about, so look at those rows.

People who left long ago do not belong in the sheet; it adds people who work now. Someone who may not set wages leaves the wage empty.

### Moving to another site

One person: choose **Move** on their page. A whole crew: open **Workforce → Site Transfers**, choose **New transfer**, pick the site they leave
and tick who moves.

1. Pick the new site, the first day there and the reason. The days before stay with the old site, so attendance and wages of that time
   do not change.
2. Choose **Send for approval**. If you may approve transfers at both sites, **Approve it now** does both in one step.
3. People who may approve see the waiting requests on **Home**. They choose **Approve** or **Refuse** in the list, one by one or several
   together. Until then nothing changes.

- **Waiting**, **Approved** (the day is still to come), **Moved**, **Refused** and **Cancelled** show where each transfer stands.
- **Cancel** withdraws a request, or takes back an approved move: the person stays at the old site. After the first day this needs the
  right to back-date, and it is not possible once they moved again or left.
- The new site sees the person from the first day there. The old site then no longer does.
- **Left work** cancels a waiting request. An approved move that is still to come must be cancelled first.
- **HR and Payroll Rules** decides whether transfers need approval (always, only to another project, or never) and whether someone may
  approve a transfer they asked for themselves. Look under **Approvals** and **Own approval**.

### History

**History** on a person's page lists every change to the record, newest first: details, sites, wages and documents, with who made it and the
old and new value. You see wages and documents there only if you may see them elsewhere. Nobody can change the history.

### Photo and documents

- **Photo:** choose **Add photo** on the person's page. On a phone you can take it right there. The middle of the picture is kept.
- **Documents:** choose **Add document**, pick a PDF or a picture (under 10 MB), and choose the type, such as CNIC copy. Fill in
  **Valid until** if it expires. Click a document to open it in a new tab.
- A document shows **Expires soon** 30 days before its date, then **Expired**. The Super Administrator can change the 30 days on
  **Company profile**, under **Business rules**, and the document types under **Lists**.
- Only people with the right **See documents** see them. HR roles have it, timekeepers do not. Everyone who sees the person sees the photo.

The Super Administrator chooses on **Company profile** how employee numbers look and, under **Business rules**, who must have a CNIC on
record: everyone, staff only, or nobody.

Timekeepers see the people at their own sites but not their wages. To show wages to one of them, open the person in **Users** and switch
on the right to see wages.

## HR and payroll rules

Under **Setup**, **HR and Payroll Rules** lists how the company works: working hours, weekly holidays, overtime, pay periods, leave,
medical leave and approvals. It shows today's value for labor and for staff. Pick a site at the top to see what counts there.

**To change a rule**, open it and choose **Change**:

1. **For whom:** the whole company, one project, one site or one person, and for labor, staff or everybody.
2. **New value.**
3. **First day.** Earlier days keep the old value. For a change that ends again, such as shorter hours in Ramadan, switch on **For a time
   only** and enter the last day: the old value then comes back by itself.
4. **Reason.** It stays in the history.

- When several values fit, the closest one counts: one person, then the site, the project, labor or staff, and last the whole company.
- Rules about pay periods, the leave allowance and the salary of one day are read once for each pay period. A change in the middle of a
  period counts from the next one.
- Two rules that contradict each other are refused, and the message says which and where.
- **End it** gives a value a last day. **Remove** takes back a change that has not started. **With history** shows everything there was.
- Only people with the right **Change HR rules** can change them; a rule for the whole company needs it at every site. People who see the
  payroll can read the rules. A first day before today needs the right to enter past dates.

### Approval of rule changes

At the start a change counts as soon as it is saved. To have a second person look at it, set **Does a change of these rules need approval?**
to **Yes**, in the section **Approvals**.

- **Change**, **End it** and **Remove** then send the change for approval. Until it is approved, the old value counts.
- People who may approve see waiting changes on **Home** and at the top of **HR and Payroll Rules**. They open one and choose **Approve** or
  **Refuse**. They may say why they refuse; the person who asked can read it.
- **Withdraw** takes back a request that still waits.
- Approving needs the right **Approve rule changes** at every site the rule counts for. The Super Administrator always has it; for others,
  switch it on under **Users**.
- **May someone approve a rule change they asked for?** is in the section **Own approval**. With **No**, someone else must approve. If nobody
  else has the right, they still may.

### Which rule applies to a person?

Open **Setup → Which Rule Applies?**, or choose **Rules** on a person's page. Pick the person and the day.

- You see their site on that day, whether it is a working day or a holiday, and the value of every rule.
- **Comes from** says who set the value, when and why, and which other values it stands above.
- **Only what differs from the company** leaves out the rest.
- A rule that is read once for each pay period shows the day it was read on.

## Daily attendance

**Attendance & Leave**, **Daily Attendance** is the register of one site on one day. Timekeepers see it as soon as they sign in. It works best
on a phone and can be read in English or **اردو**: press the language at the top (see **English or Urdu** under Signing in).

1. Pick **Labor** or **Staff**, and the day. Today is already chosen. If you have more than one site, pick the site too.
2. Press **All present**. Then change only those who were not: **Half day**, **Absent**, or **Other** for leave and the rest.
3. The normal hours are filled in. For overtime press **+** or **−**, or type the hours. The pencil adds a note.
4. Press **Submit** when everybody is marked. **Save draft** keeps it for later.

Good to know:

- The list shows who worked at that site **on that day**, also after a transfer. One person has one mark a day.
- On a weekly or public holiday the page says so. Press **All holiday**, then mark who worked as present.
- If there is no signal, the marks are kept on the phone and sent by themselves when it is back: see **Without internet** below.
- Marks you did not save stay while you look at another day, under **Not saved yet**.
- **Still to submit** names the days of this site whose time has passed. Press one to open it.
- If someone else changed the same sheet first, press **Load it again**.
- The page says until when you can submit. After that the sheet is marked **Late**, waits for HR, or only HR can enter it: your company's rules decide.
- After submitting, the sheet is **Locked** at once, after some hours, or when HR approves it, also by the rules.

**For HR** (the right **Approve attendance**):

- **Open again** gives a submitted sheet back to the timekeeper. Write the reason. The log keeps it.
- A sheet that waits for you has the button **Approve**.
- Overtime shows **waits for HR** when the rules want it approved: see **Overtime approval** below.
- Print, PDF, Excel and Email are at the top on a computer.
- The daily wage shows only if the rule **Wage shown on the register** allows it and you have the right to see wages.

The rules are under **HR and Payroll Rules**, **Attendance and hours**. A transfer or a last day that would cut off attendance already entered
is refused: pick another date.

## Without internet

Timekeepers can enter attendance on their phone where there is no signal.

**Once, with internet:** open the program on the phone and add it to the home screen (in Chrome: the menu, **Add to Home screen**). Sign in
and open **Daily Attendance**. From then on the phone keeps the program, and the days that are still open at your sites.

**Without internet:**

1. Open the program from the home screen. The page says **No internet** and from when the phone's copy is.
2. Mark and submit as usual. The page says **Saved on this phone** or **Submitted on this phone**, and each line shows **Not sent yet**.
3. When there is a signal again, the phone sends everything by itself. **Send now** sends at once.

What you see afterwards:

- **Sent**: the day is in, as you entered it. Nothing more to do.
- **Sent to HR as a correction request**: someone at the office changed that person on that day while you had no signal, or the day was locked by
  then. HR decides, as for any correction. The office's mark stays until then.
- **Not entered**: the line could not be entered, and the page says why, for example a mark the rules do not allow. Fix it on the register.
- **Not submitted**: someone had no mark yet. Mark them, then submit again.
- Press **OK** to put a message away.

Good to know:

- The phone keeps the names, numbers and jobs of the people at your sites, nothing else. Wages are not kept.
- **Sign out** removes all of it from the phone, except marks that are not sent yet. With a signal they are sent first. If some are still
  waiting, the phone asks before signing out; they are sent after you sign in again, and only you can send them.
- The sign-in page says when marks of someone wait on the phone, with their name. The register says so too when another person is signed in.
- Marks are sent once, however often the phone tries. Everything is checked again when it arrives: your rights, the site, who worked there, the rules.
- Your sign-in lasts 12 hours. If it ends while you have no signal, you can go on entering; the marks are sent after you sign in again.
  If the company chose **sign in again first**, the register says so and asks you to sign in where there is a signal.
- If the program signs you out by itself, the phone forgets your days as with **Sign out**; marks that wait stay.
- The phone must reach the program over **https** (as it will once it is on the internet). On the office network without https, the marks still
  wait on an open page, but the program does not open without a signal.

**For the owner:** **Company**, **Business rules**, **Attendance without internet** has these choices:

- **May timekeepers enter attendance where there is no internet?** Yes, the phone keeps the open days (the default, all of the above);
  **only keep what was typed**: internet is needed to open and send a day, but marks typed on the phone survive a closed browser until they are sent;
  or **no**: internet is needed, and typed marks last only while the page is open. The three choices below count only with the first.
- **Which days does the phone keep ready?** Days still open (the default), today only, or the last 7 days.
- **Marks arrive, and someone else changed the same person meanwhile:** a correction request for HR (the default), the phone's marks win, or
  the office's change stays and the timekeeper is told.
- **The sign-in ends without internet:** go on entering (the default), or sign in again first.

## Correcting a locked day

When a sheet is locked and one person's mark is wrong, you do not need to open the whole sheet again. Marks from a phone that met another change
also come here (see **Without internet**); those say **from a phone without internet**.

1. Open the day in **Daily Attendance** and press **Correct** next to the name.
2. Pick what is right, write why, and press **Send to HR**. The line shows **Correction waits for HR**, and nothing changes yet.
3. HR opens **Attendance & Leave**, **Corrections**, and chooses **Approve** or **Refuse**. After a yes, the register shows the new mark and **Corrected**.

Good to know:

- **Corrections** lists every request with the old mark, the new mark, the reason and the answer. Both marks are kept for good, also in the audit log.
- You can withdraw a request while it waits. A person can have one waiting request for each day.
- Somebody who was missing on the sheet can be added the same way.
- HR sees **Correct now** instead: their correction counts at once. The log says that the same person asked and approved.
- If HR opens the whole sheet again, waiting requests for that day are closed. Enter them on the sheet.
- Rules: **Does a correction need approval?** and **May someone approve an attendance correction they asked for?**

## Overtime approval

For HR (the right **Approve attendance**): **Attendance & Leave**, **Overtime Approval** shows the overtime that waits, from every site you look after.

- Pick a site or dates if you like, then **Pick all waiting** and **Approve**. Or decide one by one.
- **Refuse** takes a note. The timekeeper sees it on the register, next to the hours.
- Changed your mind? Choose **Approved** or **Refused** at the top, find the person and press the other button.
- Only approved hours will be paid. If the hours themselves are wrong, use **Correct** on the register. New hours in an approved correction count as approved.
- If the hours change after your decision, they wait for a new one.

## Leave

**Attendance & Leave**, **Leave** is for HR: paid and unpaid leave for whole days. You see the people of your own sites.

- **Ask for leave**: pick the person, the kind of leave, the first and last day, and write the reason. Before you send it you see how many days count,
  how many are paid, what is left of the paid leave, and which holidays do not count.
- Whether leave needs approval, and whether you may approve leave you asked for yourself, are rules (**HR and payroll rules**, Leave and Own approval).
  If you may approve it, it counts at once. Otherwise it waits: **Approve** or **Refuse** it in the list, with a note.
- Approved leave is written on the register for every day that counts, also on locked days. A mark that was there already is replaced; the list says
  how many, and the log keeps the old ones. (A rule can ask you to correct those days first instead.)
- On the register the timekeeper sees **On leave** and cannot change that line. A rule can allow it; the leave is then one day shorter.
  HR can always change it on the register.
- **Cancel leave** takes it off the register again and puts back any mark it replaced. A request that still waits can be **withdrawn**.
- Paid leave above what is left becomes unpaid leave, is taken from next month's, or is refused, as the leave rules say.
- **Balances** shows one month for everybody: what came from before, the allowance, your changes, what was used, what waits, and what is left.
  **Change** adds or takes days (write -2 to take two), or sets the balance at the start of the month, for example from the old leave register.
- **Register** is the leave register: pick a period (this month to start with, at most a year), labor or staff, a project and a site. Each person with leave in
  that period has a line with the days of each kind of leave as written on the register, all paid and all unpaid days, and the paid leave left at the
  end of the month of the last day. The last line adds them up. Print, PDF, Excel and Email work as on every list.
- When somebody changes a day of approved leave on the register (a timekeeper, where the rule allows it), the leave becomes one day shorter and
  the people who approve leave at that site are told under the bell (**Leave shortened**), so they can check it.

**A person's leave.** On a worker's or staff member's page, the **Leave** tab shows one year: the paid leave month by month (from before, allowance,
your changes, used, left, and what goes on to the next month), the changes HR made and why, their leave and their medical leave. Pick another year at the
top. Open a line to go to it in the Leave or Medical Leave list. The Print, PDF and Excel buttons of the page take this tab.

## Medical leave

**Attendance & Leave**, **Medical Leave**. Medical leave has its own steps, apart from ordinary leave.

**On the site (timekeeper, on the phone).** Somebody is ill: press **Report medical leave**, pick who, the first and last day, and write what is wrong
or what the doctor said. **Take or pick a photo** of the medical certificate if there is one (you can add it later). Press **Send to HR**.
The screen works in English and Urdu, like the register. It needs a signal: medical leave is not kept on the phone.
Below, **Reported at your sites** shows every report with what HR decided and wrote. **Add photo** adds a certificate later; **Withdraw** takes back a
report HR has not decided yet. A timekeeper can never approve medical leave.

**In the office (HR).**
- HR is told under the bell when a site reports medical leave. The list shows the person, the days, whether they are paid, the note, who reported it
  (a phone mark when it came from the phone), and the certificate: press it to open the photo or PDF.
- **Comment** writes to whoever reported it, for example to ask for the certificate. They are told.
- **Approve** writes the medical leave mark on the register for every day that counts, also on locked days, replacing what was there (the log keeps it).
  **Refuse** with a comment. **Cancel** takes approved medical leave off the register again and puts back what it replaced.
- **Record medical leave** is for HR to enter it directly, with the certificate. If you may approve it, it counts at once.
- When a certificate is needed (the rule says after how many days), **Approve** waits until it is added. Where nobody else has to approve, adding the
  certificate approves it.
- On the register the timekeeper sees **On medical leave** and cannot change that line (the same rule as for leave). HR can.
- Leave and medical leave never overlap: cancel the leave first.
- **Register** is the medical leave register: for a period, each person's approved medical leaves and days, how many were paid and unpaid, how many
  also used up ordinary paid leave, and what is still to do (reports waiting for a decision, certificates missing). Days of a report count only once it
  is approved. It filters like the leave register: period, labor or staff, project, site, or a name typed in. Management, who may only look, see the list and the register too.
- When a day of approved medical leave is changed on the register, the people who approve medical leave at that site are told, as for leave.

The rules (**HR and payroll rules**, Medical leave): whether it is paid, in part, and how many days a year or a month; which year counts (the calendar
year, the financial year, or a year from the joining date); when a certificate is needed; the longest medical leave; whether it uses up ordinary paid
leave (then the leave balance counts those days); whether it needs approval. Days over the paid days of the year stay medical leave, but unpaid.

## Allowances, advances and one-off amounts

These are what a payroll adds to the wage or takes from it (see Labor payroll below).

**Allowances and deductions of a person.** On the person's page, panel **Allowances and deductions** (only for whoever may see wages).
**Add**: pick what it is (food allowance, mess charges …), the amount, and **How often**: *For every day paid* (the amount times the days the payroll
pays) or *Once a pay period*. Give the first day, and a last day if it stops. A new amount for something already set ends the old one the day before,
so the history stays. **End** gives a last day; the bin removes one entered by mistake. Only HR with the right to change wages may do this;
the HR officer sees it, the timekeeper does not. The list of allowances and deductions is under **Lists** (*Allowances and deductions*): each says
whether it is paid or taken, and whether it is for labor, staff or both.

**Advances.** **Payroll**, **Advances**, **Give an advance**: pick the person, the day, the amount, how it was paid, the reason, and how payroll takes it
back: *An amount each payroll*, *All at the next payroll*, or *In equal parts* (the last part takes what is left, so the parts add up exactly).
**Start taking it back from** waits a while before the first payroll takes anything. Each advance gets a number (AD-…).
A payroll never takes more than the payroll rules allow (*payroll.advances*, a share of the pay); what it cannot take stays owing, oldest advance first.
- **Paid back** records money brought back in cash; payroll then takes only what is left. Open the advance number to see everything that came back;
  a cash repayment entered by mistake can be taken back there.
- **Cancel** is only for an advance nothing came back from yet.
- The list shows what was given, what came back and what is still owing, with Print, PDF and Excel. HR at the site where the person works now also
  sees advances given at an earlier site, to recover them.

**One-off amounts.** **Payroll**, **Advances**, tab **One-off amounts**, or **Add amount** on the person's page (panel *Advances and one-off amounts*):
an amount paid to them or taken from them once, for the payroll of the day you give, with a reason (a bonus, a lost helmet …). An item from the list
is optional. Once a payroll has taken it, it cannot be removed: add an opposite amount instead.

## Labor payroll

**Payroll**, **Labor Payroll** lists the payrolls made, the newest period first: number, period, for which site, people, gross, net and status.
A red line under the status says how many problems hold it up. Filter by status, or type a number or a site name. Print, PDF, Excel and Email as on every list.
This is the pay of workers paid by the day. Monthly salaries of staff come under **Staff Payroll** (see below).

**New payroll**: give any day of the pay period (it starts at the last period that has ended, and shows the period it falls in, from the
*labor.schedule* rule), then whom it is for: **One site**, **A project** (all its sites) or **Whole company**. A payroll for a project or the
whole company needs the right to make payroll at every site in it. **Calculate** makes it and opens it. It has a number such as LP-S01-25-00001
(site code, financial year, running number); a project payroll uses the project code, a whole-company one ALL.

**Who is in it.** Each worker is paid once, in the payroll of the site they were at on their **last day** of the period (or their last day of
work, if they left). A worker who moved on 9 March is paid in the new site's payroll, but each day still counts for the site worked. Somebody
already in another payroll for those days is left out and named under *To look at*.

**The payroll page** shows the totals, then:
- **Holds the payroll up**: a working day with nothing entered for somebody, a day still a draft (see the rule below), or a worker with no wage.
  Put it right (**Open the register** goes to that day), then press **Calculate again**. Until these are gone the payroll cannot go for approval.
- **To look at**: overtime still waiting for approval (not paid until approved), a holiday mark on a working day, a worker whose deductions are more than
  the pay (*not covered*), or somebody left out because they are in another payroll.
- One row a worker: days paid, overtime hours, basic, overtime, allowances, gross, deductions, advances taken back, net. **Click the name** to see how it is
  worked out: each line (days worked × wage, paid holidays, leave, overtime hours × rate, each allowance, deduction, one-off amount and advance, the rounding),
  then each day with its site, mark, hours, wage and pay.

Each day uses the wage and the rules of that day: a wage or an overtime multiplier that changes on 8 March pays the first week at the old figure and the rest at
the new one. The payroll keeps its own copy of the days, the wages, the rules and the holidays it used.
**Calculate again** works everything out anew from today's attendance, wages, allowances and rules, as long as the payroll is not approved.
**Delete** removes a payroll that is not approved yet; you can make it again. A second payroll for the same site and period is refused: open the first one.

**Rule** *payroll.drafts*, "A day is still a draft (not submitted)": **It waits until the day is submitted** (the starting value: the draft holds the payroll up),
**It counts the day as entered**, or **It leaves the day out**; a day left out is shown so, unpaid, and paid later as an adjustment.

### From calculated to paid

| Status | What it means | Who moves it on |
|---|---|---|
| Calculated | Made, or calculated again | HR: **Send for approval** |
| Waiting for approval | Sent. Calculating it again puts it back to Calculated, to be sent again | An approver: **Approve** or **Send back** (with a note) |
| Under review | Sent back with a note; calculate again, then send it again | HR |
| Approved | Frozen: nobody can change its figures, not even directly in the database | **Finalize**, or **Take approval back** (with a note) |
| Finalized | Advances are recovered and one-off amounts used by it; this never changes again | Whoever pays: **Mark paid** |
| Paid | Every worker is marked paid | (**Take paid mark off** puts it back to Finalized) |
| Reversed | Taken back with a reason; it stays as it was, for the record | |

- **Approve** needs the *Approve payroll* right. The rule *own.payroll* says whether whoever prepared a payroll may approve it; when not, the page says
  "Someone else must approve it". The rule *payroll.steps* can skip sending: **It is approved at once** lets an approver approve a calculated payroll.
- A payroll that **holds up** (see above) or is **out of date** cannot be sent, approved or finalized. Out of date means attendance, wages, allowances or
  rules changed after it was calculated; a yellow line says so. Press **Calculate again** (an approved payroll: take the approval back first).
- **Mark paid** needs the *Mark payroll paid* right. Give the day paid (not in the future, not before the period), tick the workers, press **Mark paid**;
  or **All paid** for everybody not marked yet. Tick a paid worker and press **Take paid mark off** to undo it.
  The rule **Payroll**, *How is paying people recorded?* can change this to **the whole payroll at once**: no ticks, only **Mark the payroll paid**
  and **Take paid mark off** for everybody.
- **Steps** at the foot of the page lists who did what and when, with the notes.
- **Payroll**, **Payroll Approval** lists the payrolls waiting for a step: waiting for approval, not sent yet, approved (to finalize), finalized (to pay).

**Notifications.** Approvers hear when a payroll is sent; whoever prepared it hears when it is approved or sent back; whoever pays hears when it is finalized.

**After a payroll has paid a day** (approved, finalized or paid), these are refused for that day, with a message naming the payroll: a wage from a day it paid,
an allowance starting or ending inside it, a rule change from a day it paid, a public holiday on it, and opening that day's register again.
Start the change on the day after the period instead. An attendance correction, leave, medical leave or overtime approved afterwards *is* allowed:
the difference is worked out with that day's wage and rules, and paid or taken in the **next** payroll as a one-off amount
"Correction of payroll LP-…: dates" (it waits until that payroll is made). It cannot be deleted by hand; correcting the day again changes it.

**Reverse** (finalized or paid only; a paid one also needs the *Mark payroll paid* right) asks for a reason. The advances it recovered and the one-off
amounts it used are given back; what was already paid to each worker is taken in their next payroll for the period ("Already paid by payroll …, which
was reversed"). Then make a new payroll for the same period: it pays the right amount less what was paid.

### Wage register, wage slips and payment register

On a payroll's page, **Print** offers three papers; each has Print, PDF, Excel and Email. Until the payroll is finalized they say so, because the
figures can still change. A reversed payroll still prints, marked reversed, for the record.
- **Wage register**: every worker with father's name, designation, days, overtime hours, basic, overtime, allowances, gross, deductions, advances
  and net, a total line, a box for each worker's **signature or thumb**, and lines at the foot for who prepared, approved and paid it. It prints across the page.
- **Wage slips**: one slip a worker, **English and Urdu together** (the rule *Which language are the wage slips printed in?* can make them
  English only, or let whoever prints pick English or Urdu), two to an A4 page: company, slip number, name, father's name, employee number, CNIC,
  designation, site, pay period, days paid, every line of the pay with its Urdu name, gross, net to pay, the day it was paid and a box to sign.
  Slip numbers (such as WS-S01-25-00001) are given when the payroll is **finalized**, in employee number order, from the *Wage Slip* number
  format; they never change. Before that a slip shows "Draft" and no number. To print one worker's slip, click the name on the payroll page,
  then **Wage slip**.
- **Payment register**: every worker with CNIC, how they are paid (method, bank, account), net, the day marked paid and by whom, and a box to sign;
  the foot says how much is paid and how much is not yet. How workers are paid shows only to people with the *See wages* right.

## Staff payroll

**Payroll**, **Staff Payroll** works like Labor Payroll, for staff paid by the month. Everything above (who is in it, holds up, to look at,
calculate again, the steps from calculated to paid, approval, reversal, corrections paid in the next payroll) is the same. What differs:

- **New payroll**: give a day in the **salary month** (from the *staff.schedule* rule, "When does the salary month start?"), then one site,
  a project or the whole company. Its number is like SP-S01-25-00001.
- **The pay starts from the monthly salary** and takes off what is not paid, with the salary of one day:
  - absent days, unpaid leave, the unpaid half of a half day, unpaid medical leave, and unpaid holidays (when *staff.holidays* says a holiday is not paid);
  - **paid leave above the allowance** (*leave.monthly*, 4 days to start with) is unpaid, as the leave rules say.
  Overtime, allowances, deductions, one-off amounts and advances are added and taken as for labor.
- **Salary of one day** = salary ÷ the divisor of rule *staff.divisor*: **30** (the starting value), the days in the month, the working days in the month,
  or another number. A salary of 60,000 with 2 absent days and divisor 30: 60,000 − 2 × 2,000 = **56,000**.
- **Joining or leaving in the month** (rule *staff.partMonth*): salary × days employed ÷ days in the month (the starting value), or days employed × the
  salary of one day.
- **Rule** *staff.noSheet*, a working day with nothing entered: **It waits until the day is entered** (the starting value: the day holds the payroll up),
  or **It counts the day as present** (for Head Office staff whose attendance is not entered every day; only absences and leave are taken off).
- **Rule** *staff.betweenAbsences*, a holiday between two absent days: **No, the holiday stays paid** (the starting value), or **Yes, it is deducted too**.
- Click a name to see each line (salary, each day taken off with its rate) and each day.

**Papers**: the **Salary register**, **Payslips** (English and Urdu together unless the rule *Which language are the payslips of staff printed in?* says otherwise; numbered like PS-S01-25-00001 when the payroll is finalized) and the
**Payment register**, as for labor. **Payroll Approval** lists labor and staff payrolls together; **Payroll History** has a **Labor** and a **Staff** tab.

## Payroll History

**Payroll**, **Payroll History** lists the labor or staff payrolls, or **All** of them (pick at the top), that were finalized, paid or reversed, for the dates picked (three months to start with) and,
if you work at several sites, one project or one site. A payroll is listed when its period touches those dates. The total at the foot leaves out reversed payrolls.

**By site** sums finalized and paid payrolls whose period **ends** in those dates, one line per site, grouped by project, with a total: people,
days, overtime hours, basic, overtime, allowances, gross, deductions, advances, rounding (when there is some) and net. This is the summary for the
accountant: pick **All** for labor and staff together (a line for each at a site), then press **Excel**. The file has a line for each site (and payroll,
with All), each project's total, the labor and staff totals, and the grand total; its name says the dates.
- Each day's pay and overtime count at the **site worked** that day. A worker who moved during the period costs each site its days.
- Allowances, one-off amounts, deductions, advances and rounding count at the site that **paid** the worker.
- The lines add up to the payrolls' totals. Reversed payrolls are not counted. You see only the sites you may see payroll for.

## Compare with the old sheet

Before the program pays people for real, run one labor period and one staff month **both ways**: the old way, and here. Then open the
payroll here and press **Compare with the old sheet** (under the prints). Pick the old wage or salary sheet of the same people and period, as an
Excel file (.xlsx). Nothing is saved: the sheet is read on your computer and only shown beside the payroll.

- The sheet needs a row of headings with the **net pay** and the **employee number**, **CNIC** or **name**. Headings like *Emp No*, *Worker
  Name* and *Net Payable* are understood. When it also has **days**, **overtime hours**, **gross**, **deductions** or **advances**, they are
  used to say why a person differs. Rows with a person but no net pay are listed, and a Total row is passed over.
- People are matched by employee number, then CNIC, then name (a name only when it is on each side once).
- Each person gets **Same**, **Different**, **Not on the old sheet** or **Not in this payroll**, the old and new net, the difference (this payroll less
  the old sheet) and the reason: days paid, overtime hours, a different rate with the same days, deductions, advance recovery, or rounding.
- **Same up to** counts a small difference as the same (1 rupee to start with, as old sheets are often rounded to rupees). Make it 0 to see every paisa.
- **Different** and **On one side** show only what needs explaining. Print, PDF, Excel and Email keep the result with the payroll papers.
- Explain every difference before paying: correct the attendance or the rules and press **Calculate again**, or write down why the old sheet was wrong.

## Reports

**Reports** in the menu lists every report in one place, under Attendance, Payroll and Management. You see only the reports you may
open. **Filter this list** finds one by name; the search box at the top finds them too.

- Cards marked **On its own page** are registers kept with their work (the daily sheet, the monthly register, the leave and medical
  leave registers, pending attendance, the wage and salary registers, payslips, payroll by site and project, payroll history). They
  open there, with that page's own filters and Print, PDF and Excel.
- The others share the same filters: dates, site, project, **All / Labor / Staff**, and one person. Click a person's name to see only
  them; **Only …** at the top shows everyone again. At most a year at a time. Each has Print, PDF, Excel and Email.

| Report | What it shows |
|---|---|
| **Absent Employees** | Everyone marked absent, per day or per person (days absent). The date opens that site's sheet. |
| **Overtime Register** | Every day with overtime: hours, and whether it was approved, refused or still waits; per day or per person. |
| **Overtime Payments** | Overtime paid by finalized payroll: hours, rate, amount, and the payroll it was in. |
| **Salary Deductions** | Every deduction in finalized payroll: absence, charges, one-off amounts. |
| **Advance Recoveries** | Advances taken back by finalized payroll, per person and advance. |
| **Monthly Workforce Expenses** | Finalized payroll month by month: labor, staff salaries, overtime and the company total. |
| **Site Comparison**, **Daily Cost** | See their own sections below. |

The payroll reports count payrolls whose pay period **ends** in the dates, at the site that pays the person. Reversed payrolls are left
out. Absent Employees and the Overtime Register come from attendance as entered, also from sheets not yet sent.

## Daily cost

**Reports**, **Daily Cost** shows what each day of attendance costs, per site and project. It is an **estimate**, and says so on screen and
on paper: it is never added to payroll. What was really paid comes only from finalized payroll (**Payroll History**, **By site**).

- Pick the dates (at most 92 days at a time), a site or a project, and **All**, **Labor** or **Staff**.
- The figures at the top: people present (or days present, for more than one day), days absent, overtime hours, labor pay, overtime,
  staff pay and the estimated cost.
- **By site** has a line for each site and labor or staff, each project's total and the total. **By day** has a line for each day, with
  labor and staff apart. **Excel** has a line for each day, site and labor or staff.
- Each day costs what payroll would pay for it: the wage of that day, or the salary ÷ the staff divisor (*staff.divisor*), with
  approved overtime, counted at the site worked that day. Allowances, one-off amounts and advances are not in it.
- **Rule** *cost.days*: **What payroll would pay** (the starting value: present, paid leave, paid holidays and paid medical leave) or
  **Only days at work** (present or half day).
- **Rule** *cost.overtime*: **No, approved overtime only** (the starting value) or **Yes, waiting overtime counts too**. Refused overtime never counts.
- You see only the sites where you may see Reports.

## Site comparison

**Reports → Site Comparison** puts the sites side by side, a column for each month, from **finalized payroll** only (never an estimate).

- Pick the dates: whole months are counted. It opens on the last six months; at most 24 months at a time.
- Each month counts the payrolls whose pay period **ends** in it. The figure is pay less deductions; advances that were recovered still
  count, because they were paid out before. Days worked at a site count there; allowances and the rest at the site that pays the person.
  These are the same sums as **Payroll History → By site**.
- **Show** picks the figure: Total, Labor, Staff or Overtime. **Rows** shows each site (grouped by project, with a line per project)
  or one line per project.
- Print, PDF, Excel and Email are at the top. Excel has a row for each site and month, with labor, staff, overtime and total.

## Attendance history

**Attendance & Leave**, **Attendance History** looks back at what was entered. You see only your own sites, also the ones that are switched off by now.

- **Days** lists every sheet, the newest first: how many were present, absent or on leave, the overtime, who submitted it and when. Filter by
  project, site, dates, labor or staff, and by state: locked, drafts, late, or waiting for approval. The date opens the register of that day.
- **Month** shows everybody with one column for each day, and the totals at the end. The arrows change the month. **+2** under a mark is overtime
  in hours; refused overtime is left out. Pale marks come from a draft. A dot means not marked, a dash means not at this site. Press a mark to open that day.
- Press a name, or open a person and choose **Attendance**, to see one person's month with hours, overtime and notes.
- The month fits on one sheet of paper across. Excel has every day in its own column.

## Pending submissions

**Attendance & Leave**, **Pending Submissions** lists the days that need an attendance sheet and have no finished one.

- **Overdue:** the time to submit has passed. The timekeeper's name and phone number are beside it. **Still in time:** today, and other days that can wait.
  **Waits for approval:** the sheet is there, and HR must accept it.
- It also shows drafts, sheets that were opened again, and submitted sheets where somebody has no mark.
- **Open** goes to the register of that day.
- The list starts with the last 31 days. Change **From** and **To** for other days, at most three months at once. Days before the company's first
  attendance sheet are never missing.
- HR sees on **Home** how many sheets are overdue.

The rule **Which days need an attendance sheet?** decides what counts as missing. At the start: every day, except when everybody has a holiday.
If a site does not use the register yet, set **No day** for that site.

## Notifications

The bell at the top right shows how many notifications you have not read. Press it to see the latest; press one to open what it is about. It is
then marked read. **See all notifications** opens the whole list, where you can mark them read or unread, filter, print and export them.

| Notification | Who gets it |
|---|---|
| Attendance sheet overdue | The site's timekeepers, and the people who approve attendance there. Once per day, when the deadline has passed; it is marked read for everybody once the sheet is submitted |
| Attendance sheet submitted | The people who approve attendance at that site: only sheets that came in late or wait for approval, unless the company chooses otherwise |
| Late sheet accepted | Whoever submitted the sheet |
| Day opened again | Whoever submitted it, and the site's timekeepers |
| Correction asked | The people who approve attendance at that site |
| Correction decided | Whoever asked for it |
| Medical leave reported | The people who approve medical leave at that site, also when it needed no approval |
| Medical leave decided | Whoever reported it: approved, refused, or a comment from HR |
| Leave shortened on the register | The people who approve leave (or medical leave) at that site, when a day of approved leave was changed on the register |
| Payroll waiting for approval | The people who may approve payroll at its sites |
| Payroll approved or sent back | Whoever may make payroll at its sites |
| Payroll finalized | The people who may mark payroll paid at its sites |

- Nobody is told about what they did themselves, and nobody sees another person's notifications.
- **Timekeepers** are the people named as timekeeper on the site. If nobody is named, everybody who may enter its attendance and does not approve it.
- The words follow the language picked on this phone or computer, English or Urdu (see **English or Urdu** under Signing in).
- On **My profile**, under **Notifications**, switch off kinds you do not need. Only kinds your rights can bring are listed.
  When the company answers **No** to *May each person switch off kinds of notifications?*, this part is hidden and everyone gets every notification.
- If you lose access to a site, its notifications are hidden from you (they come back if the site does).
- The Super Administrator decides under **Company profile**, **Business rules**, **Notifications**: which submitted sheets HR hears about,
  who hears about overdue sheets (timekeepers and HR, only one of them, or nobody), and how many days notifications are kept (90 at the start).
- Notifications are not in backups: restoring a backup clears them.

## Public holidays

Under **Setup**, **Public Holidays** is the calendar of days off. Pick the year at the top.

- **Fill a year** offers Pakistan's usual holidays. Tick the ones your company gives, correct the dates and choose **Add**.
- Holidays that follow the moon show **Expected date**: the date is worked out and can be a day off. When the government announces it, open
  the holiday, correct the date and switch off **The date is only expected**.
- **Add holiday** is for one more, for the whole company, one project or one site.
- **Pay:** normally the pay rules decide. For one holiday you can say **Paid**, **Unpaid** or **A working day**, for labor and staff apart.
- **A site that works on a company holiday:** add a holiday for that site on the same date and pick **A working day**. The closest one
  counts: the site, then the project, then the company.
- The rule **A public holiday falls on the weekly holiday** says which of the two counts when they meet.

A holiday for the whole company needs the right **Change HR rules** at every site.

## Attendance statuses

**Attendance Statuses**, also under **Setup**, are the words a timekeeper picks from: Present, Half day, Absent and so on.

- Change the name, the Urdu name or the short mark, or add your own, such as "On training".
- **Meaning** decides about pay, together with the pay rules. "On training" with the meaning *Present* is paid like a day of work.
  The meaning cannot be changed later: switch the status off and add a new one.
- Each meaning needs one active status for labor and one for staff, so the last one cannot be switched off.
- A status that is used on a register cannot be deleted. Switch it off instead.

## The demo company and your own company

The **demo company** (Demo Construction) has made-up people, for training and trying things. Every page in it shows a yellow strip,
**Demo company: made-up people**, printed pages say so next to the company name, and its payroll cannot be marked paid. Real
attendance and pay go in your own company, which the platform owner makes under **Platform → Companies** (**Add company**): it
starts empty, with the starting rules, lists and attendance statuses, and its Super Administrator follows **Getting ready** on Home.
A server or a desktop set up for real use has no demo company at all. The platform owner sees a **Demo** badge in the company list,
and can change a company's **Kind** (live or demo) there.

**Platform settings**, **Demo and new companies** (platform owner):

- **How is a demo company marked?** **Mark and fence** (the default): the strip, the note on printouts, and no paid marks.
  **Strip only**: the strip and the note, but payroll can be marked paid, to show every step in training. **Nothing more**: it looks
  like a live company; only the Demo badge on the company list remains.
- **How does a new company start?** What **Add company** picks at first, under **How it starts**; each company can be given another way:
  **Empty, with "Getting ready" on Home** (the default); **Copy the setup of another company**: its lists (designations, departments,
  allowances and deductions, payment methods …), attendance statuses, number formats, company-wide rules in force today or later,
  company-wide public holidays from this year on, and the Super Administrator's settings and business rules. Never people, projects,
  sites, users, attendance or pay, and nothing set for one project, site or person. Copied rules say "Copied from …", by Platform support.
  Roles are the same built-in templates in every company, so there is nothing to copy. **Empty only**: no "Getting ready" list.

## Setting up the company

For the Super Administrator, under **Settings**:

- **Company profile:** name, address, and the sign-in rules (shortest password, lock after wrong tries).
- **Users:** who can sign in, the sites they work in, and what they may do there. Start from a ready-made role such as
  HR Manager or Timekeeper, then change any switch. **Also in new sites** gives them the same rights in every site added later.
- **HR and Payroll Rules**, **Which Rule Applies?**, **Public Holidays** and **Attendance Statuses:** see above.
- **Lists:** designations, departments, document types and payment methods.
- **Number formats:** how payrolls, payslips and transfers are numbered.
- **Backups:** **Back up now** saves a copy of the company's records. A copy is also made every day. Download one now and then and keep it
  on another computer. **Restore** replaces today's records with the copy: type the company code to confirm. A safety copy of today is made
  first, everyone else signs in again, and users added after the copy are switched off. Photos and documents are not inside the file you
  download: they are kept in the backup folder on the server and come back from there.
  The restore runs on the server: the page shows **Restoring…** until it ends, then what came back. A large company (2,000 people
  with a year of attendance) takes about two minutes. You may leave the page or close the browser: the restore goes on, and the page
  shows how it went when you open it again. Ask everyone to stop working until it ends. If it fails, nothing is changed.
- **Audit log:** who changed what, and when.

## The desktop version

The program also comes as a Windows app. Install it, then on the first start choose where the data is kept:

- **On the head-office server.** Type the server's address (ask whoever looks after it) and press **Test**. Nothing is kept on this
  computer; you sign in as on the web.
- **On this computer.** This computer keeps the data. Choose the data folder, the backup folder and, best, a **second backup folder**
  on another disk or a USB disk. Then fill in the **platform owner** (who looks after the installation), the **company** name and code
  (Tab fills a suggestion) and its **Super Administrator** (the company's first user). Press **Start**: the first start takes about a
  minute. Sign in as the Super Administrator and set up sites, people and rules; the company starts empty.

With **Let other computers on the network connect** on, other computers open the address shown in **Help → About** in a browser.
Closing the window keeps the program running in the tray, so they can keep working; right-click the tray icon to quit.
**File → Desktop settings** changes the folders or switches to the server later. To move to a server, back up the company here
and restore it on the server.

## For the platform owner

The platform owner looks after the installation, not a company's work. Their account, rights and log are their own: no company
sees them, and where a company record needs the author it says **Platform support**.

- **Platform → Companies:** **Add company** gives a company its name and code, its kind (**Live company** or **Demo company**),
  the Head Office and the first Super Administrator, the modules it uses and its own settings (currency, time zone, limits).
  **Suspended** stops everybody in it from signing in; nothing is deleted.
- **Platform settings:** the defaults for companies, and what holds for the whole installation: the **product name**, tagline and
  colour shown on every page and printout, the support phone, email and website, the footer on printouts, and the daily backup.
- **Themes:** the colour themes people can pick on their profile. Check a new one on a phone and in daylight before people use it.
- **Audit log:** everything the platform owner did, and every company's log.

## Backups of the whole installation

For the platform owner, under **Platform → Backups**:

- Every day at the time set in **Platform settings** (02:00 to begin with) the program saves a backup of each company and a copy of
  the whole database. Daily copies are kept for the days set there; copies made by hand stay until you delete them.
- **A second folder.** On the server, setup asks for a second folder that gets a copy of the same files after each daily run: another
  disk, a USB disk that stays plugged in, or a folder that OneDrive or Google Drive keeps in the cloud. Then a broken disk or a fire
  does not take the backups too. The page says where the copies go and, after each run, whether the copy worked. To add or change the
  folder, run the server setup again with the new folder (see the README in the server kit).
- **Restore one company** here as on the company's own Backups page; all its users sign in again.
- **The whole database** is put back by hand, on the server (README, "Restore the whole database").
