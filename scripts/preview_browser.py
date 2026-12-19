"""Measure a real chat submission in a fresh, signed-out Chrome context.

The caller scores the result in memory. Never print the stream, question or page text.
"""
import json
import os
import re
from urllib.parse import urlsplit

from playwright.sync_api import Error, TimeoutError as BrowserTimeout, sync_playwright


_SENSITIVE = re.compile(
    r"guest\d|fit\d|(?:customer|order|line_?item)_?id|api[_-]?key|sk-or-|@[\w.-]+\.\w+", re.I
)
# Only pass Chrome the process settings it needs. It starts with a fresh user profile.
_BROWSER_ENV = {
    "PATH", "HOME", "LANG", "TMPDIR", "TEMP", "TMP", "USERPROFILE", "APPDATA",
    "LOCALAPPDATA", "SYSTEMROOT", "SYSTEMDRIVE", "PROGRAMFILES", "PROGRAMFILES(X86)",
    "PROGRAMDATA", "WINDIR", "COMSPEC", "PATHEXT", "COMMONPROGRAMFILES",
}

# Clone the actual stream so that React continues reading it at its own pace. Use the
# same monotonic clock for submission, a complete answer event, and a populated frame.
_MONITOR = r"""() => {
  let start;
  const elapsed = () => Math.round(performance.now() - start);
  const sample = window.previewSample = {
    http_status: null, stream: "", closed: false, display: null,
    first_visible_ms: null, answer_received_ms: null
  };

  async function observe(response) {
    sample.http_status = response.status;
    if (!response.headers.get("content-type")?.includes("text/event-stream")) return;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      sample.stream += chunk;
      if (sample.answer_received_ms === null &&
          /"type"\s*:\s*"(tool-output-available|text-delta|error)"[^\n]*\r?\n\r?\n/.test(sample.stream)) {
        sample.answer_received_ms = elapsed();
      }
    }
  }

  const fetch = window.fetch.bind(window);
  window.fetch = async (url, options) => {
    if (url !== "/api/chat") return fetch(url, options);
    try {
      const response = await fetch(url, {...options, redirect: "error", credentials: "omit"});
      observe(response.clone()).catch(() => sample.failed = true)
        .finally(() => sample.closed = true);
      return response;
    } catch (error) {
      sample.closed = sample.failed = true;
      throw error;
    }
  };

  const markers = {
    line: ".recharts-line-curve[d], .recharts-line-dot",
    table: "tbody tr td", bar: "li > b", number: "strong",
    message: "p"
  };
  function visible(node) {
    const r = node.getBoundingClientRect();
    return r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0 &&
      r.width + r.height > 0 && node.checkVisibility({opacityProperty: true, visibilityProperty: true});
  }
  function frame() {
    const node = document.querySelector("article.answer [data-chart], article.answer .stream-message");
    if (node && visible(node)) {
      const kind = node.dataset.chart || "message";
      const marks = kind === "empty" ? [node] : [...node.querySelectorAll(markers[kind])];
      // Recharts can mount the axes a frame before it has drawn any data.
      if (marks.some(mark => visible(mark) && (kind === "line" || mark.innerText.trim()))) {
        sample.display = kind;
        requestAnimationFrame(() => sample.first_visible_ms = elapsed());
        return;
      }
    }
    if (elapsed() < 60000) requestAnimationFrame(frame);
  }
  document.addEventListener("submit", event => {
    if (!event.target.closest(".ask")) return;
    start = performance.now();
    requestAnimationFrame(frame);
  }, {capture: true, once: true});
}"""

_SETTLED = """async node => {
  await document.fonts.ready;
  await Promise.allSettled(node.getAnimations({subtree: true})
      .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished));
}"""


class Preview:
    def __init__(self, origin):
        if not re.fullmatch(r"https://[a-zA-Z0-9-]+\.vercel\.app|http://127\.0\.0\.1:\d{1,5}", origin):
            raise ValueError("Expected a Vercel preview origin or loopback URL with port.")
        self.origin = origin

    def __enter__(self):
        self.playwright = sync_playwright().start()
        try:
            self.browser = self.playwright.chromium.launch(
                channel="chrome",
                env={k: v for k, v in os.environ.items() if k.upper() in _BROWSER_ENV},
                args=["--disable-background-networking", "--disable-component-update",
                      "--no-first-run", "--disable-sync", "--disable-extensions", "--no-proxy-server",
                      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE " + urlsplit(self.origin).hostname],
            )
        except Error:
            self.playwright.stop()
            raise RuntimeError("Could not start Google Chrome with Playwright.") from None
        return self

    def __exit__(self, *_):
        try:
            self.browser.close()
        finally:
            self.playwright.stop()

    def ask(self, question, screenshot=None):
        result = dict(page_status=0, http_status=None, submitted=False, crashed=False,
                      display=None, first_visible_ms=None, answer_received_ms=None, render_ms=None,
                      stream="", text="", counts=[], errors=[])
        armed = False

        def guard(route):
            req = route.request
            url = urlsplit(req.url)
            if f"{url.scheme}://{url.netloc}" == self.origin:
                if req.method == "GET" and (url.path in ("/", "/icon.svg", "/favicon.ico")
                                            or url.path.startswith("/_next/static/")):
                    return route.continue_()
                if (armed and req.method == "POST" and req.url == self.origin + "/api/chat"
                        and not result["submitted"]):
                    try:
                        if json.loads(req.post_data or "{}") == {"question": question}:
                            result["submitted"] = True
                            return route.continue_()
                    except ValueError:
                        pass
            return route.abort()

        def crash(reason):
            result["crashed"] = True
            result["errors"].append(reason)

        step = "open"
        try:
            with self.browser.new_context(viewport={"width": 1440, "height": 1000},
                                          service_workers="block", accept_downloads=False) as ctx:
                ctx.route("**/*", guard)
                ctx.route_web_socket("**/*", lambda ws: ws.close())
                page = ctx.new_page()
                page.on("pageerror", lambda _: crash("page_error"))
                page.on("crash", lambda _: crash("browser_crash"))
                page.set_default_timeout(8500)
                response = page.goto(self.origin + "/", timeout=36000)
                result["page_status"] = response.status if response else 0
                if (not response or not response.ok or response.request.redirected_from
                        or page.url != self.origin + "/"):
                    result["errors"].append("not_public")
                    return result
                page.locator(".kept-gauge").first.wait_for()
                if (not page.get_by_text("Fictional apparel orders", exact=True).is_visible()
                        or page.get_by_text("Offline preview", exact=True).count()
                        or page.locator("article.answer").count() or result["crashed"]):
                    result["errors"].append("wrong_source")
                    return result

                step = "submit"
                page.locator(".page-heading").evaluate(_SETTLED)
                page.evaluate(_MONITOR)
                box = page.locator(".ask input")
                box.fill(question)
                armed = True
                box.press("Enter")
                step = "answer"
                try:
                    page.wait_for_function("previewSample.closed", timeout=58000)
                    page.wait_for_function("previewSample.first_visible_ms !== null")
                except BrowserTimeout:
                    result["errors"].append("answer_timeout")
                sample = page.evaluate("previewSample")
                if sample.get("failed") or not result["submitted"]:
                    result["errors"].append("request_failed")
                for key in ("http_status", "first_visible_ms", "answer_received_ms", "display"):
                    result[key] = sample[key]
                received, visible = result["answer_received_ms"], result["first_visible_ms"]
                if received is not None and visible is not None and received <= visible:
                    result["render_ms"] = visible - received

                article = page.locator("article.answer").first
                if _SENSITIVE.search(sample["stream"]) or (
                        article.count() and _SENSITIVE.search(article.inner_text())):
                    result["errors"].append("unexpected_sensitive_marker")
                    return result
                result["stream"] = sample["stream"]
                if not article.count():
                    result["errors"].append("missing_answer")
                    return result
                result["text"] = article.locator(".answer-content").inner_text()
                cells = article.locator(".comparison li > b, .ranking tbody tr td:nth-child(3)")
                for cell in cells.all():
                    if cell.is_visible():
                        result["counts"].append(cell.inner_text().strip().split("\n")[-1].strip())

                if screenshot and result["display"] == "bar" and not result["errors"]:
                    step = "screenshot"
                    page.mouse.move(2, 2)
                    article.evaluate(_SETTLED)
                    if (article.locator(".asked h2").inner_text() == question
                            and not _SENSITIVE.search(article.inner_text())):
                        article.screenshot(path=screenshot, animations="disabled")
                    else:
                        result["errors"].append("unsafe_screenshot")
        except BrowserTimeout:
            result["errors"].append(step + "_timeout")
        except (Error, OSError):
            if not self.browser.is_connected():
                crash("browser_disconnected")
            result["errors"].append(step + "_error")
        return result
