# Advice rules («Как сделать лучше»)

The advice under a rated brew is worked out on the server by rules. The engine is here
(`worker/src/advice.ts`); the rules are not — they live in a private repository and reach the server as data, so
nobody reads them in the app or in this code.

## The private repository

One file, `rules.json`, and a workflow that uploads it on every push to `main`:

```yaml
# .github/workflows/upload.yml in the private repository
name: Upload advice rules
on:
  push:
    branches: [main]
    paths: [rules.json]
  workflow_dispatch:
jobs:
  upload:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Upload
        run: |
          code=$(curl -s -o answer.json -w '%{http_code}' -X POST "$ADVICE_URL/advice/rules" \
            -H "Authorization: Bearer $ADVICE_TOKEN" -H 'Content-Type: application/json' --data-binary @rules.json)
          cat answer.json; echo
          test "$code" = 200
        env:
          ADVICE_URL: ${{ secrets.ADVICE_URL }}
          ADVICE_TOKEN: ${{ secrets.ADVICE_TOKEN }}
```

Secrets:

- `ADVICE_TOKEN` — a long random string (`openssl rand -hex 32`). The same value goes into this repository's
  secrets as `ADVICE_TOKEN`; the worker's deploy puts it on the server.
- `ADVICE_URL` (private repository only) — the worker's address, without a trailing slash.

A broken file is refused with the reason (the workflow fails and shows it); the old rules stay until a good one
arrives. Until the first upload the app does not show «Как сделать лучше» at all.

## The file

```json
{
  "version": "2026-12-02",
  "limit": 3,
  "rules": [
    {
      "id": "example",
      "topic": "grind",
      "weight": 10,
      "when": { "all": [ { "fact": "taste.acidity", "gte": 4 }, { "fact": "time", "lt": 150 } ] },
      "say": { "ru": "Пример совета ({time} с)", "en": "An example ({time} s)" },
      "why": { "ru": "Почему так", "en": "Why" }
    }
  ]
}
```

- `when` — `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`, or a fact test:
  `{ "fact": "...", <op>: value }` with `eq ne in nin gt gte lt lte between has exists`.
- The advice with the highest `weight` comes first; one per `topic`; at most `limit` (3 by default).
- `{fact}` in `say`/`why` puts the fact's value in the text (`{time}`, `{ratio}`, `{bestDelta.temp}`).
- `say.ru` is used when the person's language has no text.

### Facts

| fact | what |
| --- | --- |
| `method` | method id (`v60`, `chemex`, `aeropress`, `espresso`, …) |
| `rating` | 1–5 |
| `taste.acidity`, `taste.sweetness`, `taste.bitterness`, `taste.body` | 1–5 |
| `descriptors` | the chosen descriptors (a list: test with `has`) |
| `dose`, `water`, `ratio` | grams; `ratio` = water / dose |
| `temp`, `time` | °C (0 — cold), seconds |
| `grindValue`, `grindUnit` | the grinder's number and unit (`clicks`, `um`), when known |
| `ppm`, `tds`, `ey` | water TDS, cup TDS %, extraction % — when measured |
| `bean.process`, `bean.roastLevel`, `bean.country`, `bean.variety`, `bean.roastedDaysAgo` | the bean, when known |
| `brews` | earlier rated brews of this bean with this method |
| `best.*` | the best of them rated higher than this one: `rating ratio temp time grindValue` |
| `bestDelta.*` | how far this brew is from that best one (best − this): `rating ratio temp time grindValue` |

The app never sends notes, names or anything personal — only these numbers and words.

## Who pays

Three brews free per person (opening the same brew again, or a brew where no rule applies, costs nothing); then
the «Советы» subscription — 100 ⭐ every 30 days (Telegram Stars).
