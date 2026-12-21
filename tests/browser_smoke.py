"""Check the private ICS workflow under a project path on phone and desktop."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import shutil
import tempfile
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "browser-checks"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(browser, base, width):
    page = browser.new_page(viewport={"width": width, "height": 960})
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base)
    requests = []
    page.on("request", lambda req: requests.append(req.url))
    assert page.locator("#events .grid").count() == 5
    assert page.locator("#status").inner_text().startswith("0 changes")
    page.screenshot(path=OUT / f"start-{width}.png", full_page=True)
    page.locator("#remove").click()
    page.get_by_role("button", name="Fix time · Film club").click()
    page.locator("#zone").fill("Unknown/City")
    assert page.locator("#apply").is_disabled()
    page.locator("#zone").fill("America/Halifax")
    assert "23:30" in page.locator("#compare").inner_text()
    page.locator("#apply").click()
    assert page.locator("#status").inner_text() == "2 changes · 4 events in copy"
    page.locator('#summary [data-view=changed]').click()
    assert page.locator('#events .grid').count() == 2
    page.locator('#agenda').click()
    assert page.locator('#agendaCount').inner_text() == '4 events · 1 removed · 1 time edit'
    assert page.locator('#agendaList button').count() == 4
    film = page.locator('#agendaList button').filter(has_text='Film club')
    assert '23:30' in film.inner_text() and '19:30' in film.inner_text()
    film.click()
    assert page.locator('#event-3').evaluate('row=>document.activeElement===row')
    assert page.input_value("#filter") == "all"
    page.locator("#filter").select_option("changed")
    assert page.locator("#events .grid").count() == 2
    page.screenshot(path=OUT / f"changes-{width}.png", full_page=True)
    with page.expect_download() as cal:
        page.locator("#save").click()
    data = cal.value.path().read_bytes()
    assert data.count(b"BEGIN:VEVENT") == 4
    assert b"DTSTART:20270114T233000Z\r\n" in data
    assert b"DTSTART;VALUE=DATE:20270115" in data
    with page.expect_download() as report:
        page.locator("#report").click()
    assert len(json.loads(report.value.path().read_text())["changes"]) == 2
    page.locator("#file").set_input_files({
        "name":"personal.ics","mimeType":"text/calendar",
        "buffer":data.replace(b"Film club",b"<img src=x onerror=alert(1)>")
    })
    page.locator("#name").get_by_text("personal.ics").wait_for()
    assert "<img" in page.locator("#events").inner_text()
    assert page.locator("#events img").count() == 0
    page.locator("#bulk").click()
    page.locator("#minutes").fill("-90")
    page.locator("#apply").click()
    assert page.locator("#status").inner_text() == "2 changes · 4 events in copy"
    page.locator("#undo").click()
    page.locator("#query").fill("museum")
    assert page.locator("#events .grid").count() == 1
    page.locator("#events button").first.click()
    assert page.locator("#apply").is_hidden()
    page.keyboard.press("Escape")
    page.locator("#paste").click()
    page.locator("#text").fill("not an ICS file")
    page.locator("#import .ocean").click()
    assert page.locator("#pasteError").inner_text()
    page.locator("#text").fill("BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:deadline\nSUMMARY:Return by\nDTSTART;VALUE=DATE:20270114\nEND:VEVENT\nEND:VCALENDAR")
    page.locator("#import .ocean").click()
    assert "All day" in page.locator("#events").inner_text()
    assert page.locator("#bulk").is_disabled()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.locator("#clear").click()
    assert "Return by" not in page.content()
    assert page.locator("#text").input_value() == ""
    page.locator("#sample").click()
    assert page.locator("#events .grid").count() == 5
    if not os.environ.get("LIVE_URL"):
        assert not [url for url in requests if url.startswith("http")], requests
    assert not errors, errors
    page.close()


def main():
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as temporary:
        shutil.copytree(ROOT / "dist", Path(temporary) / "calendarrepair")
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=temporary))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = os.environ.get("LIVE_URL", f"http://127.0.0.1:{server.server_port}/calendarrepair/")
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
                for width in [1280, 360]:
                    check(browser, base, width)
                browser.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
