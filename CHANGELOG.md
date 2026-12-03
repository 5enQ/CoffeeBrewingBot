# Changelog

All notable changes are listed here. Versions follow [semantic versioning](https://semver.org): `MAJOR.MINOR.PATCH`.
Work in progress is collected under **Unreleased** and becomes a version on release.

## Unreleased

### Коротко
- Страна пачки: подсказки теперь рисует само приложение — видно на Android и iPhone, ищется по-русски и по-английски; стран стало 50 (добавлены Таиланд, Лаос, Мьянма, Филиппины, Тайвань, Непал, ДР Конго, Замбия, Малави, Ямайка, Гаити, Куба и другие)
- Тестировщикам: когда выходит новая версия, бот пишет, что в ней нового. Отключить — кнопкой под сообщением или в панели тестировщика
- В панели тестировщика можно выйти из тестирования
- Поддержать проект можно звёздами Telegram на любую сумму: за разовую поддержку от 500 ⭐ — значок мецената (бронза, от 1 000 — серебро, от 3 000 — золото, от 10 000 — бриллиант)
- Живые карточки (профиль и холодное заваривание) прячутся, пока Telegram не пускает их от ботов, и вернутся сами

### In short
- The pack's country: the suggestions are now drawn by the app — they show on Android and iPhone and are found in Russian or English; 50 countries now (Thailand, Laos, Myanmar, the Philippines, Taiwan, Nepal, DR Congo, Zambia, Malawi, Jamaica, Haiti, Cuba and more)
- Testers: when a new version comes out, the bot writes what is new in it. Turn it off with the button under the message or in the tester's panel
- The tester's panel has a way to leave testing
- Support the project with Telegram Stars, any amount: a single payment of 500 ⭐ or more brings the patron badge (bronze; silver from 1,000, gold from 3,000, diamond from 10,000)
- The live cards (profile, cold brew) step aside while Telegram does not let bots send them, and come back by themselves

### Added
- News of new versions for testers: when a release reaches the server, every tester who took the invitation gets a message from the bot — the version, its title and what changed, in the language of their app, with «Открыть Brewbook» and «🔕 Не присылать о новых версиях». The text comes from this file: the version's «### Коротко» / «### In short» if it has them, otherwise the first sentence of each entry. Once per version; the owner can send it again (`/admin` action `announce`). Tester's panel → «Новые версии» turns the messages off and on.
- «Как сделать лучше» under a rated brew (Telegram): advice worked out on the server by rules that live in a private repository and are uploaded as data (`POST /advice/rules` with `ADVICE_TOKEN`; docs/advice-rules.md). The app sends the brew's numbers and words only (no notes); three brews free per person — the same brew again or a brew with nothing to advise costs nothing — then the «Советы» subscription, 100 ⭐ every 30 days in Telegram Stars (an invoice from the server, `WebApp.openInvoice`). Hidden until the first rules arrive.
- «Поддержать проект» in the profile (Telegram): any amount up to 10,000 ⭐ in one payment; the largest single payment gives the patron badge «Меценат Brewbook» — bronze from 500 ⭐, silver from 1,000, gold from 3,000, diamond from 10,000 (badge only, no background; the sum of payments does not count). The subscription's end shows there too.
- Stars on the server: the check before paying (`pre_checkout_query`: our invoice, this person, our price), payments recorded once by Telegram's charge id, renewals move the end, refunds (Telegram's or the owner's: `/admin` actions `payments`, `refund`) stop a payment counting. The bot answers `/terms` and `/paysupport`; the message after `/paysupport` goes to the owner. The webhook now also takes `pre_checkout_query` and `message`.
- Tester's panel → «Выйти из тестирования», after a confirmation: the role and the testers' background go, no more news of versions, the owner gets a message and sees the person among those who declined (and may invite them again). The owner is not offered a way out.

### Fixed
- Suggestions under text fields (the pack's country — also in a blend's parts and a drip box —, the processes there, the gear model) were the browser's `<datalist>`: in Telegram's web views on Android and iPhone they showed crooked or not at all, and the list was in the language the app started in only by luck (processes always in Russian). Now the app draws them (`ui/Suggest.tsx`, an ARIA combobox: arrows, Enter, Escape, a tap): a tinted list right under the field, found by the start of any name — Russian, English or another one people use (Бирма → Мьянма, Ivory Coast, Java → Индонезия) —, shown in the app's language and stored in Russian like other values. The countries grew from 24 to 50 (`data/countries.ts`).
- The live cards (the profile card, the cold brew card) when Telegram refuses them: since 13 November Telegram answers bots' widgets with INPUT_MEDIA_WIDGET_NOT_ALLOWED, even in the private chat its docs allow. The profile card showed that raw error; the cold brew card silently never came. Now the server remembers the refusal, the app hides «Живая карточка в чате с ботом» and the cold brew switch (the reminder still comes as a message), and a tap that meets the refusal says it in plain words. Once a day the server tries a tiny widget in the owner's chat (deleted at once); when Telegram lets it through, both come back by themselves, without a release. The owner can try it at once (`/admin` action `widgets`).

## v1.7.6 — Live Card (2026-11-30)

### Added
- The profile as a live card in Telegram (a shared widget, Bot API 10.4). Профиль → «Поделиться» → «Живая карточка в чате с ботом» (for now testers and the owner: Telegram does not forward widgets yet) — the bot sends the card with the person's background, drawn as in the app within Telegram's 4 KB: the base colors, «Фосфор» with its frame of characters and the fish in its glass, the metals with the method's icon in the corner (the drop for liters), the night sky of «Объёмный» with the method as a constellation — the app's own stars and lines, found on the same icon the same way — the diamond with the app's facets lit by the tilt, its rainbow rim and number, the developer's (scrolling code, «</>») and the tester's (grid, flask, ribbon) backgrounds, and the app's own drawings of the lighthouse and the three rare lots, still. Badges show as colored circles, not medals. Widgets have no gyroscope and no 3D, so the card follows a finger (or the mouse) — the shine and the background's layers move under it — and sways slowly by itself when nothing touches it; a tap opens the profile. One card per background is shared by every message showing it, so an edit of the profile redraws all of them, a friend's copy too. The glass of coffee (500 L) is a 3D scene and is not sent as a card.
- English. The app speaks the language of Telegram: Russian (and Belarusian, Kazakh, Kyrgyz) Telegram gets Russian as before, any other — English; outside Telegram, the browser's language decides. Профиль → Вид интерфейса → «Язык» picks one by hand on this device (Авто / Русский / English); the app restarts in it. Everything is translated — screens, recipes and tips, the flavor wheel and the cupping forms, the tester panel, the backup file (a copy in either language reads back in either), numbers (93.1, not 93,1) and dates. Packs and descriptors saved in Russian show in English (countries, processes, roast levels, flavors); names and notes stay as typed. The bot writes in the app's language too: the timer reminder, the cold brew card in the chat (all its words, «Фосфор» look included) and the buttons under shared recipes and profiles.
- «Фосфор» card: Brewbook's own easter-egg fish — a little fish of symbols (><(8>) swimming to and fro in a glass — a rim, a gap of air, a shine on the wall, a swaying weed, pebbles and sand, a base — bubbles rising and popping on a rippling surface — takes the place of the avatar, on your card and on a friend's screen. It stands still with «Анимация фонов» off or reduced motion.
- Cold brew: a live card in the chat with the bot (Telegram widgets, Bot API 10.4). Started with the switch «Карточка в чате с ботом» on (it is, until turned off), the bot sends a card that counts down by itself — no network needed — with when it was poured and when it is ready, the recipe and the bean. «+1 час» moves the end and the bot's reminder (the timer in the app follows when opened), «Процедить» ends it. The card says «на паузе», «пора процедить», «процежено», «в дневнике» or «сброшен» as the brew goes. Its look follows the app's: light, dark, Telegram's own colors with «Авто», or «Фосфор» — drawn only in characters (block digits of #, a [====>...] bar, dot leaders, [ buttons ] and a jar of symbols that fills up as the card appears and as the brew goes, the coffee in amber, its surface rippling and bubbles rising); a new theme in the app repaints a card already in the chat. The «время вышло» message still comes (a changed card gives no notification). Only for cold brew.

### Changed
- Профиль → «Мои рецепты» only lists and opens your recipes: the «+» with its row of methods is gone. A new recipe is made where it is used, on the method's screen («Заварить» → method → «Свой рецепт»); the empty section says so.
- A recipe screen keeps what is changed on it: the coffee, water, ratio, temperature and grind of an own recipe are saved into the recipe as they change (and as the method's last settings), so the «Изменить» button, which led to the same numbers, is gone; the steps are still edited with «Изменить шаги». «Без таймера» is back at the bottom, next to «Заварить».
- A repeated brew shows its beans as one row: a tap or a long press on it opens the picker (the «Сменить» link stays).

### Fixed
- Brew page: the parameter tiles no longer leave a gray hole at the end of an unfinished row (7 tiles with water ppm, for one) — the last tile takes the rest of the row, on the phone and in the wide detail pane (brewbook-bugs#1).
- iPhone: the app no longer zooms with two fingers (nor with a double tap, nor on a focused field); iOS ignores the page's «no zoom», so the pinch is stopped by the app itself.
- The recipe screen never picks an empty or finished pack: not the last brew's, not the one the home screen had, not as a fallback. A repeat of a brew whose pack ran out opens with the picker and a pack that still has coffee.
- A shared profile came to the chat with an «Открыть рецепт» button; the button under a profile now says «Открыть профиль» (recipes keep theirs).
- Telegram on a computer (macOS, Windows, the web versions) in full screen: no black band over the app. Telegram reports room for its buttons but draws them in its own bar above the app, so that room is no longer kept empty.
- «Фосфор»: the character frames sit inside each box's edge, so framed and unframed boxes and buttons line up; the profile card has its bottom edge (it was covered by the card's own layers) and stands in line with the buttons under it; the [+] and other word-buttons sit level with their heading; every icon button known by its icon is written as a word ([+], [DEL], [SND]…), the plus of «+ Кофемашина» and a section's fold arrow too.

## v1.7.5 — Green Screen (2026-11-15)

### Added
- «Фосфор», a secret style: typed on the profile tab with a keyboard, the Konami code (↑ ↑ ↓ ↓ ← → ← → B A) starts an old computer — the tube lights up, the BIOS lists your grinder, dripper and shelf, BREWBOOK.EXE loads — and the whole app turns into a green-phosphor monitor. It is a profile card background: choosing another card turns the style off, choosing «Фосфор» again turns it on (Профиль → Настроить → Фон). The screens are drawn in characters, as in the mockups: boxes and buttons framed with +----+ and | (the own card, dialogs and notices with #====# and H), «C:\BREWBOOK>» over titles, «== РАЗДЕЛ =====» headings, labels leading to values with dots, ratings as ***** and [*] (a half as ½: ***½- and [½]; an average in text, «4 *», too), taste as [######....], scales as [#][#][ ], switches and choices as [x] / [ ], tabs as F1–F4 (on a keyboard the keys F1–F4 open those tabs), icon buttons as <ESC [DEL] [EDIT] [SHARE], methods as a text menu with «> » on the chosen one, a cup in symbols on the brew tab with its steam rising (still with «Анимация фонов» off or reduced motion), a doypack and oooooooo.. beans on the shelf, and the timer in big digits of # with a [=====>....] bar; in a wide window the empty half shows a cup, a diary or a doypack in symbols, and on the profile a coffee tree — a bonsai of symbols swaying in the wind, lush, sturdy, thinning or dying by the brews of the last two weeks (10+, 4–9, 1–3, none), its yellowed leaves falling when it is thirsty. A friend who opens a shared card in it sees the profile in the same style; their app turns back on leaving. Found once, it is there on every device of the profile. Reduced motion: no flash, a short fade; any key or tap skips the start-up.
- Scanning a link to an approved roaster site whose page the rules read poorly: the server asks Workers AI to read it once and keeps the result in the shared catalog — the next scan of that page fills the pack from the catalog, no model call. The pack says «разобрал ИИ — проверьте поля» until someone saves it. At most 40 pages a day for everyone and 10 per caller (the free allowance).

### Fixed
- A friend's shared profile: the «Написать @…» button was about 250 px tall; it is an ordinary button again.
- Scanner: a code that is not from a coffee pack — a Wi‑Fi network, a business card, a phone or email, a 2FA key, a payment QR or a СБП link, a receipt, a bank, Госуслуги, a shared document, a map or a video call — says what it is and saves nothing; nothing is sent to the server. The server ignores such links too (an older app): no site is queued for approval. A long text or several lines with no coffee data no longer land in «Штрихкод», and the message no longer promises it goes to the shared catalog.
- Privacy: the owner's notice and list of new roaster sites show the page without its query and fragment (they may carry tokens). A social, payment or document link is never used as a catalog key.
- The tab bar's bubble shook when switching tabs (seen in Telegram on a Mac): it moved by a transform run off the main thread while its width changed on it, so while the new tab was rendering the far edge shot past the tab and jumped back. It now moves by left and width together.
- The profile card shook under the mouse in Telegram on a Mac: on top of the tilt eased by the script every frame it had a 50 ms CSS transition, and Safari, restarting it each frame, flipped the card between two poses. The transition is gone.
- Resizing the window on a computer: the method tiles glided after every step of the resize, lagging behind and drifting apart; they now take their new size at once (the glide stays for pinning and rearranging).
- On a Mac the window's right edge did not respond to resizing where expected: the page's styled 10 px scrollbar sat there and caught the mouse. On a Mac the system's own scrollbars are kept.
- The ring around a field being typed into was cut square at the rounded corners of its card (the first and last rows of a card): those rows now take the card's rounding, so the ring follows the curve.
- An unavailable «Сохранить» in the footer was see-through, and the page scrolling under it showed through its text; it is solid now.
- Telegram on a computer keeps Brewbook open for days, and the server takes Telegram's signature only for 24 hours from opening: after that every request was refused and the app said «нет связи с сервером». Now it says what it is — «Telegram-сессия устарела: закройте Brewbook и откройте снова» — once as a notice when the app comes back into view, and in the owner panel and the tester and owner actions; the owner panel no longer disappears on that refusal (only on «not the owner»).

### Changed
- Scanning a pack:
  - the «Честный знак» marking code (the square DataMatrix) is read as the product barcode inside it; the pack's own serial is dropped, so such packs are found in the catalog and on the shelf (packs saved earlier with the whole marking code still match);
  - a QR leading to the roaster's Instagram, Telegram channel, VK or link page is kept as the pack's link and not sent to the catalog (it used to land in the owner's queue of sites to approve); the app says there is no coffee data in it;
  - with several codes in the frame the product barcode wins, then a QR or DataMatrix, last Code 128 (shipping labels); Code 39 is not read at all.
- Drip boxes: no «заварено N» on the shelf and in the box — «N из M дрипов» already says it.

### Tests
- Telegram mocks in the browser suites sign with the current time instead of `auth_date=1` (an expired signature now changes what the app shows).

## v1.7.4 — Keep Pouring (2026-11-13)

### Added
- «Ждать» in the timer, beside «Дальше»: a step goes slower than planned — the clock keeps running, the next step (and every one after it) waits until «Ждать» is pressed again; the line shows «Ждём · +0:12». The added time stays in the plan, and the brew is written down with the steps as they actually went (also after «Дальше»). Keyboard: W.
- «Заварить» in the footer of a bean card: beans — by the method this coffee was last brewed with («Заварить · V60»), drips — «Заварить дрип» (drip boxes had no way to start brewing from the card). The other methods open from a round button left of it: a grid over the footer (the methods already used with this coffee tinted), closed by ×, a tap outside or Esc — no swipe. A finished pack has no footer and keeps the grid in the card.
- «Анимация фонов» in «Вид интерфейса»: switched off, the moving card backgrounds (the lighthouse, rare lots, the volume card's sky) and the holiday decorations stand still. A per-device setting, like the theme.

### Changed
- ✓ in the timer writes the brew down at once (journal, stock, stats). Rating it on «Как получилось?» is optional now: leaving that screen asks nothing and keeps the brew, and the journal marks it «не оценена»; its page has «Вы не оценили эту заварку · Оценить». Saving the rating (even unchanged) takes the mark away. Closing Telegram after ✓ no longer loses the brew.
- Profile: «Настроить» on the left, «Поделиться» (the main one) on the right — the same order as other screens.
- Owner's metrics: «Обновить» shows it is working — the arrow turns and the numbers dim, then «Обновлено» for a moment (or «Не вышло · ещё раз»); the numbers carry the time they are for.
- «Купить ещё» on a finished pack opens «Ещё пачка»: the roast date first (with the weight), the rest folded as «Как у прошлой пачки» — one tap to change it.
- A drip box: the 1 / 5 / 6 … шт presets are gone, only the count field remains.
- The timer's next step: its grams («до 150 г», quieter) go under the name when the line is short, without a stray «·» at the start.
- «Повторить» on the brew tab opens the brew's card, the same as in the journal (delete, «Изменить», «Повторить»). It used to open the method screen, which for a brew made by an own recipe looked like that recipe's page and otherwise like a new brew.
- The timer keeps every control on one screen while you brew: «Дальше» (the next step) sits beside what comes next («Через 0:43 / Первый пролив · до 150 г») instead of on its own line below, and on a shorter phone the ring gets smaller, so the step card and «Дальше» stay above the bottom buttons without scrolling. A long name of the next step wraps to a second line instead of being cut.
- Rating a cup: «Измерения» (TDS) comes after «Дескрипторы».

### Fixed
- A brew saved just before the app was minimised or closed reached the server (stats, the owner's metrics) only on the next start: it is now sent as the app is left, with a request that outlives the page.
- On a computer a method pinned by right click could not be unpinned the same way, and the next left click on it did nothing: a right click no longer leaves the tile in the «held» state.
- Keyboard on a computer: the focus ring of a list row (the journal, «Повторить», gear, coffee) was drawn outside the row and cut by its rounded card — a lone row showed nothing, rows in a list showed only a stray line between them. Rings inside cards are now drawn inside the row with the card's rounding; filter chips, the coffee picker and opened sections leave room for a whole ring.
- Esc goes back a screen (inside Telegram the back arrow is Telegram's and Tab can't reach it); in a text field Esc only leaves the field. Going back puts focus on the row that opened the screen.
- Wide layout (computer), by keyboard: a card opened from the list takes focus onto its title, Esc closes it and focus is back on the row; in the right card focus scrolls clear of its «Сохранить» bar, and a control only half inside a scrolling pane is brought fully into view.
- Taste scales (кислотность, сладость…): the line behind the dots no longer shows through the picked ones.
- Accessibility (WCAG 2.2 review): the field being typed into shows a green ring, not only a slightly darker fill; notes, search and other fields with only a grey hint inside are named for screen readers; the confirm («Удалить эту запись?») is a real modal — named by its question, the page under it out of reach, Esc says no, focus goes back to the button that opened it; keyboard focus no longer scrolls under the bottom bar or the title; a newly opened screen takes focus on its title and names the browser tab; «Авто / Светлая / Тёмная» and the other segmented choices read as pressed buttons, not tabs; popups («Скопировано», a new badge) are spoken through one live region that is always there, so screen readers don't miss them; the profile name and the Telegram nick offer autofill.
- On iPhone, tapping the backup paste field or a cupping note zoomed the page: their text is 16 px now.
- With «уменьшить движение» a new timer step, a changed number, a new tab and popups fade in for 0.2 s instead of appearing unnoticed; nothing slides.
- On a 320 px phone «Настроить» under the profile card went past the edge of the screen: both buttons share the row, without their icons on a narrow phone.
- In Telegram, picking the theme other than Telegram's («Светлая» with Telegram dark, or the reverse) used the app's own colors. Telegram tells an app only the colors of its current theme, so the app now remembers them for each theme it has been opened in, and the other theme takes your Telegram's colors from that memory; until the app has been opened once in that Telegram theme, its own palette stands in. Telegram's top and bottom bars follow. High contrast keeps the app's own stronger palette.
- Owner panel: the metrics (tiles, the 30 days, methods and features) sit inside the card with the same inset as everything else, without lines between them; «Подключённые и отклонённые» is a left-aligned row with the lots under it («в продаже 100 лотов» — and «1 лот», «2 лота»); «1 новый» instead of «1 новых»; the people filters stand off the line above them.

### Tests
- Страж missed suites whose names have digits (`a11y.py` was looked for as `y.py`): it now runs every suite in `run-e2e.sh`.
- The owner metrics test waits for the server's answer instead of a fixed time.

## v1.7.3 — Clear View (2026-11-10)

### Tests
- **Страж** (`npm run guard`): all checks of the project in one run — app and server types, unit tests, server tests, the build, every browser test and the UI autotests — with a summary of what passed. A release is merged only when Страж is all green.
- UI autotests (`tests/e2e/ui_snapshot.py`): seven main screens — brewing, a method, the journal, a brew, the shelf, a pack, the profile — in light, dark and high contrast, and two of them on desktop, are opened with the same data at a frozen moment, and every visible element is measured: font, color, size, padding, corners, the gap to its neighbor. Any difference from the saved baseline is listed by place («div.stats › span.roll "4": font 22px → 12px»), so a change that touches more than it meant fails the run. They check themselves on the v1.7.2 slip (shrunken stat numbers) every run.

### Added
- «Вид интерфейса» in the profile is one card of three settings — «Тема», «Высокая контрастность», «Раскладка» — each with its name, its choice and a line on what it does. The theme: «Авто» (as on the device and in Telegram), «Светлая» or «Тёмная» — a theme other than Telegram's uses the app's own colors, and Telegram's bars follow it.
- High contrast, a separate switch in the same place: black or white text, darker hints, separators and card edges you can see, stronger tinted fills, underlined links — on every screen, in both themes. Both settings belong to the device and are not synced.
- «Мои рецепты» and «Резервная копия» in the profile fold under their titles (folded at first; the app remembers which are open). Choosing «Свой рецепт» there opens the list by itself.

### Changed
- In the profile «Мои рецепты» comes after «Моё оборудование».
- Sound in the timer is a speaker icon (crossed out when off) instead of the words «Звук вкл».
- A brew written down without the timer starts with the coffee and the parameters — nothing has filled them in yet — then the rating and the taste; after the timer the order stays as it was.
- A new profile shows no row of zero counters; they appear with the first brew, pack or device.
- The journal without cupping shows two tiles; the «лучший балл» tile appears with the first cupping.

### Fixed
- The buttons under a brew and an own recipe («Изменить», «Повторить», «Заварить») ran past the right edge — on a 320 px phone «Повторить» was cut in half. They share the row now; on a narrow phone «Изменить» keeps only its pencil, round like the delete button.
- On a narrow phone the timer's next step («Через 0:42 · Первый пролив · до 150 г») broke into four pieces; it keeps one line, the step's name gives way (…), the grams stay whole.
- Gray hints were a little too faint on the page background in the light theme (4.2:1); they are a shade darker (4.65:1, 5.3:1 on cards), within the accessibility norm.
- Small controls answer to a finger-sized area without looking bigger: the taste dots, the rating stars (also a little larger), text links like «Скрыть», «Взвесить», «Добавить», the header icons, a pack's scale dots, and the cupping form's 1–9 dots and cups.
- The numbers in the journal's and the profile's tiles were small since v1.7.2 (the label style caught the rolling digits).
- A finished pack in «Допито» keeps the days after roast it had when it was finished, in a quiet gray tag, instead of counting on (the moment is saved when a pack is marked finished or runs out; older packs take the date of their last brew).
- Switching to and from the Profile tab with the lighthouse card stalled: the light on the waves ran as 520 separate animations, and the copy of the tab sliding away started a second live scene. The crests now light up in 72 groups, and the sliding copy stands still — about 4–5 times less work on a slow phone.

## v1.7.2 — Moving Parts (2026-11-10)

### Changed
- Changes move instead of swapping. Numbers roll: only the digits that changed move, up when the number grows and down when it falls, the last digit first — in every stepper (coffee, water, temperature…), in the sums at the top of a recipe, in the counters of the journal and the profile, in the timer's step number and grams. In the timer the step card stays in place: the new step's title and hint slide in from below as the old ones leave upward, and the «next step» line does the same. Off with reduced motion.
- Journal rows take one line under the title: the «пример» tag, then grams and time (the icon already says the method, and it is written out only for a brew with no coffee chosen; the ratio is inside the brew). On the shelf a long roaster name gives way (…) to the rest badge and the score.
- Counters say the right word: «1 заварка, 2 заварки, 5 заварок», «2 пачки», «3 устройства» in the profile (it said «оборудования»). The journal's tiles keep one line each: «в среднем ★» and «лучший балл». The water hardness stepper is «Минерализация», on one line like its neighbours.
- A method with no own recipes: the note «Своих рецептов … пока нет» stands apart, below the standard recipe, with «Свой рецепт» as a button centered under it, the same space above the note and above the button; once there are own recipes the button is at the bottom as before.
- An opened own recipe has the buttons of a brew in the journal: delete (asks first; brews stay in the journal), «Изменить» and «Заварить» (the timer). Brewing without the timer is a link under the steps.

## v1.7.1 — Icons & Feedback (2026-11-09)

### Changed
- The «Заварить» tab shows the icon of the method brewed last (the plain brewing icon until the first brew).
- Icons: the cezve looks like a cezve — a flared rim with a pouring lip, a narrow neck, a round bottom and a long handle (it was a paper cup with a handle); the drip bag hangs on a cup with a handle, its arms on the rim, nothing reaching past the cup, instead of floating over a bowl; the shelf is one board with two stand-up pouches (doypacks), a big one and a small one — a straight sealed top, nearly straight sides widening a little to the bottom, standing apart.
- On a computer, the page's scrollbar ends above the bar at the bottom (the tabs, or a screen's buttons) instead of running under it, and is thinner, in the app's colours.
- Every button answers a press. Things with no look of their own for a press (chips, tabs, links, the round buttons, packs in the picker, badges, theme tiles, panel headers and so on) dim while the finger is on them; buttons, cards and rows keep their own. And every tap on something pressable gives a light tap of the phone in Telegram — unless the button vibrates by itself already (a success, a selection), so it never doubles.

### Fixed
- Cupping (the simple form): the cups to mark were drawn with the CVA form's style — small solid circles in place of the dashed ones that fill the row. The CVA style now stays in its own form.
- A new method: the icons to choose from fell into one column over the description — a style of the card's icon picker had the same name and squeezed the whole grid into one cell. The grid has a name of its own now.
- Another Telegram account on a phone where the owner had opened the app saw the owner's panel («Нет связи с сервером»): the device remembered that the owner was here, not which account. It now remembers the owner's Telegram id, and the panel goes as soon as the server says this account is not the owner.

## v1.7.0 — Pours & Pictures (2026-11-03)

### Added
- The tester role is offered, not given: when the owner adds someone as «Тестировщик», the person sees an invitation on their next start — what testers do and what more is collected from them (report text and screenshot, app version, device, system and screen, their name and @username for the developer) — with «Согласиться» and «Отказаться». Only agreeing gives the role; the owner gets a message either way and sees «ждёт ответа» or «отказался» in the panel (a declined invitation can be sent again). People who were testers before are asked too: their role waits for the answer (the tester panel comes back once they agree, and is gone if they decline).
- Owner, «Разработчики и тестировщики»: filters by role and by the answer to an invitation (with counts), and a compact list — one line per person with their roles as tags; tap to open the actions.
- Owner, «Сайты обжарщиков»: new sites waiting for a decision stay in view, connected and rejected ones fold into one line («Подключённые и отклонённые · N», with the lots on sale) and open on a tap.
- Owner, «Метрики»: how many people use the app (in all, new this week and month), how many opened it today, this week and this month, how many brewed, how many of those who came 8–37 days ago are still coming back; brews this week, this month and in all, brews per person, liters; the last 30 days as bars; brews by method; how often features are used (timer, «Следующий шаг», brewing without the timer, own recipes, drip recipes by pours, sharing, new packs and drip boxes, scans, cupping). The owner's own use is left out. Counts only: the server keeps when each account last opened the app and a daily total of openings; the app sends feature use as «this happened N times», which is added to a total for the day without the sender. No brew, coffee or person goes with the counters.
- Drip recipes are made of pours: how many pours, how much water in each and the pause between them. The app counts the water and the time of the whole brew and builds the steps itself (pour, pause, … the last pause lets the bag drain; a pour takes about 5 g a second). The coffee, the ratio and the grind are gone from a drip recipe and the ratio from the drip brew screen: the bag decides them. Older drip recipes get pours from their steps.
- Drip timer: motion inside the ring, behind the time. While you pour, water runs down the whole circle — soft falling sheets with glints sliding down them and small eddies that bend the water; in a pause, round drops (drawn like the method icons) fall in from above and splash at the bottom, often right after the pour and sparser by its end. It holds still on pause and is off with reduced motion.
- Timer: «Следующий шаг» — poured faster than planned, go on to the next step now (→ on a keyboard). The clock keeps running in real time; the steps after it and the end come sooner by the time saved.
- Picture backgrounds for the card, drawn and animated. Three open after one brew of a rare lot: «Ферма у горы» for coffee from Japan (coffee terraces under a snowy mountain, a farmhouse with smoke, a farmer picking cherries into a basket, sakura petals falling), «Озеро Киву» for eugenioides (a fisherman poling his pirogue across the lake, rings on the water where the pole goes in, a volcano with a thin plume, fireflies at the shore) and «Закат в Либерии» for liberica and excelsa (a giant liberica tree swaying against the setting sun, a river catching the light, smoke over a hut). A blend counts if any of its parts is such a lot. The server checks it like the other backgrounds: a brew sends the rare tags of its pack, and a card shows the picture only to someone who brewed it. The fourth, «Хранитель маяка», the owner gives: a red-and-white lighthouse at dusk whose light turns around, sweeping across the waves in time with the beam.

### Changed
- Without a connection to the server the owner's panel no longer disappears: on a device where the owner was recognized before it stays, says the server did not answer and offers «Повторить». «Версия сервера» says «нет связи» after 12 s instead of waiting forever (a blocked or throttled connection may hang instead of failing).

### Fixed
- Cards still shook under the mouse in Telegram for computers: the app sends readings of a motion sensor that a computer does not have (the same angles again and again), and each of them pulled the card back to the middle between mouse moves. Computers now ignore the motion sensor, and on phones a sensor counts only once its angles really change.

## v1.6.0 — Comets & Crawler (2026-11-02)

### Changed
- Testers' panel: «Датчик наклона» shows the motion sensor live — where the readings come from (Telegram or the browser, radians or degrees), the raw angles, how the phone is turned and how far the screen faces up — to check how a phone reports tilts.
- «Объёмный» card (1000 brews with a method): a deeper night sky — eight layers at different depths (star dust, the milky way, far stars, gas clouds, twinkling stars, near bright stars) that shift against the tilt by different amounts; now and then a comet streaks across. The constellation sits in the top right corner like the method icon on the other cards, and its faint drawing lies exactly under its stars. The metal sparkles are gone from this card.
- Owner, «Сайты обжарщиков»: after «Обойти заново» (or «Подключить») a line under the buttons shows how the pass goes — reading the sitemap, lot pages found and still queued — and the list refreshes by itself until the pass ends, with a toast «обход закончен — в продаже N лотов». A site whose sitemap cannot be read says so («карта сайта не прочиталась, повтор в 14:00»; after 5 failures in a row — that the server stopped trying). Before, the button only flashed a toast and nothing seemed to happen.
- Holiday looks dress the pages: decorations hang from the top of each page and lie at the end of each tab page, resting on the bottom bar when the page is scrolled down. They are part of the page and scroll with it, like the rest of the content. Halloween — cobwebs across the top with the spider, jack-o'-lanterns with flickering candles and fallen leaves at the bottom; New Year — a garland of blinking lights across the top, snowmen on a snowdrift (one waves) and a gift at the bottom, snow keeps falling; Coffee Day — coffee branches swaying at the top (pointed leaves in pairs, clusters of red and yellow cherries hanging under them, as coffee grows), farmers picking cherries into baskets, another walking across with a full basket and sacks of coffee at the bottom. The page leaves room for them, so they do not cover the content.
- Coffee Day card: the shrub is drawn like a real coffee shrub, and the barista's gooseneck kettle is redrawn — the stream falls from the tip of the spout into the dripper (before it started in the middle of the spout).
- Handed-over bug reports go to the private repository `brewbook-bugs`: the issue names the tester (note, name, @username) and shows the screenshot, which is copied there from Telegram. After a release the deploy closes the fixed ones («Исправление вышло в версии vX»).
- A report with a screenshot comes as one message: the photo with the report as its caption and «Передать на исправление» under it (a report longer than a caption goes as text first). Before, the screenshot came separately and could not be handed over with the report (brewbook-bugs: CoffeeBrewingBot#3).

### Fixed
- Cards on a computer shook under the mouse: with the cursor resting on a card, after 2.5 s the slow idle sway took over and the next small mouse move snapped it back; near the edges the diamond card measured its own turned box and chased itself. Now the cursor is read against the card's untransformed box, the card holds still under a resting cursor, and when the cursor leaves it eases back to the middle before the sway softly comes in.
- «Стакан»: the coffee now follows gravity. Before, it read the sideways angle of the sensor (gamma) directly: that angle jumps by 180° when the phone passes upright and hardly changes when a phone held upright is turned like a steering wheel, so the coffee jumped or did not react; tipping the phone forward and back also opened the surface the wrong way round. Now the surface stays level however the phone is turned (it tips on screen by exactly the phone's turn), it opens when the top of the phone tips away from you (you look down into the glass), lying flat keeps it calm. If a Telegram client reports the angles in degrees instead of the documented radians, that is recognized.
- Cards with a background (the night sky, metals, the beta ribbon) could show a sharp corner in Telegram for macOS and other Safari-based apps: the decorations are now clipped to the card's rounded corners in a layer of their own.
- The roaster crawler had stopped on 30 October and did not start again: its alarm threw during a deploy several times in a row, Cloudflare stopped retrying it but kept it set in the past, and the wake-up (cron, «Подключить», «Обойти заново») saw an alarm already set and did nothing. Since then no site was read (Silky Drum and Rockets were never crawled, thousands of pages of the others stayed queued). The wake-up now replaces an alarm stuck in the past, and one crawler step can take at most a minute, so a site that never answers cannot hang the crawler.
- Tea and capsules are not saved to the catalog any more, neither by the crawler nor by a scan (Silky Drum sells tea too); lots saved before are dropped when their page is read again. On Tilda pages a decorative heading («Способы приготовления») is no longer taken for the lot name — the page title is used.
- «Передать на исправление» did nothing: the bot's webhook was never registered (it was set only when the owner opened their panel). The worker now makes sure the webhook is there before it sends a report with the button, and logs whether Telegram accepted it.
- Sync could hang in «Синхронизация…» for good (seen on Telegram Desktop for macOS): a CloudStorage call whose callback never came back blocked every later sync. Each cloud call now gives up after 20 s, the sync ends with an error and is retried later. «Синхронизировать сейчас» is a real button now: it shows «Синхронизация…» while working and a toast with the result when done.

## v1.5.0 — Holidays & Hand-over (2026-11-01)

### Added
- Holiday looks, a couple of days around each holiday (local dates): Halloween (29 Oct – 2 Nov) — cobwebs in the top corners, a spider swaying on its thread, a card with jack-o'-lanterns; New Year (30 Dec – 3 Jan) — falling snow and a garland of blinking lights, and fireworks on the first start after midnight of 1 January (once a year, on each device); International Coffee Day (29 Sep – 3 Oct) — a scene from farm to cup: farmers picking cherries from a coffee shrub, a trail of beans, a barista pouring from a gooseneck kettle. The greeting on the brew tab can be closed for the year; nothing blocks taps; motion stops with reduced motion. Testers and the owner can preview any look in their panel («Праздничное оформление», with «Запустить салют»).
- Owner: «Убрать из списка» next to each person in «Разработчики и тестировщики» removes them from the list (all grants and the note go; their brews, card and numbers stay).
- Bug reports can be handed over for fixing: with the optional GitHub secret `GH_ISSUES_TOKEN`, every bug report (and «есть проблема» answer) in the owner's chat has a button «🛠 Передать на исправление» that opens a GitHub issue `tester-bug` with the text and diagnostics (the tester is anonymous there, screenshots stay in Telegram); the button then turns into a link to the issue.

### Changed
- The owner's and the testers' panels fold to their heading (closed by default, remembered on the device); the folded heading shows a summary («Проверить: 2 из 3», «новых сайтов: 1 · людей с правами: 4»). Inside: a cleaner heading with the role color, the usual spacing between sections, smaller buttons and readable text sizes.
- Testers' diagnostics: no «Таймер» line, and instead of the long browser string a short «Система» line («Android 14 · WebView 130», «iOS 17.5»), which now also goes into the report sent to the owner.

## v1.4.0 — Testers Update (2026-11-01)

### Fixed
- «Фильтр» card background is light filter paper (warm off-white with a faint crepe texture) in any app theme; it used to follow the app card color and was dark in a dark Telegram theme.
- Bot reminder for long timers: the app no longer waits forever when Telegram does not answer the «allow messages» request (some clients stay silent if access was given before) — after 8 s it schedules the reminder anyway. Opening a running cold brew asks the server whether the reminder is there and sets it again if not; pausing on any device cancels it even if it was set on another one.

### Added
- «Объёмный» (1000 brews of a method) is now a window into space: the card is a portal, and behind it lie layers at different depths — far stars, a nebula, nearer twinkling stars and the constellation — that shift against the tilt (far ones the most), with the rim darkened from inside like the edge of a portal; the card itself no longer turns. The method is drawn as on a star chart: the faint glowing figure of its icon, bright stars at its key points (corners, ends, junctions; bigger where more lines meet, the brightest with small flares) joined by straight lines. Painted once; per frame only transforms and a CSS twinkle change.
- Card backgrounds rearranged into a 3×3 set with coffee names: light — «Бумажный фильтр» (renamed from «Фильтр»), «Латте», «Цитрус» (new: pale lemon to peach); middle — «Матча», «Ягоды», «Жасмин» (new: cream white with lilac); dark — «Эспрессо», «Каскара» (new: the dried coffee cherry husk, wine red-brown), «Ристретто» (new: near black with a gold crema glow). «Океан» and «Графит» are retired; cards that used them show «Каскара» and «Ристретто».
- «Стакан» — the achievement background for 500 liters of coffee: the card is a smoky glass with black coffee in it, drawn in volume. Tilting the phone sideways tips the surface (it stays level); tilting it toward you shows the top of the coffee — a glossy plane with a window reflection and ripples; a sharp move throws the liquid (it overshoots, opens the surface and settles). Its own canvas loop: no React renders per frame, nothing drawn while still or off screen, 60 fps in tests. With 1000 liters both the glass and the diamond can be chosen (a lower earned level can be chosen in general); the diamond number shows only on the diamond.
- The server keeps what happened to each reminder (scheduled, cancelled, sent, or refused with Telegram's reason). The timer screen shows the time the bot will write («в 00:25») or why it could not («бот ещё не может вам писать — откройте чат с ботом и нажмите «Старт»»).
- Testers' card background «Тестировщик»: a lab blueprint — dark teal with a measuring grid that drifts with the tilt, an amber «BETA» ribbon in the corner, a glowing flask, «β Бета-тестер Brewbook». The owner gives it by Telegram ID like the developers' one (the grants are now «Тестировщик», «Разработчик» and «Все фоны (тест)», each separate).
- The owner's list of people with grants: a note on each person («Аня, бариста из Kojo», can be typed together with the grant), their Telegram name and an active @username link — filled in by itself when the person opens the app, or typed by the owner if they have not yet. A signed person stays in the list after their grants are taken away.
- Profile panels framed in color: «Панель владельца» (amber — roaster sites, people and grants, the testers' checklist) and «Панель тестировщика» (teal — for people with the «Тестировщик» grant; the owner has it too).
- Testers' panel: «Что проверить» — the owner's list for the version under test, each item answered «✓ Работает» or «⚠ Есть проблема» (with a description and a screenshot); «Сообщить об ошибке» — text and a screenshot; «Диагностика» — app and server versions, platform and Telegram version, screen, sync, timer, with «Скопировать отчёт». Everything reaches the owner as a bot message with the tester's name, @username link and the diagnostics line. At most 30 messages a tester a day.
- Owner: «Что проверить тестировщикам» — add and remove items, see ✓/⚠ counts and who answered what, clear the list for the next version.
- Profile → «О приложении» → «Сообщения от бота»: sends a test message right now and shows whether it arrived or why Telegram refused.

## v1.3.3 — Locks & Water (2026-10-31)

### Added
- Water mineralization (ppm) before brewing: optional «Минерализация воды» on the method screen and in the brew editor («не указана» until set; the first «+» gives 100 ppm, then 5 ppm steps), with a hint and the SCA range. Any value is accepted; outside 75–250 ppm the app says the water is softer or harder than SCA advises and what that does to the cup. The last value is offered for the next brew on any method.
- Cup TDS (%) after brewing, in the brew form («Измерения → TDS чашки», refractometer; the first «+» gives 1,30 %, espresso 9 %). The app shows the extraction yield and whether the cup is in the SCA golden range. Without the drink weight it is marked approximate («≈», the grounds are assumed to keep ~2 g of water per gram) with a note to weigh the drink; an optional «Вес напитка» (the first «+» starts from the estimate) makes it exact. Espresso uses the yield.
- Both are saved with the brew, shown on its page («Вода 105 ppm · TDS 1,31 % · Экстракция ≈ 19,2 %») and travel in shared recipes.
- Coffee / water / ratio locks on the method screen and in the recipe editor: a lock next to each of the three (or a long press on its name). Lock coffee — water and ratio move each other; lock water — coffee and ratio; lock ratio (default, as before) — coffee and water. The locked value cannot be changed: a tap shakes it red with a hint. The choice is remembered per method on the device. A recipe known as «20 г и 300 г» is entered without counting the ratio.
- The running timer is shared between devices through the account cloud: a cold brew started on the phone shows up on the computer (banner on the brew tab), and pausing, resuming or finishing it on one device does the same on the other within half a minute.

### Fixed
- Coming back to «Заварить» from a recipe, the method tiles no longer shrink and fly in from the corner: positions measured while the tab was hidden are ignored.
- An empty profile card (only a name, a plain background) is as tall as its content instead of a large empty block.
- Developers' card: the background code scrolls in a seamless loop. Before, the code was shorter than the card, so the lower part ran empty and the code then jumped back in.

## v1.3.2 — Timers & Fixes (2026-10-31)

### Added
- Two more roaster sites in the catalog: Silky Drum (silkydrum.ru) and Rockets (rockets.coffee); crawled once after the release.
- Timers survive closing the app: the running timer is kept on the device by the clock, and reopening the app resumes it where it is (with pause). The brew tab shows a banner with the running timer («Колд брю · 3:00:01 из 12:00:00 · осталось 8:59:59»).
- Long timers (an hour and more — cold brew) run in the background: leaving the screen does not abandon them («Свернуть»), the screen is not kept awake, and the bot sends a Telegram message when the time is up, with a button that opens the timer — even if the app is closed. The app asks Telegram once for permission to receive bot messages. Pause, reset and «готово» cancel the message.
- Health warning: the 11th own brew of a day shows a one-time note that this much coffee is a lot for the body (cuppings and sample brews are not counted).
- Grinder mileage in Profile → equipment: «смолото 12,4 кг · 820 заварок» — what went through the burrs (dose plus loss; every cup in cupping), without drips and sample brews.
- Grinder loss: a grinder has «Потери при помоле, г» (what is purged or cleaned out per grind). The pack gives dose + loss, the recipe, ratio and timer use the dose that went into the brewer; the method screen shows «Из пачки 16,5 г → в воронку 15 г», and the brew editor has «Из пачки» to correct it for one brew. Not applied to drips and cupping.

### Changed
- «Сайты обжарщиков» (owner) no longer recounts every page and lot each time it opens: the counts are cached on the server and recounted only after the crawler or a new lot changed them (an open cost ~4000 rows read, now 1 while nothing changed).
- Diamond card: turns only slightly with the device (about a quarter of before) and is much lighter to draw — the rainbow layers move instead of being repainted, no backdrop blur, facet colors update in small steps — so it no longer lags on phones.
- The roaster crawler keeps to a daily budget: at most 70% of the Cloudflare free tier (3,5 M rows read and 70 k rows written per UTC day). It meters what each step really costs and, once either half is spent, sleeps until the limit resets (03:00 MSK); the rest stays for the app. The owner sees today's spend under «Сайты обжарщиков».
- No daily limit on brews any more: every brew counts toward achievements. Only a technical ceiling of 100 brews a day stays against scripts; the water limits (3 L per brew, 6 L per day) and the no-backdating rule are unchanged.

## v1.3.1 — Hotfix (2026-10-30)

### Changed
- Profile opens with the card itself, with two buttons: «Поделиться» and «Настроить». Settings hold everything shown on the card — name, Telegram username, about, badges (up to 3), background, setup; the share screen only asks whether to include the Telegram link. Edits update the shared card on the server, so the same link shows the new version.
- Roaster sites are crawled once, when a site is approved — no periodic re-crawl. New lots of known roasters enter the catalog when someone scans them; the owner can start a new pass by hand («Обойти заново»). A pass whose sitemaps cannot be read is retried after 1, 2, 4, 8 and 16 hours, then left for the owner. When there is nothing to crawl the crawler sets no alarm at all.

## v1.3.0 — Profile Update (2026-10-30)

### Added
- Profile card: avatar, name, optional Telegram link, featured badges, setup (chosen gear, up to 6) and a color theme. Shared by a link that never changes: friends always see the latest card.
- Card backgrounds from achievements. Every brew method: bronze (50 brews), silver (100), gold (500) and «Объёмный» (1000) — an obsidian card with the method icon extruded in 3D. Diamond for 1000 liters: faceted, iridescent, turns in 3D with the device, and carries the holder's number in the bottom-left corner (№ 1 for the first person to reach it, given by the server). Metals of one tier are one tile with a choice of the corner icon. Metals catch the light: a bright band travels across them with the tilt and small glints flash.

- Accounts on the server, linked to Telegram (ready for other sign-in methods in a standalone app). The app sends a short brew log (method, water, date) — the whole history once, then changes — and the server counts it with limits: 5 brews of a method per day, 3 L per brew, 6 L per day, no backdating after the first day.
- Developers' card background («Разработчик»: terminal black, scrolling code, a glowing "</>" mark).
- Owner tools (Profile → «Разработчики и тестировщики»): two grants given separately by Telegram ID — «Фон разработчика» and «Все фоны (тест)» (every background at every level; test accounts show diamond № 0 and never take a real number). Owners from `OWNER_TELEGRAM_ID` have both automatically. The server checks grants on every shared card.
- Achievements, card backgrounds, achievement badges on cards and diamond numbers are decided by the server's count: a shared card shows only what the server confirms.

### Fixed
- Server outage since v1.2.0: the catalog crawler read whole tables on every step and used up the free-tier daily limit of rows read in Durable Objects, after which every server feature failed (`Exceeded allowed rows read`). One-time migrations now run once (schema version in a `meta` table), seeded sites are written only when their rules change, the crawler picks the next page through an index and steps once a minute (~40k rows a day instead of millions); `/me` answers from the stored count.
- Achievements of retired methods (Kalita Wave) and deleted custom methods are no longer lost.

### Changed
- Achievement levels: method brews 50 / 100 / 500 / 1000 (bronze / silver / gold / «Объёмный»); liters 10 / 100 / 500 / 1000 (diamond). Liters below diamond and recipe ratings give badges only, no card background.
- New AeroPress icon: plunger, chamber with a flange, rubber seal, level marks, filter cap.
- Filters are no longer offered as gear (rarely relevant — a note on the brew covers it). Old brews keep the filter they were brewed with.
- Profile: the "about" placeholder is just "Пара слов о себе".

### Removed
- The in-app catalog picker ("Выбрать из каталога обжарщиков") and the `/roasters`, `/catalog/list`, `/catalog/<id>` endpoints: the catalog is a server-side cache for scans, users do not browse it. Stock status is not shown anywhere in the app.

## v1.2.0 — Roaster catalog (2026-10-30)

### Added
- Pick coffee from a roaster's catalog: pack editor → "Выбрать из каталога обжарщиков" → roaster → lot. Beans and drip boxes; lots on sale first, past lots one tap away and always in search; the drip box size comes from the lot.
- The server crawls approved roaster sites in the background (robots.txt → sitemaps → product pages), so lots are in the catalog before anyone scans them. Lots that leave a site are kept and marked "снят с продажи".
- Tasty Coffee (shop.tastycoffee.ru) joins Kojo, Submarine, HQ! coffee and Сварщица Екатерина. Pages with a "pack / drips" switch are offered both as beans and as drips.
- Site approval: the server fetches pages only from approved domains. A scan from an unknown site is queued, the owner gets a bot message and approves or rejects the site in Profile → "Сайты обжарщиков" (owner only). Profile shows "Ваш Telegram ID" for this setup.

### Changed
- Parser: English country names in titles (HQ! coffee), roast levels mapped to Светлая / Омни / Средняя / Тёмная, processes to Мытая / Натуральная / Хани / Анаэробная, stock status from the product markup, capsules skipped, "…, Фильтр" removed from names.

### Internal
- Worker type-checks in CI; crawler rules and parser are covered by unit tests; a browser test for the picker and the owner tools.


## v1.1.0 — Bug fixes (2026-10-30)

### Fixed
- The recipe screen no longer marks the standard recipe as "last time" for a method that was never brewed (sample brews do not count either).
- Removed the method description card from the recipe screen.

### Changed
- Method names in Russian: Кемекс, Аэропресс, Клевер (gear category "Аэропресс и прессы").
- Kalita Wave is retired: hidden from the method list and home tiles; old brews, backups and synced data still show it.

### Added
- Localization groundwork (`src/i18n/`): dictionaries for Russian, English, Japanese and Chinese, `t()` / `tn()` with plural rules, locale detection from Telegram `language_code`. Only Russian is enabled; tab labels and method names already go through `t()`.
- Test suite in the repository: unit tests (`npm test`, also run by CI before every deploy) and browser tests (`npm run test:e2e`).

### Internal
- Release process: work happens on the `dev` branch; a release is a merge into `main`, deployed in one go (app and server) and tagged `vX.Y.Z` by CI.
- Version and release title come from `package.json` and this changelog (`scripts/release-info.mjs`).
- Versions are named in English; documentation and code comments are in English (the interface stays Russian).

## v1.0.0 — Baseline (2026-10-28)

Everything built before release versioning was introduced, as deployed on 2026-10-28 (app build 1.52, server build 1.11):

- Brew guides for 14 methods with step timers; custom recipes and methods; pinned and editable home tiles.
- Shelf with packs and drip boxes (including assorted boxes), automatic stock deduction, remaining coffee drawn as beans or drip bags.
- Roaster profile scales; grind units by grinder type (clicks, µm, free text).
- SCA Coffee Value Assessment cupping (standards 102–105).
- Journal, sharing with short links, friends' ratings, achievements and badges.
- Desktop layout, animated tab bar and tab transitions.
- Sync via Telegram CloudStorage; Markdown backup.
- Shared coffee catalog with roaster page parsing (Kojo, Submarine, HQ! coffee, The Welder Catherine and similar sites).
