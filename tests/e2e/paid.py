"""Paid things in the app (Telegram): «Как сделать лучше» under a rated brew — advice, three free, then the paywall
and the subscription in Stars (WebApp.openInvoice); «Поддержать проект» in the profile — any amount, the patron's
badge by tier. Outside Telegram, or before the server has its rules, none of it shows. Screenshots in out/paid-*.png."""
import asyncio, json, time
from common import async_playwright, check, done, page

TG = """window.Telegram = { WebApp: { initData: 'query_id=x&user=%7B%22id%22%3A777%7D&auth_date=' + Math.floor(Date.now() / 1000) + '&hash=abc', initDataUnsafe: { user: { id: 777 } },
  version: '8.0', platform: 'ios', colorScheme: 'SCHEME', themeParams: {}, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
  setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableClosingConfirmation() {}, disableClosingConfirmation() {},
  openTelegramLink() {}, openLink() {}, showConfirm(m, cb) { cb(true); },
  openInvoice(url, cb) { (window.invoices = window.invoices || []).push(url); setTimeout(() => cb(window.invoiceAnswer || 'paid'), 50); },
  BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} }, HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} } } };"""

NOW = int(time.time() * 1000)
BREW = {'id': 'b1', 'date': NOW - 3600_000, 'methodId': 'v60', 'beanId': None, 'dose': 15, 'water': 240, 'temp': 92, 'grind': '18 кликов', 'time': 150,
        'rating': 3, 'taste': {'acidity': 5, 'sweetness': 2, 'bitterness': 1, 'body': 2}, 'descriptors': [], 'notes': 'секрет', 'cupping': None}
DB = {'v': 1, 'seeded': True, 'gearSeeded': True, 'recipes': {}, 'brews': [BREW], 'beans': [], 'gear': [], 'profile': {'name': 'Пётр'}}
ADVICE = [{'id': 'sour', 'topic': 'grind', 'text': 'Кислит при коротком времени — смелите на 2 клика мельче', 'why': 'Вода прошла быстро и не успела вытянуть сладость'},
          {'id': 'temp', 'topic': 'temp', 'text': 'Поднимите температуру до 94 °C'}]

async def app(b, *, telegram=True, advice=True, trial=3, dark=False):
    st = {'trial': trial, 'sub': None, 'patron': None, 'log': []}
    def stats():
        s = {'account': 'acc', 'at': 1, 'methods': {'v60': 1}, 'liters': 0, 'ratings': 0, 'rare': [], 'grants': [], 'advice': advice, 'trialLeft': st['trial']}
        if st['sub']: s['sub'] = st['sub']
        if st['patron']: s['patron'] = st['patron']
        return s
    init = TG.replace('SCHEME', 'dark' if dark else 'light') if telegram else None
    pg, errors = await page(b, db=DB, init=init, phone=True, dark=dark)
    async def handle(route):
        u = route.request.url
        req = json.loads(route.request.post_data or '{}') if route.request.method == 'POST' else {}
        if u.endswith('/me') or u.endswith('/brews'): body = stats()
        elif u.endswith('/advice'):
            st['log'].append(['advice', req])
            if st['sub'] or st['trial'] > 0:
                if not st['sub']: st['trial'] -= 1
                body = {'advice': ADVICE, 'trialLeft': st['trial'], **({'sub': st['sub']} if st['sub'] else {})}
            else: body = {'locked': True, 'trialLeft': 0}
        elif u.endswith('/pay/invoice'):
            st['log'].append(['invoice', req])
            # Telegram tells the server of the payment: the next stats carry it
            if req.get('what') == 'sub': st['sub'] = NOW + 30 * 86400_000
            else: st['patron'] = max(st['patron'] or 0, req.get('amount', 0))
            body = {'link': 'https://t.me/$inv-' + req.get('what', '')}
        elif 'workers.dev' in u or 'telegram.org' in u: return await route.fulfill(status=503, body='')
        else: return await route.continue_()
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
    await pg.route('**/*', handle)
    await pg.reload(); await pg.wait_for_timeout(3300)  # the stats come 2.5 s after the start
    return pg, errors, st

async def open_brew(pg):
    await pg.click('.tabbar >> text=Дневник'); await pg.wait_for_timeout(600)
    await pg.locator('.tab-page:not(.leaving) button.row').first.click(); await pg.wait_for_timeout(600)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()

        # advice: three free, then the paywall, the subscription, advice again
        pg, errors, st = await app(b, trial=1)
        await open_brew(pg)
        sec = pg.locator('.section:has(h2:text("Как сделать лучше"))')
        check(await sec.count() == 1 and 'Бесплатных советов: 1 из 3' in await sec.inner_text(), 'a rated brew: «Как сделать лучше», with the free advice left')
        await sec.locator('button:has-text("Показать советы")').click(); await pg.wait_for_timeout(700)
        sent = st['log'][-1][1]['brew']
        check('notes' not in sent and sent['id'] == 'b1' and sent['taste']['acidity'] == 5 and sent['method'] == 'v60', f'the server gets the numbers, not the notes {sorted(sent)}')
        txt = await sec.inner_text()
        check('смелите на 2 клика мельче' in txt and 'не успела вытянуть сладость' in txt and 'Поднимите температуру' in txt, 'the advice shows, with its reason')
        await sec.screenshot(path='out/paid-advice.png')
        await pg.close()

        pg, errors2, st = await app(b, trial=0)
        await open_brew(pg)
        sec = pg.locator('.section:has(h2:text("Как сделать лучше"))')
        check('По подписке, 100 ⭐ в месяц' in await sec.inner_text(), 'no free advice left: the price is said up front')
        await sec.locator('button:has-text("Показать советы")').click(); await pg.wait_for_timeout(700)
        check('Бесплатные советы закончились' in await sec.inner_text() and await sec.locator('button:has-text("Оформить за 100 ⭐ в месяц")').count() == 1, 'locked: the paywall with the subscription')
        await sec.screenshot(path='out/paid-paywall.png')
        await sec.locator('button:has-text("Оформить за 100 ⭐ в месяц")').click(); await pg.wait_for_timeout(2500)
        inv = await pg.evaluate('window.invoices')
        check(inv == ['https://t.me/$inv-sub'] and st['log'][-2][0] == 'invoice' and st['log'][-2][1]['what'] == 'sub', f'Telegram\'s payment opens with the server\'s invoice {inv}')
        check('смелите на 2 клика мельче' in await sec.inner_text(), 'paid: the subscription comes with the stats and the advice opens')
        check(await pg.locator('text=Подписка оформлена').count() >= 1, 'and the app says thanks')
        check(not errors and not errors2, f'no page errors {errors[:2]} {errors2[:2]}')
        await pg.close()

        # support: chips, any amount, the patron's tier said before paying, the badge after
        pg, errors, st = await app(b)
        await pg.click('.tabbar >> text=Профиль'); await pg.wait_for_timeout(600)
        sup = pg.locator('.section:has(h2:text("Поддержать проект"))')
        check(await sup.count() == 1, 'the profile: «Поддержать проект»')
        await sup.scroll_into_view_if_needed()
        check('бронза' in await sup.inner_text(), 'the 500 ⭐ chip by default: «бронза»')
        await sup.locator('button.chip:has-text("100 ⭐")').click(); await pg.wait_for_timeout(200)
        check('От 500 ⭐ за раз' in await sup.inner_text(), '100 ⭐: the tiers are explained')
        await pg.fill('#support-amount', '1200'); await pg.wait_for_timeout(200)
        check('серебро' in await sup.inner_text() and await sup.locator('button:has-text("Поддержать на 1 200 ⭐")').count() == 1, 'own amount 1200: silver, and the button says the sum')
        await pg.fill('#support-amount', '20000'); await pg.wait_for_timeout(200)
        check(await sup.locator('button:has-text("Поддержать на")').is_disabled(), 'over 10 000 ⭐: the button waits')
        await pg.fill('#support-amount', '1200'); await pg.wait_for_timeout(200)
        await sup.screenshot(path='out/paid-support.png')
        await sup.locator('button:has-text("Поддержать на 1 200 ⭐")').click(); await pg.wait_for_timeout(400)
        check(await pg.locator('text=Спасибо, что поддержали Brewbook').count() >= 1, 'thanks')
        await pg.wait_for_timeout(2200)
        check(st['log'][-1][1] == {**st['log'][-1][1], 'what': 'sup', 'amount': 1200} and await pg.evaluate('window.invoices') == ['https://t.me/$inv-sup'], 'the payment of 1200 ⭐ opens')
        check(await pg.locator('text=Меценат Brewbook').count() >= 1, 'the patron\'s badge appears in the profile')
        check(not errors, f'no page errors {errors[:2]}')
        await pg.close()

        # dark: the same blocks
        pd, ed, _ = await app(b, trial=0, dark=True)
        await open_brew(pd)
        sec = pd.locator('.section:has(h2:text("Как сделать лучше"))')
        await sec.locator('button:has-text("Показать советы")').click(); await pd.wait_for_timeout(700)
        await sec.screenshot(path='out/paid-paywall-dark.png')
        await pd.keyboard.press('Escape'); await pd.wait_for_timeout(600)
        await pd.click('.tabbar >> text=Профиль'); await pd.wait_for_timeout(600)
        s2 = pd.locator('.section:has(h2:text("Поддержать проект"))'); await s2.scroll_into_view_if_needed()
        await s2.screenshot(path='out/paid-support-dark.png')
        check(not ed, f'dark: no page errors {ed[:2]}')
        await pd.close()

        # none of it before the server has its rules (advice), or outside Telegram (both)
        pn, en, _ = await app(b, advice=False)
        await open_brew(pn)
        check(await pn.locator('.section:has(h2:text("Как сделать лучше"))').count() == 0, 'no rules on the server: no «Как сделать лучше»')
        await pn.close()
        pw, ew = await page(b, db=DB, phone=True)
        await open_brew(pw)
        check(await pw.locator('.section:has(h2:text("Как сделать лучше"))').count() == 0, 'outside Telegram: no advice')
        await pw.keyboard.press('Escape'); await pw.wait_for_timeout(600)
        await pw.click('.tabbar >> text=Профиль'); await pw.wait_for_timeout(500)
        check(await pw.locator('.section:has(h2:text("Поддержать проект"))').count() == 0, 'outside Telegram: no support block (Stars live in Telegram)')
        await pw.close()
        await b.close()
    done()

asyncio.run(main())
