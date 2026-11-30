"""The tester's panel for a tester who took the invitation: the bot's messages about new versions can be turned off and
on again, and a tester can leave testing (after a confirmation): the panel goes. The owner is not offered a way out."""
import asyncio, json
from common import async_playwright, check, done, page

TG = """window.Telegram = { WebApp: { initData: 'query_id=x&user=%7B%22id%22%3A444%7D&auth_date=' + Math.floor(Date.now() / 1000) + '&hash=abc', initDataUnsafe: { user: { id: 444 } },
  version: '8.0', platform: 'ios', colorScheme: 'light', themeParams: {}, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
  setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableClosingConfirmation() {}, disableClosingConfirmation() {},
  openTelegramLink() {}, openLink() {}, showConfirm(m, cb) { window.asked = m; cb(window.answer !== false); },
  BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} } } };"""

STATS = {'account': 'acc', 'at': 1, 'methods': {}, 'liters': 0, 'ratings': 0, 'rare': []}

async def tester_page(b, dark=False, owner=False):
    pg, errors = await page(b, init=(TG.replace("colorScheme: 'light'", "colorScheme: 'dark'") if dark else TG) + ("\nlocalStorage.setItem('brewbook.owner', '444');" if owner else ''), phone=True, dark=dark)
    log, state = [], {'grants': ['beta'], 'notes': True}
    async def handle(route):
        u = route.request.url
        if u.endswith('/me') or u.endswith('/brews'):
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps({**STATS, 'grants': state['grants']}))
        if u.endswith('/tester'):
            req = json.loads(route.request.post_data or '{}'); log.append(req)
            if req.get('action') == 'notes': state['notes'] = req.get('on') is not False; body = {'notes': state['notes']}
            elif req.get('action') == 'leave': state['grants'] = []; body = {**STATS, 'grants': []}
            else: body = {'checks': [], 'notes': state['notes']}
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        if 'workers.dev' in u or 'telegram.org' in u: return await route.fulfill(status=503, body='')
        await route.continue_()
    await pg.route('**/*', handle)
    await pg.reload(); await pg.wait_for_timeout(3500)  # the stats come 2.5 s after the start
    await pg.click('.tabbar >> text=Профиль'); await pg.wait_for_timeout(500)
    return pg, errors, log

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg, errors, log = await tester_page(b)
        tp = pg.locator('.role-panel.role-tester')
        check(await tp.count() == 1, 'a tester who took the invitation has the panel')
        await tp.locator('.role-panel-head').click(); await pg.wait_for_timeout(500)
        sw = tp.locator('#release-notes')
        check(await sw.count() == 1 and await sw.is_checked(), '«Сообщения о новых версиях»: on')
        await tp.locator('label[for="release-notes"]').click(); await pg.wait_for_timeout(400)
        check(log[-1] == {**log[-1], 'action': 'notes', 'on': False} and not await sw.is_checked(), 'turned off: the server is told')
        await tp.locator('label[for="release-notes"]').click(); await pg.wait_for_timeout(400)
        check(log[-1].get('on') is True and await sw.is_checked(), 'and on again')
        await tp.locator('.section:has(h2:text("Выйти из тестирования"))').scroll_into_view_if_needed()
        await tp.screenshot(path='out/tester-panel-leave.png')
        # a «no» to the question changes nothing
        await pg.evaluate('window.answer = false')
        await tp.locator('button:has-text("Выйти из тестирования")').click(); await pg.wait_for_timeout(400)
        check('Выйти из тестирования?' in (await pg.evaluate('window.asked') or '') and not any(x.get('action') == 'leave' for x in log), 'leaving asks first; «no» keeps everything')
        await pg.evaluate('window.answer = true')
        await tp.locator('button:has-text("Выйти из тестирования")').click(); await pg.wait_for_timeout(700)
        check(any(x.get('action') == 'leave' for x in log) and await pg.locator('.role-panel.role-tester').count() == 0, '«yes»: the tester leaves, the panel goes')
        check(await pg.locator('text=Вы вышли из тестирования').count() >= 1, 'and is thanked')
        check(not errors, f'no page errors {errors[:3]}')
        await pg.close()

        # dark, for the look of the new rows
        pd, ed, _ = await tester_page(b, dark=True)
        await pd.locator('.role-panel.role-tester .role-panel-head').click(); await pd.wait_for_timeout(400)
        await pd.locator('.role-panel.role-tester .section:has(h2:text("Новые версии"))').scroll_into_view_if_needed()
        await pd.locator('.role-panel.role-tester').screenshot(path='out/tester-panel-leave-dark.png')
        check(not ed, f'dark: no page errors {ed[:3]}')
        await pd.close()

        # the owner tests always: no way out offered
        po, eo, _ = await tester_page(b, owner=True)
        await po.locator('.role-panel.role-tester .role-panel-head').click(); await po.wait_for_timeout(400)
        check(await po.locator('.role-panel.role-tester button:has-text("Выйти из тестирования")').count() == 0, 'the owner is not offered to leave')
        await po.close()
        await b.close()
    done()

asyncio.run(main())
