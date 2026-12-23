# Urdu words of the timekeeper screens and the wage slip

For an Urdu reader at the company to check. Each line gives the English, then the Urdu the program shows today.
Where the Urdu is right, leave the last column empty. Where it could be better, write the better Urdu there.
`{1}`, `{2}` and `{name}` stand for a name, a number or a date that the program fills in.

This list is made from the program itself (`pnpm --filter @wfp/web words`): 518 lines. Do not change it by hand; send the corrections back.

## Sign-in

*apps/web/src/lib/words.ts (LOGIN_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| userId | User ID | <span dir="rtl">یوزر آئی ڈی</span> | |
| password | Password | <span dir="rtl">پاس ورڈ</span> | |
| signIn | Sign in | <span dir="rtl">لاگ اِن کریں</span> | |
| signingIn | Signing in… | <span dir="rtl">لاگ اِن ہو رہا ہے…</span> | |
| back | Back | <span dir="rtl">واپس</span> | |
| phoneHelp | Open the authenticator app on your phone and type the six digits it shows. | <span dir="rtl">اپنے فون میں authenticator ایپ کھولیں اور اس میں دکھائے گئے چھ ہندسے لکھیں۔</span> | |
| recoveryHelp | Type one of the recovery codes you saved. Each works once. | <span dir="rtl">اپنے محفوظ کیے ہوئے ریکوری کوڈز میں سے ایک لکھیں۔ ہر کوڈ ایک بار چلتا ہے۔</span> | |
| phoneCode | Code from your phone | <span dir="rtl">فون والا کوڈ</span> | |
| recoveryCode | Recovery code | <span dir="rtl">ریکوری کوڈ</span> | |
| noPhone | I do not have my phone | <span dir="rtl">میرے پاس فون نہیں ہے</span> | |
| usePhone | Use my phone | <span dir="rtl">فون استعمال کریں</span> | |
| partOf | Part of | <span dir="rtl">کا حصہ</span> | |
| mobile | Mobile number | <span dir="rtl">موبائل نمبر</span> | |
| pin | PIN (6 digits) | <span dir="rtl">پن (چھ ہندسے)</span> | |
| withPin | Sign in with mobile number and PIN | <span dir="rtl">موبائل نمبر اور پن سے لاگ اِن کریں</span> | |
| withId | Sign in with User ID and password | <span dir="rtl">یوزر آئی ڈی اور پاس ورڈ سے لاگ اِن کریں</span> | |

## Menu, user menu, top bar

*apps/web/src/lib/words.ts (SHELL_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| home | Home | <span dir="rtl">ہوم</span> | |
| favourites | Favourites | <span dir="rtl">پسندیدہ</span> | |
| profile | My profile and theme | <span dir="rtl">میری پروفائل اور تھیم</span> | |
| notifications | Notifications | <span dir="rtl">اطلاعات</span> | |
| manual | User manual | <span dir="rtl">ہدایت نامہ</span> | |
| signOut | Sign out | <span dir="rtl">لاگ آؤٹ</span> | |
| language | Language | <span dir="rtl">زبان</span> | |
| back | Back | <span dir="rtl">واپس</span> | |
| openMenu | Open menu | <span dir="rtl">مینو کھولیں</span> | |
| allSites | All sites | <span dir="rtl">سب سائٹیں</span> | |
| workingSite | Working site | <span dir="rtl">کام کی سائٹ</span> | |
| workingSiteTip | Forms and lists start on this site | <span dir="rtl">فارم اور فہرستیں اسی سائٹ سے شروع ہوتی ہیں</span> | |
| today | Today, in the company's time zone | <span dir="rtl">آج، کمپنی کے وقت کے مطابق</span> | |
| search | Search anything: names, codes, pages… | <span dir="rtl">نام، کوڈ یا صفحہ تلاش کریں…</span> | |
| user | User | <span dir="rtl">صارف</span> | |
| owner | Super Administrator | <span dir="rtl">سپر ایڈمنسٹریٹر</span> | |
| addFavourite | Add to Favourites | <span dir="rtl">پسندیدہ میں شامل کریں</span> | |
| removeFavourite | Remove from Favourites | <span dir="rtl">پسندیدہ سے نکالیں</span> | |
| demo | Demo company: made-up people, for practice. Real attendance and pay go in your own company. | <span dir="rtl">نمونے کی کمپنی: فرضی لوگ، مشق کے لیے۔ اصل حاضری اور تنخواہ اپنی کمپنی میں درج کریں۔</span> | |
| addPage | Add {1} to Favourites | <span dir="rtl">{1} کو پسندیدہ میں شامل کریں</span> | |
| removePage | Remove {1} from Favourites | <span dir="rtl">{1} کو پسندیدہ سے نکالیں</span> | |

## Menu pages and groups

*apps/web/src/lib/words.ts (MENU_UR); the English names are in packages/shared/src/modules.ts*

| | English | اردو | Better Urdu |
|---|---|---|---|
| workforce | Workforce | <span dir="rtl">افرادی قوت</span> | |
| time | Attendance & Leave | <span dir="rtl">حاضری اور چھٹی</span> | |
| payroll | Payroll | <span dir="rtl">تنخواہیں</span> | |
| reports | Reports | <span dir="rtl">رپورٹیں</span> | |
| setup | Setup | <span dir="rtl">ترتیبات</span> | |
| /attendance/daily | Daily Attendance | <span dir="rtl">روزانہ حاضری</span> | |
| /attendance/history | Attendance History | <span dir="rtl">حاضری کا ریکارڈ</span> | |
| /attendance/pending | Pending Submissions | <span dir="rtl">باقی حاضری</span> | |
| /attendance/corrections | Corrections | <span dir="rtl">درستگیاں</span> | |
| /attendance/overtime | Overtime Approval | <span dir="rtl">اوور ٹائم کی منظوری</span> | |
| /employees/labor | Labor | <span dir="rtl">مزدور</span> | |
| /employees/staff | Staff | <span dir="rtl">عملہ</span> | |
| /employees/transfers | Site Transfers | <span dir="rtl">سائٹ تبادلے</span> | |
| /leave | Leave | <span dir="rtl">چھٹی</span> | |
| /medical-leave | Medical Leave | <span dir="rtl">بیماری کی چھٹی</span> | |
| /projects | Projects and Sites | <span dir="rtl">منصوبے اور سائٹیں</span> | |
| /reports | Reports | <span dir="rtl">رپورٹیں</span> | |
| /reports/daily-cost | Daily Cost | <span dir="rtl">روزانہ لاگت</span> | |
| /reports/site-comparison | Site Comparison | <span dir="rtl">سائٹوں کا موازنہ</span> | |
| /reports/monthly-expenses | Monthly Expenses | <span dir="rtl">ماہانہ اخراجات</span> | |
| /payroll/labor | Labor Payroll | <span dir="rtl">مزدوروں کی اجرت</span> | |
| /payroll/staff | Staff Payroll | <span dir="rtl">عملے کی تنخواہ</span> | |
| /payroll/approval | Payroll Approval | <span dir="rtl">تنخواہ کی منظوری</span> | |
| /payroll/history | Payroll History | <span dir="rtl">تنخواہوں کا ریکارڈ</span> | |
| /payroll/advances | Advances | <span dir="rtl">ایڈوانس</span> | |

## Home

*apps/web/src/lib/words.ts (HOME_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| hello | Hello, {1} | <span dir="rtl">السلام علیکم، {1}</span> | |
| noSites | You have no sites yet. Ask your administrator to give you access. | <span dir="rtl">ابھی آپ کو کوئی سائٹ نہیں دی گئی۔ اپنے ایڈمنسٹریٹر سے رسائی مانگیں۔</span> | |
| yourSite | Your site | <span dir="rtl">آپ کی سائٹ</span> | |
| yourSites | Your sites | <span dir="rtl">آپ کی سائٹیں</span> | |
| later | Still being built | <span dir="rtl">ابھی بن رہے ہیں</span> | |
| phase | Phase {1} | <span dir="rtl">مرحلہ {1}</span> | |
| overdue | {1} attendance sheets are overdue | <span dir="rtl">{1} حاضری شیٹ کا وقت گزر چکا ہے</span> | |
| transfers | {1} site transfers wait for your approval | <span dir="rtl">{1} سائٹ تبادلے آپ کی منظوری کے منتظر ہیں</span> | |
| rules | {1} rule changes wait for your approval | <span dir="rtl">{1} اصولوں کی تبدیلیاں آپ کی منظوری کی منتظر ہیں</span> | |

## Daily Attendance (the register)

*apps/web/src/lib/register-words.ts (WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| title | Daily Attendance | <span dir="rtl">روزانہ حاضری</span> | |
| labor | Labor | <span dir="rtl">مزدور</span> | |
| staff | Staff | <span dir="rtl">عملہ</span> | |
| site | Site | <span dir="rtl">سائٹ</span> | |
| date | Date | <span dir="rtl">تاریخ</span> | |
| before | Day before | <span dir="rtl">پچھلا دن</span> | |
| after | Day after | <span dir="rtl">اگلا دن</span> | |
| today | Today | <span dir="rtl">آج</span> | |
| find | Find a name or number | <span dir="rtl">نام یا نمبر تلاش کریں</span> | |
| days.1 | Sunday | <span dir="rtl">اتوار</span> | |
| days.2 | Monday | <span dir="rtl">پیر</span> | |
| days.3 | Tuesday | <span dir="rtl">منگل</span> | |
| days.4 | Wednesday | <span dir="rtl">بدھ</span> | |
| days.5 | Thursday | <span dir="rtl">جمعرات</span> | |
| days.6 | Friday | <span dir="rtl">جمعہ</span> | |
| days.7 | Saturday | <span dir="rtl">ہفتہ</span> | |
| all | All {1} | <span dir="rtl">سب {1}</span> | |
| rest | The rest {1} | <span dir="rtl">باقی سب {1}</span> | |
| setAll | Everybody is marked already. Change everyone to "{1}"? | <span dir="rtl">سب کی حاضری لگ چکی ہے۔ کیا سب کو "{1}" کر دیں؟</span> | |
| yes | Yes, change all | <span dir="rtl">جی ہاں، سب بدل دیں</span> | |
| cancel | Cancel | <span dir="rtl">رہنے دیں</span> | |
| other | Other | <span dir="rtl">دیگر</span> | |
| hours | Hours | <span dir="rtl">گھنٹے</span> | |
| overtime | Overtime | <span dir="rtl">اوور ٹائم</span> | |
| more | One hour more | <span dir="rtl">ایک گھنٹہ زیادہ</span> | |
| less | One hour less | <span dir="rtl">ایک گھنٹہ کم</span> | |
| note | Note | <span dir="rtl">نوٹ</span> | |
| addNote | Add a note | <span dir="rtl">نوٹ لکھیں</span> | |
| wage | Daily wage | <span dir="rtl">یومیہ اجرت</span> | |
| weekly | Weekly holiday | <span dir="rtl">ہفتہ وار چھٹی</span> | |
| everyoneOff | {1}. Mark who worked as present. | <span dir="rtl">{1}۔ جس نے کام کیا اسے حاضر لگائیں۔</span> | |
| missing | {1} people not marked | <span dir="rtl">{1} کی حاضری باقی ہے</span> | |
| onlyMissing | Not marked yet | <span dir="rtl">جن کی باقی ہے</span> | |
| everyone | Everyone | <span dir="rtl">سب</span> | |
| total | {1} people | <span dir="rtl">{1} افراد</span> | |
| overtimeSum | {1} h overtime | <span dir="rtl">اوور ٹائم {1} گھنٹے</span> | |
| save | Save draft | <span dir="rtl">محفوظ کریں</span> | |
| submit | Submit | <span dir="rtl">جمع کرائیں</span> | |
| saveChanges | Save changes | <span dir="rtl">تبدیلیاں محفوظ کریں</span> | |
| saving | Saving… | <span dir="rtl">محفوظ ہو رہا ہے…</span> | |
| saved | Saved. | <span dir="rtl">محفوظ ہو گیا۔</span> | |
| submitted | Submitted. | <span dir="rtl">حاضری جمع ہو گئی۔</span> | |
| discard | Undo changes | <span dir="rtl">تبدیلیاں واپس لیں</span> | |
| reload | Load it again | <span dir="rtl">دوبارہ کھولیں</span> | |
| stale | Someone else has changed this sheet. Load it again, then enter your changes again. | <span dir="rtl">کسی اور نے یہ حاضری بدل دی ہے۔ اسے دوبارہ کھولیں، پھر اپنی تبدیلیاں کریں۔</span> | |
| noSignal | No connection. Check the signal, then try again. | <span dir="rtl">انٹرنیٹ نہیں ہے۔ سگنل دیکھیں، پھر دوبارہ کوشش کریں۔</span> | |
| noSignalKept | No connection, so this is not saved yet. Your marks are still here: try again when there is a signal. | <span dir="rtl">انٹرنیٹ نہیں ہے، اس لیے ابھی محفوظ نہیں ہوا۔ آپ کی لگائی ہوئی حاضری یہیں ہے: سگنل آنے پر دوبارہ کوشش کریں۔</span> | |
| askSubmit | Submit the attendance of {1} people for {2}? | <span dir="rtl">{2} کی {1} افراد کی حاضری جمع کرائیں؟</span> | |
| thenLocked | After that only HR can open it again. | <span dir="rtl">اس کے بعد صرف ایچ آر اسے دوبارہ کھول سکتا ہے۔</span> | |
| thenHours | You can still change it for {1} hours. | <span dir="rtl">آپ {1} گھنٹے تک اسے بدل سکتے ہیں۔</span> | |
| thenApproval | You can still change it until HR approves it. | <span dir="rtl">ایچ آر کی منظوری تک آپ اسے بدل سکتے ہیں۔</span> | |
| unmarked | {1} people not marked yet. Mark everybody, then submit. | <span dir="rtl">{1} افراد کی حاضری باقی ہے۔ پہلے سب کی حاضری لگائیں، پھر جمع کرائیں۔</span> | |
| wrong | Please correct the lines marked in red. | <span dir="rtl">سرخ نشان والی لائنیں درست کریں۔</span> | |
| state.new | Not entered | <span dir="rtl">ابھی نہیں لگی</span> | |
| state.draft | Draft | <span dir="rtl">نامکمل</span> | |
| state.submitted | Submitted | <span dir="rtl">جمع شدہ</span> | |
| state.frozen | Locked | <span dir="rtl">بند</span> | |
| late | Late | <span dir="rtl">دیر سے</span> | |
| waiting | Waits for HR | <span dir="rtl">ایچ آر کی منظوری باقی</span> | |
| by | Submitted by {1}, {2}. | <span dir="rtl">{1} نے {2} پر جمع کرائی۔</span> | |
| approved | Approved by {1}. | <span dir="rtl">{1} نے منظور کی۔</span> | |
| until | Submit by {1}. | <span dir="rtl">{1} تک جمع کرائیں۔</span> | |
| locksAt | You can change it until {1}. | <span dir="rtl">آپ {1} تک اسے بدل سکتے ہیں۔</span> | |
| openUntilApproved | You can change it until HR approves it. | <span dir="rtl">ایچ آر کی منظوری تک آپ اسے بدل سکتے ہیں۔</span> | |
| askHr | If something is wrong, press Correct next to the name. | <span dir="rtl">اگر کچھ غلط ہے تو نام کے ساتھ "درست کریں" دبائیں۔</span> | |
| lateNow.allowed | The time to submit this day has passed. It will be marked late. | <span dir="rtl">اس دن کی حاضری کا وقت گزر چکا ہے۔ اس پر "دیر سے" لکھا جائے گا۔</span> | |
| lateNow.hr | The time to submit this day has passed. HR must accept it. | <span dir="rtl">اس دن کی حاضری کا وقت گزر چکا ہے۔ ایچ آر کی منظوری ضروری ہو گی۔</span> | |
| lateNow.refused | The time for the site to submit this day has passed. It will be marked late. | <span dir="rtl">سائٹ کے لیے اس دن کی حاضری کا وقت گزر چکا ہے۔ اس پر "دیر سے" لکھا جائے گا۔</span> | |
| reopened | HR opened this sheet again. Change it and submit it. | <span dir="rtl">ایچ آر نے یہ حاضری دوبارہ کھولی ہے۔ درست کر کے جمع کرائیں۔</span> | |
| closed.view | You can only look at attendance here. | <span dir="rtl">آپ یہاں حاضری صرف دیکھ سکتے ہیں۔</span> | |
| closed.future | This day has not come yet. | <span dir="rtl">یہ دن ابھی نہیں آیا۔</span> | |
| closed.siteOff | This site is switched off. | <span dir="rtl">یہ سائٹ بند ہے۔</span> | |
| closed.late | The time to submit this day has passed. Ask HR to enter it. | <span dir="rtl">اس دن کی حاضری کا وقت گزر چکا ہے۔ ایچ آر سے کہیں۔</span> | |
| closed.nobody | Nobody works at this site on this date. | <span dir="rtl">اس تاریخ کو اس سائٹ پر کوئی کام نہیں کرتا۔</span> | |
| ot.pending | waits for HR | <span dir="rtl">منظوری باقی</span> | |
| ot.approved | approved | <span dir="rtl">منظور</span> | |
| ot.refused | refused | <span dir="rtl">نامنظور</span> | |
| correct | Correct | <span dir="rtl">درست کریں</span> | |
| correctTitle | Correct this line | <span dir="rtl">حاضری درست کریں</span> | |
| correctWas | On the sheet | <span dir="rtl">اس وقت لکھا ہے</span> | |
| correctNone | Not marked | <span dir="rtl">حاضری نہیں لگی</span> | |
| correctReason | Why? | <span dir="rtl">وجہ؟</span> | |
| correctAsk | HR looks at it first. Until then the sheet stays as it is. | <span dir="rtl">پہلے ایچ آر اسے دیکھے گا۔ تب تک حاضری ویسی ہی رہے گی۔</span> | |
| correctSend | Send to HR | <span dir="rtl">ایچ آر کو بھیجیں</span> | |
| correctNow | Correct now | <span dir="rtl">ابھی درست کریں</span> | |
| correctSent | Sent to HR. | <span dir="rtl">ایچ آر کو بھیج دیا گیا۔</span> | |
| correctDone | Corrected. | <span dir="rtl">درست ہو گیا۔</span> | |
| correctPick | Pick what is right. | <span dir="rtl">صحیح حاضری چنیں۔</span> | |
| correctSame | Nothing is different yet. | <span dir="rtl">ابھی کچھ نہیں بدلا۔</span> | |
| correctWhy | Write why it must change. | <span dir="rtl">تبدیلی کی وجہ لکھیں۔</span> | |
| correctWaits | Correction waits for HR | <span dir="rtl">ایچ آر کی منظوری باقی</span> | |
| corrected | Corrected | <span dir="rtl">درست کی گئی</span> | |
| onLeave | On leave | <span dir="rtl">چھٹی پر</span> | |
| onLeaveFixed | On leave. HR can change it. | <span dir="rtl">چھٹی پر ہے۔ ایچ آر اسے بدل سکتا ہے۔</span> | |
| onMedical | On medical leave | <span dir="rtl">بیماری کی چھٹی پر</span> | |
| onMedicalFixed | On medical leave. HR can change it. | <span dir="rtl">بیماری کی چھٹی پر ہے۔ ایچ آر اسے بدل سکتا ہے۔</span> | |
| alsoUnsaved | Not saved yet: | <span dir="rtl">ابھی محفوظ نہیں:</span> | |
| stillToSend | Still to submit: | <span dir="rtl">ابھی جمع کرانی ہے:</span> | |
| allOfThem | See all | <span dir="rtl">سب دیکھیں</span> | |
| nobodyFound | No one found. | <span dir="rtl">کوئی نہیں ملا۔</span> | |
| loading | Loading… | <span dir="rtl">کھل رہا ہے…</span> | |
| keptCopy | No internet. This is the attendance the phone kept at {1}. What you enter is sent when there is a signal. | <span dir="rtl">انٹرنیٹ نہیں ہے۔ یہ وہ حاضری ہے جو فون میں {1} پر رکھی گئی تھی۔ جو آپ لگائیں گے وہ سگنل آنے پر بھیج دی جائے گی۔</span> | |
| notKept | No internet, and this day is not kept on the phone. Open it when there is a signal. | <span dir="rtl">انٹرنیٹ نہیں ہے، اور یہ دن فون میں موجود نہیں۔ سگنل آنے پر کھولیں۔</span> | |
| keptOnPhone | Saved on this phone. It is sent when there is a signal. | <span dir="rtl">فون میں محفوظ ہو گیا۔ سگنل آنے پر بھیج دیا جائے گا۔</span> | |
| submittedOnPhone | Submitted on this phone. It is sent when there is a signal. | <span dir="rtl">فون میں جمع ہو گئی۔ سگنل آنے پر بھیج دی جائے گی۔</span> | |
| notSent | Not sent yet | <span dir="rtl">ابھی نہیں بھیجی</span> | |
| submittedHere | Submitted on this phone | <span dir="rtl">فون میں جمع شدہ</span> | |
| waitingSheets | {1} sheets are not sent yet. | <span dir="rtl">{1} حاضری شیٹ ابھی نہیں بھیجی گئی۔</span> | |
| sendNow | Send now | <span dir="rtl">ابھی بھیجیں</span> | |
| sendingNow | Sending… | <span dir="rtl">بھیجی جا رہی ہے…</span> | |
| sentNote | Sent: {1}. | <span dir="rtl">بھیج دی گئی: {1}۔</span> | |
| toHr | {1}: sent to HR as a correction request. | <span dir="rtl">{1}: درستگی کی درخواست کے طور پر ایچ آر کو بھیج دی گئی۔</span> | |
| dropped | {1}: not entered, {2}. | <span dir="rtl">{1}: درج نہیں ہوئی، {2}۔</span> | |
| droppedWhy.notHere | not at this site on that day | <span dir="rtl">اس دن اس سائٹ پر نہیں تھا</span> | |
| droppedWhy.wrong | the mark is not allowed | <span dir="rtl">یہ حاضری نہیں لگ سکتی</span> | |
| droppedWhy.clash | someone else had changed it | <span dir="rtl">کسی اور نے اسے بدل دیا تھا</span> | |
| droppedWhy.locked | the sheet was locked | <span dir="rtl">حاضری بند ہو چکی تھی</span> | |
| droppedWhy.waits | a correction for this person already waits for HR | <span dir="rtl">اس فرد کی ایک درستگی پہلے ہی ایچ آر کے پاس ہے</span> | |
| droppedWhy.leave | on leave that day; HR can change it | <span dir="rtl">اس دن چھٹی پر تھا؛ ایچ آر اسے بدل سکتا ہے</span> | |
| notSubmittedNote | Not submitted: {1} people not marked yet. Mark them, then submit again. | <span dir="rtl">جمع نہیں ہوئی: {1} افراد کی حاضری باقی ہے۔ ان کی حاضری لگا کر دوبارہ جمع کرائیں۔</span> | |
| lateNote | It arrived after the time to submit, so it is marked late. | <span dir="rtl">یہ وقت گزرنے کے بعد پہنچی، اس لیے اس پر "دیر سے" لکھا گیا۔</span> | |
| problemNote | Could not be entered: {1}. | <span dir="rtl">درج نہیں ہو سکی: {1}۔</span> | |
| ok | OK | <span dir="rtl">ٹھیک ہے</span> | |
| signInFirst | Your sign-in has ended. Sign in again when there is a signal. Marks you already made still wait on this phone. | <span dir="rtl">آپ کا لاگ اِن ختم ہو گیا ہے۔ سگنل آنے پر دوبارہ لاگ اِن کریں۔ جو حاضری آپ لگا چکے ہیں وہ فون میں محفوظ ہے۔</span> | |
| othersWait | Marks of {1} also wait on this phone. Only they can send them, after they sign in. | <span dir="rtl">{1} کی لگائی ہوئی حاضری بھی اس فون میں بھیجنا باقی ہے۔ صرف وہی لاگ اِن کر کے اسے بھیج سکتے ہیں۔</span> | |
| signOutAsk | {1} sheets are not sent yet. If you sign out now, the marks stay on this phone and are sent after you sign in again. Sign out? | <span dir="rtl">{1} حاضری شیٹ ابھی نہیں بھیجی گئی۔ اگر آپ ابھی لاگ آؤٹ کریں تو یہ فون میں رہے گی اور دوبارہ لاگ اِن کرنے پر بھیج دی جائے گی۔ لاگ آؤٹ کریں؟</span> | |
| signOutYes | Sign out | <span dir="rtl">لاگ آؤٹ کریں</span> | |
| stay | Stay signed in | <span dir="rtl">لاگ اِن رہیں</span> | |
| loginWaits | Marks not sent yet wait on this phone for {1}. Sign in as them, where there is a signal, to send them. | <span dir="rtl">اس فون میں {1} کی حاضری بھیجنا باقی ہے۔ سگنل والی جگہ پر انہی کے نام سے لاگ اِن کریں تاکہ یہ بھیج دی جائے۔</span> | |
| problem.notNumber | Enter a number, like 8 or 1.5. | <span dir="rtl">نمبر لکھیں، جیسے 8 یا 1.5</span> | |
| problem.noHalf | A half day is not allowed here. | <span dir="rtl">یہاں آدھا دن نہیں لگ سکتا۔</span> | |
| problem.notAtWork | No hours for someone who was not at work. | <span dir="rtl">جو کام پر نہیں تھا اس کے گھنٹے نہیں ہوتے۔</span> | |
| problem.noHours | Enter the hours worked. | <span dir="rtl">کام کے گھنٹے لکھیں۔</span> | |
| problem.tooManyHours | A full day is {standard} hours. Enter the rest as overtime. | <span dir="rtl">پورا دن {standard} گھنٹے کا ہے۔ باقی اوور ٹائم میں لکھیں۔</span> | |
| problem.noOvertime | Overtime is not paid here. | <span dir="rtl">یہاں اوور ٹائم نہیں ملتا۔</span> | |
| problem.tooMuchOvertime | At most {overtime} hours of overtime. | <span dir="rtl">اوور ٹائم زیادہ سے زیادہ {overtime} گھنٹے۔</span> | |
| problem.longDay | A day has only 24 hours. | <span dir="rtl">دن میں صرف 24 گھنٹے ہیں۔</span> | |

## Attendance History, Pending, Corrections

*apps/web/src/lib/words.ts (LIST_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| site | Site | <span dir="rtl">سائٹ</span> | |
| allSites | All sites | <span dir="rtl">سب سائٹیں</span> | |
| project | Project | <span dir="rtl">منصوبہ</span> | |
| allProjects | All projects | <span dir="rtl">سب منصوبے</span> | |
| laborOrStaff | Labor or staff | <span dir="rtl">مزدور یا عملہ</span> | |
| both | Labor and staff | <span dir="rtl">مزدور اور عملہ</span> | |
| labor | Labor | <span dir="rtl">مزدور</span> | |
| staff | Staff | <span dir="rtl">عملہ</span> | |
| state | State | <span dir="rtl">حالت</span> | |
| from | From | <span dir="rtl">سے</span> | |
| to | To | <span dir="rtl">تک</span> | |
| date | Date | <span dir="rtl">تاریخ</span> | |
| who | Who | <span dir="rtl">کون</span> | |
| name | Name | <span dir="rtl">نام</span> | |
| overtime | Overtime | <span dir="rtl">اوور ٹائم</span> | |
| hours | {1} h | <span dir="rtl">{1} گھنٹے</span> | |
| today | Today | <span dir="rtl">آج</span> | |
| open | Open | <span dir="rtl">کھولیں</span> | |
| status | Status | <span dir="rtl">حالت</span> | |
| person | person | <span dir="rtl">فرد</span> | |
| people | people | <span dir="rtl">افراد</span> | |
| peopleCount | {1} people | <span dir="rtl">{1} افراد</span> | |
| sheet | sheet | <span dir="rtl">شیٹ</span> | |
| sheets | sheets | <span dir="rtl">شیٹیں</span> | |
| fromDate | from {1} | <span dir="rtl">{1} سے</span> | |
| toDate | to {1} | <span dir="rtl">{1} تک</span> | |
| history | Attendance History | <span dir="rtl">حاضری کا ریکارڈ</span> | |
| historySub | What was entered, day by day or a whole month by person. | <span dir="rtl">جو حاضری لگی، دن بہ دن، یا ہر فرد کا پورا مہینہ۔</span> | |
| show | Show | <span dir="rtl">دکھائیں</span> | |
| days | Days | <span dir="rtl">دن</span> | |
| month | Month | <span dir="rtl">مہینہ</span> | |
| states.all | All sheets | <span dir="rtl">سب شیٹیں</span> | |
| states.frozen | Locked | <span dir="rtl">بند</span> | |
| states.submitted | Submitted, not locked | <span dir="rtl">جمع شدہ، ابھی بند نہیں</span> | |
| states.draft | Drafts | <span dir="rtl">نامکمل</span> | |
| states.late | Submitted late | <span dir="rtl">دیر سے جمع</span> | |
| states.waiting | Waiting for approval | <span dir="rtl">منظوری باقی</span> | |
| sheetsTitle | Attendance sheets | <span dir="rtl">حاضری شیٹیں</span> | |
| marks | Marks | <span dir="rtl">حاضری</span> | |
| submittedBy | Submitted by | <span dir="rtl">جمع کرانے والا</span> | |
| corrected | {1} corrected | <span dir="rtl">{1} درست کی گئیں</span> | |
| otWaits | {1} h waits | <span dir="rtl">{1} گھنٹے منظوری باقی</span> | |
| late | Late | <span dir="rtl">دیر سے</span> | |
| waitsApproval | Waits for approval | <span dir="rtl">منظوری باقی</span> | |
| noneYet | No attendance has been entered yet. | <span dir="rtl">ابھی کوئی حاضری نہیں لگی۔</span> | |
| noSheets | No sheets match. | <span dir="rtl">کوئی شیٹ نہیں ملی۔</span> | |
| monthTitle | Attendance, {1}, {2} | <span dir="rtl">حاضری، {1}، {2}</span> | |
| present | Present | <span dir="rtl">حاضر</span> | |
| half | Half | <span dir="rtl">آدھا دن</span> | |
| absent | Absent | <span dir="rtl">غیر حاضر</span> | |
| leave | Leave | <span dir="rtl">چھٹی</span> | |
| holiday | Holiday | <span dir="rtl">تعطیل</span> | |
| otWaitsPlus | +{1} waits | <span dir="rtl">+{1} منظوری باقی</span> | |
| noOne | No one found. | <span dir="rtl">کوئی نہیں ملا۔</span> | |
| nobodyWorked | Nobody worked here in this month. | <span dir="rtl">اس مہینے یہاں کسی نے کام نہیں کیا۔</span> | |
| legendHelp | A number with + is overtime in hours. Pale marks are drafts. A dot means not marked, a dash not at this site. Press a mark to open that day. | <span dir="rtl">+ والا عدد اوور ٹائم کے گھنٹے ہیں۔ ہلکے رنگ والی حاضری نامکمل ہے۔ نقطے کا مطلب ہے حاضری نہیں لگی، لکیر کا مطلب ہے اس سائٹ پر نہیں تھا۔ وہ دن کھولنے کے لیے حاضری پر دبائیں۔</span> | |
| otPlus | + overtime in hours | <span dir="rtl">+ اوور ٹائم کے گھنٹے</span> | |
| notHere | not at this site | <span dir="rtl">اس سائٹ پر نہیں</span> | |
| notMarked | not marked | <span dir="rtl">حاضری نہیں لگی</span> | |
| toCome | to come | <span dir="rtl">ابھی آنا ہے</span> | |
| draftMark | (draft) | <span dir="rtl">(نامکمل)</span> | |
| monthBefore | Month before | <span dir="rtl">پچھلا مہینہ</span> | |
| monthAfter | Month after | <span dir="rtl">اگلا مہینہ</span> | |
| pending | Pending Submissions | <span dir="rtl">باقی حاضری</span> | |
| pendingSub | Days that need an attendance sheet and have no finished one. | <span dir="rtl">وہ دن جن کی حاضری شیٹ ابھی مکمل نہیں ہوئی۔</span> | |
| pendingTitle | Pending attendance | <span dir="rtl">باقی حاضری</span> | |
| everything | Everything pending | <span dir="rtl">سب باقی</span> | |
| due.overdue | Overdue | <span dir="rtl">وقت گزر گیا</span> | |
| due.open | Still in time | <span dir="rtl">ابھی وقت ہے</span> | |
| due.hr | Waits for approval | <span dir="rtl">منظوری باقی</span> | |
| missing | What is missing | <span dir="rtl">کیا باقی ہے</span> | |
| submitBy | Submit by | <span dir="rtl">کب تک جمع کرانی ہے</span> | |
| timekeeper | Timekeeper | <span dir="rtl">ٹائم کیپر</span> | |
| nobodyNamed | Nobody named | <span dir="rtl">کوئی مقرر نہیں</span> | |
| allIn | Nothing is missing. Every sheet of these days is in. | <span dir="rtl">کچھ باقی نہیں۔ ان دنوں کی سب شیٹیں آ چکی ہیں۔</span> | |
| nothingMatches | Nothing matches. | <span dir="rtl">کچھ نہیں ملا۔</span> | |
| openDay | Open {1}, {2}, {3} | <span dir="rtl">{1}، {2}، {3} کھولیں</span> | |
| corrections | Corrections | <span dir="rtl">درستگیاں</span> | |
| correctionsTitle | Attendance corrections | <span dir="rtl">حاضری کی درستگیاں</span> | |
| correctionsSub | Changes to days that are already locked, and marks from a phone without internet that met another change. To ask for one, open the day in | <span dir="rtl">بند ہو چکے دنوں کی تبدیلیاں، اور بغیر انٹرنیٹ فون سے آئی وہ حاضری جو کسی اور تبدیلی سے ٹکرا گئی۔ درستگی مانگنے کے لیے وہ دن</span> | |
| correctionsSub2 | and press Correct. | <span dir="rtl">میں کھولیں اور "درست کریں" دبائیں۔</span> | |
| daily | Daily Attendance | <span dir="rtl">روزانہ حاضری</span> | |
| show2.all | All corrections | <span dir="rtl">سب درستگیاں</span> | |
| show2.pending | Waiting for approval | <span dir="rtl">منظوری باقی</span> | |
| show2.approved | Corrected | <span dir="rtl">درست کی گئیں</span> | |
| show2.refused | Refused | <span dir="rtl">نامنظور</span> | |
| show2.cancelled | Withdrawn | <span dir="rtl">واپس لے لی گئیں</span> | |
| was | Was | <span dir="rtl">پہلے تھا</span> | |
| shouldBe | Should be | <span dir="rtl">ہونا چاہیے</span> | |
| reason | Reason | <span dir="rtl">وجہ</span> | |
| askedBy | Asked by | <span dir="rtl">کس نے مانگی</span> | |
| fromPhone | from a phone without internet | <span dir="rtl">بغیر انٹرنیٹ فون سے</span> | |
| sameDecider | asked and approved by the same person | <span dir="rtl">ایک ہی فرد نے مانگی اور منظور کی</span> | |
| decidedBy | by {1} | <span dir="rtl">{1} نے</span> | |
| someoneElse | Someone else must approve it | <span dir="rtl">اسے کوئی اور منظور کرے گا</span> | |
| approve | Approve | <span dir="rtl">منظور کریں</span> | |
| refuse | Refuse | <span dir="rtl">نامنظور کریں</span> | |
| withdraw | Withdraw | <span dir="rtl">واپس لیں</span> | |
| pickNone | Pick none | <span dir="rtl">کوئی نہ چنیں</span> | |
| pickAll | Pick all waiting | <span dir="rtl">سب باقی چنیں</span> | |
| approvePicked | Approve {1} picked | <span dir="rtl">{1} چنی ہوئی منظور کریں</span> | |
| pick | Pick {1} | <span dir="rtl">{1} چنیں</span> | |
| noCorrections | No corrections yet. | <span dir="rtl">ابھی کوئی درستگی نہیں۔</span> | |
| noCorrectionsMatch | No corrections match. | <span dir="rtl">کوئی درستگی نہیں ملی۔</span> | |
| correction | correction | <span dir="rtl">درستگی</span> | |
| correctionsMany | corrections | <span dir="rtl">درستگیاں</span> | |
| askWithdraw | Withdraw the request for {1} on {2}? | <span dir="rtl">{2} کو {1} کی درخواست واپس لیں؟</span> | |
| withdrawn | Withdrawn. | <span dir="rtl">واپس لے لی گئی۔</span> | |

## Notifications page

*apps/web/src/lib/words.ts (NOTE_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| title | Notifications | <span dir="rtl">اطلاعات</span> | |
| unread | {1} unread | <span dir="rtl">{1} نہیں پڑھی گئیں</span> | |
| allRead | All read | <span dir="rtl">سب پڑھ لی گئیں</span> | |
| markAllRead | Mark all read | <span dir="rtl">سب کو پڑھا ہوا کریں</span> | |
| show | Show | <span dir="rtl">دکھائیں</span> | |
| all | All | <span dir="rtl">سب</span> | |
| unreadOnly | Unread | <span dir="rtl">نہیں پڑھی گئیں</span> | |
| choose | Choose what you get | <span dir="rtl">کون سی اطلاعات ملیں، چنیں</span> | |
| notification | Notification | <span dir="rtl">اطلاع</span> | |
| when | When | <span dir="rtl">کب</span> | |
| state | State | <span dir="rtl">حالت</span> | |
| read | Read | <span dir="rtl">پڑھ لی</span> | |
| unreadBadge | Unread | <span dir="rtl">نہیں پڑھی</span> | |
| open | Open | <span dir="rtl">کھولیں</span> | |
| markRead | Mark read | <span dir="rtl">پڑھا ہوا کریں</span> | |
| markUnread | Mark unread | <span dir="rtl">نہ پڑھا ہوا کریں</span> | |
| nothingMatches | Nothing matches. | <span dir="rtl">کچھ نہیں ملا۔</span> | |
| nothingUnread | Nothing unread. | <span dir="rtl">کوئی بغیر پڑھی اطلاع نہیں۔</span> | |
| none | No notifications yet. They come when something needs your attention. | <span dir="rtl">ابھی کوئی اطلاع نہیں۔ جب کسی چیز پر آپ کی توجہ چاہیے ہو گی تو اطلاع آئے گی۔</span> | |
| one | notification | <span dir="rtl">اطلاع</span> | |
| many | notifications | <span dir="rtl">اطلاعات</span> | |
| printAll | All | <span dir="rtl">سب</span> | |
| printUnread | Unread only | <span dir="rtl">صرف نہیں پڑھی گئیں</span> | |

## Medical leave (the phone screen)

*apps/web/src/lib/medical.ts (MEDICAL_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| title | Medical leave | <span dir="rtl">بیماری کی چھٹی</span> | |
| intro | Somebody is ill? Report it here. HR decides; it then goes on the register. | <span dir="rtl">کوئی بیمار ہے؟ یہاں اطلاع دیں۔ ایچ آر فیصلہ کرے گا، پھر یہ حاضری رجسٹر میں آ جائے گی۔</span> | |
| report | Report medical leave | <span dir="rtl">بیماری کی چھٹی کی اطلاع دیں</span> | |
| site | Site | <span dir="rtl">سائٹ</span> | |
| who | Who is ill? | <span dir="rtl">کون بیمار ہے؟</span> | |
| find | Find a name or number | <span dir="rtl">نام یا نمبر تلاش کریں</span> | |
| other | Pick someone else | <span dir="rtl">کسی اور کو چنیں</span> | |
| nobody | No one found. | <span dir="rtl">کوئی نہیں ملا۔</span> | |
| from | First day | <span dir="rtl">پہلا دن</span> | |
| to | Last day | <span dir="rtl">آخری دن</span> | |
| note | What is wrong? What did the doctor say? | <span dir="rtl">کیا تکلیف ہے؟ ڈاکٹر نے کیا کہا؟</span> | |
| photo | Photo of the medical certificate | <span dir="rtl">میڈیکل سرٹیفکیٹ کی تصویر</span> | |
| photoHint | If there is one. You can also add it later. | <span dir="rtl">اگر ہو۔ آپ اسے بعد میں بھی لگا سکتے ہیں۔</span> | |
| takePhoto | Take or pick a photo | <span dir="rtl">تصویر لیں یا چنیں</span> | |
| changePhoto | Another photo | <span dir="rtl">دوسری تصویر</span> | |
| send | Send to HR | <span dir="rtl">ایچ آر کو بھیجیں</span> | |
| sending | Sending… | <span dir="rtl">بھیجا جا رہا ہے…</span> | |
| back | Back | <span dir="rtl">واپس</span> | |
| counted | {1} days of medical leave. | <span dir="rtl">{1} دن کی بیماری کی چھٹی۔</span> | |
| paid | {1} days paid. | <span dir="rtl">{1} دن تنخواہ کے ساتھ۔</span> | |
| unpaid | Not paid. | <span dir="rtl">بغیر تنخواہ۔</span> | |
| needed | A medical certificate is needed. Add the photo now or later; HR can only approve it then. | <span dir="rtl">میڈیکل سرٹیفکیٹ ضروری ہے۔ تصویر ابھی یا بعد میں لگائیں؛ اس کے بعد ہی ایچ آر منظور کر سکتا ہے۔</span> | |
| pickWho | Pick who is ill. | <span dir="rtl">چنیں کہ کون بیمار ہے۔</span> | |
| pickDays | Pick the first and last day. | <span dir="rtl">پہلا اور آخری دن چنیں۔</span> | |
| writeNote | Write what is wrong. | <span dir="rtl">لکھیں کہ کیا تکلیف ہے۔</span> | |
| sent | Sent to HR. | <span dir="rtl">ایچ آر کو بھیج دیا گیا۔</span> | |
| sentOnRegister | Sent. It is on the register. | <span dir="rtl">بھیج دیا گیا۔ یہ رجسٹر میں آ گئی ہے۔</span> | |
| photoSent | Photo added. | <span dir="rtl">تصویر لگ گئی۔</span> | |
| photoFailed | The report is sent, but the photo was not. Add it again from the list below. | <span dir="rtl">اطلاع چلی گئی، مگر تصویر نہیں گئی۔ نیچے کی فہرست سے دوبارہ لگائیں۔</span> | |
| yours | Reported at your sites | <span dir="rtl">آپ کی سائٹوں کی اطلاعات</span> | |
| none | Nothing reported yet. | <span dir="rtl">ابھی کوئی اطلاع نہیں۔</span> | |
| certificate | Certificate | <span dir="rtl">سرٹیفکیٹ</span> | |
| added | Added | <span dir="rtl">لگ گیا</span> | |
| missing | Needed: add the photo | <span dir="rtl">ضروری: تصویر لگائیں</span> | |
| addPhoto | Add photo | <span dir="rtl">تصویر لگائیں</span> | |
| look | Look | <span dir="rtl">دیکھیں</span> | |
| comment | HR | <span dir="rtl">ایچ آر</span> | |
| reportedBy | Reported by {1} | <span dir="rtl">اطلاع: {1}</span> | |
| withdraw | Withdraw | <span dir="rtl">واپس لیں</span> | |
| askWithdraw | Withdraw this report? | <span dir="rtl">یہ اطلاع واپس لیں؟</span> | |
| yes | Yes, withdraw | <span dir="rtl">ہاں، واپس لیں</span> | |
| withdrawn | Withdrawn. | <span dir="rtl">واپس لے لی گئی۔</span> | |
| noSignal | No connection. Medical leave needs a signal: try again when there is one. | <span dir="rtl">رابطہ نہیں ہے۔ بیماری کی چھٹی کے لیے سگنل ضروری ہے: سگنل آنے پر دوبارہ کوشش کریں۔</span> | |

## Lists: filter, pages, print buttons

*apps/web/src/lib/words.ts (UI_WORDS)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| filter | Filter this list | <span dir="rtl">اس فہرست میں تلاش کریں</span> | |
| loading | Loading… | <span dir="rtl">کھل رہا ہے…</span> | |
| nothing | Nothing here yet. | <span dir="rtl">ابھی یہاں کچھ نہیں۔</span> | |
| wrong | Something went wrong. | <span dir="rtl">کچھ غلط ہو گیا۔</span> | |
| previous | Previous | <span dir="rtl">پچھلا صفحہ</span> | |
| next | Next | <span dir="rtl">اگلا صفحہ</span> | |
| pageOf | page {1} of {2} | <span dir="rtl">صفحہ {1} (کل {2})</span> | |
| filtered | Filter: {1} | <span dir="rtl">تلاش: {1}</span> | |
| print | Print | <span dir="rtl">پرنٹ</span> | |
| printTip | Print (Ctrl+P) | <span dir="rtl">پرنٹ کریں (Ctrl+P)</span> | |
| pdfTip | Download as a PDF file | <span dir="rtl">PDF فائل ڈاؤن لوڈ کریں</span> | |
| excelTip | Download as an Excel file | <span dir="rtl">Excel فائل ڈاؤن لوڈ کریں</span> | |
| email | Email | <span dir="rtl">ای میل</span> | |
| emailTip | Send the PDF by email | <span dir="rtl">PDF ای میل سے بھیجیں</span> | |
| exportGroup | Print and export | <span dir="rtl">پرنٹ اور فائل</span> | |
| making | Making… | <span dir="rtl">بن رہی ہے…</span> | |
| ok | OK | <span dir="rtl">ٹھیک ہے</span> | |
| cancel | Cancel | <span dir="rtl">رہنے دیں</span> | |

## States, counts, months and days

*apps/web/src/lib/attendance.ts*

| | English | اردو | Better Urdu |
|---|---|---|---|
| sheet.draft | Draft | <span dir="rtl">نامکمل</span> | |
| sheet.submitted | Submitted | <span dir="rtl">جمع شدہ</span> | |
| sheet.frozen | Locked | <span dir="rtl">بند</span> | |
| correction.pending | Waiting | <span dir="rtl">منظوری باقی</span> | |
| correction.approved | Corrected | <span dir="rtl">درست کی گئی</span> | |
| correction.refused | Refused | <span dir="rtl">نامنظور</span> | |
| correction.cancelled | Withdrawn | <span dir="rtl">واپس لے لی</span> | |
| medical.pending | Waiting | <span dir="rtl">ایچ آر کی منظوری باقی</span> | |
| medical.approved | Approved | <span dir="rtl">منظور</span> | |
| medical.refused | Refused | <span dir="rtl">نامنظور</span> | |
| medical.cancelled | Cancelled | <span dir="rtl">منسوخ</span> | |
| overtime.pending | Waiting | <span dir="rtl">منظوری باقی</span> | |
| overtime.approved | Approved | <span dir="rtl">منظور</span> | |
| overtime.refused | Refused | <span dir="rtl">نامنظور</span> | |
| counts | 8 present, 1 half day, 2 absent, 1 on leave, 1 holiday | <span dir="rtl">8 حاضر، 1 آدھا دن، 2 غیر حاضر، 1 چھٹی پر، 1 تعطیل</span> | |
| mark | Half day, 4 h, overtime 1 h | <span dir="rtl">آدھا دن، 4 گھنٹے، اوور ٹائم 1 گھنٹے</span> | |
| notMarked | Not marked | <span dir="rtl">حاضری نہیں لگی</span> | |
| pending.new | Not entered | <span dir="rtl">ابھی نہیں لگی</span> | |
| pending.draft | Draft, 9 of 12 marked | <span dir="rtl">نامکمل، 12 میں سے 9 کی حاضری لگی</span> | |
| pending.reopened | Opened again, not submitted yet | <span dir="rtl">دوبارہ کھولی گئی، ابھی جمع نہیں ہوئی</span> | |
| pending.waiting | Submitted, waits for approval | <span dir="rtl">جمع شدہ، ایچ آر کی منظوری باقی</span> | |
| pending.people | Submitted, 3 not marked | <span dir="rtl">جمع شدہ، 3 کی حاضری باقی</span> | |
| month.1 | January 2026 | <span dir="rtl">جنوری 2026</span> | |
| month.2 | February 2026 | <span dir="rtl">فروری 2026</span> | |
| month.3 | March 2026 | <span dir="rtl">مارچ 2026</span> | |
| month.4 | April 2026 | <span dir="rtl">اپریل 2026</span> | |
| month.5 | May 2026 | <span dir="rtl">مئی 2026</span> | |
| month.6 | June 2026 | <span dir="rtl">جون 2026</span> | |
| month.7 | July 2026 | <span dir="rtl">جولائی 2026</span> | |
| month.8 | August 2026 | <span dir="rtl">اگست 2026</span> | |
| month.9 | September 2026 | <span dir="rtl">ستمبر 2026</span> | |
| month.10 | October 2026 | <span dir="rtl">اکتوبر 2026</span> | |
| month.11 | November 2026 | <span dir="rtl">نومبر 2026</span> | |
| month.12 | December 2026 | <span dir="rtl">دسمبر 2026</span> | |
| day.1 | Sunday | <span dir="rtl">اتوار</span> | |
| day.2 | Monday | <span dir="rtl">پیر</span> | |
| day.3 | Tuesday | <span dir="rtl">منگل</span> | |
| day.4 | Wednesday | <span dir="rtl">بدھ</span> | |
| day.5 | Thursday | <span dir="rtl">جمعرات</span> | |
| day.6 | Friday | <span dir="rtl">جمعہ</span> | |
| day.7 | Saturday | <span dir="rtl">ہفتہ</span> | |

## Wage slip and payslip (printed in English and Urdu together; payslip lines are only where the payslip differs)

*apps/web/src/lib/slip-words.ts*

| | English | اردو | Better Urdu |
|---|---|---|---|
| title | Wage slip | <span dir="rtl">اجرت کی پرچی</span> | |
| draft | Draft: this payroll is not finalized yet | <span dir="rtl">مسودہ: یہ اجرت ابھی حتمی نہیں ہوئی</span> | |
| reversed | Reversed: this payroll was taken back | <span dir="rtl">منسوخ: یہ اجرت واپس لے لی گئی</span> | |
| number | Slip number | <span dir="rtl">پرچی نمبر</span> | |
| period | Pay period | <span dir="rtl">اجرت کی مدت</span> | |
| name | Name | <span dir="rtl">نام</span> | |
| father | Father's name | <span dir="rtl">والد کا نام</span> | |
| employee | Employee number | <span dir="rtl">ملازم نمبر</span> | |
| designation | Designation | <span dir="rtl">عہدہ</span> | |
| site | Site | <span dir="rtl">سائٹ</span> | |
| cnic | CNIC | <span dir="rtl">شناختی کارڈ</span> | |
| daysPaid | Days paid | <span dir="rtl">ادا شدہ دن</span> | |
| overtimeHours | Overtime hours | <span dir="rtl">اوور ٹائم کے گھنٹے</span> | |
| line | Line | <span dir="rtl">تفصیل</span> | |
| quantity | Quantity | <span dir="rtl">تعداد</span> | |
| rate | Rate | <span dir="rtl">شرح</span> | |
| amount | Amount | <span dir="rtl">رقم</span> | |
| gross | Gross wages | <span dir="rtl">کل اجرت</span> | |
| net | Net to pay | <span dir="rtl">قابلِ ادائیگی رقم</span> | |
| paidOn | Paid on | <span dir="rtl">ادائیگی کی تاریخ</span> | |
| notPaid | Not paid yet | <span dir="rtl">ابھی ادا نہیں ہوئی</span> | |
| sign | Signature or thumb | <span dir="rtl">دستخط یا انگوٹھا</span> | |
| payslip.title | Payslip | <span dir="rtl">تنخواہ کی پرچی</span> | |
| payslip.draft | Draft: this payroll is not finalized yet | <span dir="rtl">مسودہ: یہ تنخواہ ابھی حتمی نہیں ہوئی</span> | |
| payslip.reversed | Reversed: this payroll was taken back | <span dir="rtl">منسوخ: یہ تنخواہ واپس لے لی گئی</span> | |
| payslip.period | Salary month | <span dir="rtl">تنخواہ کا مہینہ</span> | |
| payslip.gross | Gross salary | <span dir="rtl">کل تنخواہ</span> | |
| payslip.sign | Signature | <span dir="rtl">دستخط</span> | |
| line.days | days | <span dir="rtl">کام کے دن</span> | |
| line.holidays | holidays | <span dir="rtl">تنخواہ والی چھٹیاں</span> | |
| line.leave | leave | <span dir="rtl">تنخواہ والی رخصت</span> | |
| line.medical | medical | <span dir="rtl">طبی رخصت</span> | |
| line.holidayWork | holidayWork | <span dir="rtl">چھٹی کے دن کام</span> | |
| line.overtime | overtime | <span dir="rtl">اوور ٹائم</span> | |
| line.allowance | allowance | <span dir="rtl">الاؤنس</span> | |
| line.deduction | deduction | <span dir="rtl">کٹوتی</span> | |
| line.adjustment | adjustment | <span dir="rtl">دیگر رقم</span> | |
| line.advance | advance | <span dir="rtl">ایڈوانس کی واپسی</span> | |
| line.rounding | rounding | <span dir="rtl">رقم پوری کرنا</span> | |
| line.salary | salary | <span dir="rtl">تنخواہ</span> | |
| line.absence | absence | <span dir="rtl">غیر حاضری کے دن</span> | |
| line.unpaidLeave | unpaidLeave | <span dir="rtl">بلا تنخواہ رخصت</span> | |
| line.extraLeave | extraLeave | <span dir="rtl">حد سے زیادہ رخصت</span> | |
| line.half | half | <span dir="rtl">آدھے دن کا بلا تنخواہ حصہ</span> | |
| line.unpaidMedical | unpaidMedical | <span dir="rtl">بلا تنخواہ طبی رخصت</span> | |
| line.unpaidHolidays | unpaidHolidays | <span dir="rtl">بلا تنخواہ چھٹیاں</span> | |

## Attendance statuses (the starting list; each company can change them under Attendance Statuses)

*packages/shared/src/attendance.ts (DEFAULT_STATUSES)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| P | Present | <span dir="rtl">حاضر</span> | |
| HD | Half day | <span dir="rtl">آدھا دن</span> | |
| A | Absent | <span dir="rtl">غیر حاضر</span> | |
| PL | Paid leave | <span dir="rtl">تنخواہ کے ساتھ چھٹی</span> | |
| UL | Unpaid leave | <span dir="rtl">بغیر تنخواہ چھٹی</span> | |
| ML | Medical leave | <span dir="rtl">بیماری کی چھٹی</span> | |
| H | Holiday | <span dir="rtl">تعطیل</span> | |

## Notifications

*packages/shared/src/notifications.ts (notificationText)*

| | English | اردو | Better Urdu |
|---|---|---|---|
| attendance.overdue (title) | Attendance sheet overdue | <span dir="rtl">حاضری شیٹ کا وقت گزر گیا</span> | |
| attendance.overdue (text) | {site}, labor, 2026-12-22: not submitted yet. It was due {deadline} . | <span dir="rtl">{site}، مزدور، 2026-12-22: ابھی جمع نہیں ہوئی۔ آخری وقت {deadline}  تھا۔</span> | |
| attendance.submitted (title) | Attendance sheet waits for you | <span dir="rtl">حاضری شیٹ آپ کی منظوری کی منتظر</span> | |
| attendance.submitted (text) | {site}, labor, 2026-12-22: submitted by {by}, after the deadline. Approve it, or open it again. | <span dir="rtl">{site}، مزدور، 2026-12-22: {by} نے جمع کرائی۔ منظور کریں یا دوبارہ کھولیں۔</span> | |
| attendance.accepted (title) | Late sheet accepted | <span dir="rtl">دیر سے آئی شیٹ منظور</span> | |
| attendance.accepted (text) | {site}, labor, 2026-12-22: accepted by {by}. | <span dir="rtl">{site}، مزدور، 2026-12-22: {by} نے منظور کر لی۔</span> | |
| attendance.reopened (title) | Day opened again | <span dir="rtl">دن دوبارہ کھل گیا</span> | |
| attendance.reopened (text) | {site}, labor, 2026-12-22: opened again by {by}. Reason: {reason}. Change it and submit it again. | <span dir="rtl">{site}، مزدور، 2026-12-22: {by} نے دوبارہ کھولا۔ وجہ: {reason}۔ درست کر کے دوبارہ جمع کرائیں۔</span> | |
| correction.asked (title) | Correction asked | <span dir="rtl">درستگی کی درخواست</span> | |
| correction.asked (text) | {employee}, {site}, labor, 2026-12-22: asked by {by}. | <span dir="rtl">{employee}، {site}، مزدور، 2026-12-22: {by} نے درخواست کی۔</span> | |
| correction.decided (title) | Correction approved | <span dir="rtl">درستگی منظور</span> | |
| correction.decided (text) | {employee}, {site}, labor, 2026-12-22: approved by {by}. Note: {note}. | <span dir="rtl">{employee}، {site}، مزدور، 2026-12-22: {by} نے منظور کی۔ نوٹ: {note}۔</span> | |
| medical.reported (title) | Medical leave waits for you | <span dir="rtl">بیماری کی چھٹی آپ کی منظوری کی منتظر</span> | |
| medical.reported (text) | {employee}, {site}, 2026-12-22 to {to}: reported by {by}. Note: {note}. | <span dir="rtl">{employee}، {site}، 2026-12-22 سے {to} تک: {by} نے اطلاع دی۔ نوٹ: {note}۔</span> | |
| medical.decided (title) | Comment on medical leave | <span dir="rtl">بیماری کی چھٹی پر تبصرہ</span> | |
| medical.decided (text) | {employee}, 2026-12-22 to {to}: comment by {by}. Comment: {note}. | <span dir="rtl">{employee}، 2026-12-22 سے {to} تک: {by} نے تبصرہ کیا۔ تبصرہ: {note}۔</span> | |
| leave.shortened (title) | Medical leave shortened | <span dir="rtl">بیماری کی چھٹی کم ہو گئی</span> | |
| leave.shortened (text) | {employee}, {site}: 2026-12-22 changed on the register by {by}. Check that this is right. | <span dir="rtl">{employee}، {site}: 2026-12-22 رجسٹر پر {by} نے بدلا۔ دیکھ لیں کہ یہ درست ہے۔</span> | |
| payroll.pending (title) | Payroll waits for approval | <span dir="rtl">تنخواہ منظوری کی منتظر</span> | |
| payroll.pending (text) | {number}, {place}, 2026-12-22 to {to}: sent by {by}. Check it, then approve it or send it back. | <span dir="rtl">{number}، {place}، 2026-12-22 سے {to}: {by} نے منظوری کے لیے بھیجی۔ دیکھ کر منظور کریں یا واپس بھیجیں۔</span> | |
| payroll.decided (title) | Payroll approved | <span dir="rtl">تنخواہ منظور</span> | |
| payroll.decided (text) | {number}, {place}: approved by {by}. Note: {note}. | <span dir="rtl">{number}، {place}: {by} نے منظور کی۔ نوٹ: {note}۔</span> | |
| payroll.finalized (title) | Payroll ready to pay | <span dir="rtl">تنخواہ ادائیگی کے لیے تیار</span> | |
| payroll.finalized (text) | {number}, {place}: finalized by {by}. Pay the wages, then mark them paid. | <span dir="rtl">{number}، {place}: {by} نے حتمی کر دی۔ اجرت ادا کر کے ادا شدہ لگائیں۔</span> | |
