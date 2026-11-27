# AiRiftBoundAgent

Recommends Riftbound Nexus Night events from the existing Browserless scraper.
The backend fetches public event descriptions before Gemini ranks events by the requested priorities.
Cards show published reward excerpts and expandable descriptions, with unknown rewards labeled clearly.
Approving a card logs `approval` in the server terminal and adds the event to Google Calendar when connected. Event registration is a separate step.

## Run

Use Node.js 22 or newer. From this folder:

```powershell
npm install
Copy-Item .env.example .env
```

Fill in `GEMINI_API_KEY` and `BROWSERLESS_TOKEN` in your local `.env`, then:

```powershell
npm start
```

Open http://localhost:3001. Search for a city, select it from the dropdown, and enter your preferences. City lookup fills in coordinates and time zone automatically using Open-Meteo and GeoNames.
Only Nexus Night events are currently scraped, matching the original scraper.

Gemini defaults to `gemini-3.8-live` using the Google GenAI SDK's Live WebSocket API.
The backend sends text preferences and scraped events, then receives structured selections
through the `submit_recommendations` function call. It validates the choices, acknowledges
the call, and closes the session. Audio output is not played or saved; no microphone is needed.
A session times out after 45 seconds. If the model answers without calling the function,
the API returns a clear error so the user can retry.
`GEMINI_MODEL` must name a compatible Live model. There is no fallback to a text model.
Use an eligible free-tier API project if you want free usage; quota and billing depend on your account.
Browserless requires its own token and has separate usage limits.
Keys remain on the backend. No Riot credentials are needed for this feature.

## Google Calendar

Google Calendar is optional. You can browse and approve events without connecting a Google account.
When connected, the agent checks free/busy times and adds approved events to your primary calendar.
When connected, search results skip events that overlap anything on your calendar, and
approval checks again before adding the event (the calendar may have changed since the search).
If an event is already on your calendar, approval reports that it was already added.

### Local setup

1. Select or create a Google Cloud project and enable the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) in that project.
2. In **Google Auth Platform → Audience**, use **External** with publishing status **Testing** and add the Google account you plan to connect under **Test users**.
3. Create an **OAuth client ID** of type **Web application** with this authorised redirect URI:
   `http://localhost:3001/api/calendar/callback`
4. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Run `npm start`, open http://localhost:3001, and click **Connect Google Calendar**. Sign in with the test account and grant both requested permissions.

### Testing with friends

Each friend should run their own local instance and connect their own calendar. If their instance uses your OAuth client, add the Google account they will sign in with under **Audience → Test users**. Friends who only want to browse events can skip Google Calendar setup.

Each server stores one Calendar connection. Anyone using a shared instance uses the same calendar, and connecting a different account replaces that connection. Hosting one instance for multiple users requires app sign-in and separate Calendar credentials for each user.

### Troubleshooting

- **`SERVICE_DISABLED` or `accessNotConfigured` (403)** means the Calendar API is disabled in the project that owns the OAuth client configured by `GOOGLE_CLIENT_ID`. Select that project in Google Cloud Console, enable the Calendar API, and retry approval.
- **Missing permissions or expired access** can be resolved by reconnecting Google Calendar and granting both requested permissions.
- **`redirect_uri_mismatch`** means the callback URL must match the OAuth client's authorized redirect URI exactly. If you change `PORT`, update `GOOGLE_REDIRECT_URI` and the authorized redirect URI in Google Cloud.
- For other approval failures, check the server terminal for `Google Calendar API error`, which reports the failed operation, HTTP status, and any Google error codes.

### Calendar behavior

- Two scopes are requested: `calendar.freebusy` (busy times only, no event titles) and `calendar.events`
  (to add approved events). If either box is unticked on Google's screen, the connection is refused.
- Listings don't publish an end time, so each event is treated as a 3-hour block.
  Change this with `CALENDAR_EVENT_HOURS`.
- Events without a published start time are shown as "couldn't check" and can't be approved while
  the calendar is connected, because a clash can't be ruled out.
- The search checks up to 60 days from the start of its calendar lookup window. Approval checks the event's time again.
- Tokens are saved to `.google-calendar-token.json` (gitignored). **Disconnect** removes the saved tokens and requests revocation from Google. Keep the token file and `.env` private.

## API

`GET /api/cities?q=Surrey` returns `{ cities }` with ID, label, latitude, longitude and timeZone.
The dropdown uses this lookup; results are cached for one hour. No additional API key is needed.
The public Open-Meteo endpoint is for non-commercial use; review its terms before commercial deployment.

`POST /api/recommendations`:

```json
{
  "preferences": "Events under $20 this weekend",
  "location": "Surrey, BC, Canada",
  "latitude": 49.1913466,
  "longitude": -122.8490125
}
```

Returns `{ requestId, cards, message }`. Each card includes `id`, `title`, `date`,
`type`, `price`, `players`, `capacity`, `store`, `distance`, `location`, `url`, and `reason`.
Unknown numeric details are null. Cards also include description, rewards, startsAt, address,
detailsStatus and availability. Detail-page timestamps are shown in America/Vancouver by default;
API clients can supply an IANA timeZone. If details fail, the listing date is retained.
Next week means the next Monday through Sunday in that time zone. Full/waitlisted events are excluded.
Descriptions are fetched directly from public event pages, with four workers and a five-minute cache.
The model may return up to 20 matching cards from the fetched listing; the response reports the listing count.
This is not an exhaustive search of every event or listing page.

`POST /api/approvals`:

```json
{ "requestId": "value from recommendations", "eventId": "card id" }
```

Returns `{ status: "approved", eventId, message }`.
Only recommended events can be approved; repeated approvals log once.
Recommendations expire after 30 minutes or a restart. Up to 500 searches are retained in memory.
The request ID is an unguessable lookup token, not a user login: keep it private.
Replace the marked log in `backend/app.ts` with the registration handoff when ready.
Before adding real registration or deploying publicly, connect authentication and persistent
user-owned approval records. This demo binds to localhost and has no user accounts.

`GET /api/calendar` returns `{ configured, connected }`. `GET /api/calendar/connect` redirects to
Google's sign-in, which returns to `/api/calendar/callback`. `POST /api/calendar/disconnect` removes access.
When connected, cards include `calendarStatus` (`free` or `unknown`); clashing events are left out.
Approval returns 409 if the event clashes or has no start time.

Errors return `{ error }`: 400 invalid input, 404 missing/expired recommendation,
429 quota/concurrency limit, 502 upstream failure, 503 missing configuration, 504 timeout.
The demo uses same-origin calls; a separate frontend can proxy /api to this server.

## Checks

```powershell
npm run typecheck
npm test
```

Tests mock the scraper and Gemini; they do not use keys or register for events.
The existing Playwright login experiments are separate and are not run by `npm test`.
The original `Scrape.js` is retained as a prototype; the app uses `backend/events.ts`.
The parser follows that prototype's page layout and may need updating if Riftbound changes its markup.

References:
- https://aistudio.google.com/docs/pricing#gemini-3.8-live
- https://aistudio.google.com/docs/live-api/tools
