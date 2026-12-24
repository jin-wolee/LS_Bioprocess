"""The check `lab_look` of the headless QA of the lab (docs/design/lab_ui.md section 31): Home, Setup, Results, Lineage, Challenge, Break-out and Notes have one look with the explainer and the plant.

Given a page with something on every screen and every fold open, in four cells (1440 by 900 in English and light and in Korean and dark, 390 by 844 in Korean and dark and in English and light): text is in
Archivo and literals in IBM Plex Mono, both from the files of the page; no container has a shadow, a round corner, a frame or a ground of its own; every colour is a token of the theme; the text is at AA; the
header is the plant's, in one row, with the screen on view in it; nothing is wider than the window. The first screen of each, in English and light at 1440 and Home, Results and Lineage in Korean and dark at 390,
is written to `look/` under the output directory with the folds as a reader finds them. The pure rules are in qa_lab_look_helpers.py. The check takes a browser and the URL of the served build and returns a
Result; it never exits or prints.
"""
from __future__ import annotations

from pathlib import Path

from qa_checks import VIEWPORTS, Result, first_line, fmt_ratio, open_folds
from qa_infographic import CONTRAST_JS, contrast_rows
from qa_lab_browser import apply_state, go, open_lab, prepare_page, shown_screens, wait_final
from qa_lab_look_helpers import LITERALS, MONO_FACE, TEXT_FACE, TOKENS, header_problems, look_problems, state_names

CELLS = [("1440", "light", "en"), ("1440", "dark", "ko"), ("390", "dark", "ko"), ("390", "light", "en")]
SHOTS = {("1440", "light", "en"): ("home", "setup", "results", "lineage", "challenge", "breakout", "notes"), ("390", "dark", "ko"): ("home", "results", "lineage")}
SHOT_HEIGHT = 2400  # px of a page in its picture: Lineage, Challenge and Break-out are far longer

# What the page draws in the header, the content and the footer, each distinct case once with an example.
LOOK_JS = """({literals, tokens}) => {
  const cx = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true});
  const memo = new Map();
  const rgba = (css) => { if (!memo.has(css)) { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; memo.set(css, [d[0], d[1], d[2], d[3]]); } return memo.get(css); };
  const root = getComputedStyle(document.documentElement);
  const value = (name) => { const v = root.getPropertyValue('--' + name).trim(); return v ? rgba(v).slice(0, 3) : null; };
  const sel = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
  const texts = new Map(), boxes = new Map(), colours = new Map();
  const add = (map, key, make) => { const k = JSON.stringify(key); if (!map.has(k)) map.set(k, make()); };
  const colour = (e, what, css) => { const c = rgba(css); if (c[3] > 0) add(colours, [what, c], () => ({sel: sel(e), what, rgb: c.slice(0, 3)})); };
  const CONTROL = 'button, select, input, progress, a.primary-link', WORDS = 'p, h1, h2, label, legend, summary, dt, button, li';
  const lit = literals.join(',');
  for (const e of document.querySelectorAll('header.top, header.top *, main *, footer.foot, footer.foot *')) {
    if (['OPTION', 'DATALIST', 'TITLE', 'DEFS', 'MARKER'].includes(e.tagName.toUpperCase()) || e.closest('defs') || !e.checkVisibility()) continue;
    const r = e.getBoundingClientRect(), c = getComputedStyle(e), svg = e instanceof SVGElement;
    if (r.width <= 1 && r.height <= 1) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
    if (own || (e.matches('select, input[type=text], input[type=number]'))) {
      const literal = !!e.closest(lit), words = e.matches(WORDS), caps = c.textTransform === 'uppercase' || !['normal', '0px'].includes(c.letterSpacing) || c.fontVariantCaps !== 'normal';
      add(texts, [c.fontFamily, literal, words, caps], () => ({sel: sel(e), text: own.slice(0, 40), family: c.fontFamily, literal, words, caps}));
      colour(e, svg ? 'fill' : 'text', svg ? c.fill : c.color);
    }
    if (svg) {
      if (e.matches('rect, path, line, circle, polygon, polyline, ellipse')) for (const what of ['fill', 'stroke']) if (c[what] !== 'none' && !(what === 'fill' && e.matches('line')) && !(what === 'stroke' && parseFloat(c.strokeWidth) === 0)) colour(e, what, c[what]);
      continue;
    }
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => c['border' + s + 'Style'] !== 'none' && parseFloat(c['border' + s + 'Width']) > 0 && rgba(c['border' + s + 'Color'])[3] > 0);
    sides.forEach((s) => colour(e, 'border', c['border' + s + 'Color']));
    const ground = rgba(c.backgroundColor);
    if (ground[3] > 0) colour(e, 'background', c.backgroundColor);
    if (e.matches('input[type=checkbox], input[type=radio], progress')) colour(e, 'tick', c.accentColor === 'auto' ? '#0075ff' : c.accentColor);
    if (!e.closest('main')) continue;
    const radius = e.matches('input[type=radio]') ? 0 : Math.max(...['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map((k) => parseFloat(c['border' + k + 'Radius']) || 0)), control = e.matches(CONTROL), shadow = c.boxShadow !== 'none';
    const own_ground = ground[3] > 0 ? ground.slice(0, 3) : c.backgroundImage !== 'none' ? [-1, -1, -1] : null;
    add(boxes, [control, shadow, radius, sides.length, own_ground], () => ({sel: sel(e), control, shadow, radius, sides: sides.length, ground: own_ground}));
  }
  return {tokens: Object.fromEntries(tokens.map((t) => [t, value(t)])), texts: [...texts.values()], boxes: [...boxes.values()], colours: [...colours.values()],
          headings: [...document.querySelectorAll('main :is(h1, h2, h3, h4, h5)')].map((h) => h.tagName), overflow: document.documentElement.scrollWidth - window.innerWidth};
}"""
# The header: the middle of each part that shows, the height of the row, each part with what a reader sees of it, and whether the link of the screen on view is inside the part of the navigation that shows.
HEADER_JS = """() => {
  const top = document.querySelector('header.top'), shown = (e) => e.checkVisibility(), box = (e) => e.getBoundingClientRect();
  const parts = [...top.querySelectorAll('*')].filter((e) => !(e instanceof SVGElement) && e.tagName !== 'OPTION');
  const nav = top.querySelector('.nav'), here = nav.querySelector('[aria-current=page]'), n = box(nav), h = here && box(here);
  return {height: Math.round(box(top).height), current_shown: !!h && h.left >= n.left - 1 && h.right <= n.right + 1,
    centres: [...top.querySelectorAll(':is(a, button, select, strong, .mark)')].filter(shown).map(box).filter((r) => r.width > 2 && r.height > 2).map((r) => (r.top + r.bottom) / 2),
    parts: parts.map((e) => { const c = getComputedStyle(e), r = box(e); return {part: e.tagName.toLowerCase() + (e.id ? '#' + e.id : ''), shown: shown(e), top: Math.round(r.top + scrollY), height: Math.round(r.height), size: c.fontSize, face: c.fontFamily.split(',')[0]}; })};
}"""
FACES_JS = "() => [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('\"', '')))]"


def screen_facts(page) -> dict:
    return page.evaluate(LOOK_JS, {"literals": list(LITERALS), "tokens": list(TOKENS)})


def low_contrast(page) -> list[str]:
    _, _, rows = contrast_rows(page.evaluate(CONTRAST_JS))
    return [f"contrast {fmt_ratio(r['ratio'])} of {r['sel']} '{r['text']}'" for r in sorted(rows, key=lambda r: r["ratio"]) if r["ratio"] < r["need"]]


def shoot(page, path: Path) -> None:
    page.bring_to_front()  # a new context can hang the screenshot without it
    size = page.viewport_size
    page.screenshot(path=str(path), full_page=True, clip={"x": 0, "y": 0, "width": size["width"], "height": min(SHOT_HEIGHT, page.evaluate("document.documentElement.scrollHeight"))})


def run_cell(browser, url, out: Path, cell: tuple[str, str, str], states: dict[str, set[str]]) -> list[str]:
    vp, theme, lang = cell
    problems: list[str] = []
    with open_lab(browser, url, VIEWPORTS[vp]) as (page, errors, _):
        wait_final(page)
        prepare_page(page)
        apply_state(page, theme, lang)
        go(page, "plant")
        page.evaluate("document.fonts.ready.then(() => true)")
        plant = page.evaluate(HEADER_JS)
        for screen in shown_screens(page):
            go(page, screen)
            page.evaluate("document.fonts.ready.then(() => true)")
            if screen in SHOTS.get(cell, ()):
                shoot(page, out / "look" / f"{vp}_{theme}_{lang}_{screen}.png")
            problems += [f"{screen}: {p}" for p in header_problems(page.evaluate(HEADER_JS), plant)]
            open_folds(page)
            facts = screen_facts(page)
            problems += [f"{screen}: {p}" for p in look_problems(facts) + low_contrast(page)]
            states.setdefault(screen, set()).update(state_names(facts["colours"], facts["tokens"]))
        faces = page.evaluate(FACES_JS)
        problems += [f"{face} was not loaded from the files of the page" for face in (TEXT_FACE, MONO_FACE) if face not in faces]
        problems += [f"console: {e[:140]}" for e in errors]
    return problems


def check_lab_look(browser, url, out: Path) -> Result:
    (out / "look").mkdir(parents=True, exist_ok=True)
    problems: list[str] = []
    states: dict[str, set[str]] = {}
    for cell in CELLS:
        try:
            problems += [f"{'/'.join(cell)} {p}" for p in run_cell(browser, url, out, cell, states)]
        except Exception as e:  # noqa: BLE001 - a cell that crashed is a failure of the check
            problems.append(f"{'/'.join(cell)}: {first_line(e)}")
    shown = ", ".join(f"{screen} {'+'.join(sorted(names)) or 'none'}" for screen, names in states.items())
    detail = f"{len(states)} screens in {len(CELLS)} cells; the states each shows: {shown}" + (f" | {len(problems)} problems | " + "; ".join(problems[:4]) if problems else "")
    return Result("lab_look", not problems and len(states) >= 6, detail, {"problems": problems, "states": {k: sorted(v) for k, v in states.items()}})
