# The PDFs on /free-landlord-documents/

`public/free-landlord-documents/files/<document>/<state>-<document>.pdf` are
NOHM's own state legal forms, left blank: the server's words, statutes and
drawing code (nohm-backend `src/modules/legal-forms`), with a blank wherever
the app would fill something in, and two lines added at the foot of each page:
the landlord agrees to NOHM's document terms by using it, and it's a general
template, not legal advice, that NOHM doesn't send or serve.

- `make-pdfs.mjs` makes them, lists the states it leaves out, stops if anything
  but a blank would be left on a paper, and writes the day of the run to
  `public/free-landlord-documents/refreshed.json`.
- `check-pdfs.mjs` opens every one: fields to type in, both lines on every
  page, nothing on top of them.
- `statutes.json` (written by `make-pdfs.mjs`) is every form's version and the
  law it cites, the forms made in the app too. `law-check.md` is what uses it.
- `holds.json` takes one state's blank form off the pages: `law-check.md`,
  "Holds".
- `refresh.mjs` does all of it. The pages read the folder, so a state with no
  file says "In the NOHM app".

## Monthly refresh

The pages say "Refreshed every month from NOHM's current forms. Last refreshed
December 2026." The run is the refresh: every PDF is made again from the forms
as they are that day, and the date moves even when no form changed. It is not a
check of the law: that is `law-check.md`, run after it, and the pages speak of
one only once it has been finished (`lastLawCheck` in `refreshed.json`, null
until then; this run leaves it alone). **If the monthly run
stops, take the line off the pages** (`REFRESHED` in `tools/seo/build.mjs`).

**What it needs:** this repo on a clean, current `main`, and a checkout of
nohm-backend on its current `main` with its packages installed (`npm ci` there;
no database, no `.env`, no live API). No other tool: the server's own `ts-node`
and `pdf-lib` do the work.

```
git -C <nohm-backend> fetch origin && git -C <nohm-backend> checkout origin/main && npm --prefix <nohm-backend> ci
git checkout main && git pull
node tools/docs/refresh.mjs <nohm-backend> --commit
git push
```

(Leave out `--commit` to look first. It never pushes.) In order, it:

1. refreshes `tools/seo/legal-forms.json` if a form's words changed (then the
   `/landlords/forms/` pages change too, and their "Updated" date);
2. makes the PDFs again and writes `refreshed.json` and
   `statutes.json`;
3. checks them all with `check-pdfs.mjs`;
4. builds the pages (`tools/seo/build.mjs`, `tools/site/home.mjs`);
5. runs every suite in `tools/*/`;
6. prints, or commits, "Free landlord documents: monthly refresh <Month YYYY>",
   with how many PDFs changed and which in the body.

**Did anything change?** The commit's first line of body: "0 of 145 PDFs
changed" means only the dates moved. A PDF is the same bytes on every run
until its form changes, so `git diff --stat -- '*.pdf'` says it too. Read a few
of the changed ones before pushing.

**It stops and puts every file back** if a check or a suite fails, or if the
list of PDFs is not the one it had (145 on 2026-12-31): a state that gains or
loses its blank form is a person's decision. If the change is right, run
`make-pdfs.mjs`, `check-pdfs.mjs`, `tools/seo/build.mjs` and the suites by hand
and commit; the next refresh goes on from there.
