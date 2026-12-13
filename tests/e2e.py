"""End-to-end smoke test: a host, the big-screen display and several phones play a game in headless Edge.

Usage: python tests/e2e.py [base_url] [--set SET_ID]   (server must be running; screenshots go to tests/shots/)
"""

import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

BASE = next((a for a in sys.argv[1:] if a.startswith("http")), "http://127.0.0.1:8765")
SET_ID = sys.argv[sys.argv.index("--set") + 1] if "--set" in sys.argv else "holiday-board"
SHOTS = Path(__file__).parent / "shots" / SET_ID
SHOTS.mkdir(parents=True, exist_ok=True)
NAMES = ["Marie C.", "Rosalind", "Ada L.", "Grace H."]
errors: list[str] = []


def watch(page, label):
    page.on("pageerror", lambda e: errors.append(f"{label}: {e}"))
    page.on("console", lambda m: m.type == "error" and errors.append(f"{label} console: {m.text}"))


def shot(page, name):
    page.screenshot(path=str(SHOTS / f"{name}.png"))


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    host_ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    host = host_ctx.new_page()
    watch(host, "host")
    host.goto(f"{BASE}/host?set={SET_ID}")
    host.get_by_text("Open the lobby").wait_for()
    shot(host, "01-host-setup")
    with host_ctx.expect_page() as popup:
        host.get_by_role("button", name="Open the lobby").click()
    display = popup.value
    watch(display, "display")
    display.set_viewport_size({"width": 1600, "height": 900})
    host.wait_for_url(re.compile(r"/host/[A-Z]{4}$"))
    code = host.url.rsplit("/", 1)[1]
    print("game code", code)

    phones = []
    for name in NAMES:
        ctx = browser.new_context(viewport={"width": 390, "height": 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        p = ctx.new_page()
        watch(p, name)
        p.goto(f"{BASE}/{code}")
        p.get_by_placeholder("e.g. Marie C.").fill(name)
        p.get_by_role("button", name="Let's go").click()
        p.get_by_text("You're in").wait_for()
        phones.append(p)
    display.wait_for_timeout(600)
    shot(display, "02-display-lobby")
    shot(host, "03-host-lobby")
    shot(phones[0], "04-phone-lobby")

    host.keyboard.press("Space")
    host.wait_for_timeout(800)
    board = host.locator(".stage-board").count() > 0  # any board-format set
    rounds = int(sys.argv[sys.argv.index("--rounds") + 1]) if "--rounds" in sys.argv else 3
    for r in range(rounds):
        if board:
            host.locator(".board-tile.open").nth(r * 7 % 30).wait_for()
            display.wait_for_timeout(400)
            if r == 0:
                shot(display, "05-display-board")
                shot(host, "05-host-board")
            host.locator(".board-tile.open:not(:disabled)").nth(r * 7 % 24).click()
        # each phone answers something
        for i, p in enumerate(phones[:-1]):  # last player stays silent to show "waiting"
            p.locator(".answering").wait_for()
            choices = p.locator(".phone-choice")
            if choices.count():
                choices.nth(i % choices.count()).click()
            else:
                inp = p.locator(".text-answer input")
                inp.fill("42" if p.locator("input[inputmode=decimal]").count() else ["iron", "Irn", "copper"][i % 3])
                p.get_by_role("button", name="Submit").click()
            p.locator(".answer-status.done").wait_for()
        host.wait_for_timeout(300)
        if r == 0:
            shot(phones[0], "06-phone-answered")
            shot(phones[-1], "06-phone-question")
            shot(display, "07-display-question")
            shot(host, "08-host-question")
            host.get_by_text("On big screen").click()
            display.wait_for_timeout(700)
            shot(display, "09-display-live-responses")
        host.get_by_role("button", name=re.compile("End question now")).click()  # Space no longer ends a question
        phones[0].locator(".result").wait_for()
        display.wait_for_timeout(1200)
        if r == 0:
            shot(display, "10-display-reveal")
            shot(phones[0], "11-phone-result")
            shot(phones[1], "11-phone-result-b")
            shot(host, "12-host-reveal")
        host.keyboard.press("Space")
        host.wait_for_timeout(1000)  # let the host stage transition finish
        if host.locator(".lb-row").count() and not board:
            shot(display, f"13-display-leaderboard-{r}")
            shot(phones[0], "14-phone-standing")
            host.keyboard.press("Space")

    host.get_by_role("button", name=re.compile("End")).first.click() if False else None
    host.once("dialog", lambda d: d.accept())
    host.locator(".topbar .danger").click()
    display.wait_for_timeout(3500)
    shot(display, "15-display-final")
    shot(phones[0], "16-phone-final")
    shot(host, "17-host-final")

    # designer
    host.goto(f"{BASE}/designer")
    host.get_by_text("Built-in sets").wait_for()
    shot(host, "18-designer-home")
    host.get_by_role("button", name="New set").click()
    host.locator(".q-editor").wait_for()
    host.locator(".q-editor textarea").first.fill("Which planet has the most known moons?")
    for i, c in enumerate(["Jupiter", "Saturn", "Uranus", "Neptune"]):
        host.locator(".choice-edit input").nth(i).fill(c)
    host.locator(".mark-right").nth(1).click()
    shot(host, "19-designer-editor")
    host.get_by_role("button", name="Add from question bank…").click()
    host.locator(".pick-row").first.wait_for()
    host.locator(".pick-row").nth(2).click()
    shot(host, "20-designer-bank")
    browser.close()

print("errors:" if errors else "no page errors", *errors, sep="\n  ")
sys.exit(1 if errors else 0)
