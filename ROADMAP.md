# Roadmap

Plans and ideas for later, so they are not lost between conversations.
This file lives in the `dev` branch only: changes go `dev` → `test` → `main`, and the merge into `test` leaves it out (see README → Branches, releases and versions).
What is already done but not released lives in [CHANGELOG.md](CHANGELOG.md) under **Unreleased**.

How to use this file:
- an idea that is put off goes to **Ideas** (or **Next**, if it is agreed to do it soon);
- when work starts, it moves to **In progress**; when it is released, it is removed from here (the changelog keeps the history);
- **To check** lists things that are built but not yet verified in real use.

## In progress

_Nothing right now._ Unreleased work is in the changelog.

## Next

- **Bug reports → fixes.** Works in production since 2026-11-01 (after the webhook was set by hand): the first reports became CoffeeBrewingBot#1–#3, #2 was fixed by the daily check. In dev, not released yet: reports go to the private `5enQ/brewbook-bugs` with names and screenshots, one Telegram message per report with a screenshot, the webhook is registered before a report with the button is sent, the release closes `claude-fixed` issues in both repositories. After the release: send a report with a screenshot, press the button, the issue must appear in brewbook-bugs with the picture.

## Ideas

- **A standalone app: several ways to open it and to sign in.** The goal (owner, 2026-12-07): Brewbook as its own app, not only a Telegram Mini App — the web, iPhone and Android, besides Telegram. Stays on Cloudflare (Worker + Durable Objects): one server for every way in, with the cron (reminders, the widget probe, the catalog, release notes) that Telegram Serverless lacks; Serverless was looked at and set aside (Telegram-only sign-in, no schedules, the webhook taken over, no npm, quotas and export unknown).
  - Sign-in first: the `identity` table already keeps provider + subject per account; add Apple, Google and e-mail beside Telegram, and linking several to one account, so brews, cards, the subscription and badges follow the person everywhere.
  - Payments by where the person is: Telegram Stars inside Telegram (as now); App Store / Google Play purchases in the store apps (their rules); a card on the web. One entitlement on the account, whichever way it was bought.
  - Then: what the app does without Telegram (sharing, reminders by push instead of the bot, the bot's messages to testers).
- **Backgrounds for recipes friends rate.** Ratings of a person's recipes (`RATING_LEVELS`: 10 / 100 / 1 000 / 10 000) give badges only (`givesBackground`). Give them backgrounds of their own (not the metals with a star): their own look per level, in the app and in the card widget (≤ 4 KB).
- **Test build for testers.** The `test` branch exists, but testers use the production app. A separate build of `test` (its own Mini App link and, ideally, its own copy of the server so tests do not touch real data) would let them try versions before the release.

- **Global coffee rating.** The server catalog of roaster lots was built as its base: lots already carry their state (on sale, out of stock, archived, gone) and how many users confirmed them. Missing: collecting ratings per lot from brews, a screen to browse it, protection against rating the same lot many times.
- **Standalone app outside Telegram.** Accounts are ready for it: one account with linked sign-in identities (`tg:<id>` now). Missing: another way to sign in (for example "Log in with Telegram" on the web, or Apple/Google), an app shell, sync without Telegram CloudStorage. When that work starts, add the native-app skills from https://www.ui-skills.com/collections/mobile-app-design that were left out on 2026-11-10: SwiftUI UI Patterns (dimillian/skills), Figma SwiftUI (figma/mcp-server-guide) and React Native Best Practices (callstackincubator/agent-skills), plus Interaction Design (wshobson/agents) and Improve UI (ibelick/ui-skills) if still wanted. Read each SKILL.md and pin it to a reviewed commit, as was done for better-accessibility, accessible-animation and apple-web-app.
- **Other languages.** English, Japanese and Chinese strings are prepared (`src/i18n`), only Russian is enabled (`ENABLED_LOCALES`). Missing: translating the rest of the UI that is still written in Russian directly, a language switch.
- **Diamond card on weak phones.** If it still lags after 1.3.2, turn off the 3D turn on slow devices and keep only the shimmer.
- **Animated bot avatar.** Bot API 9.4 `setMyProfilePhoto` takes an animated MPEG4 (`InputProfilePhotoAnimated`, `main_frame_timestamp` for the still). The old mark (a cone on a stem) reads as a glass; eight looping candidates were drawn (a V60 with rim, ribs and handle on a cup, its top view, a book, a bean, a kettle and dripper, a drop with a timer). To do: pick one, render a square silent H.264 loop (≈800 px, ≤10 s), set it from a one-off GitHub workflow with the bot token secret; update the favicon to the same mark.
- **Profile as a Telegram HTML message (waits for Bot API 10.4).** Telegram 13.2 shows HTML/CSS/JS «bubbles» in chats, but the Bot API has no methods for them yet (10.3, 2026-08-24, is the latest as of 2026-11-09; 10.4 is said to bring sending and updating them). Plan: every profile gets such a page, built by the server from the verified card, and «Поделиться» sends it; the current message stays as the fallback. Reported limits: 32 KB of code in all, 600×600, no scroll, no network or external files, no inputs, video or WebGL. The scene backgrounds are 6–11 KB; check after the release whether the renderer draws our SVG and SMIL, and how a profile photo fits.
- **Crawler budget for the whole server.** The 70% limit covers only the roaster crawler; ordinary app requests are not capped. Fine at the current number of users; worth a look if the audience grows.

## To check

- **«Стакан» with the new gravity reading** (in dev): on an iPhone and an Android phone in Telegram — turn the phone like a steering wheel (the coffee stays level), tip the top away (the surface opens). If it reacts the wrong way, Profile → panel → «Датчик наклона» shows the source, units and angles the client sends: Telegram's angle conventions are not fully documented and may differ between iOS and Android.

- **Crawler after the stuck-alarm fix** (in dev): after the release, Profile → «Сайты обжарщиков» must show «Обход сегодня» growing, Silky Drum crawled with lots, the queued pages of Tasty Coffee, The Welder Catherine and Submarine going down. The 5 Silky Drum lots added by a check scan on 2026-11-02 (3 teas, capsules, a lot named «Способы приготовления») drop out when those pages are read again.

- **Testers' panel** — the bot messages to the owner (answers on the checklist, bug reports with a screenshot) were tested locally only; check that they arrive.
- **Bot reminder when a cold brew ends** — did not arrive on 2026-11-01 (the server never had it scheduled: no alarm ran). Fixed in dev (no hang on the write-access request, self-repair, status on the server). After the release: Profile → «О приложении» → «Сообщения от бота» must say «Работает», then a real cold brew must bring the message.
- **Rockets (rockets.coffee) blocks robots** (checked again 2026-11-08 from GitHub, USA): the site answers abroad, but it sits behind Yandex Cloud bot protection — `sitemap.xml` gives 426 «Upgrade Required» to every client, product pages and the home page redirect to a captcha (also for browser, YandexBot and Googlebot user agents, with cookies kept), and the shop is rendered by scripts. Not to be bypassed. The owner is asking Rockets personally: an exception for the `BrewbookBot` user agent, or a product feed (YML for Yandex Market) the crawler could read. Fallback: adding lots by hand in the owner panel.
- **Owner tools** need the GitHub secret `OWNER_TELEGRAM_ID`; confirm it is set (Profile shows «Сайты обжарщиков» and «Разработчики и тестировщики» only to the owner).

## Small polish

- Lock rows (Кофе / Вода / Пропорция) are slightly indented compared with «Температура» and «Помол» below them.
- «Минерализация воды» wraps to two lines on narrow phones; a shorter label («Вода, ppm») is an option.
- The `probe-pages` branch was emptied on 2026-11-02 (its old commits had raw server logs with users' IP addresses); delete it on GitHub. Future production checks commit only filtered results: site and usage numbers, no user requests.
