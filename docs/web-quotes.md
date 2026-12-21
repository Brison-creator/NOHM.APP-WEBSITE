# "Get 3 quotes free" on the web: `/quotes/start`

Owner, 2026-12-21: homeowners start a Three Quotes request on the site, the way landlords set up a rental on `/join/landlord`. Branch `web-three-quotes` (site and backend). Not merged, not live.

## What Three Quotes is on the server, and what that means here

- A request is for a **category** (26 today: 11 replacements such as HVAC system, water heater, roof; 15 home projects such as fence, flooring, kitchen remodel), not a trade and not a problem. There is no free-text description and no "when" question. The app asks: "yes, I'm replacing it / it's a real project" (a repair goes to the standard request), a readiness confirmation, a few tap-an-answer questions from the category's template, a second-quote question on some replacements, and how they plan to pay.
- A request reaches pros only after the **photo walkthrough**: 2 to 4 photos and a 15-second video per item, at least 1024×768, the video 14 to 16 seconds, taken with the app's camera (the server refuses a camera-roll file), then a safety notice and an attestation. So the site starts the request and saves its answers as a draft; the app's My requests shows it and carries on at the safety notice. The site never says the request was sent.
- Pros are offered a request by **county and trade**: a live market for the county, and pros with Quote Availability on who serve it and hold the category's trade. A home in a county with no market can't even start a request (the server answers `MARKET_NOT_AVAILABLE`).

## Steps

| Step | Screen | Server |
|---|---|---|
| 1 Job | "Get 3 quotes free." The server's jobs as tiles (replacements, then projects). A repair: `/book`. | `GET /three-quotes/web/categories` (public) |
| 2 Details | The yes/no, the category's questions, the second quote where offered, how they plan to pay, then "Then you show the job, in the NOHM app" with the walkthrough's own confirmation as a tick box. Kept in this browser until there is an account (no free text, no contact detail). | none |
| 3 Account | The shared sign-up or sign-in (Google, phone, email), `role: HOMEOWNER`. A pro's or renter's account is offered "Add a home to my account". | the auth routes; `POST /me/profiles/HOMEOWNER`; `GET /auth/me`, `GET /properties`, `GET /replacement-requests` |
| 4 Home | A home already on the account, or the address (autocomplete), "A house" or "An apartment, condo or duplex" (multi-unit homes are the app's). | `GET /places/autocomplete`, `/places/details`, `POST /properties/check-type`, `/properties/shell`, `/properties/:id/confirm` (`X-NOHM-Context: home`) |
| then | "See who can quote it": the coverage answer first; only on a yes, the request and its answers. One idempotency key a visit, so a retry is the same request. | `POST /three-quotes/web/coverage {propertyId, categoryKey}`; on yes `POST /replacement-requests`, `PATCH /replacement-requests/:id` |
| Result, yes | "Your request is saved." What's done, then "Next, in the NOHM app": show the job, send it, compare quotes. The stores through `/get`. | |
| Result, no | "We're signing up pros in your area." Nothing started or sent; the server has noted the interest. | (the coverage call wrote a `THREE_QUOTES_COVERAGE_INTEREST` audit event: job, reason, county, the home's id) |
| Result, sent | Back later, once sent from the app: "Your request is in." or "2 quotes so far." | `GET /replacement-requests` (`submittedAt`, `quotesReceived`) |

Quotes themselves are read, compared, messaged about and chosen in the app. Nothing on the web shows them (`business.nohm.app` is the landlord and Business portal).

## The server routes this needs (backend `web-three-quotes`)

`src/modules/three-quotes/web/`: `GET three-quotes/web/categories` and `GET three-quotes/web/coverage?categoryKey&state&county` (public, read-only, each with its own limit; coverage answers `{ covered }` and nothing else), and `POST three-quotes/web/coverage` (the signed-in homeowner's own home; a no is noted once per home and job). No schema change. Off (404) with the rest of Three Quotes while `THREE_QUOTES_ENABLED` isn't set; the page then says "Quotes on the web are coming." with the stores.

## Files

```
public/quotes/start/index.html, app.js, start.css   the page, its state and steps
public/quotes/lib/quotes.js                         the rules (pure)
public/quotes/ui/screens.js                         the screens
public/nohm/api.js                                  `quotes`: the five calls
tools/quotes/quotes.test.mjs, report.test.mjs       node --test tools/quotes/*.test.mjs
tools/quotes/categories.fixture.json                the server's category answer, recorded from the backend's templates
tools/quotes/shots.mjs                              every step on a mocked server at 320/390/430, both endings, the failures
tools/quotes/server-e2e.mjs                         the same against a real local server, then the app's calls and the pro's
```

Refresh `categories.fixture.json` when the backend's templates change (it is `webCategory()` over `LAUNCH_CATEGORIES`).
