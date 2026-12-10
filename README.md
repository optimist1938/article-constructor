# Article Constructor

Show a research paper as a map of its argument: the claims it makes, the evidence behind each claim, which claims rest on which, and where the gaps are.

![A reading map of "Attention Is All You Need" in the Sketch look](docs/screenshot.png)

- The paper is a list of **sections**: main text (numbered), appendix (lettered) and a parking lot for ideas not yet placed. New claims start as *backed* (green). Clicking a section in the list on the left opens it without moving the page. Hover a section there and click **+** to add a new section right after it (a subsection after a subsection); **+ add** beside a heading puts it right after the open section, or at the end when the open one is under another heading. Either way the page stays where it is and you type the new section's name right there in the list. Drag a section in the list on the left to move it, and double-click its name there to rename it; hover a section there and click **×** to delete it (Undo brings it back); click **+ Subsection** in the section's header to add a **subsection**, numbered 3.1, 3.2…; drag a section to the right, under another, to make it a subsection, and back to the left to make it a section again. A section shows each of its subsections as a **block** among its claim cards: drag the block by its number and draw arrows to and from it like a claim, and click its title or **Open →** to go to the subsection. A section moves with its subsections, and deleting a section turns its subsections into sections; its number follows its place, and dropped under another heading it becomes that kind of section.
- Each section holds **claim cards**, and every claim has a status:
  - **backed:** the evidence exists.
  - **shaky:** the evidence is weak or disputed.
  - **missing:** no evidence yet.
  - **question:** an open decision ("should we include this at all?"), or a point a reader wants the authors to answer. It shows in blue with a dotted number.
- **Arrows** run from a claim to the claims it rests on. Click a claim's number, then the numbers of its premises. Drag a card by its number to move it beside another card or onto its own row.
- **Evidence** is attached as reference chips. Type a paper title, an author, an arXiv or DOI link, or any free text into a card's **+** field. Paper chips get their title, authors, year and venue from [OpenAlex](https://openalex.org). Hover a chip to see the paper's full name; click its venue mark (the coloured badge) for the full card with authors and links. If the venue OpenAlex found is wrong, click the pencil beside it on that card and type the right one (ICML, NeurIPS, a journal…); leave it empty to go back to the one found. You can rename a chip, drag it to reorder it, or drag it onto another claim to move it there. Drop a chip beside another to put them on one line, or between lines to give it a line of its own. The **colour dot** on a chip gives that chip a group colour (eight to choose from). The colour stays on the chip you coloured: the same paper cited on another claim keeps its own colour.
- **Your own ideas:** in the **+** field, type the idea and press **Shift+Enter**, or click **Add … as my own idea** under the suggestions. It shows as a chip like a paper's, with an *idea* badge; click the badge to choose a venue (ICML, NeurIPS, a workshop…). Plain Enter works as before.
- Each claim can also record **where** the paper supports it (page, section, figure) and **what would fix** a gap.
- **Comments:** any card, whatever its status, can carry a comment saying what bothers you about it. Hover a card and click **comment** (the little speech bubble); the comment shows as a bubble under the card, and the Gaps list collects all comments under **Comments**. Hover a comment and click **Reply** to answer it; replies show under it, in order. Type **@** in a comment (or in a claim, a section's point or the thesis) to mention a paper from the map or from OpenAlex: it shows as a tag with the paper's title, right in the text you are typing. To call the paper something shorter, click its tag: a dashed outline shows you are editing the name, and typing at its end lengthens it; Enter, Esc or → finishes, and text typed after that goes after the tag. Every name you give a paper is remembered on the map, so typing **@** and that name finds it again, and one paper can have several names. Hover a tag for the paper's full name.
- **Who wrote what:** every comment and reply shows its writer's name and date above it, and a claim lists everyone who wrote or edited its text at the bottom of its card (first writer first). Someone who puts the text back as they found it is taken off the list again, and a text deleted entirely has no authors left: whoever writes the new one is its author. The first time you comment, the comment asks for your name; it is kept in this browser (change it in **Settings**, or click your name on anything you wrote) and a new name goes on everything you wrote on the map. Only the writer can edit a comment or reply; anyone can delete one, and deleting the comment that starts a thread moves its first reply up. The Gaps list and the Markdown outline show the names too. Comments written before this have no name.
- **Tables:** click **+ Figure** under a section's cards and choose **Table**, or paste cells copied from a spreadsheet anywhere on the page (when no field is being edited) to make a table from them. A table is a card like a claim: drag it by its number (**T1**, **T2**… across the paper) and draw arrows from it, so a claim can rest on your own results. It has no status and is not counted with the claims. Every cell takes bold, colours, formulas and **@** mentions. **Tab** / **Shift+Tab** go to the next / previous cell and **Enter** to the cell below (**Shift+Enter** for a new line in a cell); Tab in the last cell or Enter in the last row adds a row, and **+** (right edge) and **+ row** (below) appear on hover. A row or column left empty disappears when you leave the table. Pasting cells into a cell fills the table from there. The Markdown outline exports tables as Markdown tables. Name a table in the field beside **▾** at its top (select words in it for bold, italics, colours or a highlight, and click **Aa** at the right to make the name larger); **▾** then folds it away to just **▸** and its name (or its number and size if it has none), and clicking that line opens it again. A table can also be marked like a claim: its **status** button under it goes none → backed → shaky → missing → question → none and colours the card, and **comment** adds a comment (it shows under Comments in the Gaps panel, as T1, T2…). Tables still are not counted with the claims.
- **Charts:** **Chart** under a table (on hover) draws it as a chart, and **Table** under the chart goes back to the cells to edit them. The first column names the rows; every other column with numbers is a series, named by its header (a cell's first number counts, so "20.4°" or "1.3 ± 0.2" are fine). Choose **Bars**, **Lines** or **Dots** under the chart; hover a row for its values. The colours are checked for colour-blind readers, and the Sketch look draws the chart by hand.
- **Photos:** drop pictures from your computer anywhere on the open section, or paste one. Dropped between or beside cards, a photo becomes a card of its own (**F1**, **F2**… across the paper), which moves and takes arrows like a claim. Dropped onto a claim, or pasted while typing in one, it goes inside that claim. Drag a photo from a claim to another claim, or out between the cards to make it a card again; drag a photo card onto a claim to put it inside. Click a photo to see it large. Photos in a claim show 300 px wide; drag the grip in a photo's bottom-right corner (on hover) to make it larger or smaller, and the card grows with it (the arrow keys work on the grip too, and a double-click gives back the usual size). Drag a photo before or after another in the same claim to reorder them. Photos are shrunk when they arrive (2000 px at most, and an 800 px copy for the cards) so a page full of them stays light. They are kept in this browser beside the map, and an exported map file carries them.
- **Drawings:** **+ Figure → Drawing** opens [Excalidraw](https://excalidraw.com), toolbar and all, right in a card on the page; **Done** (or Ctrl/Cmd+Enter) puts the drawing on the card as a figure, and clicking the card edits it again in place. Leaving the section saves it too. Drop an `.excalidraw` file, or a PNG or SVG exported from Excalidraw with **Embed scene** on, to bring in a drawing made elsewhere as an editable drawing; save one back from Excalidraw's menu. (An SVG exported without the scene is only a picture, so it becomes a photo.) Excalidraw loads only when you open a drawing, not with the page, and only one drawing is open at a time. To make a drawing (or a photo card) larger or smaller, drag the grip in its bottom-right corner (on hover): the card follows, taking room from the cards beside it, up to the full width of the row; a double-click gives back the usual size. A drawing can't grow wider than its section; **⤢** in its top-right corner (on hover) shows it as large as the window (a click or Escape closes it).
- **Unsure sections:** click **? Unsure** in a section's header to mark the whole section as one you are not sure about. It turns orange, on the page and in the list on the left, and its comment opens under the Point so you can write why. The comment shows when you hover the section in the list and in the Gaps list under **Comments**, and the Markdown outline says the section is unsure. Click **Unsure ✓** when it is settled (the comment stays until you delete it).
- **Comments on the structure:** hover a section's **Point** and click **comment** (top right) to question the structure itself: should this be a section of its own, merged, moved? It shows as the same bubble under the Point, the section's name gets a dotted underline in the list on the left (hover it to read the comment), and the Gaps list shows it first under **Comments**. Typing **@** in any comment also mentions a section: the tag shows its current number and title (it follows renames and moves) and opens the section on a click. In a comment on the structure a bare **@** lists the sections first.
- **Formulas:** type Typst math between dollar signs, `$x^2 + y^2$`, in a claim, the thesis, a section's point or a comment, and it is drawn as a formula as soon as you type the closing `$`; `$ x^2 $` (spaces inside) gets a line of its own. Click a formula to edit its source. In the Sketch look, letters and digits in formulas are hand-written. The text keeps the source, so the outline and exports show `$x^2$`. `\$` is a plain dollar sign.
- **Formatting:** select text in a claim, the thesis or a section's point to make it bold, italic, underlined or struck through, or to colour or highlight it. A colour covers only the selected text, and the bar marks the colour already there; click it again to take it off.
- The **dial**, the **coloured bar** and the **Gaps** list show what is shaky, missing or open, for the open section or the whole paper ("General · all gaps").
- **Undo and redo** (⌘Z / ⌘⇧Z, or the ↶ ↷ buttons), two looks (**Clean** and **Sketch**), light and dark.

## Three uses, one format

| Mode | What the statuses mean |
|---|---|
| **Planning my paper** | How far you are: what is already backed, what still needs a result or a citation. |
| **Reading map** | How well someone else's paper supports each of its claims. |
| **Review** | A reading map whose gaps say what evidence would fix them. |

The mode is a label on the map (`mode` in the file) and changes the wording of the Gaps list. The format is the same for all three.

## Running it

- **On the web:** GitHub Pages serves the repository as it is. There is no build step.
- **On your computer:** serve the folder and open the address it prints:

  ```bash
  python3 tools/serve.py
  ```

  Browsers will not load the app's modules from a `file://` address, so double-clicking `index.html` does not work.
- **As one file:** build a single HTML file that opens straight from disk and can be sent to someone:

  ```bash
  python3 tools/build_single.py
  ```

  This writes `dist/article-constructor.html`.

On a first visit the app opens the example map, a reading map of *Attention Is All You Need* (Vaswani et al., 2017).

## Where maps are kept

- **In your browser.** Every map autosaves to this browser's storage (`localStorage`; its photos and drawings in IndexedDB). **Maps** lists them; you can open, copy, delete or start a new one there. Nothing is uploaded anywhere.
- **As files.** **Export** saves the open map as a `.json` file; **Import** opens one. Export to back up a map, move it to another browser, or share it.
- **From the web.** `index.html?map=<address of a .json file>` opens a map from the web, for example a file in a public GitHub repository. GitHub `…/blob/…` links are turned into raw-file links automatically. The map is copied into your browser; opening the same address again reopens your copy and offers to reload it from the address. A map shared this way is public, so keep unpublished work as exported files.
- **Outline.** **Outline** copies the map as a Markdown outline.
- **Section links.** Adding `#<section id>` to the address (for example `#s-model`) opens that section.
- **Shared maps.** `index.html?shared=<name>` opens a map that everyone with the link can edit, kept online in Firebase (Firestore, free plan): the map at `maps/<name>/map/state`, its photos and drawings in `maps/<name>/blobs/`, and once an hour per editing browser a copy in `backups/`, which nobody can change or delete. A **Shared** badge beside the app's name says whether your changes are saved. Changes are saved a moment after you stop typing, and appear in every open copy within a few seconds, without moving your cursor. When several people edit at once, everyone's changes are kept: they are merged field by field (one person's claim text and another's comment on that claim both stay), and replies, sources, photos, arrows and authors added to the same list at once are all kept, and only two edits to the same field at the same moment clash, the later save winning. Undo takes back your own changes, not other people's. A change not yet saved when the page closes is kept in the browser and saved the next time the map opens there. There is one shared map so far, [Clifford Flow](https://optimist1938.github.io/article-constructor/?shared=clifford-flow); its old address, `clifford-flow/`, forwards there.

## Paper search and privacy

Paper details and suggestions come from the OpenAlex API, called straight from the browser. The client in `js/refs/openalex.js` keeps its use small:

- requests go out one at a time, at most about six a second;
- answers are cached in the browser for two weeks;
- looking up a paper by id and the autocomplete suggestions are free. A title search uses part of OpenAlex's free daily allowance (about 100 searches a day per visitor without a key), so it is tried only when autocomplete finds nothing;
- nothing personal is sent: no email, no `mailto=`.

A visitor can add their own free OpenAlex key under **Settings**. It is stored only in their browser and sent only with their own requests. The site ships no key.

Formulas use the Typst compiler (typst.ts, WebAssembly) and the Patrick Hand font, loaded from the jsDelivr CDN the first time a formula appears; a map without formulas loads nothing from there. Apart from that, the page loads no fonts or scripts from other sites. The fonts named in the CSS are used when installed on the reader's computer; otherwise system fonts stand in.

## The map format

A map is one JSON object, described by [`schema/map.schema.json`](schema/map.schema.json) (JSON Schema 2020-12). In short:

```jsonc
{
  "schemaVersion": 1,
  "mode": "reading",                 // plan | reading | review
  "title": "…", "thesis": "…",
  "sections": [{
    "id": "s-model", "kind": "main", // main | appendix | parking; "sub": true makes it a subsection of the section above
    "title": "The model", "purpose": "…",
    "claims": [{
      "id": "c-scale", "status": "shaky",          // backed | shaky | missing | question
      "text": "…",
      "from": ["c-sdpa"],                           // the claims this one rests on (the arrows)
      "row": 1,                                     // grid row; claims with the same row sit side by side
      "where": "§3.2.1, footnote 4",                // optional: where the paper supports it
      "fix": "An ablation without the scaling…",    // optional: what would close the gap
      "note": "Is this ablation on the same data?",  // optional: a comment on the claim
      "evidence": [
        { "src": "arXiv:1607.06450", "note": "", "meta": { "title": "Layer Normalization", "authors": ["…"], "year": "2016", "venue": "", "url": "" } },
        { "src": "Lab notebook, week 3", "note": "raw data" }
      ]
    }]
  }]
}
```

- `src` is `arXiv:<id>`, `doi:<doi>` or `openalex:W<digits>` for a paper; anything else is a free-text source.
- `meta` holds the paper's details. The app fills it in from OpenAlex when it is missing, so a hand-written map can leave it out.
- Rich text is stored twice: plain (`text`, `thesis`, `purpose`) and formatted (`html`, `thesisHtml`, `purposeHtml`, a small HTML subset).
- **Versions.** `schemaVersion` is 1. Version 0 is the format of the earlier claude.ai prototype (no version field); the app migrates such maps when they are opened or imported (`js/state/schema.js`). A change to the format raises the version and adds a migration step.

## Project layout

No build step and no dependencies: plain ES modules, CSS and JSON.

| Path | What it is |
|---|---|
| `index.html` | The page; loads `css/` and `js/main.js`. |
| `css/base.css` | The Clean look, dark mode and the layout. |
| `css/sketch.css` | The Sketch look (hand-drawn), scoped to `[data-skin="sketch"]`. |
| `js/main.js` | Start-up: which map to open, toolbar actions (maps, import, export, outline, settings), keyboard undo. |
| `js/state/model.js` | Pure helpers over a map: statuses, section labels, counts, row normalising. |
| `js/state/schema.js` | Blank map, migration of older versions, the lenient check used on import. |
| `js/state/store.js` | The open map and view state; `act()` for changes; undo and redo. |
| `js/storage/local.js` | Maps, settings and autosave in the browser's `localStorage`. |
| `js/storage/blobs.js` | Photos and drawings, kept beside the maps in the browser's IndexedDB; packed into exported files. |
| `js/storage/file.js` | Export and import `.json`; the Markdown outline. |
| `js/storage/url.js` | Opening a map from a web address (`?map=`). |
| `js/storage/shared.js` | Shared maps (`?shared=`): Firebase, saving, and taking in other people's changes live. |
| `js/storage/me.js` | Your name and browser id, which sign your claims, comments and replies. |
| `js/state/merge.js` | Merging two people's changes to a map. |
| `js/ui/dom.js` | Small DOM helpers: elements, toasts, dialogs. |
| `js/ui/richtext.js` | Rich text fields and the formatting toolbar. |
| `js/ui/math.js` | Typst formulas: loading the compiler, drawing `$…$`, editing a formula in place. |
| `js/ui/render.js` | The page shell and repainting; opening a section. |
| `js/ui/panels.js` | The bar and legend, the dial, the section list and the Gaps list. |
| `js/grid/sheet.js` | The open section and its claim cards. |
| `js/grid/drag.js` | Dragging on the grid: cards, photos, and where a drop lands. |
| `js/grid/media.js` | Photo cards, photos inside claims, the large view, dropping and pasting pictures. |
| `js/grid/draw.js` | Drawing cards: Excalidraw, loaded only when a drawing is opened. |
| `js/grid/arrows.js` | Routing and drawing the arrows. |
| `js/refs/parse.js` | Recognising arXiv, DOI and OpenAlex links and ids; short venue names. |
| `js/refs/openalex.js` | The OpenAlex client: queue, cache, lookups, autocomplete, title search. |
| `js/refs/chips.js` | Reference chips: hover card, rename, drag. |
| `js/refs/suggest.js` | The **+** field and its suggestions. |
| `schema/map.schema.json` | The map format. |
| `examples/` | Example maps. |
| `tests/` | Browser tests (`index.html` runs `tests.js`). |
| `tools/serve.py` | Local server with caching off. |
| `tools/run_tests.py` | Runs the tests in headless Chrome. |
| `tools/build_single.py` | Builds the single-file copy in `dist/`. |
| `clifford-flow/index.html` | The old address of the shared Clifford Flow map; forwards to `?shared=clifford-flow`. |
| `docs/screenshot.png` | The screenshot above. |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are. |

## Tests

The tests drive the real app in a frame, using its own test storage (`?store=test`) and a stand-in for OpenAlex, so they touch neither your maps nor the network. They cover: adding a claim, changing its status, drawing an arrow, dragging a card, adding a reference, dragging a reference (reorder, and onto another claim), undo and redo, export then import, saving across a reload, the example map against the format, and migration of prototype maps.

- In a browser: run `python3 tools/serve.py` and open `/tests/`.
- From the terminal, with Chrome or Chromium installed (nothing else needed):

  ```bash
  python3 tools/run_tests.py
  ```

## Roadmap

- **Live collaboration.** Optional and not in this version. GitHub Pages cannot run a server, so it would need either Yjs over public WebRTC signalling (no server, but unreliable and with no stored copy) or a hosted sync service. Until then, share maps as files or `?map=` links.
- **A Claude skill** (`skills/article-constructor/SKILL.md`) that turns a paper (PDF, arXiv link or draft) into a map, with a `where` pointer on every claim.
- **An offline paper index** shipped with the app, for search without the network.

## Licence

[MIT](LICENSE).
