# fixwords

[日本語](README.ja.md)

Polish the wording of a page right where you read it, then hand the changes to your AI.

**[Try it on the fixwords site](https://hiroshigeaoki.github.io/fixwords/)**: the site is the demo, and has a setup
prompt you can paste into your AI agent.

- Rewrite text in place on any static HTML page, press one button, and paste the list of changes into your agent.
  Colleagues who do not write code can do the same and send you the list.
- Rewrites and comments go into one list. The people who edit need no extension and no account.
- One script file, no dependencies, no build step, no server. The script sends nothing anywhere.
- English and Japanese interface, chosen from the page's language.

## Add it to a page

Put [`fixwords.js`](fixwords.js) next to your HTML file and add one line before `</body>`:

```html
<script src="fixwords.js"></script>
```

Open the page, straight from the file if you like, and a "Fix wording" bar appears at the bottom.

## Use it

1. Press **Fix wording**, then tap any text and rewrite it. The toolbar on a text also adds a comment or marks the
   block for deletion.
2. Press **Send your changes**. A computer copies the list; a phone or tablet opens the share sheet.
3. Paste the list into your agent, or send it to the page's author. The source file itself is not changed.

**Reset changes** takes back one change or all of them. Edits stay in that browser (localStorage) until you reset them.

While editing, links and buttons whose text can be edited act as text. Editing the whole page stays on after sending; **Finish editing** ends it.
Leaving or reloading the page before sending brings up the browser's warning.

## Settings (optional)

Add a meta tag with JSON. Every key is optional.

```html
<meta name="fixwords" content='{"title": "Spring menu draft", "skip": ".legal, nav"}'>
```

| Key | Meaning |
|---|---|
| `title` | Title line of the list. Default: the page title. |
| `send_to` | Where to send the list, shown after copying or sharing (up to 60 characters). |
| `skip` | CSS selector for parts that must not be edited. The `data-no-edit` attribute on an element does the same. |
| `genre` | Free text (up to 40 characters) added to the list as a `Type: ...` line. |
| `lang` | `"en"` or `"ja"`. Default: from the page's `<html lang>`, or the browser language if the page has none. |
| `marks` | Verdict choices, such as `["OK", "NG"]`: 1 to 6, each up to 12 characters. See below. |
| `markNote` | The choices that offer a reason box. Default: choices containing `?` or `？`. `[]` turns it off. |

### Verdicts

With `marks` set, each element tagged `data-fixwords-mark="<id>"` gets a row of buttons, and the verdicts come first
in the list.

- Tag elements that can hold a row of buttons (`li`, `div`, `p`, `td`), not a `tr`.
- Items with the same id share one verdict. An empty id becomes the item's position, so give ids to all items or to none.
- Verdicts in the list show an item by its id only, so use a short name such as `Garden sign` rather than a number, without commas.
- With `"markTap": true`, tap anywhere on an item to see the choices, Fix wording and Comment in the bottom bar.
  - Sending: once every item is judged, the send button joins the choices until the list is sent. To send earlier, press Done on the last item, or
    tap the selected item again to deselect it.
  - Reasons: a choice in `markNote` does not open the comment field here. It turns Comment into Add a reason (Edit comment once there is one), which is the
    same comment, on the item's first text. The bar is hidden while a comment is being written.
  - Space: the verdict label sits on the item's top right edge, half of it above the item (inside it, if the item clips its
    overflow). Leave about 28px between items.

### Wording and look of the `markTap` bar

Whoever writes the page, an AI included, chooses the bar's wording and design to suit the page. Anything left out keeps
its default. The example only shows the syntax: design the wording, colours and shapes from the page itself, and do not copy these values.

```html
<meta name="fixwords" content='{"marks": ["Same as tag", "Different"], "markTap": true,
  "labels": {"card": "Tag {id}", "edit": "Fix the tag", "next": "Next tag", "send": "Hand it to the baker"}}'>
<style>
:root { --fixwords-surface: #fffaf0; --fixwords-ink: #3b2a1a; --fixwords-muted: #6b5744; --fixwords-edge: #a8927a;
  --fixwords-accent: #7a3b00; --fixwords-accent-ink: #fffaf0; --fixwords-amber: #8a4a00; --fixwords-danger: #a32116; --fixwords-mark-2: #8a1c4a; }
#fixwords-bar#fixwords-bar { border-radius: 0; font-family: Georgia, serif; }
#fixwords-bar#fixwords-bar button { border-radius: 4px; }
</style>
```

- Verdicts: the words in `marks`. The list you receive uses the same words, so pick ones that make sense there on their own.
- `labels`, up to 30 characters each (`hide`: 10). An unusable label is ignored.
  - With an item selected: `card` (the heading; keep `{id}`), `edit` and `editDone` (start and end rewording), `comment`,
    `commentEdit`, `reason`, `next`, and `done` (in place of `next` on the last item; closes the choices).
  - With none selected: `send` (also with an item selected, once every item is judged), `continue` (starts rewording anywhere on the page), `pageComment` (a comment on the whole page)
    and `undo`. `edit` and `editDone` are used here too.
  - In both cases: `status` (keep `{k}` and `{all}`) and `hide` (folds the bar into a round button).
  - `{parts}` in `send` becomes your `status` text plus any counts of edits, deletions and comments. For a short button, leave it out.
- Colours, as CSS variables starting with `--fixwords-`: `surface`, `ink`, `muted`, `edge`, `accent`, `accent-ink`, `amber` (not sent yet),
  `danger`, `mark-1` to `mark-6` (verdicts, in the order of `marks`) and `mark-ink` (text on them). They apply in dark mode too, while any you leave out turns to its dark default, so set all but the `mark` ones together.
  For other colours in dark mode, set the variables again inside `@media (prefers-color-scheme: dark)`.
- Any other style: write the bar's id twice, as above, to win over the defaults. If you set a button background, set it for
  `[aria-checked=true]` (the chosen verdict) and `#fixwords-send` too. The verdict label on an item is `[data-fixwords-mark] .fixwords-stamp`.
- Three buttons sit on the page, not in the bar, and are smaller than 44px by default: the verdict label (at least 30px), the 💬 that opens
  a comment (32px, `.fixwords-note-pin`) and the label on a deleted block (at least 32px high, `.fixwords-deleted-tag`). To enlarge them: `[data-fixwords-mark] .fixwords-stamp { min-width: 44px; min-height: 44px; }`
  `button.fixwords-note-pin { width: 44px; height: 44px; line-height: 44px; }` and `button.fixwords-deleted-tag { min-height: 44px; }`.
- Keep: the bar fixed at the bottom, its buttons at least 44px high, a visible focus outline, text contrast of 4.5:1 or more, and a
  clear difference between chosen and not chosen.
- Fixed: what the buttons do, the "Not sent yet" notice, the wording of the panel after sending, and the format of the list, which
  `fixwords.py log` reads.

### One card at a time (`markSwipe`)

For many short items answered on a phone. Add `"markSwipe": true` to a page made for `markTap`; the items, the saved answers and the list stay the same.

```html
<meta name="fixwords" content='{"marks": ["Same", "Different", "Unsure"], "markTap": true, "markSwipe": true}'>
```

- The page opens as it is, with an "Answer one by one" button in the bar. Once an answer is saved, it opens at the next unanswered item.
- Swipe right for the first choice, left for the second, up for the third. Every choice, up to six, is also a button.
- On a phone a short item is stretched over the space above the bar, so a swipe can start almost anywhere.
- Swiping up answers only when the item fits on the screen above the bar. On a longer item it scrolls, and on an item wider than the screen a sideways swipe does too, so the reader uses the buttons.
- On a computer: the arrow keys or `1` to `6`, `Backspace` to go back, `Esc` for the list.
- "Go back" takes back the last answer, "Skip" leaves an item for later, and "List & send" shows the whole page, where answers can be changed and sent at any point.
- While answering, the rest of the page is hidden, headings included. Put what the reader needs for the answer inside the item, in one element: of several with the same id, only the first is shown.
- `labels` also takes `start`, `back`, `skip` and `list`.

## Strict Content-Security-Policy, or a single file

`fixwords.py` (Python 3, no packages) inlines the script and adds its hash to the page's CSP meta tag. Run it again
after updating `fixwords.js`.

```sh
python3 fixwords.py inject page.html -o page-with-fixwords.html
python3 fixwords.py hash     # the hash, if your CSP is sent as an HTTP header
```

A page that changes while `--in-place` runs is left as is, and inject exits with code 2; run it again.

`inject --help` lists the options for folders, in-place edits and checks. A policy that forbids inline styles leaves
the bar unstyled.

## Learn from the fixes you receive

`fixwords.py` can also collect the lists you receive and turn repeated fixes into writing rules. Everything stays on
your computer, in `~/.local/share/fixwords/` (or `$FIXWORDS_HOME`).

```sh
python3 fixwords.py log report.txt    # store a list; a whole chat message works too
python3 fixwords.py learn             # write the three files below
python3 fixwords.py stats             # fixes per month, and how many repeat
```

- `prh.yml`: words changed the same way at least three times across two documents, as a
  [prh](https://github.com/prh/prh) dictionary. Load it from your own dictionary with `imports:`.
- `candidates.md`: the other word pairs, with the `accept` / `reject` commands to decide on each. Check the context
  before accepting one.
- `digest.md`: deletions, shortenings and comments by genre. Have an LLM summarize it into a style guide, review the
  result, and point your agent's AGENTS.md or CLAUDE.md at it.

`log --help` shows how to set the genre, title and received time. Run these commands one at a time: simultaneous writes can lose updates. Documents are told apart by title.

## Limits

- A sentence with a link or bold word inside is edited in parts. To do this the script wraps text in
  `<fixwords-text>` elements, which can affect styles that count child elements (`:first-child`).
- Text in images or on a canvas cannot be edited. Text labels in inline SVG can, one line at a time.
- Tested in Chromium. Safari and Firefox have had less testing.

## Similar tools

[EditCopy](https://github.com/coreyrab/editcopy) does nearly the same thing, and browser extensions such as Overwrite
cover the same need from the reader's side. If one of them fits you better, use it.

## Development

```sh
npm ci && npx playwright install chromium-headless-shell
npm test                                                  # browser tests
python3 -m unittest discover -s tests -p 'test_*.py'     # command tests
```

## License

[MIT](LICENSE)
