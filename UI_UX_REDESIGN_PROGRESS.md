# ZARRAR CRM — UI/UX redesign progress

**Status: STABLE CHECKPOINT (not complete).** Sections marked "Remaining" below still need a full redesign pass.
Nothing in this checkpoint touches roles/permissions, paid-closing or financial calculations, database schemas, Appwrite/Supabase/Gemini keys or configuration, or `api/website-audit.js`.

## Verification run on this checkpoint
| Check | Result |
|---|---|
| `npm test` | 179 / 179 pass (baseline was 168; +11 new tests: Copy All subject logic, file-size formatter, expense totals/validation) |
| `npm run build` (Vite) | passes |
| ESLint | only pre-existing noise (react-hooks rule definition, unused `reload` in Clients.jsx) |
| Browser regression (Playwright, fake Appwrite + Supabase mock) | 36 / 36 (labels updated for intentional renames: "Expense Tracker"→"Expenses", "Executive Dashboard"→"Dashboard") |
| Chat regression (t1–t4: scroll, send, hover/tap actions, upload failure + retry, mobile) | pass; two selectors updated for renamed buttons ("New message", "Notification settings") |
| Overflow sweep: 13 pages × light/dark × 1440 / 1024 / 1280 / 390 px, owner/sales/developer roles | no horizontal overflow, no console errors |
| Manual zoom 125% / 150% | **not run** (see Known issues) |

## Libraries
No new npm packages were added. The existing stack (React, Tailwind, lucide-react, Recharts) covered everything, so no new licence/maintenance surface was introduced.

## Follow-up fixes (13 Dec)
- **Modals clipped / form cut off** (Add client etc. showed only inside the page content height, worst on empty lists): `Modal` now renders in a portal on `document.body`, and `.page-enter` no longer keeps a `forwards` transform that trapped fixed-position children. Fixes every Add/Edit form.
- `Input` / `Textarea` / `Select` now merge `className` (a validation highlight previously replaced the base `.input` styling).
- **Expenses section (deep pass, section-only):** new headline tiles — Total spent (all time), This month (+% vs last month), Last month, Average per month, Received and Net profit for the selected period; a Month-by-month table (click a month to filter); filtered count + total in the list header; other currencies shown separately (never converted); after saving, the view jumps to the saved expense's month/currency and clears filters so an expense never "disappears"; inline field validation; comma decimals like `12,50` are rejected instead of silently becoming 1250. Logic in `src/lib/expenses.js` (`expenseFieldErrors`, `expenseTotals`, `profitAllTime`, `totalsByCurrency`) with tests. Appwrite `expenses` table permissions verified: owner and admin have full table-level access (row security off), so an admin-created expense is visible to the owner.

## Completed
**Design system** — compact type scale (11/12/13/14/16/18/21/24), inputs 38px, buttons 36px (`btn-sm` 32px), compact cards/tables/modals/tabs/stat tiles, new `.kbd`, layered charcoal dark theme (no pure black), tokens in `src/index.css`, `tailwind.config.js`.
**Shell** — ChatGPT-style collapsible sidebar (224px ↔ 56px rail, preference in `localStorage zarrar.sidebar.collapsed`), tooltips with names + shortcuts, shortcut guide on hover/focus of Collapse, two-step `G` + letter navigation (permission-aware, ignored while typing or when a dialog is open), `Ctrl/Cmd+K` kept, `[` toggles sidebar, `F` toggles Focus Mode. **Focus Mode** (application-wide, not browser fullscreen): icon rail only, header hidden, minimal padding, `100dvh`, exit button + `Esc`.
**Messages** (was "Team Chat"; routes/filenames unchanged) — three-panel layout, no oversized wrapper, conversation list with Direct/Group sections + filters + unread, flat Discord-style rows (grouping, date separators, hover/tap action toolbar, compact reply quote, reaction pills), compact composer (attach, paste table, emoji picker, send, drag-drop, upload progress/retry, character counter near limit, inline errors), collapsible details panel. All previous capabilities preserved.
**Material Library** — rebuilt: category/service navigation, ranked search over title / subjects / body / follow-ups, reading pane, subject alternatives. **Copy Email** = body only. **Copy All** = `Subject: <one random subject of THIS pitch chosen at click time>` + blank line + body (body only when the pitch has no subject; disabled with no body); `text/plain` + `text/html`; no success message if clipboard fails.
**Dashboard (owner/admin)** — KPI strip (received in period, this month with honest "n/a" vs previous month, MRR, outstanding, overdue, active clients), **Needs attention** (built from the existing Smart Alerts logic), latest team closings, compact Weekly brief / Profit / Money position, compact charts.
**Performance** — top-three cards + compact ranking with progress bars + all-time table.
**Finance / Expenses / Pending Payments / Reports / Team / Settings / Tools / Employee Profile / Client pages** — compaction pass (spacing, radii, inputs, empty states, tool hero), consistent labels, titles renamed.
**Forms** — `FormModal` now supports inline field validation (`validate` prop, `aria-invalid`, focus first invalid field); applied to Add/Edit Client. Without `validate`, native validation is unchanged.
**Other** — Client list shows "N of M clients" + Clear; composer file sizes now human-readable (B/KB/MB).

## Remaining (not done in this checkpoint)
1. Client Details: only spacing compacted; layout (tabs for services/payments/notes) not redesigned.
2. Paid Closings page + forms: spacing only; inline validation not yet wired (`validate` prop is ready).
3. Finance / Expenses / Pending / Reports: no new charts/filters beyond existing ones; table sticky headers exist, column-level formatting audit pending.
4. Team, Settings, Employee Profile: spacing only.
5. Tools (741 lines): hero compacted; each tool's internals (Quick Notes, Snippet Vault, Time Zone, Calculator) not yet individually redesigned. LocalStorage behaviour untouched.
6. Old non-chat CSS (`.notification-*`, `.rich-editor-*`, `.chat-rich-content`) not fully consolidated; the `.team-chat-*` override pile was removed.
7. Reduced-motion audit, full WCAG 2.2 AA contrast pass, 125/150% zoom check, tablet layouts for non-chat pages.
8. Material Library: no editing UI exists today (content is bundled JSON, read-only for everyone). Per "no new features" it was not added.

## Known issues
- Clipboard-failure message in Material Library shows the browser's raw reason; wording can be friendlier.
- Unread Messages count prefixes the browser tab title, e.g. "(24) Dashboard" (intentional).
- Screenshots were taken against fake backends with demo data, not production data.

## Key files touched
`tailwind.config.js`, `src/index.css`, `src/components/{ui,Layout,Announcements,Widgets,DatePicker,ClientForm,NotificationCenter}.jsx`, `src/components/chat/*` (ChatHeader, ConversationList, ConversationMuteToggle, MessageList, MessageComposer, AttachmentPreview, GroupDetails), `src/context/ShellContext.jsx` (new), `src/lib/{roles,emailFormatting,materials,chatFileValidation,chat}.js` + tests, `src/pages/{Dashboard,Performance,Finance,Expenses,Reports,Team,Settings,Tools,Clients,ClientDetail,Closings,EmployeeProfile,PendingPayments,MaterialLibrary,TeamChat}.jsx`.

## Continue from here
1. `npm install && npm test && npm run build`.
2. Next order: Client Details → Closings (wire `validate`) → Tools internals → Team/Settings/Employee Profile → CSS consolidation → accessibility/zoom pass.
3. Keep the rules: real data only, no changes to calculations/permissions/schema/keys.

## Rank system + animated avatars (14 Dec)
- Team page: role column removed (role is still editable in Edit). New "Rank this month" column + "This month" count; rows sorted by rank (👑 1st, 🥈 2nd, 🥉 3rd, then #4+, Unranked).
- Rank = paid closings in the current month (ties broken by amount, same `leaderboard()` as Performance). Logic: `src/lib/ranks.js` (+ tests).
- Animated avatar frames for the top 3 (`Avatar` → `RankAdornment`, `src/components/RankBadge.jsx`, CSS in `index.css`): spinning gradient ring, pulsing aura, shine sweep, orbiting sparks, rising embers, bobbing crown / swinging medals, hover speed-up. All CSS (transform/opacity), disabled under `prefers-reduced-motion`.
- `RankTag` (shimmering pill) shown in chat message headers, chat header, details panel, Employee Profile and Team table. Performance page avatars opt out (`badge={false}`).
- Appwrite usage: ONE cached read of this month's `closings` (`closingsRepo.month`) via `RankContext` — cached in sessionStorage for 5 min, refreshed on focus and when a closing changes. Nothing is stored or written; no schema changes.
- Badges stay empty until real closings exist this month.
- Rank names (14 Dec): 👑 Legend (1st), 🥈 Elite (2nd), 🥉 Pro (3rd) replace "Top performer / Second place / Third place" in tags, Team, chat and the Performance podium.
- Rank names updated (14 Dec, Spartan theme): 👑 Spartan King (1st), ⚔️ Warlord (2nd), 🛡️ Hoplite (3rd). Defined once in `src/lib/ranks.js`.
- Scrollbar flicker fix (14 Dec): the orbiting sparks/embers on ranked avatars changed the scrollable overflow of ancestors, so scrollbars flashed in and out. `.rank-av` now uses `overflow: clip` + `overflow-clip-margin` (decorations still paint outside, but no longer affect scroll size). `.page-enter` is opacity-only (a translate also briefly grew the scroll area).
