# ZARRAR CRM — Data schema

Database `zarrar_crm` (Appwrite TablesDB), project `6b13be00001c5b1d1524`.
This file is the reference for the data model, who can touch what, and how to move it to another database later.

Conventions used everywhere:

- **IDs** are Appwrite `$id` strings (max 36 chars). Foreign keys are plain `varchar(36)` columns holding the other row's `$id` (`employeeId`, `clientId`, ...). They are not Appwrite "relationship" columns, so they export/import as ordinary text.
- **Money** is a `double` plus a 3-letter `currency`. Amounts of different currencies are never added together anywhere in the app.
- **Dates**: `datetime` columns hold UTC ISO-8601 strings. `closings.closedAt` is special, see below.
- **Roles** are Appwrite user *labels*: `owner`, `admin`, `sales`, `outreach`, `developer`. The `employees` row mirrors the label (`role`) for display/listing only; the label is what Appwrite enforces.
- **Names are camelCase, tables are snake_case**, enums are lowercase snake_case values.
- **Derived values are never stored**: client "amount received/outstanding", MRR, service status badges, monthly totals, leaderboard ranks, announcement feed, "unread" state, avatars.

## Roles and permissions at a glance

| Role | What they can do |
|---|---|
| Owner | Everything. Only an owner can create/change owner accounts. The primary owner (`owner_zarrar`, override with env `CRM_PRIMARY_OWNER_ID`) cannot be modified by anyone else. |
| Admin | Same day-to-day control as Owner (employees, clients, finance, closings, corrections, performance, settings) except touching owner accounts. |
| Sales / Outreach | Record their own paid closings, see announcements and performance, view clients (no money). |
| Web Developer | Team dashboard, announcements, performance, Material Library and Tools. No client or money access, cannot record closings. |

"Manager" in code (`isManager`) means Owner or Admin. Both roles are a single label on the user, so no permission rows are stored.

## Tables

### employees
One row per staff account (profile only; credentials live in Appwrite Auth).

| Column | Type | Notes |
|---|---|---|
| `userId` | varchar(36), required, unique | Appwrite Auth user id |
| `name` | varchar(120), required | |
| `email` | email, required | |
| `role` | enum owner/admin/sales/outreach/developer, required | mirror of the auth label |
| `status` | enum active/inactive | inactive staff keep their history but cannot sign in |
| `phone` | varchar(40) | |
| `joinedAt` | datetime | |
| `createdBy` | varchar(36) | |

Indexes: `uq_userId`, `idx_role`, `idx_status`.
Permissions: read — owner, admin, sales, outreach, developer (needed for names/avatars on the leaderboard); create/update/delete — owner, admin. Row security on.
Note: because every role can read this table, staff can see each other's email/phone. If that is not wanted, move `email`/`phone` into a second owner/admin-only table (same pattern as `closing_private`).

### clients
Ordinary client information, no files.

`clientCode` (unique, required), `name`, `company`, `email`, `phone`, `country`, `website`, `linkedin`, `source`, `status` (`lead|active|completed|inactive`), `assignedTo`, `notes`, `createdBy`.
`status = lead` is the *client-management* status of a client record. It is unrelated to the removed leads pipeline.
Indexes: unique `uq_clientCode`, fulltext `ft_name`, `ft_company`, `idx_email`, `idx_status`, `idx_assignedTo`.
Permissions: read — owner, admin, sales, outreach; write — owner, admin. Row security on.

### services (catalog)
`name`, `category` (`lead_generation|website_development|social_media_management|other`), `description`, `active`.
Read — all roles; write — owner, admin.

### client_services
One row per agreement between a client and a service.
`clientId`, `serviceId`, `serviceName` (copy for display, see "accepted copies"), `description`, `paymentType` (`monthly_recurring|one_time|quarterly|milestone`), `price`, `currency`, `billingPeriods`, `startDate`, `endDate`, `status`, `nextPaymentDue`, `assignedTo`, `notes`, `createdBy`.
Contract value, amount received and outstanding are **calculated** (`src/lib/finance.js`) — see "Cleanup status" for the old `contractValue` column.
Permissions: owner + admin only.

### payments
Every actual transaction for a client service: `clientId`, `clientServiceId`, `amount` (always positive), `currency`, `paidAt`, `method`, `paymentType` (`initial|installment|monthly|final|additional|refund`), `status` (`received|pending|failed`), `reference`, `notes`, `createdBy`.
Only `status = received` counts as revenue; refunds are subtracted.
Permissions: owner + admin only.

### expenses (new)
One row per business expense. Owner and Admin only (table-level permissions, no row security needed).

| Column | Type | Notes |
|---|---|---|
| `title` | varchar(160), required | what the money was for |
| `category` | enum, required | `software, marketing, salaries, contractors, tools, hosting, office, fees, travel, other` |
| `amount` | double, required, min 0.01 | rounded to cents; currencies are never added together |
| `currency` | varchar(3), required | ISO code |
| `spentAt` | datetime, required | the calendar day, stored at `T12:00:00.000Z` (same convention as `closings.closedAt`) so the month is `slice(0,7)` |
| `vendor` | varchar(120) | optional |
| `method` | enum | optional: `bank_transfer, card, paypal, wise, stripe, cash, other` |
| `notes` | varchar(500) | optional |
| `createdBy` | varchar(36) | employee id |

Indexes: `idx_spentAt` (desc), `idx_category`.
**Profit is never stored.** Net profit for a month = payments with status `received` in that month (refunds subtract) minus that month's expenses, per currency (`src/lib/expenses.js`, unit-tested). Pending/failed payments never count as revenue.
Edits and deletes are direct row changes (no audit trail), because expenses do not feed leaderboards or anyone's pay.

### Paid closings (new)

#### closings — public part
One row per paid closing. Created, corrected, voided and restored only by the `crm-admin` function (clients cannot write here at all).

| Column | Type | Notes |
|---|---|---|
| `$id` | string | deterministic: `c` + first 35 hex of sha256(`callerId:idempotencyKey`). Re-sending the same submission can never create a second row. |
| `employeeId` | varchar(36), required | **always taken from the signed-in session** (a manager may record on behalf of someone else, and that is audited) |
| `clientName` | varchar(120), required | |
| `company` | varchar(120) | optional |
| `serviceId` | varchar(36) | optional reference to `services`; the name is resolved when displayed |
| `amountReceived` | double, required | money actually received, > 0 |
| `currency` | varchar(3), required | ISO code, never mixed in totals |
| `closedAt` | datetime, required | the **payment date as a calendar day**, stored at `T12:00:00.000Z` so the month is always `closedAt.slice(0,7)` regardless of anyone's timezone |
| `voidedAt` | datetime | set when voided; voided rows are kept, never counted |

Indexes: `idx_employee(employeeId)`, `idx_closedAt(closedAt)`.
Permissions: read — all staff roles (this is what makes announcements and the leaderboard work without a notification table). No client create/update/delete.

#### closing_private — owner/admin/closer only
Same `$id` as the closing. Holds what other staff must not see:
`dealValue` (double; stored **only** when larger than `amountReceived`, i.e. a partial payment) and `note` (varchar(300)).
Row security on; each row carries `read(owner/admin labels)` plus `read(user:<closer>)` so the closer sees their own.
Unpaid balance is derived as `dealValue - amountReceived`; it is never counted as revenue.

#### closing_audit — append-only history
`closingId`, `actorId`, `action` (`create|edit|void|restore`; `create` is only written for "recorded on behalf of"), `changes` (JSON string ≤1500 chars with before/after of changed fields), `reason` (≤200).
`$createdAt` is the timestamp. Index `idx_closing(closingId)`. Read — owner, admin. Never deleted.
The audit row is written **before** the correction is applied and removed again if the update fails, so history never lags behind data.

Business rules (enforced in `appwrite/functions/crm-admin/src/main.js`, mirrored by UI hints):

- Only closers (owner/admin/sales/outreach) can submit; developers get 403.
- Duplicate guard: same employee + same day + same client (normalized) + same amount + same currency (not voided) → 409 `possible_duplicate`, overridable with an explicit confirm (`force`).
- Dates in the future (more than ~36 h ahead) are rejected.
- Only Owner/Admin can correct, void or restore. Employees cannot edit their own closings.
- Invoices/interest are not representable at all: a closing exists only once money has been received (UI requires an explicit confirmation).

## What is computed, not stored

| Feature | Computed from | Where |
|---|---|---|
| Monthly leaderboard (rank by number of paid closings, tie-break by amount, equal → equal rank) | `closings` rows of the month | `src/lib/closings.js` → `leaderboard()` |
| Totals per employee, monthly history, average deal, previous months | `closings` | `src/lib/closings.js` |
| Announcements | newest `closings` by `$createdAt`, last 90 days, excluding voided | `closingsRepo.recent()` / `toAnnouncements()` |
| Unread badge | newest `$createdAt` vs timestamp in the browser's `localStorage` (`zarrar-closings-seen`) | `Announcements.jsx` |
| Avatars | deterministic hash of the employee id → emoji + gradient | `src/lib/avatar.js` (frontend only) |
| Monthly profit, category breakdown, 6-month received vs spent | `payments` + `expenses` | `src/lib/expenses.js` |
| Client revenue, outstanding, MRR | `client_services` + `payments` | `src/lib/finance.js` |

Corrections change the closing row, so leaderboards recalculate with the corrected value; the audit trail keeps the original values. The 90-day limit only trims the announcement feed; closing and audit rows are never deleted.

## Storage design decisions

- **No notification, read-receipt, leaderboard or avatar tables.** Each would be a copy of data that can be derived from `closings`.
- **Split public/private** instead of one wide row: the public row is small, safe to expose to all staff, and the private row only exists when there is something private to store.
- **Accepted copies** (small, display-only, kept for speed and for history): `client_services.serviceName`. It is written when the row is created/edited and no report depends on it. `closings.clientName` is *intentionally* a snapshot of what the employee typed at the time of the sale.
- **Scaling path:** at roughly 20,000+ closings, loading a month client-side becomes heavy. Then add a month filter to `closingsRepo.all()` (the `idx_closedAt` index already supports it) before considering any stored aggregate.

## Migration notes (moving off Appwrite later)

- All UI/business logic reads closings through `src/lib/closingsRepo.js`; pure rules live in `src/lib/closings.js` (no Appwrite imports, unit tested). Replacing the backend means re-implementing `closingsRepo` and the single function `crm-admin` (its `main.js` isolates Appwrite calls in small helpers at the top).
- Row ids are stable strings; foreign keys are plain text; no Appwrite relationship columns, no encrypted columns, no file references.
- The Backup button in Settings exports `clients`, `clientServices`, `payments`, `expenses` and `closings` as CSV/JSON.
- Tables map 1:1 to SQL tables. Suggested types: varchar → `varchar(n)`, double → `numeric(14,2)`, datetime → `timestamptz`, enum → `text` + check constraint.
- Row-level permissions (`closing_private`) become row-level security or an access layer in the new backend.

## Cleanup status (legacy items from the removed features)

| Item | State | Action |
|---|---|---|
| Table `leads` (old pipeline) | App no longer reads or writes it. Holds 1 test row. | Delete the table once you have confirmed you do not need the row. |
| Table `documents` | App no longer reads or writes it. 1 orphan metadata row (its file and the `client-documents` bucket no longer exist). | Safe to delete. |
| Tables `projects` and `tasks` | The Projects feature was removed from the app. `projects` holds 1 test row. | Delete both tables after the new front end is deployed (the old front end still reads them). |
| Column `client_services.contractValue` | No longer written by the new app; never read by any screen (always recomputed). | Delete the column **after** the new front end is live on Vercel — the old front end still writes it, and writes would fail if it is removed first. |

These were deliberately not deleted automatically because they contain your real data and deletion is irreversible.
