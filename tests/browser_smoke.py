"""Exercise the published build without network services or browser-side trip requests."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import tempfile
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    screenshots = ROOT / 'browser-checks'
    screenshots.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        shutil.copytree(ROOT/'dist', Path(tmp)/'meetbytime')
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=tmp))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/meetbytime/'
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
                page = browser.new_page(viewport={'width':1280,'height':1020},
                                        permissions=['clipboard-write','clipboard-read'])
                page.set_default_timeout(6000)
                errors, requests = [], []
                page.on('pageerror', lambda err:errors.append(str(err)))
                page.on('request', lambda req:requests.append(req.url))
                page.route('**/assets/tool-metrics.js',lambda route:route.fulfill(body=''))
                page.goto(base)
                page.wait_for_selector('#results')
                assert page.locator('#list button').count() > 1
                assert page.locator('#trips a').first.get_attribute('href').startswith('https://coolcode.ca/halifaxnext/?stop=')
                page.screenshot(path=str(screenshots/'desktop.png'))
                page.select_option('#sort','fair')
                page.select_option('#delay','10')
                assert page.locator('#list button.pinned').count()==1
                assert page.locator('#tradeoff').is_visible()
                page.select_option('#sort','time')
                page.locator('#list button').nth(1).click()
                place = page.locator('#destination').inner_text()
                page.locator('#share').click()
                page.wait_for_function("document.querySelector('#shared').textContent.length>0")
                copy = page.evaluate('navigator.clipboard.readText()')
                assert copy.startswith(base+'#a=')
                page.goto(copy)
                assert page.locator('#destination').inner_text()==place
                page.reload()
                page.wait_for_selector('#results')
                assert page.locator('#destination').inner_text()==place
                if page.locator('#date').get_attribute('min') <= '2026-12-14' <= page.locator('#date').get_attribute('max'):
                    page.goto(base+'?stop=8640&b=1074&date=2026-12-14&time=11:50&sort=fair&delay=10')
                    page.wait_for_selector('#results')
                    if '2026_11_November_20261118' in page.inner_text('#coverage'):
                        assert page.inner_text('#destination')=='Scotia Square'
                        assert '17 min longer' in page.inner_text('#tradeoff')
                        assert 'Bridge Terminal' in page.inner_text('#list .pinned')
                page.goto(base+'?stop=8330')
                page.wait_for_selector('#planner')
                assert page.input_value('#a')=='8330'
                assert 'Dresden' in page.inner_text('#aName')
                before=len(requests)
                page.fill('#a','<script>')
                page.click('.primary')
                assert 'Select one stop' in page.inner_text('#status')
                page.fill('#a','8640')
                page.locator('#changes').uncheck()
                page.click('.primary')
                page.wait_for_selector('#results')
                page.locator('#custom summary').click()
                page.fill('#extra','1073')
                page.click('.primary')
                assert 'extra stop' in page.inner_text('#status') or 'Your meeting stop' in page.inner_text('#area') or 'Ferry Stop' in page.inner_text('#list')
                page.locator('#custom summary').click()
                page.locator('#examples button').first.click()
                for width in (1030,870,640,390,320):
                    page.set_viewport_size({'width':width,'height':900})
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
                    if width==390:
                        page.evaluate('window.scrollTo(0,0)')
                        page.screenshot(path=str(screenshots/'mobile.png'))
                        page.locator('#examples button').nth(1).click()
                        assert page.input_value('#a')=='8336'
                        page.locator('#list button').nth(1).click()
                        assert 'Option 2' in page.text_content('#rank')
                assert before==len(requests),requests[before:]
                assert not errors, errors
                browser.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    main()
