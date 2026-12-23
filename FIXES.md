# Known Fixes & Anti-Patterns — Read This Before Making Changes

This file exists because several bugs in this project have been fixed, then **silently
reintroduced** by later AI Studio sessions that didn't know about the earlier fix. Some
bugs recurred **three separate times**. Before touching any file listed below, check
whether your change might reintroduce the exact pattern described.

If you are an AI assistant working on this codebase: read this file in full before
writing code. If a user reports a bug that matches something below, check whether it's
a regression of an already-solved problem before treating it as new.

---

## 1. Recurring bug: month filter "snaps back" to whatever Kanban shows

**Symptom:** User picks a specific month inside a report (Sales Order, Line Performance,
Schedule, etc.), and it silently reverts to matching Kanban's currently selected month.

**Root cause (recurred 3 times, in 2 different forms):**

**Form A** — a "sync filters from parent" `useEffect` includes the live `orders` (or
`rawOrders`) array in its dependency array:
```ts
// WRONG - re-fires on every board update, overwriting the user's own selection
useEffect(() => {
  if (selectedMonthFilter && selectedMonthFilter !== 'All') {
    setMonthFilter(selectedMonthFilter);
  }
  ...
}, [isOpen, isEmbedded, selectedMonthFilter, selectedLineFilter, orders]); // <- orders is the bug
```
`orders` changes reference on nearly every board update (edits, live sync). Including it
in this effect's deps means the effect refires constantly, each time forcing the local
`monthFilter` back to the parent's value.

**Fix:** Remove `orders`/`rawOrders` from the dependency array. The effect should only
run when the report opens or the parent's own selection genuinely changes:
```ts
}, [isOpen, isEmbedded, selectedMonthFilter, selectedLineFilter]); // orders excluded
```

**Files this has been fixed in (verify these still don't have `orders` in the array
before doing anything else in these files):**
- `src/components/PlannedVsActualQtyReportModal.tsx` — reverted and re-fixed once already.
- `src/components/LinePerformanceReportModal.tsx` — reverted and re-fixed once already.
- `src/components/AnalysisReportModal.tsx` — fixed via `ordersRef`/`prevIsOpenRef` guard pattern.

**Form B** — an effect resets the report's month any time the *parent's* value changes,
even while the report is already open (not just on initial open):
```ts
// WRONG - resets whenever Kanban's filter changes elsewhere, even mid-session
const externalMonthChanged = selectedMonthFilter !== prevSelectedMonthFilterRef.current;
if (!hasInitializedFiltersRef.current || isOpening || externalMonthChanged) {
  setMonthFilter(selectedMonthFilter);
}
```
**Fix:** Only seed from the parent on the `isOpening` transition. Once a user picks a
month inside a report, it must stay picked regardless of what Kanban's filter does
elsewhere:
```ts
useEffect(() => {
  const isOpening = isOpen && !prevIsOpenRef.current;
  prevIsOpenRef.current = isOpen;
  if (isOpening) {
    setMonthFilter(selectedMonthFilterRef.current || getDynamicFallbackMonth(rawOrdersRef.current));
  }
}, [isOpen]); // only isOpen - read other values via refs, not as dependencies
```

**Fixed in:** `src/components/StylizedCalendarReportModal.tsx`

**If you see this bug again:** check every report modal's own local `monthFilter` sync
effect for either pattern above. This is a copy-pasted scaffold pattern used across
multiple report files — check all of them, not just the one where the bug was reported.

---

## 2. Never hardcode specific calendar dates or order numbers

This codebase has had **four separate instances** of a session hardcoding a specific
date, month, or order number instead of computing it dynamically. Every one of these
broke the moment time moved forward or the hardcoded value didn't match new data.

| Location | What was hardcoded | Why it broke |
|---|---|---|
| `AnalysisReportModal.tsx` | `cutoff24 = monthFilter + '-24'` | Only worked for months where day 24 happened to be correct |
| `AnalysisReportModal.tsx` | `monthFilter === '2026-08'` special case with literal dates `'2026-07-27'`, `'2026-08-25'`, etc. | Only worked for August 2026, broke for every other month |
| `AnalysisReportModal.tsx` | `isCorduroy` / `PO-210` / style containing `'cord'` always forced into August 2026 | Arbitrary override unrelated to the order's real FG date |
| `StylizedCalendarReportModal.tsx` | `'2026-06'` hardcoded fallback month | Already stale/wrong by the time it was found |

**Rule going forward:** any date-range or month-fallback logic must be computed from
real order data (`getDynamicFallbackMonth()` in `StylizedCalendarReportModal.tsx` is the
reference implementation — most recent month in `orders`, or `new Date()` if no data)
or from `getArchiveCutoffMonth()` in `archiveHelper.ts`. Never type a literal `'YYYY-MM'`
or `'YYYY-MM-DD'` into filtering/range logic.

---

## 3. Report month/tag scoping: orders belong to their FG due date, not any stage date

**Decision (explicit, confirmed with the user):** an order belongs to a given month's
report **strictly by its Finish Goods (`dueDate`) month** — regardless of which stage
(Cutting/Sewing/FG) is being viewed, and regardless of when that stage's actual work
happened. A Sewing report for August should only show orders whose **FG** date is in
August, even if their Sewing work happened in a different month (which is normal —
Cutting/Sewing dates are calculated backward from the FG date and often land in the
prior month).

**Do not** reintroduce logic that includes an order in a month's report because its
stage-specific planned or actual date falls in that month (`actInMonth` / `matchesPlanCut`
/ `matchesActSew` type conditions). This was tried and explicitly reverted — see
`isOrderPlannedInMonth()` in `AnalysisReportModal.tsx` and `isOrderInMonth()` /
`targetOrders` in `StylizedCalendarReportModal.tsx` for the correct (FG-date-only)
implementation.

**Explicit Scoped Exception for Analysis Report (Confirmed with user):**
If an order is actually planned for the **exact next month** (e.g. October for a September report),
yet someone pulls it forward and does real work on it in this month (applies to all three stages:
Cutting via `actualCuttingStart`, Sewing via `actualSewingStart`, or FG via `actualFGFinishDate`),
it shows up on this month's Analysis Report on its real date, explicitly tagged **UNPLANNED**.
It has no planned entry for this month (as it was not scheduled for this month), is not counted as missed,
and is listed under Unplanned Runs. Only orders whose FG month is exactly next month qualify.
Crucially: **Do not count the pulled-forward next-month orders into calculation formulas**
(accuracy percentages, planned/delivered/missed counts, FG quantity gap metrics, line comparison, or delivery days).
They appear on the calendar/table with an "UNPLANNED" badge and under Unplanned Runs, but do not alter the month's planned performance metrics.

The same applies to tag filtering: available tags are pulled live from the Model
Catalogue (`getAllAvailableModelTags()` in `modelHelper.ts`), not hardcoded per-report.
`"50%"` is **not a real tag** — it's a computed condition
(`isPartialFiftyPercentOrder()`: order quantity is 40–60% of the matching model's
`targetQty`). Never let `"50%"` reappear as a manually-assignable tag in the Model menu.

---

## 4. Firestore write costs scale with document size (Enterprise edition billing)

This project's Firestore database bills **per KiB written**, not per document (confirmed
empirically: one real `setDoc()` call showed as ~96 billed writes for a 115KB document).
Every large field on `boards/default` must be LZ-string compressed before writing:
`ordersCompressed`, `checkpointsCompressed`, `offDaysCompressed`, `ovtDaysCompressed`,
`modelCatalogueCompressed`, `customMonthsCompressed`, `ovtConfigsCompressed`,
`modelLeadTimesCompressed`, `dashboardRemarksMapCompressed`. Only `processes` and the new
`archiveMonthCounts` (see below — intentionally tiny) are left uncompressed.

**If a new large field is ever added to the board document, it must be compressed the
same way, or write costs will silently balloon again.**

---

## 5. Auto-archiving: rolling 2-month window, and what NOT to break

Orders auto-archive out of the live board into `boards/default/archive/{YYYY-MM}` when:
- `order.status` matches the final entry in `processes`, OR `isCantDeliver(order)` is true, **AND**
- `order.dueDate`'s month is at or before `getArchiveCutoffMonth()` (rolling 2-month window).

**Data-safety rule (already fixed once after a real bug):** only orders belonging to
months whose Firestore archive write actually *succeeded* get removed from the live
`orders` array. See `successfullyArchivedOrders` filtering in `runAutomaticArchiving()` —
do not go back to removing all `eligibleOrders` regardless of per-month write outcome.

**Do not let archived orders become editable/draggable on the live Kanban board.** This
was tried once (to fix an unrelated "July data missing" complaint) and caused archived
orders to get silently re-saved into the live document, defeating the whole point of
archiving. The current correct behavior: archived orders can be shown **read-only** on
Kanban (`isArchived` flag, `boardDisplayOrders` — no `draggable`, no edit/delete controls,
only rendered when a specific past month is selected) but must never flow through
`filteredOrders`/`sortedOrdersByProcess` (the live, editable board) or through any
mutation handler (`handleOrderStatusChange`, `handleCreateOrUpdateOrder`, etc. must all
resolve targets via `orders.find()`, never `ordersForReports.find()`).

---

## 6. Archive data fetching: don't refetch everything, don't loop

**The loop bug (fixed once, caused a ~46,000 real-time-read spike in under an hour):**
an effect in `App.tsx` had `archivedOrdersMap` in its own dependency array while also
calling `setArchivedOrdersMap` inside itself — a classic self-triggering loop. Fixed with
a `hasLoadedArchiveRef` gate that's set to `true` **before** the fetch even starts (not
only on success — an earlier version of this fix only set the ref on success, which meant
quota-exhaustion errors caused infinite retries on every tab switch).

**The efficiency fix (see `FIXES.md` entry above and this session's work):** month-tab
badge counts now come from `archiveMonthCounts` — a lightweight `{month: count}` map
stored directly on `boards/default` (rides along with the normal board load, costs zero
extra reads). Selecting one past month on Kanban fetches only that month via
`fetchArchivedOrdersForMonth()`. Only genuine multi-month reports (Dashboard, Sales
Order, etc.) call `fetchAllArchivedMonths()`, and only once per session.

**Do not** go back to calling `fetchAllArchivedMonths()` just to populate a count badge
or to show one month's read-only cards on Kanban — both of those now have cheaper,
purpose-built paths.

---

## 7. Security: firestore.rules admin bootstrap

The `users/{userId}` `create` rule must verify the bootstrap admin email against **both**
the submitted data **and** the real authenticated token:
```
request.auth.token.email == 'purchasing.fsa@gmail.com' &&
request.resource.data.email == 'purchasing.fsa@gmail.com' &&
request.resource.data.role == 'admin'
```
Checking only `request.resource.data.email` (the submitted value) without cross-checking
`request.auth.token.email` lets anyone self-promote to admin by writing a fake email
field. **Verify this fix is actually live in the deployed rules — this was identified
but its deployment status was never directly confirmed.**

---

## 8. Open / unresolved items

- **`PO-207` hardcoded exclusion** (4 places in `App.tsx`: both write payloads, board
  hydration, and `resetAllToDefault`). Originally a fix for a ghost/test order that kept
  reappearing via a "sample data" feature. That feature no longer exists in the codebase,
  so this filter is very likely dead weight — but has not been formally removed. Do not
  remove it without first checking whether a real `PO-207` document still exists in
  Firestore (it's supposed to be excluded from ever being written, so it should be safe,
  but verify before assuming).
- **`YearMonthPicker.tsx` double-render** — two effects (`selectedYearFilter` sync,
  `splitSelectedYear` sync) list the state they update as their own dependency, causing
  one unnecessary extra render per change. Not dangerous (self-correcting via `!==`
  guards, not a true loop), just minor waste. Low priority — safe to leave as-is or clean
  up with `setX(prev => ...)` functional updaters removing the self-reference from deps.

---

## Process note for future sessions

Several of the bugs above were reintroduced because a chat session worked from a version
of the code that predated an earlier fix, then overwrote files without knowing the fix
existed. **When resuming work in a new session, check this file's list against the
current code before making changes** — especially anything touching `App.tsx`,
`archiveHelper.ts`, or any report modal's month-filter sync effect.
