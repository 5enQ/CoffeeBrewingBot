"""Suggestions drawn by the app instead of the browser's <datalist> (which barely shows in Telegram's web views): the
pack's country — found by Russian, English and other names, picked by a tap or the keyboard, stored in Russian and
shown in the app's language; the blend's and the drip box's countries and processes; the grinder model.
Screenshots: out/suggest-country.png, out/suggest-country-dark.png."""
import asyncio
from common import async_playwright, check, done, local, page

async def new_pack(pg):
    await pg.click('.tabbar >> text=Полка'); await pg.wait_for_timeout(400)
    await pg.locator('[aria-label="Добавить пачку"]:visible').click(); await pg.wait_for_timeout(300)

async def options(pg):
    return await pg.locator('.suggest:visible [role=option]').all_inner_texts()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg, errors = await page(b, phone=True)
        await new_pack(pg)
        check(await pg.locator('datalist').count() == 0, 'no browser datalists left')
        c = pg.locator('#bean-country')
        await c.click(); await pg.wait_for_timeout(200)
        first = await options(pg)
        check(first[:3] == ['Эфиопия', 'Кения', 'Колумбия'] and len(first) == 6, f'an empty field: the most common origins {first}')
        await c.fill('ру'); await pg.wait_for_timeout(200)
        check((await options(pg))[0] == 'Руанда', f'«ру» → Руанда first ({await options(pg)})')
        await c.fill('rwa'); await pg.wait_for_timeout(200)
        check(await options(pg) == ['Руанда'], 'found by its English name too')
        await c.fill('бирма'); await pg.wait_for_timeout(200)
        check(await options(pg) == ['Мьянма'], 'and by another name people use (Бирма → Мьянма)')
        await c.fill('конго'); await pg.wait_for_timeout(200)
        check(await options(pg) == ['ДР Конго'], 'Конго → ДР Конго')
        await c.fill('ру'); await pg.wait_for_timeout(200)
        snap = await pg.locator('#bean-country').get_attribute('aria-expanded')
        check(snap == 'true' and await pg.locator('.suggest').get_attribute('role') == 'listbox', 'a combobox with a listbox, expanded')
        await pg.locator('.suggest').scroll_into_view_if_needed()
        await pg.locator('.section:has(#bean-country)').screenshot(path='out/suggest-country.png')
        await pg.locator('.suggest [role=option]:has-text("Руанда")').click(); await pg.wait_for_timeout(200)
        check(await c.input_value() == 'Руанда' and await pg.locator('.suggest:visible').count() == 0, 'a tap picks it and the list closes')
        check(await pg.evaluate('document.activeElement.id') == 'bean-country', 'the focus stays in the field')
        # the keyboard: arrows, Enter, Escape
        await c.fill('ка'); await pg.wait_for_timeout(150)
        await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(100)
        sel = await pg.locator('.suggest [aria-selected=true]').inner_text()
        check(await c.get_attribute('aria-activedescendant') is not None, f'arrows move through the list ({sel})')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(150)
        check(await c.input_value() == sel, f'Enter picks it ({sel})')
        await c.fill('гва'); await pg.wait_for_timeout(150); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        check(await pg.locator('.suggest:visible').count() == 0 and await pg.locator('#bean-country').count() == 1, 'Escape closes the list, the editor stays')
        await c.fill('Атлантида'); await pg.wait_for_timeout(150)
        check(await pg.locator('.suggest:visible').count() == 0 and await c.input_value() == 'Атлантида', 'anything else can still be typed')

        # a blend: the country of a part, and its process (shown in the app's language)
        await pg.locator('.segmented button:has-text("Бленд"):visible').click(); await pg.wait_for_timeout(300)
        bc = pg.locator('.blend-country').first
        await bc.fill('эфи'); await pg.wait_for_timeout(150)
        check(await options(pg) == ['Эфиопия'], 'a blend part: the countries too')
        await pg.locator('.suggest [role=option]').first.click(); await pg.wait_for_timeout(150)
        check(await bc.input_value() == 'Эфиопия', 'picked')
        bp = pg.locator('[aria-label="Компонент 1: обработка"]')
        await bp.fill('нат'); await pg.wait_for_timeout(150)
        check(await options(pg) == ['Натуральная'], 'and processes')
        check(not errors, f'no page errors {errors[:3]}')
        await pg.close()

        # English: shown in English, stored in Russian (so it reads right in either language)
        pe, ee = await page(b, phone=True, init="localStorage.setItem('brewbook.lang', 'en')", locale='en-US')
        await pe.click('.tabbar >> text=Shelf'); await pe.wait_for_timeout(400)
        await pe.locator('[aria-label="Add a pack"]:visible').click(); await pe.wait_for_timeout(300)
        ce = pe.locator('#bean-country')
        await ce.fill('rw'); await pe.wait_for_timeout(150)
        check(await options(pe) == ['Rwanda'], f'English: «rw» → Rwanda ({await options(pe)})')
        await ce.fill('руа'); await pe.wait_for_timeout(150)
        check(await options(pe) == ['Rwanda'], 'and by the Russian name')
        await pe.locator('.suggest [role=option]').first.click(); await pe.wait_for_timeout(150)
        check(await ce.input_value() == 'Rwanda', 'shows Rwanda')
        await pe.fill('#bean-roaster', 'Test'); await pe.wait_for_timeout(100)
        await pe.locator('button:has-text("Save"):visible').last.click(); await pe.wait_for_timeout(500)
        db = await local(pe)
        mine = [x for x in db['beans'] if x.get('roaster') == 'Test']
        check(mine and mine[0]['country'] == 'Руанда', f'stored in Russian ({[x.get("country") for x in mine]})')
        check(not ee, f'English: no page errors {ee[:3]}')
        await pe.close()

        # dark, for the look
        pd, ed = await page(b, phone=True, dark=True)
        await new_pack(pd)
        await pd.locator('#bean-country').fill('ка'); await pd.wait_for_timeout(200)
        await pd.locator('.suggest').scroll_into_view_if_needed()
        await pd.locator('.section:has(#bean-country)').screenshot(path='out/suggest-country-dark.png')
        await pd.close()

        # the grinder model: the popular ones as suggestions
        pgr, eg = await page(b, phone=True)
        await pgr.click('.tabbar >> text=Профиль'); await pgr.wait_for_timeout(400)
        await pgr.locator('[aria-label="Добавить оборудование"]:visible').first.click(); await pgr.wait_for_timeout(400)
        await pgr.locator('#gear-name').fill('coma'); await pgr.wait_for_timeout(150)
        check((await options(pgr))[:1] == ['Comandante C40'], f'gear: the model suggested ({await options(pgr)})')
        await pgr.close()
        await b.close()
    done()

asyncio.run(main())
