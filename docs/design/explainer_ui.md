# Explainer UI design note

Status: written on 2026-12-23 for the rework of the explainer (`site/infographic/`), before the code. No design file owned the page until now: its themes and story mode are ADR-0011's, its languages ADR-0006's, and its links, fonts and mark are in `lab_ui.md` section 13. Those stay where they are; this note owns the structure, the roles of type and colour and the form of a source reference. Synthetic data only, and this note states no simulation result.

## 1. The explainer's rework of 2026-12-23

The rework stays inside the technical-report style of ADR-0011: light and dark follow the system, neon and story mode stay opt-in, status colours keep one meaning. It includes item 10 of the review of 2026-12-15 (a first visit starts with one sample).

### 1.1 What was wrong

| Cause | On the page of 2026-12-22 |
|---|---|
| One face for everything that is not body text | The monospace face set the navigation, buttons, controls, section tags, captions and chips. A mono face says "this is a literal", and there it said nothing. |
| Template chrome | A line in capitals above the headline, a tag with a short rule in the left margin of every section, and the same tag again in the navigation. |
| A chip after almost every paragraph | Each source id stood in a dashed box of its own. |
| One border treatment | Figures, tables, field sets, callouts and stat tiles were all bordered boxes on a tinted ground, whatever they were. |
| No order of importance | Seven sections of equal weight; seven tables and the method text stood in the main line, so the one idea of the page was one item among forty. The opening was a headline, a paragraph, a button and a screenshot. |

### 1.2 What the page is

A typeset technical note about one fact: a result joined by the wrong clock lands on a process state the sample never saw. The figure is the argument. The page opens on the timeline of the two clocks, and everything else is quieter than that figure.

### 1.3 Type

Two families, self-hosted as before (`lab_ui.md` section 13); no font file changes.

- **Archivo** sets all text and all interface: headings, body, navigation, buttons, controls, captions, table heads, axis labels. Normal width for headings and body; condensed (90 to 92%) for table heads, axis labels and captions, where space is short.
- **IBM Plex Mono** sets literals only: field names, ids, flag names, and clock readings in figures and tables. One rule of the style sheet names every selector that may carry it: `code`, `.mono`, `.fn` (a flag), `.sid` (a source id) and `svg .m`.
- Sentence case everywhere, no capitals for emphasis, no letter spacing.
- Five sizes and nothing between them: h1, h2, h3, body, small. Text in a figure is sized in the units of its drawing.

### 1.4 Colour

The tokens keep their names, so the three themes are still a swap of tokens.

| Role | Token | Where |
|---|---|---|
| Ground | `--bg`, `--surface` | One value in each theme (white in light): a figure stands on the page itself and needs no box. |
| Second ground | `--surface-2` | The summary row of a fold, the active step of story mode and, in a figure, the empty part of a scale and the boxes that are not on the main path. A field name in the text needs none: the mono face marks it. |
| Ink | `--fg`, `--fg-2` | Text; links (ink, underlined); the primary action (solid ink); the focus ring; bars and boxes of a figure that are about neither clock. |
| Hairline | `--line` | Rules between sections, rows and folds. |
| First pen, blue | `--pen1`, `--pen1-bg` | The draw time and what the sample saw. Nowhere else; the one exception is the liquid in the mark, which is the sample (`lab_ui.md` section 13). |
| Second pen, vermilion | `--pen2`, `--pen2-bg` | The measurement time and the late clock. Nowhere else. |
| Status | `--ok`, `--warn`, `--dev` | A cell or line that states a status: an outcome, an agreement, a held run, the word "provisional". |

### 1.5 Structure

Main line, in this order: the name with "Open the lab" and the language switch; a row of section links; the question (h1); the timeline with its slider; the two readings; the notice that the data are synthetic; three doors; then four sections and the reference part.

| Part | In the main line | In a fold (`<details>`, closed when the page opens) |
|---|---|---|
| Opening (`#premise`) | The question; the timeline (`#timeline`); one sentence for each join; the notice; the doors, with the picture of the plant beside them | The same example step by step: the readings of the clocks at the slider's setting with their status, the steps, the still figure of the three moments |
| Why the gap exists (`#capacity`) | What the lab shares; the two load bars; the hypothesis | The counts, the ceiling, the load and the table behind the bars |
| What the gap costs (`#cost`) | The case in one sentence; held time and the two clocks; the offline pH case with its figure | The table of measured pH offsets and its note |
| Three ways to record it (`#architectures`) | What the presets are; the preset switch; one sample under each preset; how to read the comparison | The flags, the capture path and the outcome matrix |
| When samples merge (`#lineage`) | The graph and its note | The steps of the graph |
| Reference (`#reference`) | | Where the record lives (`#systems`), method (`#method`), profiles, scenario catalogue, how numbers are graded, sources, how it was built |
| End of the page | Licence, authorship, the link to the source code; "Display": theme and story mode | |

Rules of the structure:

1. Nothing leaves the page. A reader who opens every fold finds every table, figure, id and sentence of the page of 2026-12-22, except the texts listed in 1.9.
2. The title of a figure is the first words of its caption. The heading an old section had stands there, or is the summary of its fold; "One sample, three ways to record it" is still the heading of its section.
3. The slider of the timeline lies on its time axis: the thumb stands under the mark of the measurement and has its colour. A window narrower than 48rem has a drawing of its own in place of a sideways scroll.
4. The second reading follows the slider: with a measurement before the feed both joins give the state before the feed, and the sentence says so. The two sentences are the live region.
5. The preset switch marks its column in the table of the one sample; in a window narrower than 48rem the table shows that column alone. It sets the flags in the fold as before.
6. Story mode follows the steps of the timeline and of the graph. The steps are in folds, so turning it on opens those folds and turning it off closes the ones it opened.
7. No motion is added. What moves answers the reader: a section link, the active step of story mode.

### 1.6 Boxes

Figures have no border and no ground of their own: the axes and the marks are the figure. Tables have horizontal hairlines only. A callout (a hypothesis) is a rule at its left and plain text. A section starts with one hairline and space.

### 1.7 A source reference

The rule of the content stands (invariant 3): every public input shows its id, and an id that rests on a source below `main-reread` is marked provisional. The attributes stand too: `data-src`, `data-status`, `data-provisional-refs`, read by `build.py` and `scripts/ledger_rules.py`.

What changes is the form. The reference is small text in the second ink after the sentence, or at the end of the caption of a figure or a table, with no border and no ground: the ids in mono, then the weakest grade in words, as in `A102, assumed`. The word "provisional" follows the very id it is about, so a list of ids says which one is weak. The script of the page writes the text from the attributes in the language on screen; without the script the style sheet prints the same attributes. A reference is not a link, as before: the ids are listed in the ledgers, and the sources cited without a label are in the fold "Sources".

### 1.8 The three doors

Three plain links under the opening, each with one line that says what the reader will see. They use routes the lab already has.

| Door | Target | What opens |
|---|---|---|
| Follow one sample | `lab/#/plant?scenario=sc03_feed_in_gap&arch=<the three presets>&seed=1&follow=U03-D10-2` | The plant, following the sample of `docs/case/sc03_feed_in_gap.md` at the instant its way is whole (`plant_ui.md` section 14). Without WebGL the same facts are a table. |
| Compare the records | `lab/#/home` | Home, whose card runs one case under two records and asks both the same questions (`lab_ui.md` section 26). |
| Walk the plant | `lab/#/plant` | The plant. Its line says that without WebGL a text version takes its place. |

The sample, the scenario, the seed and the records in the first address are held by a test to the single-sample fixture and to the run of the guided tour, so a change there cannot leave the door behind. Until 2026-12-24 this door led to the Lineage screen by the address of a drill-down (`from=plant`), which showed the bar "Opened from the plant" to a reader who came from the explainer. An address of Lineage's own (scenario, seed, sample) would remove it; that is a change to the lab and not part of this rework.

### 1.9 Texts

English in the markup, Korean in `i18n.js` under the same keys (ADR-0006). No new text holds a digit, an id or a result.

- New: the readings (`r.draw`, `r.gap`, `r.agree`), the doors (`d.records`, `d.plant`, and the lines `d.sample.line` and `d.records.line`; the third door keeps `p.cta`), the summaries of the folds that had no heading (`f.*`), `ui.display`.
- New on 2026-12-24: the two units of the load table (`c.t.min`, `c.t.pct`). A number there stays on one line with its unit, and the Korean writes the unit as its text does (172.8분, 14.4%). The numbers stay in the markup.
- Renamed: the section links (`nav.*`), five in place of seven. Four of them are also the heading of their section; the fifth, "Three ways to record it", is part of the heading that section had.
- Reworded: the note on how to read a figure (`p.k.readd`, `fig.grade`), which described the chip; three labels inside figures that were in capitals (`l.p1`, `l.p2`, `ly.truth`).
- Gone: the line above the headline (`p.eyebrow`), the second link to the lab (`p.cta.lab`; the header has it), the label of the old group of controls (`ui.opts`).

### 1.10 Tests

`tests/test_explainer_rework.py` reads the sources and the built page: the order of the opening, the doors and their targets, the selectors that may carry the mono face and each pen, no capitals and no letter spacing, the five sizes, the folds and what they hold, the headings in order, and the content of the page of 2026-12-22 (every text key with its English, every `data-src`) against a pinned list. `tests/test_explainer_behaviour.py` holds what the script does: the words of a reference in both languages, the preset switch, story mode and its folds. `scripts/qa/qa_infographic.py` (its new checks are in `scripts/qa/qa_explainer.py`) opens the page in headless Chromium: the opening on the first screen at both widths, the folds by keyboard, the doors, contrast and clipping with every fold open in the three themes, both languages, reduced motion and story mode.
