# The PDFs on /free-landlord-documents/

**No PDF is in this repo, and none may be put in `public/`**: one there opens
without agreeing. The server draws each document when someone who agreed asks for
it (nohm-backend `src/modules/legal-forms/public-documents/`; how it is given
out: `docs/architecture/document-terms.md` there). It has 16: NOHM's own state
forms and notices with a blank wherever the app would fill something in, papers
that are the same in every state, and leases with a state's rules in a schedule
at the back. Each is given out only in the states where the server's own checks
pass (`held.ts` there); anywhere else it answers with a reason. Every paper
starts with a sheet of instructions for the landlord. At the foot of every page:
the form's number and the page; who downloaded it, when, under NOHM's document
terms, and the month the forms were last refreshed; and that it's a general
template, not legal advice, that NOHM doesn't send or serve.

- `documents.json` is the list the pages show: the five groups, each document's
  name, line and page title, and which kind of form in the app it is, if any.
  A document that no state has yet is in it and on no page.

- `make-pdfs.mjs` asks that code for everything it gives out: one sample of every
  paper in a folder of yours, `statutes.json` (a row for each of the 16 in every
  state: given out or not, its version, a print of its words and the law it
  cites, or the server's reason for holding it; and the forms made only in the
  app. The pages' lists come from it) and today in `refreshed.json`.
- `check-pdfs.mjs` opens every sample: fields to type in, the three lines at the
  foot of every page, nothing on top of them.
- `holds.json` stops one state's document: `law-check.md`, "Holds".
- `server-status.mjs` copies the dates and the holds into the server's code
  (`blank-forms.status.ts`): it prints the dates and refuses what is on hold.
- `refresh.mjs` does all of it.

**Always deploy the server first, then this site.** To look at the forms:

```
node tools/docs/make-pdfs.mjs <nohm-backend> /tmp/forms
node tools/docs/check-pdfs.mjs <nohm-backend> /tmp/forms
```

(It also moves today's date in `refreshed.json`: `git checkout` that if you were
only looking.)

## Monthly refresh

The pages say "Refreshed every month from NOHM's current forms. Last refreshed
December 2026." The run is the refresh: every form is drawn again from the
server's code as it is that day and checked, and the date moves, here and on the
forms, even when no form changed. It is not a
check of the law: that is `law-check.md`, run after it, and the pages speak of
one only once it has been finished (`lastLawCheck` in `refreshed.json`, null
until then; this run leaves it alone). **If the monthly run
stops, take the line off the pages** (`REFRESHED` in `tools/seo/build.mjs`).

**What it needs:** this repo and a checkout of nohm-backend, both on a clean,
current `main`, the server's with its packages installed (`npm ci` there;
no database, no `.env`, no live API). No other tool: the server's own `ts-node`
and `pdf-lib` do the work.

```
git -C <nohm-backend> checkout main && git -C <nohm-backend> pull && npm --prefix <nohm-backend> ci
git checkout main && git pull
node tools/docs/refresh.mjs <nohm-backend> --commit
git -C <nohm-backend> push    # then deploy the server
git push                      # after the server is live
```

(Leave out `--commit` to look first. It never pushes or deploys. With it there is
one commit in each repo.) The server must be running what was checked: until it is
deployed, its forms still say the month before. In order, it:

1. refreshes `tools/seo/legal-forms.json` if a form's words changed (then the
   `/landlords/forms/` pages change too, and their "Updated" date);
2. draws every form into a temporary folder and writes `refreshed.json` and
   `statutes.json`;
3. checks them all with `check-pdfs.mjs`;
4. gives the server the date (`server-status.mjs`) and builds the pages (`tools/seo/build.mjs`, `tools/site/home.mjs`);
5. runs every suite in `tools/*/`;
6. prints, or commits, "Free landlord documents: monthly refresh <Month YYYY>",
   with how many forms changed and which in the body.

**Did anything change?** The commit's first line of body: "0 of N documents
changed" (N is the rows of `statutes.json` with `"pdf":true`) means only the
dates moved. It compares a print of each form's words
(`words` in `statutes.json`). Read a few of the changed ones before pushing.

**It stops and puts every file back**, in both repos, if a check or a suite
fails, or if the documents and states with `"pdf":true` in `statutes.json` are
not the ones it had: a state that gains or loses a document is a person's
decision (the pages then say "Download", "Made in the app" or "Being confirmed"
for it). The server's own tests (`public-documents.spec.ts`) cover the same list.
If the change is right, run `make-pdfs.mjs`, `check-pdfs.mjs`,
`server-status.mjs`, `tools/seo/build.mjs` and the suites by hand (with
`NOHM_BACKEND=<nohm-backend>` set, `docs.test.mjs` asks the server's code for
every document and state) and commit; the next refresh goes on from there. A new
document also needs its entry in `documents.json`, in the server's order.
