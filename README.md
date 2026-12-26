# answeredbefore

Customers keep sending security questionnaires, and most of the questions have been answered before, in a different spreadsheet and in slightly different words. This page finds those past answers, shows you why it picked each one, and fills in the new file with the ones you accept.

**Open it: https://ragnar-lothbrok.github.io/answeredbefore/**

It runs in your browser. There is nothing to install, no account and no AI service.

## Quick start

1. Open the page and press **Try it with sample files**, or start with your own.
2. Open your past questionnaires (.xlsx, .csv or .tsv, as many as you like). The page guesses which columns hold the question, answer, comment and date. Check the guess under "Sheets and columns".
3. Open the new questionnaire.
4. Go through the questions. Each one shows the past question, the answer, its file, row and date, a score, and the words that matched. Edit the answer if you need to, then accept it.
5. Download the filled questionnaire.

Nothing counts as answered until you accept it, and there is no "accept all" button.

There are two downloads:

- **To send**: the new questionnaire with your answers. For .xlsx, only the answer and comment cells are changed. Styles, column widths, merged cells, drop-downs and other sheets are copied as they were.
- **For your team only**: the same file plus a review sheet with the source, score and warnings for each answer. For CSV this is a separate table. It names your other customers' files, so do not send it out.

The sample files are in [`samples/`](samples). The companies in them are invented.

## Your files

Past questionnaires say a lot about how a company protects itself, so:

- Files are read in the browser tab and kept in memory only. Close the tab and they are gone.
- Nothing is written to cookies or browser storage. This matters here because every page under `ragnar-lothbrok.github.io` shares one storage area.
- A content security policy blocks the page from making requests or loading anything from elsewhere. You can check it in the first lines of the page source.
- The whole tool is [one HTML file](https://ragnar-lothbrok.github.io/answeredbefore/answeredbefore.html). Save it, turn your network off and use it from disk. For sensitive files this is the better choice, because you know the code will not change between visits.
- To carry on another day, download a session file. It contains all the files you opened and is **not encrypted**.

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
- A question that asks two things at once is matched as one.
- .xls, .docx, PDF, web portals and password-protected files cannot be opened.
- In .xlsx files, an answer is not written into a cell that holds a formula or is merged with the question. The page lists any cell it could not fill.
- Answers are written even if they are not in a cell's drop-down list, for example "Yes, partly" where the list says Yes or No.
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

## Development

```
npm ci
npm test        # unit tests
npm run eval    # the measurements above
npm run build   # writes dist/index.html, the single file
```

The code is plain JavaScript. The only runtime library is [fflate](https://github.com/101arrowz/fflate) (MIT) for zip files. `src/core` has no browser code and `src/ui` has the page. Samples are made by `scripts/make_samples.py`.

## Licence

[MIT](LICENSE)
