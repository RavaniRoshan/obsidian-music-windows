"""Playwright (Python) UI test for the static website in website/.

Run through the with_server helper from the webapp-testing skill or via npm run test:site:
  python tests/site/run_site_test.py
  python <skill>/scripts/with_server.py --server "python -m http.server 8765 --directory website" --port 8765 -- python tests/site/test_site.py
"""
import os
import sys
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("SITE_URL", "http://127.0.0.1:8765/")
SHOT_DIR = os.environ.get("SITE_SHOT_DIR", "")

INSTALLER_HASH = "2324b1ed46601e255c2edc8d1b483905fac9891f31e0db19bfc2fbf60da634f1"
PORTABLE_HASH = "71b2fb7893ca3233a0f90467d29493b5fc1c9b38387ad5350fa4e8ed20237582"


def check(condition, message, failures):
    if condition:
        print(f"PASS: {message}")
    else:
        print(f"FAIL: {message}")
        failures.append(message)


def take_shot(page, name):
    if not SHOT_DIR:
        return
    os.makedirs(SHOT_DIR, exist_ok=True)
    page.screenshot(path=os.path.join(SHOT_DIR, name), full_page=False, animations="disabled")


def run_desktop(browser, failures):
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    page = context.new_page()
    console_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: console_errors.append(str(err)))
    page.goto(BASE_URL)
    page.wait_for_load_state("networkidle")

    check("Obsidian Music" in page.title(), "desktop: title mentions Obsidian Music", failures)
    h1 = page.locator("h1").first.inner_text()
    check("Listen on your terms." == " ".join(h1.split()), "desktop: main headline is present", failures)
    check(page.locator("nav.nav-links a").count() >= 6, "desktop: nav links exist", failures)
    check(page.locator(".hero-preview").count() == 1, "desktop: product preview is present", failures)

    feature_count = page.locator(".feature").count()
    check(feature_count >= 12, f"desktop: {feature_count} feature cards", failures)
    screenshot_count = page.locator(".shot img").count()
    check(screenshot_count == 10, f"desktop: {screenshot_count} screenshot figures", failures)

    # Decode lazy thumbnails before checking each resource.
    page.evaluate("""async () => {
      const images = [...document.querySelectorAll('img[src]')]
      images.forEach((image) => image.loading = 'eager')
      await Promise.allSettled(images.map((image) => image.decode()))
    }""")
    broken = page.evaluate(
        """() => Array.from(document.querySelectorAll('img')).filter((i) => i.getAttribute('src') && (!i.complete || i.naturalWidth === 0)).map((i) => i.getAttribute('src'))"""
    )
    check(len(broken) == 0, f"desktop: all images loaded (broken: {broken})", failures)
    missing_dims = page.evaluate(
        """() => Array.from(document.querySelectorAll('img')).filter((i) => !i.getAttribute('width') || !i.getAttribute('height')).map((i) => i.getAttribute('src'))"""
    )
    check(len(missing_dims) == 0, f"desktop: all images have width/height (missing: {missing_dims})", failures)

    # download links point to the release assets (3.7.2)
    hrefs = page.evaluate("""() => Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href') || '')""")
    installer_links = [h for h in hrefs if h.endswith("-x64.exe")]
    portable_links = [h for h in hrefs if h.endswith("-portable.exe")]
    latest_yml = [h for h in hrefs if h.endswith("latest.yml")]
    check(len(installer_links) >= 2 and all("/v3.7.2/" in h for h in installer_links), f"desktop: installer links use v3.7.2 ({len(installer_links)})", failures)
    check(len(portable_links) >= 2 and all("/v3.7.2/" in h for h in portable_links), f"desktop: portable links use v3.7.2 ({len(portable_links)})", failures)
    check(len(latest_yml) >= 1, "desktop: latest.yml link present", failures)

    content = page.content()
    check(INSTALLER_HASH in content, "desktop: installer SHA-256 shown", failures)
    check(PORTABLE_HASH in content, "desktop: portable SHA-256 shown", failures)

    # changelog and release information
    check(page.locator(".changelog-entry").count() >= 6, f"desktop: {page.locator('.changelog-entry').count()} changelog entries", failures)
    check(page.locator(".release-list li").count() >= 6, f"desktop: {page.locator('.release-list li').count()} releases listed", failures)
    check(page.locator(".release-table tbody tr").count() >= 5, "desktop: release asset table includes checksums", failures)
    check(page.locator("#releases .fact").count() >= 6, "desktop: release facts listed", failures)
    check(page.locator("#changelog").count() == 1 and page.locator("#releases").count() == 1, "desktop: changelog + releases sections present", failures)

    # FAQ details toggle
    faq_items = page.locator(".faq details")
    check(faq_items.count() >= 8, f"desktop: {faq_items.count()} FAQ items", failures)
    second = faq_items.nth(1)
    check(not second.evaluate("(el) => el.open"), "desktop: second FAQ is closed initially", failures)
    second.locator("summary").click()
    check(second.evaluate("(el) => el.open"), "desktop: FAQ opens on click", failures)

    preview = page.get_by_role("group", name="Choose a product screenshot")
    equalizer = preview.get_by_role("button", name="Equalizer")
    equalizer.focus()
    equalizer.press("Enter")
    check(equalizer.get_attribute("aria-pressed") == "true", "desktop: preview changes from the keyboard", failures)
    hero_image = page.get_by_role("link", name="Enlarge 15-band equalizer screenshot")
    hero_image.press("Enter")
    check(page.locator("#lightbox-img").get_attribute("src").endswith("/equalizer.png"), "desktop: hero preview enlarges the selected screenshot", failures)
    page.keyboard.press("Escape")
    check(hero_image.evaluate("(link) => document.activeElement === link"), "desktop: lightbox returns focus to the preview", failures)

    gallery_link = page.locator(".shot .screenshot-link").first
    gallery_link.click()
    check(page.locator("#lightbox[open]").count() == 1, "desktop: gallery lightbox opens", failures)
    page.locator("#lightbox-close").click()
    check(page.locator("#lightbox[open]").count() == 0, "desktop: lightbox closes", failures)

    # No horizontal overflow
    overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check(overflow <= 1, f"desktop: no horizontal overflow ({overflow}px)", failures)

    print(f"desktop: console errors = {console_errors}")
    check(len(console_errors) == 0, f"desktop: no console errors ({console_errors[:2]})", failures)
    if SHOT_DIR:
        preview.get_by_role("button", name="Player").click()
        page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
    take_shot(page, "site-desktop-hero.png")
    page.evaluate("document.getElementById('features').scrollIntoView()")
    page.wait_for_timeout(900)
    take_shot(page, "site-desktop-features.png")
    page.evaluate("document.getElementById('screenshots').scrollIntoView()")
    page.wait_for_timeout(900)
    take_shot(page, "site-desktop-screenshots.png")
    page.evaluate("document.getElementById('download').scrollIntoView()")
    page.wait_for_timeout(900)
    take_shot(page, "site-desktop-download.png")
    page.evaluate("document.getElementById('releases').scrollIntoView()")
    page.wait_for_timeout(900)
    take_shot(page, "site-desktop-releases.png")
    page.evaluate("document.getElementById('changelog').scrollIntoView()")
    page.wait_for_timeout(900)
    take_shot(page, "site-desktop-changelog.png")
    context.close()


def run_mobile(browser, failures):
    context = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    page = context.new_page()
    console_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: console_errors.append(str(err)))
    page.goto(BASE_URL)
    page.wait_for_load_state("networkidle")

    nav = page.locator("#nav-links")
    check(not nav.is_visible(), "mobile: nav links hidden by default", failures)
    toggle = page.locator("#nav-toggle")
    toggle.click()
    check(nav.is_visible() and toggle.get_attribute("aria-expanded") == "true", "mobile: nav toggles open", failures)
    page.locator("#nav-links a[href='#features']").click()
    page.wait_for_timeout(300)
    check(not nav.is_visible() and toggle.get_attribute("aria-expanded") == "false", "mobile: nav closes after clicking a link", failures)

    overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check(overflow <= 1, f"mobile: no horizontal overflow ({overflow}px)", failures)

    cols = page.evaluate("() => getComputedStyle(document.querySelector('.shot-grid')).gridTemplateColumns.split(' ').length")
    check(cols == 1, f"mobile: screenshot grid is single column ({cols})", failures)
    fcols = page.evaluate("() => getComputedStyle(document.querySelector('.feature-grid')).gridTemplateColumns.split(' ').length")
    check(fcols == 1, f"mobile: feature grid is single column ({fcols})", failures)

    check(len(console_errors) == 0, f"mobile: no console errors ({console_errors[:2]})", failures)
    page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
    take_shot(page, "site-mobile-hero.png")
    context.close()


def main():
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        run_desktop(browser, failures)
        run_mobile(browser, failures)
        browser.close()
    if failures:
        print(f"\n{len(failures)} website checks FAILED")
        sys.exit(1)
    print("\nALL WEBSITE CHECKS PASSED")


if __name__ == "__main__":
    main()
