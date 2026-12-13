# ZARRAR Productivity Tools

The `/tools` section is available to all signed-in employees. It contains four focused tools:

1. **Quick Notes** — employee-private notes, checklists, pinning and date/time reminders. A reminder triggers at its exact date/time, creates one entry in the shared Notification Center, and repeats only as a bottom popup every 15 minutes until marked done or cleared.
2. **Personal Snippet Vault** — employee-private text snippets with categories, search, pinning, one-click copy and JSON backup/restore. Company-approved materials remain in the separate Material Library.
3. **Global Time Zone Planner** — uses the device's detected IANA time zone as the local reference, and lets an employee search for a city or town (for example, `Johnstown, Colorado, United States`). Results show current local time in a 12-hour AM/PM format, local date, UTC offset, business-hours status, and a Daytime/Nighttime label. A user can save selected search results to **Your saved comparison**; those saved locations persist in localStorage for that employee on that browser. Searched city day/night labels use solar position; the device-local card uses a local-time estimate. The previous meeting-time conversion form is not part of this tool.
4. **Outreach Calculator** — calculates campaign results only from values entered by an employee: reply rate, interested reply rate, not-interested reply rate, positive/negative share of replies, client conversion rate, and close rate from interested replies. The working draft is automatically saved to localStorage, and users can save, restore and delete up to 30 campaign snapshots in Calculation history. It does not plan sending volume, mailbox capacity, meetings or campaign duration.

## Location search setup

The location search uses Geoapify Geocoding API. Add a browser API key to the Vite environment before use:

```dotenv
VITE_GEOAPIFY_API_KEY=your_restricted_geoapify_browser_key
```

Create a key in the [Geoapify MyProjects console](https://myprojects.geoapify.com/). Because a browser key is visible to users, restrict it to the CRM's allowed HTTP referrer/origin (for example, the staging CRM hostname and production hostname). Do not use an unrestricted key. Geoapify's free plan currently documents commercial-app usage with Geoapify and OpenStreetMap attribution and a 3,000-credit daily quota; check the provider's live terms and quota before launch. The UI includes the required attribution links. Location searches are only made when an employee submits a query; no autosuggest polling is performed.

## Personal data and privacy

Quick Notes, Personal Snippet Vault, saved time-zone comparisons and calculator drafts/history use localStorage keys namespaced by the authenticated Appwrite user ID. Data is device-specific and never sent to Appwrite. Notes and snippets support JSON export/import; tool settings and calculator history remain in the browser. Avoid storing passwords, payment information or confidential client data.

## Calculation definitions

- Reply rate = total replies / emails sent × 100.
- Interested reply rate = interested replies / emails sent × 100.
- Not-interested reply rate = not-interested replies / emails sent × 100.
- Positive share = interested replies / total replies × 100.
- Negative share = not-interested replies / total replies × 100.
- Client conversion = clients won / emails sent × 100.
- Close rate from interest = clients won / interested replies × 100.

Rates display as unavailable until a valid denominator is entered. The tool flags inconsistent counts rather than silently changing them. These calculations describe the values employees enter; they do not send emails, connect to mailboxes or predict deliverability.
