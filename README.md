# ZARRAR CRM

React + Vite + Tailwind + Recharts front end on **Appwrite Cloud** (Auth, TablesDB, one Function), hosted on **Vercel**.
Team Chat attachments use Supabase private Storage; files are transferred byte-for-byte without image compression or document conversion. Material Library content is bundled locally from `content/zarrar_materials.json`.

Appwrite project `6b13be00001c5b1d1524`, database `zarrar_crm`, function `crm-admin`.
Data model, permissions and migration notes: **[docs/SCHEMA.md](docs/SCHEMA.md)**.

## What the CRM does

- **Clients, services, payments, revenue, reports, dashboard** (unchanged behaviour). The old Projects/Tasks section was removed.
- **Expense Tracker** (Owner/Admin): record what the business spends, filter by month/category, see where the money goes and net profit (received payments minus expenses). Shown on the dashboard and in Reports.
- **Paid Closings** (replaces the old leads pipeline): staff record a closing only after money has been received.
  Fields: client, company (optional), service, amount received, total deal value (only if larger), payment date, short note.
  The employee is always the signed-in user. Duplicate submissions are blocked. Owners/Admins can correct, void and restore with a reason, and every change is kept in an audit trail.
- **Announcements**: the notification bell and feed show recent closings (employee, client, amount, date) to everyone, for the last 90 days. New paid closings trigger an animated popup on any signed-in CRM page while the tab is online, visible, and focused. Appwrite Realtime delivers new row events; a 90-second polling fallback and focus/reconnect refresh cover unavailable sockets. Popups discovered while the browser is inactive remain queued until the CRM tab becomes active. They come straight from closing records; there is no notification table.
- **Employee Performance**: monthly leaderboard (ranked by number of paid closings, then amount), previous-month selector, all-employees table, and a profile per employee (totals, 12-month chart, history, closed clients). Calculated live from closings.
- **Emoji avatars**: generated in the browser from the employee id. Nothing is uploaded or stored.
- **Roles**: Owner and Admin have full control; Sales and Outreach record closings; Web Developer has the team dashboard, performance, materials and tools only.

## 1. Run it locally

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # money + closings unit tests
```
Use `.env.local` for local-only overrides. Keep server secrets out of browser-prefixed variables and never commit `.env` or `.env.local`. See `.env.example`.

## 2. Deploy to Vercel

1. Push this folder to GitHub (`.env.local` is git-ignored).
2. Vercel > Add New Project > import it. Framework: **Vite**.
3. The existing Appwrite endpoint, project, database and admin-function identifiers already have source defaults in `src/lib/appwrite.js`; configure only the optional overrides you actually use. The `.env.example` lists Geoapify and retention settings.
4. Deploy. `vercel.json` handles page refreshes and security headers.
5. Appwrite Console > Overview > Platforms: add your exact Vercel domain and remove the `*.vercel.app` wildcard.

## 3. The server function (`crm-admin`)

The only code that writes privileged data: employees and roles, and all closing writes. The caller is read from Appwrite's signed header, never from the request body.

```bash
npm i -g appwrite-cli
appwrite login
appwrite push functions        # uses appwrite.json
```
Optional function variables: `CRM_DATABASE_ID` (default `zarrar_crm`), `CRM_PRIMARY_OWNER_ID` (default `owner_zarrar`, the account nobody else may modify).
Execute permission: owner, admin, sales, outreach (the function still checks the role per action).

Tests (no network, in-memory fake Appwrite):
```bash
node --test appwrite/functions/crm-admin/test/closings.test.mjs
```

## 4. Money rules (`src/lib/finance.js`, `src/lib/closings.js`, unit-tested)

- Client revenue = payments with status `received`; refunds subtract; pending/failed never count.
- A paid closing counts only because it exists (money received). Unpaid balance (`deal value - received`) is shown but never counted.
- Closings are counted in the month of the **payment date**. Currencies are never added together.
- Voided closings stay in the database and the audit trail but are not counted.

## 5. Known limits

- Announcements subscribe to Appwrite Realtime closing-row creation events and also refresh every 90 seconds, on tab focus, and after connectivity returns. New-closing popups can appear over any CRM route; they pause while the browser tab is hidden, unfocused, or offline and remain queued in memory until the tab becomes active. Realtime delivery follows Appwrite row-read permissions. The existing read marker in localStorage is only a notification-read preference, not business data.
- Employees cannot edit their own closings; ask an Owner/Admin to correct one.
- - All staff can read the `employees` table (names, emails, phones) so names and avatars show on the leaderboard.
- Legacy `leads`, `documents`, `projects` and `tasks` tables are no longer used; see "Cleanup status" in docs/SCHEMA.md.

## 6. Material Library

The Material Library is a dedicated full-screen workspace (the regular CRM sidebar and header are hidden while it is open). All signed-in roles can browse and copy website and lead-generation pitches, follow-ups, subject lines, and reply templates. Employee-friendly labels are shown in the interface while the original message copy and placeholders remain intact. There is no in-app rich-text editor, GitHub publishing flow, Vercel deployment verification, or material-library API.

### Updating content

- Edit `content/zarrar_materials.json` directly.
- Keep existing item IDs unique and stable when changing content.
- Preserve placeholders such as `[First Name]`, `{Prospect Name}`, `[Topic]`, and `{audience}` until a message is personalized.
- Add new pitch or reply objects to the corresponding arrays in the JSON file.
- Rebuild and redeploy the application after replacing the JSON file.

### Email copy behaviour

The on-screen email preview follows the selected light/dark theme so the message remains readable. Clipboard HTML is intentionally separate from preview styling: it uses normal-weight dark text suited to a white email composer, no bold words, readable paragraph spacing, and proper ordered or unordered lists. The browser also receives a plain-text copy. If rich clipboard access is unavailable, the page falls back to plain text. Subject lines are copied separately so the sender can paste them into the email subject field.

## 7. Productivity Tools

The `/tools` sidebar section is available to all signed-in roles and contains four focused tools: Quick Notes (with reminders on the Tools home page), Personal Snippet Vault, Global Time Zone Planner (search by city/town and view live local time/daylight), and Outreach Calculator (reply, interested, not-interested and client conversion rates only).

- No Appwrite database/storage or backend calls are used by the module.
- Only four focused tools are included: Quick Notes, Personal Snippet Vault, Global Time Zone Planner, and Outreach Calculator.
- Quick Notes and personal snippets are stored in browser `localStorage`, namespaced by the signed-in Appwrite user `$id`. The data is device-specific and does not sync between devices.
- Notes support reminders and pinned quick access from the Tools home page. Notes and snippets support validated JSON export/import with overwrite confirmation. Quota errors are surfaced without deleting existing saved data.
- Time zone clocks use the browser's detected local time zone by default and IANA time-zone support (`Intl.DateTimeFormat`) for daylight-saving changes. Search for a city/town using Geoapify Geocoding; configure a restricted `VITE_GEOAPIFY_API_KEY` as described in `docs/PRODUCTIVITY_TOOLS.md`.
- Outreach Calculator calculates reply rate, interested rate, not-interested rate, positive/negative reply shares, client conversion and close rate from interested replies. It does not plan campaign volume, meetings or sending capacity.

Implementation details and storage key structure: [docs/PRODUCTIVITY_TOOLS.md](docs/PRODUCTIVITY_TOOLS.md).

## 8. Supabase identity bridge (Appwrite remains the login provider)

The CRM continues to authenticate people with the existing Appwrite email/password accounts. Team Chat does not change the CRM login screen or create a second employee password. After login, the browser requests a short-lived Appwrite JWT and sends it to the Supabase Edge Function `chat-identity`.

### What happens during the bridge

1. The browser asks Appwrite for a short-lived session JWT using the existing `account.createJWT()` call.
2. The browser invokes `https://nvkhqdixakzwwvuefrjy.supabase.co/functions/v1/chat-identity`, sending the Appwrite JWT in `X-Appwrite-JWT` and the public Supabase publishable key in `apikey`.
3. The Edge Function verifies the JWT against Appwrite `/account`, then reads the existing `zarrar_crm.employees` table using that same JWT. It requires exactly one active employee row and one allowed role: `owner`, `admin`, `sales`, `outreach`, or `developer`.
4. The Edge Function reads the Supabase secret key from Supabase's own Edge Function runtime. It creates/updates server-only internal Supabase Auth identities and upserts the verified `public.chat_profiles` directory. Internal credentials are deterministically derived from the Supabase server secret; they are never sent to the browser.
5. The function signs the employee in through Supabase Auth and returns a normal Supabase Auth access token plus the verified active employee directory.
6. `src/lib/supabase.js` keeps that access token in memory and sends it with Supabase REST and private Storage requests. CRM sign-out/session refresh clears the cached token.

Supabase Auth issues the `role: authenticated` token and the `app_metadata.identity_provider = appwrite` claim used by RLS. The token subject is the same UUID as `chat_profiles.id`. Chat tables remain behind RLS. The user's human login remains Appwrite; the internal Supabase Auth identity is only an implementation bridge for Supabase RLS and Storage.

### Why this no longer depends on Vercel or Custom OIDC

The failing path was Supabase rejecting the Vercel-signed third-party JWT with `401 / PGRST301` before the profile-sync SQL could execute. The bridge now uses a regular Supabase Auth session issued by the Supabase project itself. The old Vercel token/directory endpoints, OIDC discovery/JWKS endpoints, signing key module, and OIDC rewrite have been removed from this source package. **No Supabase OIDC provider registration or new Vercel environment variable is needed for Team Chat identity/profile/directory sync.**

The Edge Function is deployed with gateway JWT verification disabled because its incoming credential is an Appwrite JWT, not a Supabase JWT. This does not make the function trust anonymous profile data: it independently verifies every Appwrite JWT with Appwrite and rejects missing, expired, inactive, duplicate, or role-mismatched employees before using its server-only Supabase secret. It must keep that validation logic; do not remove it or expose the Supabase secret to a client.

The hosted Supabase Edge Function runtime provides the `SUPABASE_SECRET_KEYS` and `SUPABASE_PUBLISHABLE_KEYS` dictionaries (and legacy key variables for compatibility). The secret key is used only server-side; modern `sb_secret_*` keys are sent on the `apikey` header and are not treated as bearer JWTs. See [Supabase Edge Function environment variables](https://supabase.com/docs/guides/functions/secrets) and [Supabase API key migration](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).

### Local development

The existing Appwrite CRM login and protected route flow continue to work under `npm run dev`. For local Team Chat testing, run the Supabase Edge Function locally with the Supabase CLI and provide its local Supabase runtime keys in an ignored function env file. The deployed CRM does not call a Vercel token endpoint.

### Route protection

`src/components/ProtectedRoute.jsx` protects the authenticated CRM route tree. Unauthenticated visitors are redirected to `/login` with the original location preserved; signed-in users without an assigned staff role receive an access-denied screen. `RoleGuard` continues to enforce the existing per-route role matrix from `src/lib/roles.js`. Appwrite remains responsible for the underlying CRM data permissions; a client-side route guard is not treated as a substitute for backend authorization.

`src/lib/supabase.js` embeds the public Supabase URL and publishable key and exports `getSupabaseAccessToken()`, `clearSupabaseAccessToken()`, and `supabaseFetch()`. Do not use the service-role/secret key in browser code. Do not add business tables or migrate existing CRM data to Supabase.

### Supabase schema migration

The ordered additive migrations in `supabase/migrations/` reproduce all chat tables, forced RLS policies, private Storage rules, 50 MiB all-file attachment support, identity mapping, group/DM/read RPCs, notification preferences, 60-day cleanup candidates and privilege/index hardening applied to the connected Supabase project. They are additive and do not copy, drop or modify the CRM's Appwrite business data.


## Team Chat — Supabase chat system

Team Chat is an additional CRM workspace route at `/team-chat`, visible to the five existing active staff roles (`owner`, `admin`, `sales`, `outreach`, `developer`). It uses the existing Appwrite CRM session; there is no separate chat login. The Team Chat entry appears at the top of the Workspace section in the existing sidebar.

### Productivity UI refresh

The Team Chat route uses the full available CRM content width and height instead of the standard narrow centered page container. The conversation rail has searchable All/Unread/Direct/Groups filters, larger conversation rows and a visible New chat action. The conversation header, message history, file cards and composer have larger touch targets and more readable typography, with responsive layouts for desktop, tablet and phone. Existing chat behavior, CRM navigation, Appwrite authentication, attachment transfer and Supabase policies are preserved.

### Email and document formatting in messages

The composer includes a full-width rich-text editor and toolbar for bold, italic, underline, strikethrough, headings, quotes, numbered/bulleted lists, links and emoji. Pasting from Google Docs, Word, Gmail or Outlook retains common paragraph, table, list, font, emphasis and safe link formatting. Raw Markdown pipe tables are converted into real HTML tables; the first row is retained as data if it contains email addresses or URLs instead of being mistakenly consumed as a header. Website URLs and email addresses are automatically converted into clickable links. Light/white pasted font colors with insufficient contrast on the message background are normalized so text remains visible. The send action reads the latest editor value and blocks truly empty messages. Messages are rendered with a safe HTML allowlist; scripts, forms, embedded active content and unsafe link protocols are removed. Copying a message writes both formatted HTML and a plain-text fallback to the clipboard. Remote inline pictures are not embedded from copied HTML; attach the original image as a file instead. Message text supports up to 20,000 visible characters and 100,000 stored HTML characters.

### Features in this source package

- Private one-to-one messages and named group conversations.
- Transactional create-or-get direct conversations, preventing duplicate DM pairs.
- Group member management with owner/admin permissions, owner-only admin promotion/demotion, member self-exit and a 50-member limit.
- Message history with 30-message paging, per-conversation search, replies, 15-minute sender edits, soft deletion, emoji reactions and unread counts.
- Supabase Storage attachments in the private `chat-attachments` bucket. All file extensions and MIME types can be shared as downloads (including contracts, PDF, Office, archives, source files and other formats). The current Free plan cap is 50 MiB per file. Uploads send the original file bytes without resizing, recompression or transcoding; the exact original byte count is stored and shown. Files larger than 6 MiB use resumable 6 MiB chunks; private authenticated downloads return the stored file bytes.
- Employee-specific desktop notification, sound and preview settings. Browser permission is requested only by the explicit Enable action. Per-conversation muting uses `chat_members.muted_until`.
- A dynamic tab title and temporary generated favicon badge; the original `public/favicon.svg` stays unchanged and is restored when unread count reaches zero.
- A secure short polling fallback (messages and unread counts), rather than public Realtime channels. It checks conversation membership through RLS, suppresses own/active/muted notifications and de-duplicates message IDs across tabs where supported. Notifications require the CRM session/browser to remain open; there is no Web Push after browser shutdown.
- Daily 60-day retention through a Vercel Cron endpoint. The job deletes Storage objects before removing message rows so failed storage deletion leaves database rows for a safe retry.

### Database and migrations

The connected project `nvkhqdixakzwwvuefrjy` has these additive chat objects:

- `chat_profiles` — verified mapping from the existing Appwrite employee ID to a stable Supabase UUID.
- `chat_conversations`, `chat_members`, `chat_messages`, `chat_attachments`, `chat_reactions`.
- `chat_notification_preferences` — per-employee desktop/sound/preview preferences.
- Private Storage bucket `chat-attachments`.
- `chat_private` helper schema and membership/role-check helpers; conversation creation, group administration, read-marker, conversation-list and unread-count RPC functions.

Row Level Security is enabled and forced on all seven chat tables. Browser-side profile synchronization is prohibited; the verified server bridge performs profile upserts. Conversation and message reads require membership. Owners/admins of a group can manage that group; CRM-wide Owner/Admin roles do not grant access to unrelated direct messages. `chat_messages` cannot be reassigned to another conversation or sender. A deleted message is blanked and cannot be restored. The migrations in `supabase/migrations/` reproduce the database changes applied to the connected project, including column grants, group-size cap, owner-only group-role management, and the earlier signed-token profile/directory RPCs retained in migration history. The current bridge provisions verified profiles through the Supabase Edge Function using its server-only secret key; the older RPCs are not part of Team Chat startup.

Private channel Realtime has not been enabled. The application uses short polling as the conservative fallback permitted by the design specification. Do not add a blanket `USING (true)` policy to `realtime.messages` or enable public channels for private employee messages.

### Supabase setup and deployment

For the connected project `nvkhqdixakzwwvuefrjy`, the chat database migrations are already applied and the `chat-identity` Edge Function is deployed. The repository includes its source in `supabase/functions/chat-identity/index.ts` and sets `verify_jwt = false` for this function in `supabase/config.toml`.

For a new Supabase project, apply the migrations in `supabase/migrations/`, then deploy the function with `supabase functions deploy chat-identity --no-verify-jwt`. Supabase supplies the server-side secret/publishable API key dictionaries to its hosted Edge Function runtime. No Custom OIDC provider registration, CRM issuer URL, Vercel OIDC signing variables, or Vercel chat identity endpoint is needed.

The browser embeds only the Supabase project URL and publishable key in `src/lib/supabaseConfig.js`. Never copy a Supabase secret/service-role key into `src/`, a `VITE_` variable, or any browser bundle.

### Optional Vercel configuration (unrelated to Team Chat startup)

| Variable | Purpose | Scope |
|---|---|---|
| `VITE_GEOAPIFY_API_KEY` | Existing browser city search | Browser; restrict by origin |
| `CRON_SECRET` | Bearer secret for the separate daily retention endpoint | Server only |
| `SUPABASE_SECRET_KEY` | Optional secret for the separate daily retention endpoint | Server only |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy fallback for that retention endpoint | Server only |

These retention variables do not participate in Team Chat login or profile sync. `SUPABASE_URL` can also be set for the retention endpoint but defaults to the embedded project URL.

### Retention

`api/chat-retention.js` is scheduled by `vercel.json` at `0 2 * * *` (daily, UTC). Set a strong random `CRON_SECRET` in Vercel. The job selects messages older than 60 days in bounded batches, removes their actual Storage objects first, then deletes message rows (which cascade attachment metadata and reactions). It logs aggregate counts only, never message or file content. If Storage deletion fails, message rows remain so a later run can retry. Vercel Cron must be enabled for the deployed Vercel project; otherwise invoke the protected endpoint from an external scheduler.

### Local checks

```bash
npm ci
npm run build
npm test
```

The chat browser UI uses the project's existing Appwrite auth, UI components, Tailwind styles and lucide-react dependency. The Team Chat message API is in `src/lib/chat.js`; UI components are in `src/components/chat/`; global unread/notification handling is in `src/context/ChatNotificationsContext.jsx`; tab indicator helpers are in `src/lib/chatNotifications.js`.

### Credential handling

Existing CRM API implementations and configuration are kept in the source package. The browser source embeds only the public Supabase URL and publishable key. Supabase secret/service-role keys and `CRON_SECRET` must remain server-only and must not be added to client bundles. No credentials were rotated or deleted by the chat database migrations.


## Team Chat V12: plain composer and spreadsheet tables

- The default message composer is a conventional, styled multiline textarea. Text messages no longer use a rich contenteditable surface.
- A separate **Paste table** action opens a dedicated import dialog for tab-separated Google Sheets / Excel clipboard data, CSV, and Markdown pipe tables.
- The import dialog previews rows and columns and lets employees select whether the first row is a heading. Data-looking first rows (containing email addresses or URLs) are kept as normal records.
- Tables are inserted into the outgoing chat message as escaped, sanitized HTML tables. Website URLs and email addresses in cells become clickable.
- Each table supports up to 200 rows and 20 columns, and message limits remain 20,000 visible characters / 100,000 HTML characters. The spreadsheet import preserves cell text and grid structure; TSV/CSV clipboard formats do not carry spreadsheet formulas, merged cells, fills, fonts or custom cell colors.
- Attachments remain unchanged and retain the existing file size / original-byte transfer behavior.


## V13 — Compact conversation-first composer

- Reduced the message composer default height to a single-line 48px input.
- Added content-aware textarea growth up to 128px when the employee enters multiline text.
- Consolidated Attach, Paste table, character count and Send onto a single compact action row at desktop widths.
- Removed the redundant multi-row helper/footer layout that was consuming the conversation viewport.
- Reduced the composer scroll cap so attachment queues cannot crowd out the message history.
- Preserved existing file uploads, spreadsheet import, reply UI, message limits and keyboard behavior.
