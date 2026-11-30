"""The profile card as a Telegram widget (worker/src/cardwidget.ts), in a page that stands in for Telegram's sandbox:
every background draws with the person's data; the card sways by itself, follows a finger, and a tap opens the
profile; new public data redraws it. Leaves a filmed strip of the sway in out/card-widget-sway.png."""
import asyncio, json, pathlib, subprocess
from common import async_playwright, check, done, page

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(__file__).parent / 'out'
OUT.mkdir(exist_ok=True)
subprocess.run(['npx', 'esbuild', 'worker/src/cardwidget.ts', '--bundle', '--format=esm', '--platform=node', '--log-level=error',
                f'--outfile={OUT}/cardwidget.mjs'], cwd=ROOT, check=True)
VIEW = {'n': 'Аня Кофеман', 'u': 'anya', 't': 'V60 · 500 заварок', 'a': 'Пуроверы по утрам', 'no': 7,
        'b': [['1 000 литров кофе', 'Бриллиант', 'd'], ['V60 · 100 заварок', 'Серебро', 's'], ['SCA Brewing', 'Professional · 2025', 'o']],
        's': [['Кофемолка', 'Comandante C40'], ['Воронка', 'Hario V60']], 'l': 'https://t.me/brewbook_bot/app?startapp=pabc'}
pages = json.loads(subprocess.run(['node', '--input-type=module', '-e', f"""
import {{ CARD_LOOKS, cardWidgetHtml, cardWidgetData }} from '{OUT}/cardwidget.mjs';
const data = cardWidgetData({json.dumps(VIEW)});
const extra = [['gold', 'v60'], ['volume', 'v60'], ['volume', 'aeropress']].map(([l, i]) => [l + ':' + i, [cardWidgetHtml(l, i), data]]);
console.log(JSON.stringify(Object.fromEntries([...CARD_LOOKS.map((l) => [l, [cardWidgetHtml(l), data]]), ...extra])));
"""], capture_output=True, text=True, check=True).stdout)

# Telegram's object, as the sandbox gives it: public data, events, and a record of what the card asked for
MOCK = """<script>window.TelegramWidget={publicData:%s,_ev:{},onEvent(n,f){this._ev[n]=f},ready(){},watchPublicData(){},
openTelegramLink(u){window.opened=u}};</script>"""

def doc(look):
    html, data = pages[look]
    return f'<!doctype html><meta charset=utf-8><body style="margin:0;background:#dfe5df"><div style="width:360px;margin:8px">{MOCK % json.dumps(data)}{html}</div></body>'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 376, 'height': 640})
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        for look in pages:
            await pg.set_content(doc(look)); await pg.wait_for_timeout(150)
            text = await pg.locator('#c').inner_text()
            check('Аня Кофеман'.upper() in text.upper() and 'Comandante C40' in text and 'SCA Brewing' in text, f'{look}: the card shows the person ({len(text)} chars)')
        await pg.set_content(doc('phosphor')); await pg.wait_for_timeout(100)
        check('><(8>' in await pg.locator('#av').inner_text(), '«Фосфор»: the fish in its glass instead of the avatar')
        await pg.set_content(doc('diamond')); await pg.wait_for_timeout(100)
        check((await pg.locator('#no').inner_text()).replace(' ', '') == '№7', 'the diamond shows its number')
        lit = await pg.evaluate("() => [...document.querySelectorAll('#fc polygon')].filter((p) => p.getAttribute('fill')).length")
        check(lit == 70, f'the diamond: the app\'s 70 facets, lit by the tilt ({lit})')
        for look in ('japan', 'eugenioides', 'liberica', 'lighthouse'):
            await pg.set_content(doc(look)); await pg.wait_for_timeout(100)
            n = await pg.evaluate("() => document.querySelectorAll('.bg svg *').length")
            bad = await pg.evaluate("() => [...document.querySelectorAll('.bg [fill],.bg [stop-color]')].map((e) => e.getAttribute('fill') || e.getAttribute('stop-color')).filter((v) => /\\/$/.test(v)).length")
            check(n > 40 and bad == 0, f'{look}: the app\'s drawing, whole ({n} shapes, {bad} broken colors)')
        await pg.set_content(doc('lighthouse')); await pg.wait_for_timeout(100)
        check(await pg.locator('#cr rect').count() == 90, 'the lighthouse: glints on the water')
        # the method's icon: embossed in the corner of a metal, a constellation in the night sky
        for look in ('gold:v60',):
            await pg.set_content(doc(look)); await pg.wait_for_timeout(100)
            w = await pg.evaluate("() => document.querySelector('.ic.m svg')?.getBoundingClientRect().width")
            check(w and w >= 60, f'{look}: the icon in the corner, as in the app ({w})')
        sky = {}
        for look in ('volume:v60', 'volume:aeropress'):
            await pg.set_content(doc(look)); await pg.wait_for_timeout(150)
            sky[look] = await pg.evaluate("() => [document.querySelectorAll('.k .ks circle').length, document.querySelectorAll('#kl line').length, !!document.querySelector('#kf path')]")
            check(sky[look][0] >= 6 and sky[look][1] >= 5 and sky[look][2], f'{look}: the method as a constellation {sky[look]}')
        ids = await pg.evaluate("() => { const all = [...document.querySelectorAll('[id]')].map((e) => e.id); return all.length - new Set(all).size; }")
        check(ids == 0, f'the drawing\'s ids never clash with the card\'s ({ids})')

        # at rest it sways by itself
        await pg.set_content(doc('gold')); await pg.wait_for_timeout(300)
        xs = []
        for _ in range(6):
            xs.append(float(await pg.locator('#c').evaluate("e => e.style.getPropertyValue('--x')") or 0)); await pg.wait_for_timeout(250)
        check(max(xs) - min(xs) > 0.05, f'untouched, the shine sways by itself {[round(x, 2) for x in xs]}')
        # a finger on the right edge pulls it there, and it stays while the finger is there
        box = await pg.locator('#c').bounding_box()
        await pg.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] / 2); await pg.mouse.down()
        await pg.mouse.move(box['x'] + box['width'] * 0.98, box['y'] + box['height'] / 2, steps=8)
        await pg.wait_for_timeout(900)
        x = float(await pg.locator('#c').evaluate("e => e.style.getPropertyValue('--x')"))
        check(x > 0.7, f'the shine follows the finger to the right ({x:.2f})')
        await pg.mouse.up()
        check(await pg.evaluate('window.opened') is None, 'a drag is not a tap: nothing opens')
        # a tap opens the profile in the app
        await pg.mouse.click(box['x'] + 100, box['y'] + 60)
        check(await pg.evaluate('window.opened') == VIEW['l'], 'a tap opens the profile')
        # an edit of the profile reaches the card
        await pg.evaluate("""() => { TelegramWidget.publicData = JSON.stringify({n: 'Аня Новая', b: [], s: []}); TelegramWidget._ev.publicDataChanged(); }""")
        check('Аня Новая' in await pg.locator('#c').inner_text() and await pg.locator('#bd > div').count() == 0, 'new public data redraws the card')

        # the filmed strip of the sway (DESIGN.md): six frames of the gold and the lighthouse
        from PIL import Image
        frames = []
        for look in ('gold', 'lighthouse'):
            await pg.set_content(doc(look)); await pg.wait_for_timeout(200)
            for i in range(6):
                await pg.locator('#c').screenshot(path=str(OUT / f'cw-{look}-{i}.png')); frames.append(OUT / f'cw-{look}-{i}.png')
                await pg.wait_for_timeout(700)
        ims = [Image.open(f) for f in frames]
        w, h = ims[0].width // 2, max(i.height for i in ims) // 2
        strip = Image.new('RGB', (w * 6 + 50, h * 2 + 10), '#ddd')
        for k, im in enumerate(ims): strip.paste(im.resize((w, im.height // 2)), ((k % 6) * (w + 10), (k // 6) * (h + 10)))
        strip.save(OUT / 'card-widget-sway.png')
        check(not errors, f'no page errors {errors}')

        # the app: «Живая карточка в чате с ботом» on the share screen, for a tester in Telegram
        tg = """window.Telegram = { WebApp: { initData: 'query_id=x&user=%7B%22id%22%3A111%7D&auth_date=' + Math.floor(Date.now() / 1000) + '&hash=abc', initDataUnsafe: { user: { id: 111 } },
          version: '8.0', platform: 'ios', colorScheme: 'light', themeParams: {}, isVersionAtLeast: () => true, ready() {}, expand() {}, onEvent() {}, offEvent() {},
          setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {}, disableVerticalSwipes() {}, enableClosingConfirmation() {}, disableClosingConfirmation() {},
          openTelegramLink() {}, openLink() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
          HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} } } };"""
        def db(theme, grants, widgets=None):
            return {'v': 1, 'seeded': True, 'gearSeeded': True, 'recipes': {}, 'brews': [], 'beans': [], 'gear': [{'id': 'g1', 'cat': 'grinder', 'name': 'Comandante C40', 'details': ''}],
                    'profile': {'name': 'Аня Кофеман', 'about': 'Пуроверы по утрам', 'telegram': 'anya', 'badges': [], 'shareTelegram': True, 'shareBadges': True, 'cardTheme': theme,
                                'serverStats': {'methods': {}, 'liters': 600, 'ratings': 0, 'rare': [], 'at': 1, 'account': 'acc', 'grants': grants,
                                                **({} if widgets is None else {'widgets': widgets})}}}
        for theme, grants, want in (('berry', ['beta'], 'send'), ('ach:liters@gold', ['beta'], 'glass'), ('berry', [], 'none'), ('berry', ['beta'], 'closed'), ('berry', ['beta'], 'refused')):
            pa, ea = await page(b, db=db(theme, grants, False if want == 'closed' else None), init=tg, phone=True)
            sent = []
            async def handle(route):
                u = route.request.url
                if u.endswith('/cards/widget'):
                    sent.append(json.loads(route.request.post_data))
                    return await route.fulfill(status=200, content_type='application/json', body='{"ok":false,"reason":"widgets"}' if want == 'refused' else '{"ok":true}')
                if u.endswith('/cards'): return await route.fulfill(status=200, content_type='application/json', body='{"id":"abc"}')
                if 'workers.dev' in u or 'telegram.org' in u: return await route.fulfill(status=503, body='')
                await route.continue_()
            await pa.route('**/*', handle)
            await pa.reload(); await pa.wait_for_timeout(1000)
            await pa.click('.tabbar >> text=Профиль'); await pa.wait_for_timeout(500)
            await pa.locator('button:has-text("Поделиться"):visible').first.click(); await pa.wait_for_timeout(1200)
            row = pa.locator('.row:visible:has-text("Живая карточка в чате с ботом")')
            if want == 'none':
                check(await row.count() == 0, 'not a tester: no live card yet (Telegram does not forward it)')
            elif want == 'closed':
                check(await row.count() == 0, 'Telegram refuses widgets to the bot (the server says so): no live card row')
            elif want == 'refused':
                await row.click(); await pa.wait_for_timeout(600)
                check(await pa.locator('text=Telegram пока не пускает живые карточки').count() >= 1 and await row.count() == 0,
                      'refused on the tap: a plain word instead of Telegram\'s error, and the row goes away')
            elif want == 'glass':
                check(await row.count() == 1 and 'Стакан' in await row.inner_text(), 'the glass background: the row says it cannot go as a card')
                await row.click(); await pa.wait_for_timeout(400)
                check(not sent, 'and tapping it sends nothing')
            else:
                await pa.screenshot(path=str(OUT / 'card-widget-share.png'), full_page=True)
                await row.click(); await pa.wait_for_timeout(600)
                check(len(sent) == 1 and sent[0]['view']['n'] == 'Аня Кофеман' and sent[0]['view']['s'] == [['Кофемолка', 'Comandante C40']]
                      and sent[0]['view']['l'].endswith('startapp=pabc') and sent[0]['lang'] == 'ru', f'a tap sends the card with what it shows {sent[:1]}')
                check(await pa.locator('text=Карточка в чате с ботом').count() >= 1, 'and says where it went')
            check(not ea, f'{want}: no page errors {ea}')
            await pa.close()
        # the app's own constellation for V60 has as many stars and lines as the widget's
        pa, ea = await page(b, db=db('ach:method:v60@volume', ['tester']), phone=True)
        await pa.click('.tabbar >> text=Профиль'); await pa.wait_for_timeout(900)
        app = await pa.evaluate("() => { const k = document.querySelector('.pcard-constellation'); return k && [k.querySelectorAll('.const-stars circle').length, k.querySelectorAll('.const-lines line').length]; }")
        check(app == sky['volume:v60'][:2], f'the constellation is the app\'s: app {app}, widget {sky["volume:v60"][:2]}')
        await pa.close()
        await b.close()
    done()

asyncio.run(main())
