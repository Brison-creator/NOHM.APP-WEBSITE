# The monthly law check

Has a state changed a law one of NOHM's forms relies on? Run it each month,
after the refresh (`README.md`, "Monthly refresh"). It reads public sources and
writes a log. **It never changes a form's words**: those live in the server, and
a person approves them. It is not legal advice or a legal review, and nothing on
the site may call it one.

## What to check

`statutes.json` lists, for each state, every document on the page (the PDFs the
server gives out and the forms made only in the app): its version, every
citation on it, and the sources it was written from. A row with `"pdf":false`
and a `reason` is one the server doesn't give out in that state. For each state:

1. **Each citation.** Open that section at the state's own legislature or code
   site. Use `sources` as a starting point only: where it is a private copy
   (FindLaw, Justia), find the official page. Compare the section, its history
   note and its effective dates with the form's version date and the last entry
   for it in the log. Look for: amended, repealed, renumbered, or a change with
   a later effective date.
2. **New laws.** Search the legislature's site for landlord-tenant acts passed
   or taking effect since the last run that touch: notice before entry, notice
   of a rent increase (and any rent cap), the condition of a home at move-in and
   checklists, and for the app's forms: unpaid rent, lease violations, ending a
   tenancy, deposit itemization, property left behind. Some forms cite nothing
   because the state had no statute: this is where a new one is found.

A page that wouldn't open was not checked. Say so in the log with low
confidence, and leave `lastLawCheck` where it was.

## The log

One entry in `law-check-log.json` per thing read, added at the end, never
edited later:

```json
{ "date": "2027-02-01", "state": "AR", "citation": "Ark. Code Ann. § 18-17-602", "source": "https://…", "changed": "", "confidence": "high", "action": "none" }
```

- `citation`: exactly as in `statutes.json`, or a list of them when one page
  covers several. `null` for the state's search for new laws: every state has
  that entry every month.
- `source`: the https address that was read. For a search, the results page.
- `changed`: what changed and when it takes effect, or `""`.
- `confidence`: `high` (the official text was read), `medium`, `low`.
- `action`: `none` or `needs owner review`. A change that needs nothing also has
  a `why`.

`node tools/docs/law-check.mjs` lists what is still missing for a check
finished today.

## When something changed

- **Tell the owner**, always: the state, the document, the citation, the link,
  what changed and when. If in doubt, tell.
- **Serious** (the form now looks wrong: a number of days, a required sentence,
  a repealed section, in force now or before the next check): hold it, today.
- A document made in the app can't be held here. Tell the owner at once: the
  same form in the app needs the same look, for a held PDF too.

## Holds

Add to `holds.json`:

```json
[{ "state": "arkansas", "document": "notice-of-entry", "reason": "§ 18-17-602 now asks for 48 hours", "since": "2027-02-01" }]
```

`state` is its name in small letters with hyphens (`new-york`), `document` one of
the documents' page addresses (`slug` in `documents.json`); `reason` is for us and is on no page. Then:

```
node tools/docs/server-status.mjs <nohm-backend>   # commit it there
node tools/seo/build.mjs                           # commit it here
```

**The server's deploy is what stops it**, for everyone, links already made too, so
it goes first. The site's then says "Being updated for Arkansas" on the card and
the document's page, with no download. In between, a tap says the document isn't
available for that state right now. Copies already downloaded can't be called back:
each one's stamp says where the current version is. Lift a hold only when a form
change a person approved is live on the server: delete the entry and run the
refresh.

## Finishing

1. `node tools/docs/law-check.mjs` says every state and every law cited has been
   checked.
2. Set `lastLawCheck` in `public/free-landlord-documents/refreshed.json` to
   today. The pages then say "Rebuilt every month from NOHM's current forms, and
   checked each month for state law changes. Last checked <Month YYYY>." A test
   refuses a date the log doesn't cover.
3. `node tools/docs/server-status.mjs <nohm-backend>`: every form then also says
   "Law check: <Month YYYY>." Commit and deploy it there first.
4. `node tools/seo/build.mjs`, then `for d in tools/*/; do node --test $d*.test.mjs; done`.
5. Commit "Free landlord documents: law check <Month YYYY>", with how many
   sections were read, what changed and what is on hold in the body.

If a month is missed, set `lastLawCheck` back to `null`, run `server-status.mjs`
and build: the line says "each month".
