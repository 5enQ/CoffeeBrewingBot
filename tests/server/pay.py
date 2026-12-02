"""Paid things against a local worker (after accounts.py, on the same server): the advice rules from the private
repository, three free brews then the lock, the subscription in Stars (invoice, the check before paying, the payment,
a renewal, a refund), support of the project and the patron's badge, /paysupport and /terms."""
import hashlib, json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from initdata import sign
FAILS = []
BASE = 'http://localhost:8799'
def post(path, body, headers=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', **(headers or {})})
    try: return json.loads(urllib.request.urlopen(req).read())
    except urllib.error.HTTPError as e: return {'status': e.code, **json.loads(e.read() or b'{}')}
def ok(c, m):
    print(('  ok   ' if c else '  FAIL ') + m)
    if not c: FAILS.append(m)
def fake(**kw): urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8798/control', data=json.dumps(kw).encode()))
def bodies(method=None): return [b for m, b in json.loads(urllib.request.urlopen('http://127.0.0.1:8798/bodies').read()) if method in (None, m)]
SECRET = hashlib.sha256(b'brewbook-webhook:123:TEST').hexdigest()[:48]
def tg(update):
    req = urllib.request.Request(BASE + '/tg', data=json.dumps(update).encode(), headers={'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': SECRET})
    return urllib.request.urlopen(req).status

P = sign(777, first_name='Пётр')
BREW = {'id': 'br1', 'method': 'v60', 'rating': 2, 'taste': {'acidity': 5, 'sweetness': 2, 'bitterness': 1, 'body': 2}, 'descriptors': [],
        'dose': 15, 'water': 240, 'temp': 92, 'time': 120}
RULES = {'version': 'test', 'rules': [
    {'id': 'sour', 'topic': 'grind', 'weight': 5, 'when': {'fact': 'taste.acidity', 'gte': 4}, 'say': {'ru': 'Кислит — смелите мельче', 'en': 'Sour — grind finer'}},
]}

# no rules yet: the app hides «Как сделать лучше»
me = post('/me', {'initData': P})
ok(me.get('advice') is False and me.get('trialLeft') == 3 and 'sub' not in me, f'no rules on the server: advice off, three free brews waiting {me.get("advice"), me.get("trialLeft")}')
ok(post('/advice', {'initData': P, 'brew': BREW}).get('status') == 404, 'asking without rules: «not ready»')

# the rules come only with the private repository's token, and a broken file is refused
ok(post('/advice/rules', RULES).get('status') == 403, 'rules without the token: refused')
ok(post('/advice/rules', RULES, {'Authorization': 'Bearer wrong'}).get('status') == 403, 'rules with a wrong token: refused')
bad = post('/advice/rules', {'rules': [{'id': 'x', 'when': {'fact': 'a', 'oops': 1}, 'say': {'ru': '…'}}]}, {'Authorization': 'Bearer test-advice'})
ok(bad.get('status') == 400 and 'oops' in bad.get('error', ''), f'a broken rules file is refused with the reason {bad}')
up = post('/advice/rules', RULES, {'Authorization': 'Bearer test-advice'})
ok(up.get('ok') and up.get('rules') == 1, f'the rules are taken {up}')
ok(post('/me', {'initData': P}).get('advice') is True, 'and the app is told advice is on')

# three brews free; the same brew again costs nothing; a brew with nothing to say costs nothing
a = post('/advice', {'initData': P, 'brew': BREW, 'lang': 'ru'})
ok([x['text'] for x in a.get('advice', [])] == ['Кислит — смелите мельче'] and a.get('trialLeft') == 2, f'the first free advice {a}')
ok(post('/advice', {'initData': P, 'brew': BREW}).get('trialLeft') == 2, 'the same brew again: still two left')
fine = post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br-fine', 'taste': {**BREW['taste'], 'acidity': 3}}})
ok(fine.get('advice') == [] and fine.get('trialLeft') == 2, 'nothing to advise: it costs nothing')
ok(post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br2'}, 'lang': 'en'})['advice'][0]['text'] == 'Sour — grind finer', 'in English for the app in English')
post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br3'}})
lk = post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br4'}})
ok(lk.get('locked') is True, f'the fourth brew: locked {lk}')
ok(post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br2'}}).get('advice'), 'a brew advised before opens again')
ok(post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'bad id'}}).get('status') == 400, 'a brew that does not read is refused')

# the subscription: the invoice, the check before paying, the payment
fake(widgets='unknown')
inv = post('/pay/invoice', {'initData': P, 'what': 'sub', 'lang': 'ru'})
cil = bodies('createInvoiceLink')
ok(inv.get('link', '').startswith('https://t.me/$invoice') and cil and cil[0]['currency'] == 'XTR' and cil[0]['prices'][0]['amount'] == 100
   and cil[0]['subscription_period'] == 2592000, f'the subscription invoice: 100 ⭐ every 30 days {cil[:1]}')
payload = cil[0]['payload']
ok(post('/pay/invoice', {'initData': P, 'what': 'sup', 'amount': 0}).get('status') == 400 and post('/pay/invoice', {'initData': P, 'what': 'sup', 'amount': 10001}).get('status') == 400,
   'support: 1 to 10 000 ⭐')
def precheck(frm, pl, amount, cur='XTR'):
    fake(widgets='unknown')
    tg({'pre_checkout_query': {'id': 'q1', 'from': {'id': frm}, 'currency': cur, 'total_amount': amount, 'invoice_payload': pl}})
    return bodies('answerPreCheckoutQuery')[0]
ok(precheck(777, payload, 100)['ok'] is True, 'the check before paying: our invoice, this person, our price — go')
ok(precheck(888, payload, 100)['ok'] is False, 'someone else paying this invoice: refused')
ok(precheck(777, payload, 50)['ok'] is False, 'another price: refused')
ok(precheck(777, payload, 100, 'USD')['ok'] is False, 'not Stars: refused')
ok(precheck(777, 'sub:nobody', 100)['ok'] is False, 'an invoice that is not ours: refused')

exp = int(time.time()) + 30 * 86400
def paid(frm, pl, amount, charge, exp_=None):
    fake(widgets='unknown')
    sp = {'currency': 'XTR', 'total_amount': amount, 'invoice_payload': pl, 'telegram_payment_charge_id': charge}
    if exp_: sp['subscription_expiration_date'] = exp_
    tg({'message': {'message_id': 1, 'chat': {'id': frm, 'type': 'private'}, 'from': {'id': frm}, 'successful_payment': sp}})
    return bodies('sendMessage')
said = paid(777, payload, 100, 'ch-sub-1', exp)
me = post('/me', {'initData': P})
ok(abs(me.get('sub', 0) - exp * 1000) < 1000, f'paid: subscribed until Telegram\'s date ({me.get("sub")})')
ok(said and 'Подписка «Советы» оформлена' in said[0]['text'], 'and the bot says so')
ok(post('/advice', {'initData': P, 'brew': {**BREW, 'id': 'br9'}}).get('advice'), 'with the subscription: advice on any brew')
said = paid(777, payload, 100, 'ch-sub-1', exp)
ok(not said, 'the same payment twice (Telegram retries): recorded once, no second message')
said = paid(777, payload, 100, 'ch-sub-2', exp + 30 * 86400)
ok(post('/me', {'initData': P}).get('sub', 0) // 1000 == exp + 30 * 86400 and not said, 'a renewal moves the end by a month, quietly')

# the owner sees the payments and can refund; a refunded renewal no longer counts
O = sign(111)
pays = post('/admin', {'initData': O, 'action': 'payments'}).get('payments', [])
ok(len(pays) == 2 and pays[0]['tg'] == '777', f'the owner sees the payments {[(p["charge"], p["amount"]) for p in pays]}')
fake(widgets='unknown')
rf = post('/admin', {'initData': O, 'action': 'refund', 'charge': 'ch-sub-2', 'tg': '777'})
ok(rf.get('ok') and bodies('refundStarPayment')[0] == {'user_id': 777, 'telegram_payment_charge_id': 'ch-sub-2'}, f'the owner refunds through Telegram {rf}')
ok(post('/me', {'initData': P}).get('sub', 0) // 1000 == exp, 'the refunded month is gone, the paid one stays')
ok(post('/admin', {'initData': P, 'action': 'payments'}).get('status') in (401, 403), 'nobody else sees payments')

# support: any amount; the badge by the largest single payment
S = sign(999, first_name='Мария')
post('/me', {'initData': S})
def support(amount, charge):
    fake(widgets='unknown')
    post('/pay/invoice', {'initData': S, 'what': 'sup', 'amount': amount})
    pl = bodies('createInvoiceLink')[0]['payload']
    ok(pl.endswith(f':{amount}') and bodies('createInvoiceLink')[0]['prices'][0]['amount'] == amount and 'subscription_period' not in bodies('createInvoiceLink')[0], f'support invoice for {amount} ⭐')
    return paid(999, pl, amount, charge)
said = support(300, 'ch-s1')
ok(post('/me', {'initData': S}).get('patron') == 300 and 'Спасибо' in said[0]['text'] and 'значок' not in said[0]['text'], '300 ⭐: thanks, no badge (under 500)')
said = support(300, 'ch-s2')
ok(post('/me', {'initData': S}).get('patron') == 300 and 'значок' not in said[0]['text'], '300 + 300: still no badge (one payment counts, not the sum)')
said = support(1000, 'ch-s3')
ok(post('/me', {'initData': S}).get('patron') == 1000 and 'серебряный' in said[0]['text'], f'1000 ⭐ at once: the silver patron {said[0]["text"]}')
said = support(500, 'ch-s4')
ok(post('/me', {'initData': S}).get('patron') == 1000 and 'значок' not in said[0]['text'], 'a smaller one later keeps the silver')
# the badge goes on the shared card like any achievement
cid = post('/cards', {'initData': S, 'card': {'name': 'Мария', 'theme': {'base': 'paper'}, 'ach': ['patron']}}).get('id')
card = json.loads(urllib.request.urlopen(f'{BASE}/cards/{cid}').read())['card']
ok(card.get('earned', {}).get('patron', {}).get('tier') == 'silver', f'the card shows the patron\'s silver {card.get("earned")}')
fake(widgets='unknown')
tg({'message': {'message_id': 2, 'chat': {'id': 999, 'type': 'private'}, 'from': {'id': 999}, 'refunded_payment': {'telegram_payment_charge_id': 'ch-s3'}}})
ok(post('/me', {'initData': S}).get('patron') == 500, 'Telegram refunds the 1000: the badge falls to bronze (the 500)')

# the commands Telegram asks a selling bot to answer; the message after /paysupport goes to the owner
fake(widgets='unknown')
tg({'message': {'message_id': 3, 'chat': {'id': 999, 'type': 'private'}, 'from': {'id': 999, 'language_code': 'ru'}, 'text': '/terms'}})
ok(any('Условия Brewbook' in m['text'] for m in bodies('sendMessage')), '/terms answers with the terms')
fake(widgets='unknown')
tg({'message': {'message_id': 4, 'chat': {'id': 999, 'type': 'private'}, 'from': {'id': 999, 'language_code': 'en'}, 'text': '/paysupport'}})
ok(any('A question about a payment' in m['text'] for m in bodies('sendMessage')), '/paysupport explains what to do, in the person\'s language')
fake(widgets='unknown')
tg({'message': {'message_id': 5, 'chat': {'id': 999, 'type': 'private'}, 'from': {'id': 999, 'language_code': 'en'}, 'text': 'Paid but no badge'}})
ok(any('Passed on to the developer' in m['text'] for m in bodies('sendMessage')), 'the next message goes to the developer, and the person is told')
fake(widgets='unknown')
tg({'message': {'message_id': 6, 'chat': {'id': 999, 'type': 'private'}, 'from': {'id': 999}, 'text': 'hello'}})
ok(not bodies('sendMessage'), 'other messages to the bot: no answer')

print('\nall checks passed' if not FAILS else f'\n{len(FAILS)} check(s) failed')
sys.exit(1 if FAILS else 0)
