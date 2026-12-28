# Web sign-up for pros, renters and landlords: `/join`, `/join/renter`, `/join/landlord`

The same NOHM sign-up the app uses, then each role's onboarding against the server. A pro can do the long part (profile, documents, Stripe identity, the Standard) from a desk; a renter accepts the landlord's invite in two codes. Jobs, shifts, estimates, rent and repairs stay in the app.

Branch: `web-booking` (with `/book`). Not merged.

## Pro: `/join`

| Step | Screen | Server |
|---|---|---|
| Account | Sign up with `role: CONTRACTOR` (phone: first, last, mobile, optional email → text code; or email: first, last, email, mobile, password → text code), or sign in. Same shared screen as `/book`. | `POST /auth/phone-signup/send-otp`, `/verify-otp` or `/auth/email-signup/send-otp`, `/verify-otp`; sign-in routes; then `GET /auth/me`, `GET /contractors/dashboard` |
| Invite code (optional) | Right after sign-up (and from the profile's "Have an invite code?" link): the code is prefilled if the server has an invite for this phone; look it up (who sent it), then accept. Only a pro account at the invited phone can accept; a refusal shows the server's message. Skip moves on. | `GET /contractor-invites/check-phone`, `GET /contractor-invites/code/:code`, `POST /contractor-invites/accept { inviteCode }` |
| Profile | Name, business name, main trade + optional second (from `GET /trades`), home ZIP, radius 10/20/30, years, license number, service call fee, hourly rate, bio. One save. | `PATCH /contractors/profile` (the full DTO: `firstName, lastName, businessName, baseZip, serviceRadius` always; `primaryTradeId, secondaryTradeId, bio, licenseNumber, yearsExperience, serviceCallFeeRange, hourlyRateRange` when filled) |
| Documents | Headshot and driver's license (needed before dispatch), trade license when the trade needs one, proof of insurance. Each uploads on pick; replace any time before review; rejected ones say why. Skippable. | `POST /contractors/documents` (multipart `file` + `docType`), `GET /contractors/documents` |
| Payouts | Opens Stripe Connect in a new tab; this page polls status every 5 s and moves on when Stripe reports complete. | `GET /stripe/connect/status`, `POST /stripe/connect/create` or `/refresh` |
| Agreement | The NOHM Standard (the site's own list from `/local-pros`), signed by typing the account name. | `POST /contractors/video-complete` (best effort), `POST /contractors/attestation` |
| Safety pledge (only while the server has it on) | One sworn question after the Agreement, for new pros: the server's `PRO_SAFETY_PLEDGE_ENABLED` (off by default). While on, the dashboard carries `safetyPledge` and the checklist a `safetyPledge` item; off, neither is there and this step doesn't exist. **Every word on the screen is the server's** (`wording` from `GET /contractors/safety-pledge`; the owner changes them in the backend's `pledge-wording.ts`, no site release); the site types none of them and never says NOHM ran a background check (it is the pro's own statement). Two big answers; a Yes opens a required explanation (the server's 20 to 2,000 characters, counted) and up to five optional photos or PDFs; then the oath, the typed full legal name (the server checks it against the account's last name and says so in its own words) and today's date. A No goes on to Submit; a Yes shows the server's calm screen (reviewed case by case) and can still submit. A pro who sent their application from an app that can't show the step lands here first. | `GET /contractors/safety-pledge`, `POST /contractors/safety-pledge` (`{ version, answer, typedName, explanation? }` as JSON, or the same fields plus `files` as a form) |
| Submit | Review with Edit links; the four server-checked items block the button until done (profile, trade, Stripe, attestation); documents don't. | `POST /contractors/submit-review` |
| Status | Under review / almost there / action required / approved / live, from the dashboard. Rejected documents are listed with the reviewer's note and can be re-uploaded when the server allows. | `GET /contractors/dashboard` |

`POST /contractors/submit-review` is sent with `{ safetyPledge: true }` ("this site can show the pledge step"), so the server may refuse a submit that is missing it; apps that can't show it are let through and told to answer here.

Where a returning pro lands is decided by `proStepFor(dashboard)` in `lib/pro-flow.js` from the server's `applicationStatus` and `checklist`. Nothing about progress is stored on the site; a reload re-asks the server.

Stripe's return and refresh pages (`/stripe/return`, `/stripe/refresh`) are static and shared with landlords' rent payouts, so they claim nothing about status: back from Stripe, open the NOHM app to see where you are (or go back to the nohm.app tab, which has been polling). They link no app route: the app has no universal link and Android no `nohm://` scheme.

## Renter: `/join/renter`

| Step | Screen | Server |
|---|---|---|
| Account | Sign up with `role: TENANT`, using the phone the landlord has (the invite is matched to it). | auth routes, then `GET /tenants/my-property` |
| Invite | Invites for this phone are listed (address, landlord, rent, due day, start); or type the 6-digit code from the landlord's text. | `GET /tenants/my-invites`, `GET /tenants/invite/:code`, `POST /tenants/invite/:code/send-otp` |
| Confirm | The one-time code we texted. | `POST /tenants/invite/:code/accept {otpCode}` |
| Done | The home (with its HIN), the lease line, the landlord; rent, repairs and documents point to the app. | `GET /tenants/my-property` |

An account of the wrong kind (a homeowner on `/join`, a pro on `/join/renter`) is told so and offered sign-out; a role can be added to an existing account in the app.

## Continue with Apple (2026-12-25)

On the shared account screen, so on `/join`, `/join/renter`, `/join/landlord` and `/book`, on both tabs. Shown only while the server's `GET /config/features` says `webAppleSignIn` (its `WEB_APPLE_SIGNIN_ENABLED`, off by default). First on an iPhone, iPad or Mac; right after Google elsewhere. It is there inside Facebook's and Instagram's browsers too, where Google can't sign in: the whole page goes to Apple and back, no popup.

`public/nohm/apple.js`: the tap keeps a random value in the tab and sends its SHA-256 (`POST /auth/apple/web/start`); the server's callback returns to the same page and query (the ad's tags and `?qr=&qp=` with it) with `#apple=<handoff>`, which the page removes at once and trades with the random value (`/finish`). Then as Google: signed in, or a new person's phone and code (`/signup-with-phone`) and the same new-account count. A handoff this tab didn't start is never sent. A cancel at Apple says nothing. The button follows Apple's guidelines (black, white logo, "Continue with Apple"): keep it so. The server's side: `docs/architecture/auth.md`, "Sign in with Apple on the web", in the backend repo.

Tests: `tools/join/apple.test.mjs`; `SHOTS=/tmp/shots node tools/join/apple-e2e.mjs` (a browser, everything mocked).

## Google or Apple finds no account

`public/nohm/social.js`. A Google or Apple sign-in whose email has no account (`needs_signup`) used to go straight to the phone step of a **new** account, whatever they were doing; a landlord made a second account that way (owner, 2026-12-28).

- **Signing in** (any `signin*` screen, "Still no code?" there too): "One quick thing.", then the app's words, "There's no NOHM account with this Google email yet. If you signed up another way, go back and use that.", with **I already have a NOHM account** (back to Sign in, nothing kept) and **Create a new account** (on to the phone step). Google's own email is shown, since phones hold several; Apple's isn't (it is often a relay address). The words are twins of the app's `role_picker_sheet.dart`.
- **Signing up** (the form, an ad's first screen, "Still no code?" there): unchanged, one tap to the phone step.
- Google opened in Chrome from Facebook's browser on Android carries `?signin=1` when they were signing in, so Chrome opens on Sign in and says the same.

On `/join`, `/join/renter`, `/join/landlord` and `/book`. Tests: `tools/join/social.test.mjs`, and the last section of `tools/join/rescue-e2e.mjs`.

## When the server can't answer, and numbers that already have an account (2026-12-28)

Found by running the page against the real server; a stub answers too kindly.

- **A server that is down or restarting never signs anyone out.** `nohm/http.js` `serverTrouble` (offline, 408, 429, 5xx): the session stays, on the page's own reads and on `/auth/refresh`; `/join/landlord` says "NOHM is taking a moment. Everything you saved is kept." with Try again. Only an answer about the person (401, 403) signs out.
- **Nothing waits forever.** Every call gives up after 30 seconds (uploads 5 minutes) with "NOHM is taking too long to answer." "Internal server error" and a gateway's HTML page are never shown.
- **The "I'm human" box that didn't come** because `/config/web` failed is asked for again after the send the server refused.
- **409 `PHONE_HAS_ACCOUNT`** (phone, email, Google and Apple sign-up): "This number already has a NOHM account." with "Text me a code to sign in", the number filled in. The server's own words say "your email and password", which a phone sign-up never had. "Account not found" when signing in by text offers "Create a new account".
- **A rent set in the app with no start day** is still the rent step: the server starts no listing without a date.
- **Listing photos** are made JPEGs of up to 2048 px first (`book/lib/photos.js`): the server takes JPG, PNG and WebP up to 10 MB. The ones refused are named with the reason on the next screen.
- **An account that has proven neither its phone nor its email** (the app's landlord quick sign-up) is refused by `POST /rentals/listings/…` and `POST /rentals/plans` (backend `common/unproven-account/allow-list.ts`). The web never has one signed in: every web sign-up proves a phone, and the only web sign-in open to one is the emailed code, which proves the email. A web sign-up without a phone code would need those routes, or a phone step before the details.

## Files

```
public/join/
  index.html, renter/index.html   the two pages (<body data-join="pro|renter">), sharing /book/book.css + join.css
  join.css                        step bar, selects, document rows
  app.js                          state, navigation, refresh() from the server, role check
  lib/pro-flow.js                 proStepFor, submitBlockers, docsMissing, profileProblems/profileBody, statusCopy, attestationProblem
  lib/renter-flow.js              code checks, renterStepFor, inviteLine
  ui/pro-screens.js               profile, documents, payouts, agreement, review, status
  ui/renter-screens.js            invite, confirm, done
public/nohm/                      shared by /book and /join (moved out of /book in this change)
  http.js, session.js, api.js, dom.js, format.js, google.js, apple.js, signup.js, account.js
tools/join/
  flow.test.mjs                   7 tests on the rules and bodies
  pledge.test.mjs                 the safety pledge: the step only while the server has it on, the form's rules, exactly the server's fields, none of its words kept here
  pledge-e2e.mjs                  headless Chromium: off (never fetched), a No, a refused name, a Yes with an attachment, 320 wide and large text
  e2e.mjs                         headless Chromium: pro end to end (Stripe tab + poll), renter end to end, wrong account type, a homeowner invited to rent adds renting
```

Also: `public/menu.js` (Join as a Pro), `public/pros/index.html` (hero button and the join section point to `/join`; the mailto form stays), `public/renters/index.html` (hero button → `/join/renter`), `tools/book/stub-server.mjs` (pro and renter routes).

## Landlord: `/join/landlord` (taps first 2026-12-22, the web setup 2026-12-21)

Owner, 2026-12-21: do what ZipRecruiter does on the web: the whole setup first, then the offer with a real date. Landlords used to stop at "Next: add your rentals in the NOHM app". Owner, 2026-12-22 ("just do it like they do ... we need to get some people in", TurboTenant's funnel): easy tap questions first, the account form last, free-led words with the rent-collection price beside them. Two counts (2026-12-25: a cold ad visitor saw "Step 1 of 7"): "Step 1 of 3" up to the account, then "Set up your rental (optional): step 1 of 4", where the address, rent and details each have "Skip for now" (to the done screen, not counted as `done`). The first question opens with the line of the ad tapped (`utm_content`, `adLine` in lib/landlord.js), "Free to sign up, no card. About 2 minutes." and rent collection's price; a new ad that links here needs its line there. Each step after the account is saved on the server with the landlord's own sign-in and the same routes the app uses, every call with `X-NOHM-Context: rentals` (as the app's Rentals side sends it).

| Step | Screen | Server |
|---|---|---|
| 1 Question | "How many rentals do you have?" Five tiles (1 / 2–4 / 5–10 / More than 10 / None yet); a tap answers and moves on. "Already have an account? Sign in" goes straight to sign-in. | none: a HEAD to `/join/landlord/?step=q_rentals&v=1\|2-4\|5-10\|10plus\|none&src=…` |
| 2 Question | "How do your tenants pay rent now?" Four tiles (Cash or check / Zelle, Venmo or Cash App / Another app / I don't have a tenant yet), and Back. | none: a HEAD to `/join/landlord/?step=q_pay&v=cash\|zelle\|app\|none&src=…` |
| 3 Account | "Create your free account": "Free to add your rentals. No card needed to sign up." and "Rent collection is optional: $7.99/mo, first month free." (the price from `/pricing.js`). Apple (once on; first on an iPhone, iPad or Mac, else after Google), Google, then a phone, then email (inside Facebook's or Instagram's browser on an iPhone, where Google can't sign in, the phone first; the shared account screen: Turnstile, the agreements, the texting consent, Google from Facebook's browser), as `PROPERTY_MANAGER`. An account without the Rentals side is offered it (`POST /me/profiles/PROPERTY_MANAGER`). | auth routes, `GET /auth/me`; a HEAD to `/join/landlord/?signup=done&src=…&qr=…&qp=…` |
| Setup 1 Rental | "Add your rental. Free, takes 30 seconds." The address with the server's autocomplete, unit optional. An address already on NOHM under someone else, or the landlord's own home, is sent to the app (claim, or rent out your home). | `GET /places/autocomplete`, `GET /places/details`, `POST /properties/check-type`, `POST /properties/shell`, `POST /properties/:id/confirm` (`SINGLE`; with a unit `MULTI` with that one unit), `GET /properties` |
| Setup 2 Rent | Amount, due day (1–28), the day it's available (all required). | `PUT /rentals/:id/planned-rent` (and the open listing's rent and date when one exists) |
| Setup 3 Details | Beds, baths, square feet (optional), a description (30–1,000 characters, with an example and a counter), photos (optional, one request each). Saved as the app's draft listing; nothing is published. | `POST /rentals/listings/property/:id`, `POST /rentals/listings/:id/photos` |
| Payoff | "104 Oak St is in." The rental, the server's estimated value, the state's deposit, late-fee and notice figures. A piece the server doesn't return is left out. | `GET /rentals/portfolio-value`, `GET /landlord-law/states/:code` |
| Setup 4 Free month | "Collect January rent free." The date is the server's trial (30 days, `RENTAL_PLAN_TRIAL_DAYS`) as a Central-time day; "$7.99/mo, locked for 24 months" only before March 20, 2027 at the founding price, else the server's price. Offered only to a plans-v2 account that never agreed to a plan (the free month is once per account); a Founding Partner or a plan already on skips it. "Start my free month": the rental card in Stripe's card form, the plan terms (the server's words) agreed to, the rental put on the plan; the server starts it with its 30-day trial ($0 today). No Stripe key from the server: the button goes on to done and the plan starts in the app. "Not now": done. | `GET /rentals/plans`, `POST /stripe/customer/setup-intent?for=rentals`, `POST /stripe/customer/confirm-card?for=rentals`, `GET /rentals/plans/preview`, `POST /rentals/plans` |
| Done | What's done, the app's next steps (invite the tenant, connect the bank, turn on rent collection), the stores in the bottom bar, business.nohm.app. | |

The two answers: kept in the tab's sessionStorage until the account is made, and written into the address (`?qr=2-4&qp=zelle`) so the page opened again in Chrome from Facebook's browser on Android (the Google button's intent link carries the address) lands on the account instead of asking twice. They are **counts only**: each question once a tab on the first tap, and both again on the new account's count. Nothing is sent to the NOHM server: it has no field for them (`User.heardFrom` answers a different question, and the sign-up leads keep name, contact, method and stage only). Per-landlord answers would need a server field; add one there first, then send them after sign-up. Someone not signed in starts on the first question not answered (`entryStep`); a signed-in landlord never sees them.

No card is asked before the free-month step: the account and the first rental need none (the server asks for a card on file from the second rental, in the app), and the card form is on the free month's own screen, after "Start my free month".

### The one-screen start (a test, 2026-12-25)

Owner, 2026-12-25: "Make one ad the new design." In 48 hours all ten people who came straight from an ad left on "How many rentals do you have?" without a tap. So one ad's visitors see something before they are asked for anything.

- **Who:** `utm_content` in `AD_START_ADS` (`lib/landlord.js`; only `7104-back-direct`), or `?start=phone` on any link. An ad is added or taken out there; the test ends by emptying the list. Everyone else gets the steps above, unchanged.
- **First screen** (`adStart` in `ui/landlord-screens.js`, `quick` in `nohm/account.js`), the button above the fold at 390x664 and 320x568 with the "I'm human" box on: the ad's line; the blue card of the app's landlord Home (`/img/app/landlord-dashboard-660`, cropped in CSS; on a small phone its three numbers); "Free to sign up, no card."; rent collection's price; the line's own small print; the mobile number with the texting consent; the box; "Text me a code". Under it: Google or email (the account step, with Back; `?at=account` in the address, so Chrome opened from Facebook's browser on Android lands there), Sign in, the agreements. Inside Facebook on an iPhone the Google link is replaced by how to use it.
- **Order:** phone → the code and first and last name, one screen → the account → the two questions ("2 quick questions", each with Skip) → the optional setup. `POST /auth/phone-signup/send-otp` takes only the phone and role (with the box and the decoy); `/verify-otp` takes the code **and** the name in one request and makes the account, so the name is asked with the code, not after it.
- **Counts:** every count of a tab that was shown a start carries `&variant=ad-start` or `&variant=questions-first`, and a new one, `?step=first_seen`, says the first screen showed (either start). On the one-screen start the first screen is also `account_seen`, "Text me a code" with a real US number is `signup_started&v=phone`, and the `q_` counts come after `signup=done` (which then has no `qr`/`qp`). `tools/ads/report.py`'s "By ad" has a line for each ad and start. The answers given after the account are counted under "the new accounts said".

Where a returning landlord lands is `landlordStepFor` (lib/landlord.js) from the server's answers; the browser keeps only which rental and how the offer was answered (localStorage, no address, amount or name). Each step is counted with a HEAD to `/join/landlord/?step=rental_added|rent_set|details_set|offer_seen|offer_started|done&src=…` (`tools/ads/report.py`: "Web setup"). Since 2026-12-25 every count also carries the ad (`&utm_content=<ad>`, the address's or the tab's, `adTag`), and three more are sent once a tab: `?step=account_seen` (the account step, signing up), `?step=signup_started&v=phone|google|email`, `?step=setup_skipped`. The report's "By ad" block under "Landlord sign-up page" is made from them; someone sent on to Chrome from Facebook's browser on Android is a second person there, as in the page's total.

Phone first: one job a screen with its button in a bar at the bottom, lifted above an iPhone's keyboard (`--lp-kb` from `visualViewport`; Android resizes the page with `interactive-widget=resizes-content`); inputs 16px or more; tap targets 44px or more; no sideways scroll at 320.

Tests:

```
node --test tools/join/*.test.mjs                       # landlord.test.mjs: the questions, the answers' counts, the account's words; landlord-setup.test.mjs: the rules, dates, offer, payoff, counts
node tools/book/stub-server.mjs 8787 & node tools/join/e2e.mjs   # the questions → the account → the address, Sign in from the first question, Facebook's browser on Android
SHOTS=/tmp/shots node tools/join/ad-start-e2e.mjs       # (with the stub) the one-screen start: who gets it, the fold, Facebook's browsers, the questions after the account, the counts
SHOTS=/tmp/shots node tools/join/landlord-shots.mjs     # the questions, the account and every step at 320/390/430 on a mocked server, keyboard open, 200% zoom, failures
SERVER=http://localhost:3999 SERVER_LOG=server.log node tools/join/landlord-server-e2e.mjs   # a real local server, then the app's own calls
```

`landlord-server-e2e.mjs` needs the backend built and running locally on a throwaway database (`RENTAL_PLANS_V2=true RENTALS_FREE=true FOUNDING_PARTNER_LIMIT=0`, `CORS_ORIGIN=http://localhost:8091`, the admin prices at 799 and 0, as the live server's). It stands in only for Google Places; Stripe has no test key there, so the card step is covered by the mocked run.

## nohm.app/pro (the supply-house flyer)

The contractor flyer's QR code opens `/pro/?from=flyer`: the facts (the same as `/for/pros`), then a short form (first and last name, mobile, optional email, main trade from `GET /trades`, ZIP, optional business name) with the "I'm human" box. It posts to the server's `POST /recruit/interest` (a lead to call back in Admin, Recruiter, and an email to admin@nohm.app; website-only human check, 5 an hour per address), keeps what they typed in the tab's sessionStorage (`public/nohm/pro-prefill.js`, only those fields) and sends them on to `/join/?from=pro`. There the account step opens on phone sign-up with name, mobile and email filled in, and the profile starts with business name, main trade and ZIP wherever the server has none. They still tick the box and verify the text code: nothing about the account is skipped. The page is in the sitemap, not the menu. Rules in `public/pro/lib/form.js`; `tools/join/pro-form.test.mjs` and two runs in `e2e.mjs` cover it.

## Security and rules

- The server owns the application state and dispatch eligibility; the site never claims a pro is approved or live except from the dashboard.
- Bodies are exactly the server DTOs (`forbidNonWhitelisted`); `profileBody` is tested field by field.
- Documents go to the server's multipart route, 10 MB, image or PDF; nothing is stored on the site.
- Stripe identity happens on Stripe's page in its own tab; the site only holds the link for the click.
- The Standard text is the site's own list; no policy is invented.
- Same `?api=` localhost-only rule, no innerHTML, no token on public calls, as `/book`.

## Owner actions

1. The same `CORS_ORIGIN` change as `/book`.
2. `STRIPE_CONNECT_RETURN_URL` / `STRIPE_CONNECT_REFRESH_URL` on the server should be `https://nohm.app/stripe/return` and `https://nohm.app/stripe/refresh` (they're empty in `.env.example`). The refresh page is static; a pro who lands there goes back to `/join`, which makes a new link.
3. Approving pros is still the admin panel's job (`PATCH /admin/contractors/:id/approve`, document review). Nothing here changes that.

## Tests

```
node --test tools/join/*.test.mjs
node tools/book/stub-server.mjs 8787 &   # then
node tools/join/e2e.mjs                  # SHOTS=/tmp/shots for screenshots
```

## Open issues

- **Phone-first sign-up** (same as `/book`): a pro or renter still needs an email and password. A server `/auth/phone-signup` would cut the account step to one field.
- **Pro invites** (`/contractor-invites/*`, the app's "did someone invite you" step) aren't on the web yet; the server auto-matches by phone, so an invited pro loses nothing by signing up here, only the "invited by" attribution. Easy to add as a step after the account.
- **The onboarding video** has no URL the site can play; `video-complete` is sent best-effort and the server treats it as optional.
- **License state, insurance details, EIN/W-9**: no contractor-facing endpoints exist; the review collects them. If the server grows them, add fields to the profile screen.
- **Approval status by text** is server-side; the status page says "we text you".
