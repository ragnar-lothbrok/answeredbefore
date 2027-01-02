# answeredbefore

answeredbefore is a free web page that fills in a new security questionnaire from the ones you have already answered. Customers keep sending vendor security questionnaires that ask the same things in other words. This tool finds your past answer, shows why it matches, and writes the answers you accept into the new Excel, Word or CSV file.

It is for security, sales engineering and founding teams who answer customer security questionnaires by copying from old spreadsheets, and who cannot or do not want to upload those spreadsheets to an outside service.

**Open it: https://ragnar-lothbrok.github.io/answeredbefore/**

It runs in your browser. There is nothing to install, no account and no outside service.

More to read: [overview and file formats](https://ragnar-lothbrok.github.io/answeredbefore/docs/) (source in [`docs/`](docs)), and the [contribution guide](CONTRIBUTING.md).

![The tool with its sample files: drawers for the files on the left, question cards with match stamps on the right](docs/screenshots/desktop-light.png)

## Features

- Reads Excel (.xlsx), CSV and TSV files, and tables in Word (.docx) files, several files and sheets at once, and guesses the question, answer, comment and date columns.
- Suggests up to five past answers for each new question, with the source file, sheet, row, date, a score out of 100 and the words that matched.
- Knows common synonyms such as MFA and multi-factor authentication. The list can be edited on the page.
- Holds back look-alike questions: opposite meaning, different numbers, different scope, or one key word swapped.
- Marks old and undated answers, unfinished answers such as "See above", past answers that disagree, and words on your watch list.
- Nothing is answered until you accept it.
- Fits a past answer to a cell's drop-down list: "Yes, AES-256" becomes "Yes" with the detail in the comment.
- Spots a question that asks about two things, such as "at rest and in transit", and offers a past answer for each part.
- Builds an answer library: one CSV with your past answers and the ones you just accepted, to open next time instead of all the old files.
- Writes answers into the original .xlsx or .docx and changes only the answer and comment cells. In Word this includes form fields and drop-downs.
- Gives your team a second download with a review sheet listing the source and score of each answer.
- Guards against spreadsheet formula injection in everything it writes.
- Keeps files in memory only, blocks its own network requests, and works offline as one HTML file.
- Saves your work as a session file you download, encrypted if you give a passphrase.

## How to use it

Open [the page](https://ragnar-lothbrok.github.io/answeredbefore/). It starts with sample files from invented companies, so you can look around first: two answered questionnaires and a new one. Opening a file of your own clears them, or press **Start with your own files**.

![The four steps, what you can get for each question, and how the answer library feeds the next round](docs/diagrams/how-you-use-it.svg)

### Step 1: open your past questionnaires

Press **Choose files** or drop them on the page. Add as many .xlsx, .docx, .csv or .tsv files as you like. Under each file, **Sheets and columns** shows which columns were taken for the question, answer, comment and date. Correct them there if the guess is wrong. If a file has no dates, you can give the whole sheet one.

### Step 2: open the new questionnaire

Open the file your customer sent. The page says how many questions it found. Short rows that look like section headings are left out; if some of them are questions, press **Treat them as questions**.

### Step 3: check and accept each answer

Click a question to open it. You see the past question, its answer, the file, row and date it came from, a score, and the matched words marked in both questions.

![One question opened, with the past question, its answer, the matched words and the answer box](docs/screenshots/review.png)

The row of ten stamp boxes shows the match strength: one stamp for every ten points of the score. The heavy line stands at 60, the score a past answer needs to become a draft. The label next to it tells you what to do:

| Label | What it means | What to do |
| --- | --- | --- |
| Draft ready to check | A close match, already copied to the answer box | Read both questions, then accept or edit |
| Draft, but old | The same, but the answer is older than your limit | Check that it is still true |
| Two-part question | The question asks about two things and there is a past answer for each | Press **Copy all 2 parts to the answer box**, then tidy up |
| Different scope, Different number, May mean the opposite, Key words differ | The questions look alike but ask for something else | Compare them. Press **Copy to the answer box** only if the answer really fits |
| Past answers disagree | Your files hold different answers to this question | Find out which one is right |
| Unfinished answer, Watch word found, Weak match | The past answer needs work, or is not close enough | Edit it, or write your own |
| No match | Nothing similar was found | Use **Search past questions**, or write the answer |

If the cell has a drop-down list, its choices are shown under the answer box. Nothing counts as answered until you press **Accept this answer**, and there is no "accept all".

### Step 4: download

| Download | What you get | Who it is for |
| --- | --- | --- |
| Questionnaire | The file you opened in step 2 with your answers in it. Excel and Word files keep their layout: only the answer and comment cells change | The customer |
| Review copy | The source, score and warnings for each answer. An extra sheet in Excel, a separate CSV for other files | Your team only. It names your other customers' files |
| Answer library | One CSV with all your past answers and the new ones. Open just this file in step 1 next time | Your team only |
| Session file | Everything on the page, to carry on another day with **Open a saved session**. Give a passphrase to encrypt it | You |

If a cell could not be filled, for example because it holds a formula or a tick box, the page lists it with the reason, so you can fill it by hand.

### If something looks wrong

| You see | Try this |
| --- | --- |
| "No tables were found in this Word file" | The questions are in plain paragraphs. Copy them into a table or a spreadsheet, one question per row |
| "password protected or in an old format" | Open the file in Excel or Word and save it as a normal .xlsx or .docx |
| No questions found, or the wrong ones | Open **Sheets and columns** and pick the question column and the heading row yourself |
| Too many questions without a match | Add the terms your customers use to **Words that mean the same** under "Matching settings" |
| Good answers marked as old | Change **Mark answers older than** under "Matching settings" |

The sample files are in [`samples/`](samples).

## Architecture and design

answeredbefore is one web page with no server behind it. There is no database. Files go in from your disk, the work happens in the browser tab, and files come out as downloads.

The diagrams below are pictures of one editable draw.io file, [`docs/diagrams/answeredbefore.drawio`](docs/diagrams/answeredbefore.drawio), with a page for each. Open it at [app.diagrams.net](https://app.diagrams.net). Both are made by `node scripts/make_diagrams.mjs`.

### Architecture

![Architecture diagram: files go from your computer into the browser tab and come back as downloads](docs/diagrams/architecture.svg)

No arrow leaves the browser tab except downloads to your own disk. The page's content security policy has `connect-src 'none'`, so the browser itself refuses any request the page might try to make after it has loaded. Opened from disk as `answeredbefore.html`, the page needs no network at all.

| Part | What it does | Code |
| --- | --- | --- |
| Page | Shows the four steps, keeps all state in memory, redraws after each change | `src/ui/` |
| File reading | Opens .xlsx, .docx, .csv and .tsv files as sheets of rows, guesses the columns, reads dates and drop-down lists | `src/core/table.js`, `xlsx.js`, `docx.js`, `csv.js`, `dates.js` |
| Matching | Splits questions into weighted words, applies synonyms and spelling fixes, scores each new question against the past ones | `src/core/text.js`, `synonyms.js`, `match.js` |
| Checks | Finds opposite meaning, different numbers and different scope, past answers that disagree, old or unfinished answers, and two-part questions | `src/core/traps.js`, `match.js` |
| Export | Writes accepted answers into the original file, builds the review sheet, fits answers to drop-down lists, guards against formula injection | `src/core/export.js`, `xlsx.js`, `docx.js`, `options.js`, `csv.js` |
| Session and library | Builds the session file, with optional encryption, and the answer library | `src/core/session.js`, `library.js` |
| Build | Bundles the page, its script and its styles into one HTML file and writes the security policy with their hashes | `scripts/build.mjs` |
| GitHub Actions | Runs the tests on every push, then publishes `dist/` to GitHub Pages | `.github/workflows/ci.yml` |
| GitHub Pages | Serves the built page, the docs pages and the sample files. It never receives anything from the page | `dist/` (built), `docs/`, `samples/` |

### Main flows

Filling in a new questionnaire:

![Sequence diagram: filling in a questionnaire](docs/diagrams/filling-in.svg)

Saving a session with a passphrase and opening it again:

![Sequence diagram: saving and opening a protected session file](docs/diagrams/session-file.svg)

### Data model

There is no database. These are the structures the code works with, all held in memory:

![Data model diagram: the structures held in memory](docs/diagrams/data-model.svg)

- `type` is `xlsx`, `docx` or `csv`. `rows` is a table of text cells. `lists` holds the drop-down lists of an .xlsx sheet or a Word table.
- A `ColumnMap` holds column numbers counted from 0, with -1 for "none". `SheetChoice.date` is used for past files and `includeHeadings` for the new file.
- A `PastAnswer.source` is the file name, sheet name and row it came from.
- A `NewQuestion.id` is its sheet number and row number, which is also the key of its `Decision`.
- `Result.status` is `ready`, `check` or `none`. `parts` is filled only for a two-part question.
- A `Decision` exists only for an accepted answer. Its `Basis` is a text summary of the past answer that was used, and is empty for an answer written by hand.
- `Settings` holds the age limit in months, the watch words and the synonym list.

Where state is kept:

| State | Kept in |
| --- | --- |
| Opened files, column choices, accepted answers, settings | Variables in the page's script. Gone when the tab closes |
| Text typed but not yet accepted | Memory, per question |
| Anything in cookies, localStorage, sessionStorage or IndexedDB | Nothing. The page never writes to them |
| Work to carry on later | A session file, only when you download one |

Files read and written:

| File | Read | Written |
| --- | --- | --- |
| Questionnaire as .xlsx | Yes | Yes, as the same workbook with the answer and comment cells changed |
| Questionnaire as .csv or .tsv | Yes | Yes, with the same separator |
| Questionnaire as .docx | Tables only | Yes, as the same document with the answer and comment cells changed |
| Review copy | No | An extra sheet in the .xlsx, or a separate CSV |
| Answer library, CSV | Yes, as a past file | Yes |
| Session file, JSON, plain or encrypted | Yes | Yes |

The [formats page](https://ragnar-lothbrok.github.io/answeredbefore/docs/formats.html) lists the columns and fields of each file.

### Design decisions

- **No server.** Past questionnaires describe how a company protects itself, so they should not be uploaded anywhere. Everything runs in the tab.
- **One HTML file.** The script and styles are built into the page, so it can be saved and used offline, and the security policy can allow exactly that script and nothing else.
- **Memory only.** Every page under the same GitHub Pages address shares browser storage, so the page stores nothing there. Saving is a file you download.
- **Word matching, not a language model.** Each suggestion can be explained by the words that matched, and nothing has to be installed or sent to a service.
- **A person accepts every answer.** A match is only a similar question. There is no "accept all", and look-alike questions are shown but never placed in the answer box.
- **Patch the file instead of rebuilding it.** Export changes only the answer cells in the original .xlsx, so styles, merged cells and drop-downs survive without a spreadsheet library that understands all of them. Word files are handled the same way.
- **Core code has no browser code.** `src/core/` runs under Node, so file reading, matching and export are tested without a browser.
- **One small runtime library.** Only fflate, for zip files. Encryption uses the browser's own crypto.
- **Start with the samples.** An empty page explains little, so the page opens with sample files. They are cleared as soon as one of your own files opens, so the two never mix.
- **The theme switch stores nothing.** The page follows your system's light or dark setting. The switch is a tick box that turns it around until the page is closed.
- **Two downloads.** The copy to send holds only answers. Sources and scores go in a separate team copy, because they name other customers' files.

## Requirements

To use it: a current desktop or mobile browser. It has been checked in Chromium only.

To work on the code: Node.js 20 or newer. Python 3 with openpyxl and python-docx is needed only to remake the sample files or to run the extra export check.

## Run it locally

You need Git, Node.js 20 or newer, and Python 3 (used here only as a small web server).

1. Get the code:

   ```
   git clone https://github.com/ragnar-lothbrok/answeredbefore.git
   cd answeredbefore
   ```

2. Install the two build tools:

   ```
   npm ci
   ```

   It ends with a line like `added 3 packages`.

3. Build the page:

   ```
   npm run build
   ```

   It prints `dist/index.html 141 KB`. The whole tool is that one file. The samples and the docs pages are put next to it in `dist/`.

4. Serve it:

   ```
   python3 -m http.server 4387 --bind 127.0.0.1 --directory dist
   ```

   It prints `Serving HTTP on 127.0.0.1 port 4387 (http://127.0.0.1:4387/) ...` and keeps running.

5. Open `http://127.0.0.1:4387/` . The sample files are already open, with 19 questions in step 3. The docs pages are at `http://127.0.0.1:4387/docs/`.

There is no sign-in and no database. You can skip step 4 and open `dist/answeredbefore.html` straight from disk instead.

To run the tests:

```
npm test
npm run eval
```

`npm test` ends with `pass 76` and `fail 0`. `npm run eval` prints the numbers under "Measured results". More checks are listed under [Tests](#tests).

To stop the server, press Ctrl+C in its terminal. After a change in `src/`, run `npm run build` again and reload the page.

## Your files

Past questionnaires say a lot about how a company protects itself, so:

- Files are read in the browser tab and kept in memory only. Close the tab and they are gone.
- Nothing is written to cookies or browser storage. This matters here because every page under `ragnar-lothbrok.github.io` shares one storage area.
- A content security policy blocks the page from making requests or loading anything from elsewhere. You can check it in the first lines of the page source.
- The whole tool is [one HTML file](https://ragnar-lothbrok.github.io/answeredbefore/answeredbefore.html). Save it, turn your network off and use it from disk. For sensitive files this is the better choice, because you know the code will not change between visits.
- To carry on another day, download a session file. It contains all the files you opened. Give a passphrase of at least 12 characters and it is encrypted in your browser (AES-256-GCM, with the key made from the passphrase by PBKDF2). Without a passphrase it is plain text. The protection is only as good as the passphrase, and a forgotten one cannot be recovered.
- The answer library is a plain CSV with your answers and the names of your past files. Treat it like the files it came from.

A browser extension that can read web pages can read this one too. Use a browser profile without extensions if that worries you.

## How matching works

There is no language model. The steps are plain enough to follow by hand:

1. Both questions are split into words. Filler such as "do you" and "please describe" is dropped, and endings are removed so "encrypted" and "encryption" match.
2. A short list of synonyms joins different names for one thing, such as MFA and multi-factor authentication. Related terms such as SSO and SAML count in part. You can edit the list on the page.
3. Words missing from your files are checked for spelling slips.
4. Each word gets a weight: rare words in your past questions count for more, common ones like "policy" for less (inverse document frequency).
5. The score, out of 100, is how much of both questions' weight is matched. From 60 a match can become a draft, from 42 it is shown for checking, and below that nothing is suggested. You can still search by hand.

### What it holds back

Some questions look alike but need different answers. These are shown with the reason and are never placed in the answer box for you:

| Check | Example |
| --- | --- |
| Opposite meaning | "Is data encrypted?" and "Is data not encrypted?"; allowed and prohibited |
| Different numbers | within 24 hours and within 72 hours; SOC 2 Type 1 and Type 2. "3 days" and "72 hours" count as equal |
| Different scope | at rest and in transit; employees and contractors; production and test |
| Key words differ | MFA for VPN and MFA for email |
| Past answers disagree | one file says 30 days, another says 90 |
| Unfinished answers | "See above", "TBD" |
| Watch words | names you list, so one customer's name does not end up in another's file |

Answers older than your limit (12 months unless you change it) and answers without a date are marked, but can still be drafts.

## Measured results

The test set has 60 past questions and 108 new ones for an invented company. Of the new ones, 52 were used to adjust the rules and 56 were kept aside. Run `npm run eval` to repeat it, and see [`eval/pairs.mjs`](eval/pairs.mjs) for every question.

| | Used for tuning | Kept aside |
| --- | --- | --- |
| Reworded questions where the right answer came first | 26 of 27 | **20 of 30** |
| ... wrong answer came first | 1 of 27 | 0 of 30 |
| ... nothing suggested | 0 of 27 | 10 of 30 |
| Questions with no past answer, wrongly given a suggestion | 0 of 11 | 0 of 11 |
| Traps flagged with a reason | 14 of 14 | 15 of 15 (14 on the first run) |
| Wrong answers offered as a draft | 0 | 0 |

Please read these with care:

- The set is small and synthetic, and the questions, synonyms and rules were all written for this project, by the same hand. Real questionnaires will be harder. The kept-aside column is the more honest one.
- On the first run of the kept-aside questions, one trap was missed ("Is customer data excluded from training...") and its answer was offered as a draft. After that, "excluded" was added to the scope check, the "key words differ" check was added, and bugs in spelling and "how often" questions were fixed. So 15 of 15 is no longer a clean test. The count of right answers was 20 of 30 before and after.
- Many right answers are held for checking instead of drafted: 5 of 26 in the tuning set and 13 of 20 in the other. The tool prefers to ask.
- Most misses are reworded with words the synonym list does not know, such as "cyber liability cover" for "cyber insurance".

## Limits

- It matches words, not meaning. It can miss a trap that uses wording it does not know, so read both questions before you accept.
- English only.
- A two-part question is only recognised when both parts are scopes the tool knows, such as at rest and in transit, or laptops and servers. Other questions that ask two things are matched as one.
- Word files: only tables are read, with one question per row. An answer is not written into a cell that holds a tick box, a date field, several form fields, a locked or linked field, an old-style form field, a picture, another table or tracked changes. The page lists each one with the reason. Old .doc files cannot be opened.
- .xls, PDF, web portals and password-protected files cannot be opened.
- In .xlsx files, an answer is not written into a cell that holds a formula or is merged with the question. The page lists any cell it could not fill.
- Drop-down lists: an answer is fitted to the list only when one choice clearly matches and the sheet has a comment column for the rest. Otherwise the page tells you the answer is not on the list and writes it as it is. A Word drop-down takes nothing but its own choices, so there the cell is left as it was. Lists worked out by a formula, such as INDIRECT, are not seen.
- For CSV, any cell that a spreadsheet could run as a formula gets an apostrophe in front, including text that starts with a dash. In .xlsx the same text is stored as plain text and marked to stay that way.
- The whole page was run through by script in Chromium, Firefox and WebKit, the engine in Safari. Exported files were opened in Excel and Word for Mac, and compared with the originals using openpyxl and python-docx. Safari itself, Windows and screen readers have not been tested.
- It does not check whether an answer is still true.

## Other tools

Based on the README files of these projects in December 2026. All of them do things this page does not, such as reading policy documents or drafting new text.

| Project | How it works | What you need |
| --- | --- | --- |
| [QResponder](https://github.com/scorpionus007/QResponder) | Drafts cited answers from your documents with a local or cloud model. Also reads Word and PDF | Docker or Python, and a model |
| [security-questionnaire-responder](https://github.com/anthonyonazure/security-questionnaire-responder) | Language model agent over a YAML knowledge base, with citations and confidence | Python and a model |
| [Attestra](https://github.com/Nikhil-creat/attestra) | Drafts cited answers from policy files. Has a mode without a model, and an answer library | Docker or a local server |
| [Q-Flow](https://github.com/degerahmet/q-flow) | Vector search and a cloud model, with human review | Docker, Postgres and an API key |

Choose this page if you want to reuse answers you already wrote, with nothing to install and matches you can check word by word. Choose one of the others if you want new answers drafted from your policies.

## Settings

There is no configuration file and there are no environment variables. The settings are on the page, under "Matching settings" in step 1:

| Setting | Default | What it does |
| --- | --- | --- |
| Mark answers older than | 12 months | Marks past answers older than this. 0 turns it off |
| Watch words | none | A past answer that contains one of these is never drafted for you |
| Words that mean the same | built-in list | The synonym list, one group per line |

Column choices are made per sheet under "Sheets and columns". Settings are not remembered between visits, except inside a session file you download. The [formats page](https://ragnar-lothbrok.github.io/answeredbefore/docs/formats.html) describes the synonym list, the review sheet and the session file.

## Tests

```
npm test        # 76 unit tests: file reading, columns, matching, traps, conflicts, age limits, export, formula injection, session files, answer library, drop-down lists, two-part questions, reading and filling Word tables, docs, diagrams
npm run eval    # the measurements above
```

A second check opens exported Excel and Word files with other libraries and compares their layout with the originals:

```
pip install openpyxl==3.1.5 python-docx==1.1.2
node test/export-for-check.mjs out
python3 test/check_export.py out
```

A third one goes through the whole page in three browser engines, including downloads, a Word file and a protected session. It fails on any console error or any request after the page load. The engines are a large download, so this one is run by hand and not in GitHub Actions:

```
npm run build
npm install --no-save playwright@1.66.1
npx playwright install
node test/browser-check.mjs
```

The unit tests, the measurements and the second check run in GitHub Actions on every push, and the page is published from there after they pass. There is no lint or type-check step; the code is plain JavaScript without a compiler.

## Project layout

| Path | What is there |
| --- | --- |
| `src/core/` | File reading, matching, trap checks, export and session files. No browser code, so it runs under Node for tests |
| `src/ui/` | The page: `index.html`, `style.css` and `app.js` |
| `scripts/build.mjs` | Builds the single HTML file into `dist/` |
| `scripts/make_samples.py` | Makes the sample files |
| `scripts/make_docx_fixture.py` | Makes the Word file used by the tests |
| `samples/` | Three questionnaires for invented companies |
| `eval/` | The test questions and the script that measures match quality |
| `scripts/make_diagrams.mjs` | Makes the draw.io file and the pictures in `docs/diagrams/` |
| `test/` | Unit tests, the check with other libraries and the browser check |
| `src/site/` | `robots.txt` and `sitemap.xml` for the published site |
| `docs/` | The overview and formats pages, plain HTML, with the diagrams and screenshots. `docs/theme.css` holds the colours, type and spacing for the docs and the tool |

The only runtime library is [fflate](https://github.com/101arrowz/fflate) (MIT), used for zip files. It is built into the page.

## What is real and what is not

Nothing in the tool is a stand-in: there are no outside services, so there is nothing to fake. The sample files and the test questions are invented, and so are the company names in them (Orrenfield Bank, Quillmark Health, Tessaby Freight). No real questionnaire and no licensed standard was used.

## Decisions made for the owner to confirm

These choices were made while building the features above. Each one is easy to change.

| Decision | What was chosen | Why |
| --- | --- | --- |
| Answer library format | A CSV with the columns Question, Answer, Comment, Date, Source | It opens in any spreadsheet and reads back in as a normal past file |
| Which answer wins in the library | An answer accepted today replaces older answers to the same question wording. Past answers that disagree with each other are all kept | A person chose the accepted answer. Nobody has chosen between two old ones, so the tool does not |
| Date of an accepted answer in the library | Today | Accepting it again is a fresh confirmation |
| Minimum passphrase length | 12 characters, no other rules | Long enough to slow guessing without forcing a pattern |
| Session encryption | AES-256-GCM, key from PBKDF2-SHA256 with 600,000 rounds, done by the browser's own crypto | Built in, so no new library. Saving without a passphrase is still allowed, with a plain warning |
| How the protection is described | "Encrypted if you give a passphrase", plus "only as good as the passphrase" and "cannot be recovered" | No stronger claim than the method supports |
| Fitting to a drop-down list | Only when exactly one choice matches and there is a comment column for the rest | Never drops detail, never picks between two choices that both mean yes |
| Two-part questions | Shown with a "copy all parts" button, never placed in the answer box for you | A joined answer is new text that nobody has reviewed |
| Word cells that are hard to fill | Left alone and listed with the reason, never overwritten | A lost tick box, picture or tracked change is worse than an empty cell |
| Word table without an answer column | A new "Answer" column is added and the others get a quarter narrower | The table stays as wide as it was |

## Contributing

Bug reports and changes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
