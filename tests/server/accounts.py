"""Accounts API against a local worker (tests/server/run.sh starts it): counting, deletions, cards, forgery attempts, diamond numbers."""
import json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from initdata import sign
FAILS = []
def post(path, body):
    req = urllib.request.Request('http://localhost:8799' + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    try: return json.loads(urllib.request.urlopen(req).read())
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
def get(path): return json.loads(urllib.request.urlopen('http://localhost:8799' + path).read())
DAY = 86400000; T0 = int(time.time() * 1000) - 300 * DAY
def ok(c, m):
    print(('  ok   ' if c else '  FAIL ') + m)
    if not c: FAILS.append(m)
A, B = sign(111), sign(222)
me = post('/me', {'initData': A}); ok(me.get('account') and me['methods'] == {}, f'account created {me.get("account")}')
again = post('/me', {'initData': A}); ok(again['account'] == me['account'], 'same Telegram user → same account')
hist = [{'id': f'v{i}', 'm': 'v60', 'w': 250, 't': T0 + i * DAY} for i in range(120)] + [{'id': f'x{i}', 'm': 'v60', 'w': 250, 't': T0 + 5 * DAY + i} for i in range(10)]
s = post('/brews', {'initData': A, 'brews': hist}); ok(s['methods'].get('v60') == 130, f'history import, no daily cap: {s["methods"]}')
s = post('/brews', {'initData': A, 'brews': [], 'removed': ['v0', 'v1']}); ok(s['methods']['v60'] == 128, 'deleted brews stop counting')
s = post('/brews', {'initData': A, 'brews': [{'id': 'bad id!', 'm': 'v60', 'w': 1, 't': T0}]}); ok(s['methods']['v60'] == 128, 'malformed brews are ignored')
fake = {'name': 'Аня', 'theme': {'ach': 'method:v60'}, 'ach': ['method:v60', 'method:espresso', 'liters'],
        'badges': [{'kind': 'achieve', 'title': 'Эспрессо · 1000 заварок', 'detail': 'Объёмный'}, {'kind': 'sca', 'title': 'SCA Brewing'}],
        'earned': {'method:espresso': {'tier': 'volume', 'at': 1000}}, 'no': 1}
cid = post('/cards', {'initData': A, 'card': fake})['id']
c = get(f'/cards/{cid}')['card']
ok(c['earned'] == {'method:v60': {'tier': 'silver', 'at': 100}, 'liters': {'tier': 'bronze', 'at': 10}}, f'server fills levels from its count only (30 L → liters bronze): {c["earned"]}')
ok(c['ach'] == ['method:v60', 'liters'] and [b['title'] for b in c['badges']] == ['SCA Brewing'], 'the fake espresso achievement and the hand-written achievement badge are dropped')
ok('no' not in c, 'no diamond number without 1000 liters')
fake2 = {'name': 'Боб', 'theme': {'ach': 'liters'}, 'ach': []}
cid2 = post('/cards', {'initData': B, 'card': fake2})['id']
ok(get(f'/cards/{cid2}')['card']['theme'] == {'base': 'paper'}, 'diamond background without the liters → default background')
big = [{'id': f'b{i}', 'm': 'batch', 'w': 3000, 't': T0 + (i // 2) * DAY + i} for i in range(400)]
sb = post('/brews', {'initData': B, 'brews': big}); ok(sb['liters'] >= 1000 and sb.get('diamondNo') == 1, f'1000 liters → diamond № {sb.get("diamondNo")} ({sb["liters"]} L)')
c2 = get(f'/cards/{cid2}')['card']; ok(c2['theme'] == {'ach': 'liters'} and c2.get('no') == 1 and c2['earned']['liters']['tier'] == 'diamond', 'diamond card with the server number')
sa = post('/brews', {'initData': A, 'brews': [{'id': f'a{i}', 'm': 'batch', 'w': 3000, 't': T0 + (i // 2) * DAY + i} for i in range(400)]})
ok(sa.get('diamondNo') == 0 and {'dev', 'tester'} <= set(sa['grants']), f'the owner is a tester automatically: diamond № {sa.get("diamondNo")}, grants {sa.get("grants")}')
E = sign(555)
se = post('/brews', {'initData': E, 'brews': [{'id': f'e{i}', 'm': 'batch', 'w': 3000, 't': T0 + (i // 2) * DAY + i} for i in range(400)]})
ok(se.get('diamondNo') == 2, f'the next real person → № {se.get("diamondNo")} (the owner did not take a number)')
ok(post('/brews', {'initData': B, 'brews': []}).get('diamondNo') == 1, 'the number never changes')
ok(post('/me', {'initData': 'forged'}).get('status') == 401, 'forged Telegram data is rejected')

# developers' background: only the owner (111) gives it
C = sign(333)
cid3 = post('/cards', {'initData': C, 'card': {'name': 'Разраб', 'theme': {'special': 'dev'}, 'ach': [], 'granted': ['dev']}})['id']
ok(get(f'/cards/{cid3}')['card']['theme'] == {'base': 'paper'}, 'a self-declared developers background is not shown')
ok(post('/admin', {'initData': C, 'action': 'grant', 'tg': '333', 'what': 'dev'}).get('status') == 403, 'a non-owner cannot give it')
g = post('/admin', {'initData': A, 'action': 'grant', 'tg': '333', 'what': 'dev'})
ok(any(x['tg'] == '333' and 'dev' in x['grants'] for x in g.get('grants', [])), 'the owner gives it by Telegram id')
c3 = get(f'/cards/{cid3}')['card']; ok(c3['theme'] == {'special': 'dev'} and c3['granted'] == ['dev'], 'then the card shows it')
ok('dev' in post('/me', {'initData': C})['grants'], 'the person sees it in their numbers')
ok('tester' not in post('/me', {'initData': C})['grants'], 'grants are separate: dev does not give tester')
tc = post('/cards', {'initData': C, 'card': {'name': 'Т', 'theme': {'ach': 'method:v60', 'tier': 'volume'}, 'ach': []}})['id']
ok(get(f'/cards/{tc}')['card']['theme'] == {'base': 'paper'}, 'without tester a chosen level is ignored')
post('/admin', {'initData': A, 'action': 'grant', 'tg': '333', 'what': 'tester'})
t1 = get(f'/cards/{tc}')['card']
ok(t1['theme'] == {'ach': 'method:v60'} and t1['earned']['method:v60'] == {'tier': 'volume', 'at': 1000}, f'a tester shows any level: {t1["earned"]}')
oc = post('/cards', {'initData': A, 'card': {'name': 'Владелец', 'theme': {'ach': 'liters', 'tier': 'diamond'}, 'ach': []}})['id']
o1 = get(f'/cards/{oc}')['card']; ok(o1.get('no') == 0 and o1['earned']['liters']['tier'] == 'diamond', 'owner test diamond shows № 0')
ok(post('/admin', {'initData': A, 'action': 'grant', 'tg': '333', 'what': 'gold-forever'}).get('status') == 400, 'unknown special backgrounds are refused')
# one card per person: put the developers card back, then take the grant away
post('/cards', {'initData': C, 'card': {'name': 'Разраб', 'theme': {'special': 'dev'}, 'ach': []}})
ok(get(f'/cards/{cid3}')['card']['theme'] == {'special': 'dev'}, 'the same link shows the updated card')
# the card as a widget in the chat with the bot (cardwidget.ts): the server picks the background from the verified card
view = {'n': 'Разраб', 'u': 'dev', 'b': [['SCA', '2025', 'o']], 's': [['Кофемолка', 'C40']], 'l': 'https://t.me/brewbook_bot/app?startapp=pabc'}
ok(post('/cards/widget', {'initData': C, 'view': 'x'}).get('status') == 400, 'the card widget needs what it shows')
w = post('/cards/widget', {'initData': C, 'view': view, 'lang': 'en'})
ok(w.get('ok') is False and w.get('reason') not in ('glass', 'no card', 'no chat'), f'a developers card goes to Telegram (refused here: no real bot) {w}')
# Telegram refuses widgets (production since 2026-11-13): the server remembers, the app hides the live cards,
# nothing more goes to Telegram until the daily try; let through again — all comes back
def fake(**kw):
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8798/control', data=json.dumps(kw).encode()))
def calls(): return json.loads(urllib.request.urlopen('http://127.0.0.1:8798/calls').read())
fake(widgets='refuse')
w = post('/cards/widget', {'initData': C, 'view': view})
ok(w.get('reason') == 'widgets' and post('/me', {'initData': C}).get('widgets') is False, f'Telegram refuses widgets: the card says so, the app is told to hide them {w}')
fake(widgets='refuse')
w = post('/cards/widget', {'initData': C, 'view': view})
ok(w.get('reason') == 'widgets' and not calls(), f'and the next try does not even go to Telegram {calls()}')
pr = post('/admin', {'initData': A, 'action': 'widgets'})
ok(pr.get('tried') and pr.get('off') is True, f'the owner\'s check: still refused {pr}')
fake(widgets='allow')
pr = post('/admin', {'initData': A, 'action': 'widgets'})
ok(pr.get('off') is False and calls() == ['sendWidget', 'deleteMessage'], f'let through: the test widget goes and is deleted at once {pr} {calls()}')
ok(post('/me', {'initData': C}).get('widgets') is True, 'and the app shows the live cards again')
ok(post('/cards/widget', {'initData': C, 'view': view}).get('ok') is True, 'a card goes again')
fake(widgets='unknown')
post('/cards', {'initData': A, 'card': {'name': 'Владелец', 'theme': {'ach': 'liters', 'tier': 'gold'}, 'ach': []}, 'view': view})
ok(post('/cards/widget', {'initData': A, 'view': view}).get('reason') == 'glass', 'the glass of coffee (500 L) is not sent as a widget')
post('/cards', {'initData': A, 'card': {'name': 'Владелец', 'theme': {'ach': 'liters', 'tier': 'diamond'}, 'ach': []}})
post('/admin', {'initData': A, 'action': 'revoke', 'tg': '333', 'what': 'dev'})
ok(get(f'/cards/{cid3}')['card']['theme'] == {'base': 'paper'}, 'taken away → the card falls back to the default')
ok('tester' in post('/me', {'initData': C})['grants'], 'taking dev away keeps the separate tester grant')

# testers' background and the owner's notes
ok('beta' in sa['grants'], 'the owner has the testers background too')
g = post('/admin', {'initData': A, 'action': 'grant', 'tg': '444', 'what': 'beta'})
p444 = next((x for x in g.get('grants', []) if x['tg'] == '444'), None)
ok(p444 and p444['grants'] == [] and p444.get('offers') == {'beta': 'pending'} and not p444.get('username'), f'the tester role is offered, not given, to someone who never opened the app ({p444})')
g = post('/admin', {'initData': A, 'action': 'note', 'tg': '444', 'note': '  Аня,   бариста из Kojo ', 'username': '@anya_tests'})
p444 = next(x for x in g['grants'] if x['tg'] == '444')
ok(p444.get('note') == 'Аня, бариста из Kojo' and p444.get('username') == 'anya_tests', f'the owner signs a person and adds their @username ({p444})')
ok(post('/admin', {'initData': C, 'action': 'note', 'tg': '444', 'note': 'x'}).get('status') == 403, 'only the owner signs people')
D = sign(444, username='anya_real', first_name='Анна')
m444 = post('/me', {'initData': D})
ok('beta' not in m444['grants'] and m444.get('invites') == ['beta'], f'the person sees the offer, the role is not theirs yet ({m444.get("invites")})')
ok(post('/invite', {'initData': D, 'what': 'dev', 'answer': 'accept'}).get('status') == 404, 'only an offered role can be taken')
r444 = post('/invite', {'initData': D, 'what': 'beta', 'answer': 'decline'})
ok('beta' not in r444['grants'] and r444.get('invites') == [], 'declining leaves the role out')
p444 = next(x for x in post('/admin', {'initData': A, 'action': 'list'})['grants'] if x['tg'] == '444')
ok(p444.get('offers') == {'beta': 'declined'}, f'the owner sees that the person declined ({p444.get("offers")})')
ok(post('/invite', {'initData': D, 'what': 'beta', 'answer': 'accept'}).get('status') == 404, 'a declined offer cannot be taken later without a new one')
post('/admin', {'initData': A, 'action': 'grant', 'tg': '444', 'what': 'beta'})
r444 = post('/invite', {'initData': D, 'what': 'beta', 'answer': 'accept'})
ok('beta' in r444['grants'] and r444.get('invites') == [], 'offered again and accepted: the role is theirs')
p444 = next(x for x in post('/admin', {'initData': A, 'action': 'list'})['grants'] if x['tg'] == '444')
ok(p444['grants'] == ['beta'] and p444.get('offers') == {}, f'the owner sees the role ({p444})')
ok('beta' in post('/me', {'initData': D})['grants'], 'the tester sees the background in their numbers')
p444 = next(x for x in post('/admin', {'initData': A, 'action': 'list'})['grants'] if x['tg'] == '444')
ok(p444.get('username') == 'anya_real' and p444.get('name') == 'Анна' and p444.get('note') == 'Аня, бариста из Kojo', f'opening the app fills the real @username and name, the note stays ({p444})')
cid4 = post('/cards', {'initData': D, 'card': {'name': 'Аня', 'theme': {'special': 'beta'}, 'ach': [], 'granted': ['beta']}})['id']
ok(get(f'/cards/{cid4}')['card']['theme'] == {'special': 'beta'}, 'the testers card is shown')
g = post('/admin', {'initData': A, 'action': 'revoke', 'tg': '444', 'what': 'beta'})
ok(any(x['tg'] == '444' and x['grants'] == [] for x in g['grants']), 'a signed person stays in the list after their grants are taken away')
ok(post('/admin', {'initData': C, 'action': 'forget', 'tg': '444'}).get('status') == 403, 'only the owner removes people from the list')
g = post('/admin', {'initData': A, 'action': 'forget', 'tg': '444'})
ok(not any(x['tg'] == '444' for x in g['grants']), 'the owner removes a person from the list')
ok(get(f'/cards/{cid4}').get('card') is not None, 'their card stays (only grants and the note are gone)')

# rare lots: one brew of a Japanese pack opens its picture; unknown tags are dropped; a claimed picture without the brew is refused
F = sign(555); now = int(time.time() * 1000)
cf = post('/cards', {'initData': F, 'card': {'name': 'Ф', 'theme': {'rare': 'japan'}, 'ach': [], 'granted': ['japan']}})['id']
ok(get(f'/cards/{cf}')['card']['theme'] == {'base': 'paper'}, 'a rare picture without the brew is not shown')
sf = post('/brews', {'initData': F, 'brews': [{'id': 'f1', 'm': 'v60', 'w': 250, 't': now, 'x': 'japan,gold-forever'}]})
ok(sf.get('rare') == ['japan'], f'one brew of a Japanese pack counts, unknown tags dropped: {sf.get("rare")}')
post('/cards', {'initData': F, 'card': {'name': 'Ф', 'theme': {'rare': 'japan'}, 'ach': [], 'granted': ['japan']}})
cj = get(f'/cards/{cf}')['card']; ok(cj['theme'] == {'rare': 'japan'} and 'japan' in cj.get('granted', []), f'then the card shows it: {cj["theme"]}')
post('/cards', {'initData': F, 'card': {'name': 'Ф', 'theme': {'rare': 'liberica'}, 'ach': [], 'granted': ['liberica']}})
ok(get(f'/cards/{cf}')['card']['theme'] == {'base': 'paper'}, 'another rare picture stays closed')
sf = post('/brews', {'initData': F, 'brews': [{'id': 'f1', 'm': 'v60', 'w': 250, 't': now}]})
ok(sf.get('rare') == [], 'the pack edited to a plain lot: the brew no longer opens it')
# the lighthouse is given by the owner
ok(post('/admin', {'initData': A, 'action': 'grant', 'tg': '555', 'what': 'lighthouse'}).get('grants') is not None, 'the owner gives the lighthouse')
post('/cards', {'initData': F, 'card': {'name': 'Ф', 'theme': {'special': 'lighthouse'}, 'ach': [], 'granted': ['lighthouse']}})
ok(get(f'/cards/{cf}')['card']['theme'] == {'special': 'lighthouse'}, 'the lighthouse card is shown')

# metrics: counts only, the owner's own use left out
G = sign(666)
ok(post('/track', {'initData': 'forged', 'events': {'timer.start': 1}}).get('status') == 401, 'counters need a signed Telegram user')
ok(post('/track', {'initData': G, 'events': {'timer.start': 3, 'timer.skip': 1000, 'who.am.i': 5, 'brew.manual': -4}}).get('counted') == 2, 'only known counters, positive ones')
post('/track', {'initData': A, 'events': {'timer.start': 7}})
post('/brews', {'initData': G, 'brews': [{'id': 'g1', 'm': 'drip', 'w': 160, 't': int(time.time() * 1000)}]})
ok(post('/admin', {'initData': G, 'action': 'metrics'}).get('status') == 403, 'only the owner sees the metrics')
mx = post('/admin', {'initData': A, 'action': 'metrics'})
ok(mx['features'].get('timer.start') == 3 and mx['features'].get('timer.skip') == 50, f'counters add up, capped per report, the owner not counted: {mx["features"]}')
ok('who.am.i' not in mx['features'], 'unknown names are not kept')
drip = next((x for x in mx['brews']['methods'] if x['id'] == 'drip'), None)
ok(drip and drip['d30'] >= 1, f'brews by method: {mx["brews"]["methods"][:3]}')
ok(mx['users']['seen1'] >= 2 and mx['days'][-1]['active'] >= 2 and mx['users']['brewing7'] >= 1, f'people today: {mx["users"]}, {mx["days"][-1]}')
post('/brews', {'initData': A, 'brews': [{'id': f'ad{i}', 'm': 'drip', 'w': 160, 't': int(time.time() * 1000) - i} for i in range(5)]})
mx2 = post('/admin', {'initData': A, 'action': 'metrics'})
ok(next(x for x in mx2['brews']['methods'] if x['id'] == 'drip')['d30'] == drip['d30'], "the owner's own brews are left out")
txt = json.dumps(mx)
ok('"666"' not in txt and '"111"' not in txt and 'account' not in txt, 'no Telegram ids or accounts in the metrics')

# «Стакан» for 500 liters
E = sign(557)
hist = [{'id': f'w{i}', 'm': 'batch', 'w': 3000, 't': T0 + (i // 2) * DAY + (i % 2) * 3600_000} for i in range(170)]
se = post('/brews', {'initData': E, 'brews': hist})
ok(500 <= se['liters'] < 1000, f'500+ liters counted ({se["liters"]})')
cid5 = post('/cards', {'initData': E, 'card': {'name': 'Стакан', 'theme': {'ach': 'liters', 'tier': 'gold'}, 'ach': []}})['id']
c5 = get(f'/cards/{cid5}')['card']
ok(c5['theme'] == {'ach': 'liters'} and c5['earned']['liters']['tier'] == 'gold' and 'no' not in c5, f'500 L: the glass background is shown, no diamond number ({c5["earned"]})')
cid6 = post('/cards', {'initData': E, 'card': {'name': 'Стакан', 'theme': {'ach': 'liters', 'tier': 'diamond'}, 'ach': []}})['id']
ok(get(f'/cards/{cid6}')['card']['theme'] == {'base': 'paper'}, 'a level above the one earned is refused')

# testers: the checklist, answers, reports
post('/admin', {'initData': A, 'action': 'grant', 'tg': '444', 'what': 'beta'})
post('/invite', {'initData': D, 'what': 'beta', 'answer': 'accept'})
post('/admin', {'initData': A, 'action': 'note', 'tg': '444', 'note': 'Аня, бариста из Kojo'})
ok(post('/tester', {'initData': C, 'action': 'checks'}).get('status') == 403, 'the tester panel needs the testers grant')
g = post('/admin', {'initData': A, 'action': 'check_add', 'note': 'Колд брю: бот пишет, когда время вышло'})
post('/admin', {'initData': A, 'action': 'check_add', 'note': 'Замки кофе/воды/пропорции'})
ok([c['text'] for c in g.get('checks', [])] == ['Колд брю: бот пишет, когда время вышло'], 'the owner adds an item to check')
ch = post('/tester', {'initData': D, 'action': 'checks'})['checks']
ok(len(ch) == 2 and ch[0].get('mine') is None and 'answers' not in ch[0], 'the tester sees the list without others\' answers')
r = post('/tester', {'initData': D, 'action': 'answer', 'item': ch[0]['id'], 'state': 'ok', 'context': 'Приложение: 1.3.4'})
ok(r['checks'][0]['mine'] == 'ok' and r['checks'][0]['ok'] == 1, 'the tester marks it as working')
r = post('/tester', {'initData': D, 'action': 'answer', 'item': ch[1]['id'], 'state': 'bug', 'text': 'Замок воды не держится после перезапуска'})
ok(r['checks'][1]['mine'] == 'bug' and r['checks'][1]['bug'] == 1, 'and reports a problem on another')
oc = post('/admin', {'initData': A, 'action': 'list'})['checks']
ok(oc[1]['answers'][0]['note'] == 'Замок воды не держится после перезапуска' and oc[1]['answers'][0]['who'] == 'Аня, бариста из Kojo', f'the owner sees who answered what ({oc[1]["answers"]})')
ok(post('/tester', {'initData': D, 'action': 'report', 'text': ''}).get('status') == 400, 'an empty report is refused')
rep = post('/tester', {'initData': D, 'action': 'report', 'text': 'Падает экран', 'image': 'data:image/png;base64,iVBORw0KGgo='})
ok(rep.get('status') == 502, 'a report goes to the owner through the bot (refused here: fake token)')
# the bot webhook (button «Передать на исправление»): only Telegram with the derived secret gets in
import hashlib
def tg(update, secret):
    req = urllib.request.Request('http://localhost:8799/tg', data=json.dumps(update).encode(), headers={'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret})
    try: return urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e: return e.code
SECRET = hashlib.sha256(b'brewbook-webhook:123:TEST').hexdigest()[:48]
ok(tg({'callback_query': {'id': '1', 'data': 'fix:x', 'from': {'id': 111}}}, 'wrong') == 403, 'the webhook refuses calls without the secret')
ok(tg({'callback_query': {'id': '1', 'data': 'fix:x', 'from': {'id': 111}}}, SECRET) == 200, 'the webhook takes Telegram button presses (no GitHub token here: answered with an error, nothing created)')
ok(tg({'callback_query': {'id': '2', 'data': 'fix:x', 'from': {'id': 999}}}, SECRET) == 200, 'a press from someone who is not the owner is ignored')

g = post('/admin', {'initData': A, 'action': 'check_remove', 'what': ch[0]['id']})
ok(len(g['checks']) == 1, 'the owner removes an item')
g = post('/admin', {'initData': A, 'action': 'check_clear'})
ok(g['checks'] == [], 'and clears the list for the next version')
n = 0
for _ in range(32):
    if post('/tester', {'initData': D, 'action': 'report', 'text': 'спам'}).get('status') == 429: break
    n += 1
ok(n < 32, f'reports are capped per day ({n} more went through)')

# a new version: testers who took the invitation get the bot's message with what changed; they can turn it off
# (a button under the message, or the panel) and leave testing
VER = json.loads(urllib.request.urlopen('http://localhost:8799/version').read())['version']
def sent(): return json.loads(urllib.request.urlopen('http://127.0.0.1:8798/sent').read())
fake(widgets='unknown')
an = post('/admin', {'initData': A, 'action': 'announce'})
to = [m for m in sent() if m['chat_id'] == 444]
ok(an.get('version') == VER and an.get('sent', 0) >= 1 and len(to) == 1, f'the owner sends the notes of {VER} again: the tester gets them {an}')
ok(to and f'v{VER}' in to[0]['text'] and 'Вышла новая версия' in to[0]['text'] and to[0]['parse_mode'] == 'HTML'
   and to[0]['reply_markup']['inline_keyboard'][1][0]['callback_data'] == 'notes:off', 'in the tester\'s language, with the version, a way into the app and «Не присылать»')
ok(not [m for m in sent() if m['chat_id'] in (111, 222, 333)], 'nobody else gets them: not the owner, not people without the role')
ok(post('/tester', {'initData': D, 'action': 'checks'}).get('notes') is True, 'the panel shows the messages are on')
ok(tg({'callback_query': {'id': '3', 'data': 'notes:off', 'from': {'id': 444}}}, SECRET) == 200
   and post('/tester', {'initData': D, 'action': 'checks'}).get('notes') is False, '«Не присылать» under the message turns them off')
fake(widgets='unknown'); post('/admin', {'initData': A, 'action': 'announce'})
ok(not [m for m in sent() if m['chat_id'] == 444], 'turned off: the next version does not come')
ok(post('/tester', {'initData': D, 'action': 'notes', 'on': True}).get('notes') is True, 'the panel turns them back on')
post('/me', {'initData': D, 'lang': 'en'})
fake(widgets='unknown'); post('/admin', {'initData': A, 'action': 'announce'})
to = [m for m in sent() if m['chat_id'] == 444]
ok(to and 'A new version of Brewbook' in to[0]['text'], 'the app in English: the message in English')
ok(post('/tester', {'initData': A, 'action': 'leave'}).get('status') == 400, 'the owner cannot leave testing')
left = post('/tester', {'initData': D, 'action': 'leave'})
ok('beta' not in left.get('grants', ['beta']) and post('/tester', {'initData': D, 'action': 'checks'}).get('status') == 403, 'the tester leaves: the role and the panel go')
gl = [g for g in post('/admin', {'initData': A, 'action': 'list'})['grants'] if g['tg'] == '444']
ok(gl and gl[0]['offers'].get('beta') == 'declined', f'the owner sees them among those who declined, and may invite again ({gl})')
fake(widgets='unknown'); post('/admin', {'initData': A, 'action': 'announce'})
ok(not [m for m in sent() if m['chat_id'] == 444], 'and no more news of versions')

# bot reminders
LINK = 'https://t.me/CoffeeBrewingBot?startapp=timer'
now = int(time.time() * 1000)
ok(post('/reminders', {'initData': A, 'at': now + 3600_000, 'title': 'Колд брю', 'link': LINK}).get('ok') is True, 'reminder scheduled')
ok(post('/reminders', {'initData': A, 'at': now + 73 * 3600_000, 'title': 'x', 'link': LINK}).get('status') == 400, 'more than 72 h ahead is refused')
ok(post('/reminders', {'initData': A, 'at': now + 5000, 'title': 'x', 'link': LINK}).get('status') == 400, 'less than 30 s ahead is refused')
ok(post('/reminders', {'initData': A, 'at': now + 3600_000, 'title': 'x', 'link': 'https://evil.example/?startapp=timer'}).get('status') == 400, 'only a t.me timer link is accepted')
ok(post('/reminders', {'initData': 'forged', 'at': now + 3600_000, 'link': LINK}).get('status') == 401, 'unsigned requests are refused')
st = post('/reminders', {'initData': A, 'status': True})
ok(st.get('pending') and st['pending']['title'] == 'Колд брю' and st['last']['state'] == 'scheduled', f'status shows the pending reminder ({st})')
ok(post('/reminders', {'initData': A, 'at': now + 3600_000, 'title': 'Cold brew', 'link': LINK, 'lang': 'en'}).get('ok') is True, 'a reminder in English is scheduled too (the language is kept with it)')
ok(post('/reminders', {'initData': A, 'cancel': True}).get('ok') is True, 'reminder cancelled')
st = post('/reminders', {'initData': A, 'status': True})
ok(st.get('pending') is None and st['last']['state'] == 'cancelled', 'status after cancel: nothing pending, last one cancelled')
t = post('/reminders', {'initData': A, 'test': True, 'link': LINK})
ok(t.get('ok') is False and t.get('error'), f'a test message reports Telegram\'s answer (fake token here: {t.get("error")})')
# the cold brew card in the chat: its buttons come back to the webhook as widget queries
import hashlib
SECRET = hashlib.sha256(b'brewbook-webhook:123:TEST').hexdigest()[:48]
def hook(update):
    req = urllib.request.Request('http://localhost:8799/tg', data=json.dumps(update).encode(), headers={'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': SECRET})
    return urllib.request.urlopen(req).status
end = now + 12 * 3600_000
card = {'brew': 'cb1', 'start': now - 60_000, 'recipe': '60 г → 1 л', 'bean': 'Эфиопия Гуджи', 'look': 'light'}
ok(post('/reminders', {'initData': A, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': card}).get('ok') is True, 'a cold brew reminder with the card in the chat')
ok(post('/reminders', {'initData': A, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': {**card, 'brew': 'bad id!'}}).get('ok') is True, 'a bad card is left out, the reminder still set')
post('/reminders', {'initData': A, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': card})
ok(post('/reminders', {'initData': A, 'look': 'dark'}).get('ok') is True, 'the app\'s new look repaints the card')
# cold brew while Telegram refuses widgets: the reminder is set, the card tried once, then not at all
fake(widgets='refuse')
r1 = post('/reminders', {'initData': B, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': {**card, 'brew': 'cb2'}})
first = calls(); fake(widgets='refuse')
r2 = post('/reminders', {'initData': B, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': {**card, 'brew': 'cb3'}})
ok(r1.get('ok') is True and r2.get('ok') is True and first.count('sendWidget') == 1 and 'sendWidget' not in calls(),
   f'cold brew: refused widgets leave the reminder alone, the card is not tried again ({first} then {calls()})')
fake(widgets='allow'); post('/admin', {'initData': A, 'action': 'widgets'}); fake(widgets='unknown')
ok(post('/reminders', {'initData': B, 'look': 'phosphor'}).get('ok') is False, 'no card — nothing to repaint')
ok(hook({'update_id': 1, 'widget_query': {'id': 'q1', 'from': {'id': 111}, 'data': 'h'}}) == 200, 'a card button reaches the webhook')
st = post('/reminders', {'initData': A, 'status': True})
ok(st.get('pending') and abs(st['pending']['at'] - (end + 3600_000)) < 2000, f'«+1 час» moves the reminder an hour on ({st.get("pending")})')
ok(hook({'update_id': 2, 'widget_query': {'id': 'q2', 'from': {'id': 111}, 'data': 'd'}}) == 200, 'the «Процедить» button reaches the webhook')
st = post('/reminders', {'initData': A, 'status': True})
ok(st.get('pending') is None and st['last']['state'] == 'strained', f'«Процедить» ends it: no reminder, the brew strained ({st.get("last")})')
hook({'update_id': 3, 'widget_query': {'id': 'q3', 'from': {'id': 111}, 'data': 'h'}})
st = post('/reminders', {'initData': A, 'status': True})
ok(st.get('pending') is None, 'a strained card does not start again')
ok(hook({'update_id': 4, 'widget_query': {'id': 'q4', 'from': {'id': 999999}, 'data': 'h'}}) == 200, 'a stranger’s tap is answered and ignored')
post('/reminders', {'initData': A, 'at': end, 'title': 'Колд брю', 'link': LINK, 'card': {**card, 'brew': 'cb2'}})
ok(post('/reminders', {'initData': A, 'cancel': 'pause'}).get('ok') is True and post('/reminders', {'initData': A, 'status': True}).get('pending') is None, 'pausing the timer pauses the reminder')
post('/reminders', {'initData': A, 'cancel': 'finish'})
try:
    bad = hook({'update_id': 5, 'widget_query': {'id': 'q5', 'from': {'id': 111}, 'data': 'h'}})
except urllib.error.HTTPError as e:
    bad = e.code
ok(bad == 200 and post('/reminders', {'initData': A, 'status': True}).get('pending') is None, 'a card of a brew already written down ignores its buttons')
# a real one fires: the local token is fake, so Telegram refuses — the log shows the alarm ran
ok(post('/reminders', {'initData': B, 'at': int(time.time() * 1000) + 31_000, 'title': 'Колд брю', 'link': LINK}).get('ok') is True, 'short reminder scheduled')
st = None
for _ in range(25):
    time.sleep(2)
    st = post('/reminders', {'initData': B, 'status': True})
    if st.get('last', {}).get('state') != 'scheduled': break
ok(st.get('pending') is None and st['last']['state'] in ('sent', 'failed'), f'the alarm tries to send the bot message when the time comes ({st["last"]["state"]})')
ok(st['last']['state'] == 'failed' and st['last']['detail'], f'the result is kept with Telegram\'s reason (fake token here: {st["last"]["detail"]})')

# scanned codes that are not a roaster's shop: no site is queued, the owner never sees a private link
import urllib.parse
q = lambda u: get('/lookup?url=' + urllib.parse.quote(u, safe=''))
for u in ['https://qr.nspk.ru/AD1000?sum=45000', 'https://docs.google.com/document/d/secret/edit', 'https://instagram.com/roaster']:
    ok(q(u) == {'source': 'none'}, f'a payment, document or social link gets nothing and is not queued ({u.split("/")[2]})')
r = q('https://new-roaster.example/coffee/kenya?utm=1&token=abc')
ok(r.get('pending') is True, f'a new shop is queued for approval ({r})')
hosts = {x['host']: x for x in post('/admin', {'initData': A, 'action': 'list'})['sites']}
ok(not ({'qr.nspk.ru', 'docs.google.com', 'instagram.com'} & set(hosts)), 'no payment, document or social site in the owner\'s list')
ok(hosts.get('new-roaster.example', {}).get('sample') == 'https://new-roaster.example/coffee/kenya', f'the owner sees the page without its query ({hosts.get("new-roaster.example", {}).get("sample")})')

print('\n' + (f'{len(FAILS)} check(s) failed' if FAILS else 'all checks passed'))
sys.exit(1 if FAILS else 0)
