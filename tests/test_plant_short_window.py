"""The box of the plant's scene in short and narrow windows (docs/design/plant_ui.md section 13.2), laid out in headless Chromium from the style sheets alone: the bar stays inside the box, the scene keeps room over
it, the rail scrolls inside itself, and on a phone what opens takes a row of its own and covers neither the scene's top nor the bar."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHEETS = ["src/plant/plant_tokens.css", "src/plant/plant.css", "src/plant/plant_rail.css", "src/plant/plant_act.css", "src/plant/plant_tour.css", "src/ui/style.css"]  # the order of the build: the lab's own sheet is last
MARKUP = """<header class="top"><strong class="brand">Lab</strong></header><main data-screen="plant" style="--plant-top-space:45px"><div class="plant-wrap"><div class="plant-gl" id="plant"></div>
  <aside class="plant-rail" data-rail="open"><div class="plant-rail-head"><p class="plant-clock">day 0 08:00</p><button>Details</button></div><div class="plant-side">{side}</div>
    <div class="plant-sheet" id="plant-sheet" {hidden}><details class="plant-section" open><summary>Lens</summary><div style="height:900px">long</div></details></div></aside>
  <div class="plant-bottom"><div class="plant-time"><div class="plant-scrub-box" style="height:44px">Run time</div></div><div class="plant-bar-wrap"><div class="plant-bar"><div class="plant-bar-actions"><button>Add a feed</button></div></div></div></div>
  </div></main>"""
BOXES = "() => Object.fromEntries(['.plant-wrap', '#plant', '.plant-rail', '.plant-side', '.plant-bottom', '.plant-bar button'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, {top: r.top, bottom: r.bottom, height: r.height}]; }))"


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        yield browser
        browser.close()


def boxes(browser, width: int, height: int, side: str = "", hidden: str = "") -> dict:
    page = browser.new_page(viewport={"width": width, "height": height})
    try:
        page.set_content(MARKUP.format(side=side, hidden=hidden))
        for sheet in SHEETS:
            page.add_style_tag(path=str(ROOT / sheet))
        assert page.locator(".plant-wrap").evaluate("e => e.scrollHeight <= e.clientHeight")
        return page.evaluate(BOXES)
    finally:
        page.close()


@pytest.mark.parametrize("width,height", [(720, 450), (1280, 720), (1440, 900)])
def test_the_bar_is_inside_the_box_and_the_scene_over_it(browser, width, height):
    b = boxes(browser, width, height)
    assert b[".plant-bar button"]["bottom"] <= b[".plant-wrap"]["bottom"]
    assert b["#plant"]["bottom"] <= b[".plant-bottom"]["top"] + 0.5
    assert b["#plant"]["height"] >= 300
    # the sections of the rail are 900 px long and scroll inside it: the rail is as tall as the scene and no taller
    assert abs(b[".plant-rail"]["height"] - b["#plant"]["height"]) < 1


def test_on_a_phone_a_panel_takes_a_row_under_the_scene(browser):
    closed = boxes(browser, 390, 844, hidden="hidden")
    opened = boxes(browser, 390, 844, side='<section class="plant-panel" style="height:900px">Reactor</section>', hidden="hidden")
    assert closed["#plant"]["height"] >= 390
    assert opened[".plant-side"]["top"] >= opened["#plant"]["bottom"] - 0.5
    assert opened[".plant-side"]["bottom"] <= opened[".plant-bottom"]["top"]
    assert opened[".plant-side"]["height"] <= 22 * 16
    assert opened["#plant"]["height"] >= 150
