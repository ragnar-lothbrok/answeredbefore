# answeredbefore

answeredbefore is a web page that fills in a new security questionnaire from the ones you have already answered. It finds the past answers, shows you why it picked each one, and writes the answers you accept into the new file.

It is for security, sales engineering and founding teams who answer customer questionnaires by copying from old spreadsheets, and who cannot or do not want to upload those spreadsheets to an outside service.

**Open it: https://ragnar-lothbrok.github.io/answeredbefore/**

It runs in your browser. There is nothing to install, no account and no AI service.

More to read: [overview and file formats](https://ragnar-lothbrok.github.io/answeredbefore/docs/) (source in [`docs/`](docs)), and the [contribution guide](CONTRIBUTING.md).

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
- Writes answers into the original .xlsx and changes only the answer and comment cells.
- Gives your team a second download with a review sheet listing the source and score of each answer.
- Guards against spreadsheet formula injection in everything it writes.
- Keeps files in memory only, blocks its own network requests, and works offline as one HTML file.
- Saves your work as a session file you download, encrypted if you give a passphrase.

## Architecture and design

answeredbefore is one web page with no server behind it. There is no database. Files go in from your disk, the work happens in the browser tab, and files come out as downloads.

### Architecture

```mermaid
flowchart LR
  subgraph disk["Your computer"]
    inFiles["Past and new questionnaires: xlsx, docx, csv"]
    outFiles["Downloads: filled questionnaire, review copy, answer library, session file"]
  end
  subgraph tab["Browser tab, memory only"]
    page["Page: the four steps"]
    reading["File reading"]
    matching["Matching"]
    checks["Checks: traps, conflicts, age"]
    exporting["Export"]
    session["Session and library"]
  end
  subgraph outside["Outside the browser"]
    pages["GitHub Pages: one HTML file, docs pages, samples"]
    actions["GitHub Actions: tests, build, deploy"]
  end
  pages -->|"page load, the only request"| page
  inFiles -->|"you choose the files"| reading
  reading --> page
  page --> matching
  matching --> checks
  checks --> page
  page --> exporting
  page --> session
  exporting -->|"you click download"| outFiles
  session -->|"you click download"| outFiles
  actions -->|"publishes dist"| pages
```

No arrow leaves the browser tab except downloads to your own disk. The page's content security policy has `connect-src 'none'`, so the browser itself refuses any request the page might try to make after it has loaded. Opened from disk as `answeredbefore.html`, the page needs no network at all.

| Part | What it does | Code |
| --- | --- | --- |
| Page | Shows the four steps, keeps all state in memory, redraws after each change | `src/ui/` |
| File reading | Opens .xlsx, .docx, .csv and .tsv files as sheets of rows, guesses the columns, reads dates and drop-down lists | `src/core/table.js`, `xlsx.js`, `docx.js`, `csv.js`, `dates.js` |
| Matching | Splits questions into weighted words, applies synonyms and spelling fixes, scores each new question against the past ones | `src/core/text.js`, `synonyms.js`, `match.js` |
| Checks | Finds opposite meaning, different numbers and different scope, past answers that disagree, old or unfinished answers, and two-part questions | `src/core/traps.js`, `match.js` |
| Export | Writes accepted answers into the original file, builds the review sheet, fits answers to drop-down lists, guards against formula injection | `src/core/export.js`, `xlsx.js`, `options.js`, `csv.js` |
| Session and library | Builds the session file, with optional encryption, and the answer library | `src/core/session.js`, `library.js` |
| Build | Bundles the page, its script and its styles into one HTML file and writes the security policy with their hashes | `scripts/build.mjs` |
| GitHub Actions | Runs the tests on every push, then publishes `dist/` to GitHub Pages | `.github/workflows/ci.yml` |
| GitHub Pages | Serves the built page, the docs pages and the sample files. It never receives anything from the page | `dist/` (built), `docs/`, `samples/` |

### Main flows

Filling in a new questionnaire:

```mermaid
sequenceDiagram
  actor User
  participant Page
  participant Reading as File reading
  participant Matching as Matching and checks
  participant Export
  User->>Page: Choose past questionnaires
  Page->>Reading: Open files, guess columns
  Reading-->>Page: Past answers with source and date
  User->>Page: Choose the new questionnaire
  Page->>Reading: Open file, find questions
  Reading-->>Page: Questions, with drop-down choices if any
  Page->>Matching: Score every question against the past answers
  Matching-->>Page: Suggestions, each marked ready, check or none
  User->>Page: Read a suggestion, edit, accept
  Page-->>User: Progress, next question
  User->>Page: Download questionnaire
  Page->>Export: Accepted answers and the original file
  Export-->>User: Same file with only the answer cells changed
```

Saving a session with a passphrase and opening it again:

```mermaid
sequenceDiagram
  actor User
  participant Page
  participant Session
  participant Crypto as Browser crypto
  User->>Page: Type a passphrase, download session
  Page->>Session: Files, column choices, accepted answers, settings
  Session->>Crypto: Derive key with PBKDF2, encrypt with AES-256-GCM
  Crypto-->>Session: Encrypted data
  Session-->>User: Session file, downloaded
  User->>Page: Open the session file later
  Page-->>User: Ask for the passphrase
  User->>Page: Passphrase
  Page->>Session: Unlock
  Session->>Crypto: Derive key, decrypt
  alt Passphrase is right
    Crypto-->>Session: Session data
    Session-->>Page: Files, choices and answers, each field checked
  else Wrong passphrase or changed file
    Crypto-->>Session: Failure
    Session-->>Page: One message, nothing is opened
  end
```

### Data model

There is no database. These are the structures the code works with, all held in memory:

```mermaid
classDiagram
  class OpenedFile {
    name
    type
    bytes
    delimiter
    warning
  }
  class Sheet {
    name
    hidden
    rows
    lists
  }
  class SheetChoice {
    use
    date
    includeHeadings
  }
  class ColumnMap {
    headerRow
    question
    answer
    comment
    date
  }
  class PastAnswer {
    question
    answer
    comment
    date
    unclearDate
    source
  }
  class NewQuestion {
    id
    sheet
    sheetName
    row
    question
    existing
    options
    hasComment
  }
  class Result {
    status
    parts
  }
  class Suggestion {
    score
    matched
    traps
    notes
    onlyNew
    onlyPast
    alsoIn
  }
  class Decision {
    state
    question
    answer
    comment
    edited
  }
  class Basis {
    question
    source
    date
    score
    matched
    warnings
  }
  class Settings {
    maxMonths
    watch
    synonyms
  }
  OpenedFile "1" --> "1..*" Sheet : has
  Sheet "1" --> "1" SheetChoice : configured by
  SheetChoice "1" --> "1" ColumnMap : map
  Sheet "1" --> "*" PastAnswer : read from a past file
  Sheet "1" --> "*" NewQuestion : read from the new file
  NewQuestion "1" --> "1" Result : gets
  Result "1" --> "0..5" Suggestion : suggestions
  Suggestion "1" --> "1" PastAnswer : entry
  NewQuestion "1" --> "0..1" Decision : accepted as
  Decision "1" --> "0..1" Basis : taken from
```

- `type` is `xlsx`, `docx` or `csv`. `rows` is a table of text cells. `lists` holds the drop-down lists of an .xlsx sheet.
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
| Questionnaire as .docx | Tables only | No. A CSV table is written instead |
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
- **Patch the workbook instead of rebuilding it.** Export changes only the answer cells in the original .xlsx, so styles, merged cells and drop-downs survive without a spreadsheet library that understands all of them.
- **Core code has no browser code.** `src/core/` runs under Node, so file reading, matching and export are tested without a browser.
- **One small runtime library.** Only fflate, for zip files. Encryption uses the browser's own crypto.
- **Two downloads.** The copy to send holds only answers. Sources and scores go in a separate team copy, because they name other customers' files.

## Requirements

To use it: a current desktop or mobile browser. It has been checked in Chromium only.

To work on the code: Node.js 20 or newer. Python 3 with openpyxl is needed only to remake the sample files or to run the extra export check, and python-docx only to remake the Word test file.

## Quick start

1. Open the page and press **Try it with sample files**, or start with your own.
2. Open your past questionnaires (.xlsx, .docx, .csv or .tsv, as many as you like). The page guesses which columns hold the question, answer, comment and date. Check the guess under "Sheets and columns".
3. Open the new questionnaire.
4. Go through the questions. Each one shows the past question, the answer, its file, row and date, a score, and the words that matched. Edit the answer if you need to, then accept it.
5. Download the filled questionnaire.

Nothing counts as answered until you accept it, and there is no "accept all" button.

There are two downloads:

- **To send**: the new questionnaire with your answers. For .xlsx, only the answer and comment cells are changed. Styles, column widths, merged cells, drop-downs and other sheets are copied as they were.
- **For your team only**: the same file plus a review sheet with the source, score and warnings for each answer. For CSV this is a separate table. It names your other customers' files, so do not send it out.

The sample files are in [`samples/`](samples). The companies in them are invented.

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

   It prints `dist/index.html 119 KB`. The whole tool is that one file. The samples and the docs pages are put next to it in `dist/`.

4. Serve it:

   ```
   python3 -m http.server 4387 --bind 127.0.0.1 --directory dist
   ```

   It prints `Serving HTTP on 127.0.0.1 port 4387 (http://127.0.0.1:4387/) ...` and keeps running.

5. Open `http://127.0.0.1:4387/` and press **Try it with sample files**. You should see 19 questions in step 3. The docs pages are at `http://127.0.0.1:4387/docs/`.

There is no sign-in and no database. You can skip step 4 and open `dist/answeredbefore.html` straight from disk instead.

To run the tests:

```
npm test
npm run eval
```

`npm test` ends with `pass 60` and `fail 0`. `npm run eval` prints the numbers under "Measured results". More checks are listed under [Tests](#tests).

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
- Word files: only tables are read, and answers are not written back into the Word file. You get a CSV table to copy from. Old .doc files cannot be opened.
- .xls, PDF, web portals and password-protected files cannot be opened.
- In .xlsx files, an answer is not written into a cell that holds a formula or is merged with the question. The page lists any cell it could not fill.
- Drop-down lists: an answer is fitted to the list only when one choice clearly matches and the sheet has a comment column for the rest. Otherwise the page tells you the answer is not on the list and writes it as it is. Lists kept in a newer Excel extension format are not seen.
- For CSV, any cell that a spreadsheet could run as a formula gets an apostrophe in front, including text that starts with a dash. In .xlsx the same text is stored as plain text and marked to stay that way.
- Checked in Chromium only. Exported .xlsx files were opened with openpyxl. Safari, Firefox and screen readers have not been tested.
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
npm test        # 60 unit tests: file reading, columns, matching, traps, conflicts, age limits, export, formula injection, session files, answer library, drop-down lists, two-part questions, Word tables, docs
npm run eval    # the measurements above
```

One more check opens exported workbooks with a second library, openpyxl, and compares their layout with the original:

```
pip install openpyxl==3.1.5
node test/export-for-check.mjs out
python3 test/check_export.py out
```

The same steps run in GitHub Actions on every push, and the page is published from there after they pass. There is no lint or type-check step; the code is plain JavaScript without a compiler.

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
| `test/` | Unit tests and the openpyxl check |
| `docs/` | The overview and formats pages, plain HTML |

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
| Word files | Read tables only. Export a CSV table instead of filling the Word file | Writing into Word layouts reliably is a larger job. See below |

Not built: writing answers back into a Word file. Reading works, but filling tables in place needs the same cell-by-cell care that the Excel export has, plus checks in Word itself, which was not available here.

## Contributing

Bug reports and changes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
