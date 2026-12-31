# The PDFs on /free-landlord-documents/

`public/free-landlord-documents/files/<document>/<state>-<document>.pdf` are
NOHM's own state legal forms, left blank: the server's words, statutes and
drawing code (nohm-backend `src/modules/legal-forms`), with a blank wherever
the app would fill something in, and one line added at the foot of each page
(a general template, not legal advice, NOHM doesn't send or serve it).

Make them again when the server's forms change (after refreshing
`tools/seo/legal-forms.json`), from a backend checkout with its packages
installed:

```
rm -r public/free-landlord-documents/files
npx tsx tools/docs/make-pdfs.mts <nohm-backend> public/free-landlord-documents/files
node tools/seo/build.mjs
node --test tools/docs/*.test.mjs tools/seo/*.test.mjs tools/site/*.test.mjs
```

It lists the states it leaves out and stops if anything but a blank would be
left on a paper. The pages read the folder, so a state with no file says "In
the NOHM app". Read a few of the new PDFs before pushing.
