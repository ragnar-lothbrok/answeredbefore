# Contributing to answeredbefore

Thanks for looking. This is a small open source project under the [MIT licence](LICENSE), and changes from outside are welcome. By sending a change you agree that it is published under the same licence.

## What you need

- Node.js 20 or newer (CI uses 22)
- Python 3 with openpyxl and python-docx, only if you remake the sample files or run the extra export check
- A Chromium-based browser to look at the page

## Set up

```
git clone https://github.com/ragnar-lothbrok/answeredbefore.git
cd answeredbefore
npm ci
npm run build
python3 -m http.server 4387 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:4387/`. The sample files are already open. After a change in `src/`, run `npm run build` again and reload.

## Tests

| Command | What it runs |
| --- | --- |
| `npm test` | All unit tests under `test/*.test.mjs` with Node's own test runner |
| `npm run eval` | The match quality numbers. Add `-- --misses` to list each miss |
| `node test/export-for-check.mjs out && python3 test/check_export.py out` | Opens exported Excel and Word files with openpyxl and python-docx and compares the layout with the originals. Needs `pip install openpyxl==3.1.5 python-docx==1.1.2` |
| `node test/browser-check.mjs` | Goes through the page in Chromium, Firefox and WebKit. Needs a build, `npm install --no-save playwright@1.66.1` and `npx playwright install`. Not run in CI |
| `npm run build` | Builds `dist/`. A build error fails CI |

CI runs all of them except the browser check on every push and pull request.

If you change the page, run the browser check, and also look at it by hand at a desktop width and at about 375 px, in light and dark mode, and make sure the browser console stays empty.

## Code layout

- `src/core/` is plain JavaScript modules with no browser code. `text.js` splits questions into words, `match.js` scores them, `traps.js` finds opposite meaning, numbers and scope, `csv.js` and `xlsx.js` read and write files, `docx.js` reads and fills Word tables, `options.js` fits answers to drop-down lists and joins two-part answers, `library.js` builds the answer library, `table.js` finds columns, `export.js` and `session.js` build the downloads.
- `src/ui/` is the page. `app.js` holds all state in memory and redraws the four steps.
- `scripts/build.mjs` bundles everything into one HTML file and writes the content security policy with the hashes of the script and the styles.
- `eval/pairs.mjs` holds the test questions. `docs/` holds the documentation pages.
- `scripts/make_diagrams.mjs` describes every diagram once and writes both the draw.io file and the SVG pictures. Change the script and run it again; do not edit the files in `docs/diagrams/` by hand, a test compares them.
- `docs/theme.css` is the only place for colours, type and spacing. The tool and the docs pages both use it, and a test checks the contrast in light and dark. `node scripts/make_screenshots.mjs` takes the pictures in `docs/screenshots/` again (needs a build and Playwright, as for the browser check).

## Conventions

- Plain JavaScript modules, two-space indent, single quotes, semicolons. No framework and no new runtime library without a good reason; the page has to stay one small file.
- Wording on the page and in the docs is plain and short. Say what the tool does and where it can be wrong. No inflated claims.
- Privacy rules that must not be broken:
  - no network requests from the page, and no loosening of the content security policy
  - nothing written to cookies, localStorage, sessionStorage or IndexedDB
  - anything written to a CSV or workbook goes through the formula guard
  - text from files is put on the page as text, never as HTML
- Every rule change needs a test. A new trap rule needs one case that it flags and one near miss that it leaves alone.
- Match quality: `eval/pairs.mjs` has a tuning part and a held-out part. Tune only against the tuning part. If you change rules after looking at held-out misses, say so in the pull request and in the README, and add fresh held-out questions if you can. The test "measured quality matches the README" fails when the numbers move, so update the README table and that test together.
- The docs pages are checked by `test/docs.test.mjs`. If you change the review sheet columns, the session file or the score limits, update `docs/` too.
- Commit messages are one short line in plain English that says what changed, such as "Faster check for past answers that disagree".

## Proposing a change

1. For anything larger than a small fix, open an issue first and describe the problem.
2. Create a branch from `main`.
3. Make the change with its tests, and run `npm test`, `npm run eval` and `npm run build`.
4. Open a pull request that says what changed, why, and how you checked it.

A reviewer looks for: tests that cover the change, no new way for data to leave the browser, honest numbers in the README, wording that a non-specialist can follow, and no real data.

## Data rule

Use invented data only.

- Never add a real questionnaire, real answers, or text copied from a licensed standard such as SIG or CAIQ. Write your own questions.
- Company and people names in samples and tests must be made up.
- Never commit secrets, keys, tokens, `.env` files or session files saved from real work.
- If a bug only shows with a real file, reduce it to a small invented file that shows the same problem.

The Word file used by the tests is made by `python3 scripts/make_docx_fixture.py` (needs `pip install python-docx==1.1.2`).

Sample files are made by `python3 scripts/make_samples.py`. Running it rewrites the two .xlsx files with new zip timestamps, so commit them only when their content has really changed.

## Security problems

If you find a way to make the page send data out, run script from a file, or write a live formula into an export, please do not post the details in a public issue. Open an issue that says only that you have a security report, and the maintainer will arrange a private way to send it.
