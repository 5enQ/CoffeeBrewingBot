"""A stand-in for the Bot API's widget calls (the worker's TG_API in tests/server/run.sh).

sendMessage (the release notes to testers) is taken, GET /sent lists what it got; Stars calls (createInvoiceLink,
answerPreCheckoutQuery, refundStarPayment) are taken too, GET /bodies lists every call with its body.
Everything else answers as Telegram does to a fake token (401), except sendWidget, which follows /control:
  'unknown' (the default) — 401 like the rest; 'refuse' — 400 INPUT_MEDIA_WIDGET_NOT_ALLOWED, as production does since
  2026-11-13; 'allow' — a sent widget. GET /calls lists the methods called, so a test can see what reached Telegram.
"""
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

state = {'widgets': 'unknown', 'calls': [], 'sent': [], 'bodies': [], 'msg': 100}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, code, body):
        b = json.dumps(body).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        if self.path == '/calls': return self.send(200, state['calls'])
        if self.path == '/sent': return self.send(200, state['sent'])
        if self.path == '/bodies': return self.send(200, state['bodies'])
        self.send(404, {})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if self.path == '/control':
            state.update(json.loads(body or b'{}')); state['calls'] = []; state['sent'] = []; state['bodies'] = []
            return self.send(200, {'ok': True})
        method = self.path.rsplit('/', 1)[-1]
        state['calls'].append(method)
        state['bodies'].append([method, json.loads(body or b'{}')])
        # Stars: invoices, the answer before paying, refunds — all taken
        if method == 'createInvoiceLink': return self.send(200, {'ok': True, 'result': 'https://t.me/$invoice-' + str(len(state['bodies']))})
        if method in ('answerPreCheckoutQuery', 'refundStarPayment'): return self.send(200, {'ok': True, 'result': True})
        if method == 'sendMessage':
            state['msg'] += 1; state['sent'].append(json.loads(body or b'{}'))
            return self.send(200, {'ok': True, 'result': {'message_id': state['msg']}})
        if method in ('sendWidget', 'sendSharedWidget') and state['widgets'] == 'refuse':
            return self.send(400, {'ok': False, 'error_code': 400, 'description': 'Bad Request: INPUT_MEDIA_WIDGET_NOT_ALLOWED'})
        if method == 'sendWidget' and state['widgets'] == 'allow':
            state['msg'] += 1
            return self.send(200, {'ok': True, 'result': {'message_id': state['msg'], 'widget': {'id': f'w{state["msg"]}'}}})
        if method == 'deleteMessage' and state['widgets'] == 'allow': return self.send(200, {'ok': True, 'result': True})
        self.send(401, {'ok': False, 'error_code': 401, 'description': 'Unauthorized'})

ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8798), H).serve_forever()
