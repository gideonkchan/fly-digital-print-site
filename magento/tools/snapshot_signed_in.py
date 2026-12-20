"""Signed-in pages of the local copy as static files, using the made-up local test customer.
Every dollar amount is masked, so no price leaves this computer."""
import os, re, urllib.request, urllib.parse, urllib.error
import importlib.util
spec = importlib.util.spec_from_file_location('snap', os.path.join(os.path.dirname(__file__), 'snapshot_lib.py'))
snap = importlib.util.module_from_spec(spec); spec.loader.exec_module(snap)
B = snap.BASE
cookies = {}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

raw = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

def fetch(url, data=None):
    req = urllib.request.Request(url, data, headers={'Cookie': '; '.join(f'{k}={v}' for k, v in cookies.items())})
    try:
        r = raw.open(req, timeout=120)
    except urllib.error.HTTPError as e:
        r = e
    for k, v in r.headers.items():
        if k.lower() == 'set-cookie':
            n, val = v.split(';')[0].split('=', 1)
            if val and val != 'deleted':
                cookies[n] = val
    return r.read()

html = fetch(B + '/customer/account/login/').decode()
form_key = re.search(r'name="form_key" type="hidden" value="([^"]+)"', html).group(1)
cookies['form_key'] = form_key
pw = open('/home/user/.scratch-magento/test-customer.txt').read().strip()
fetch(B + '/customer/account/loginPost/', urllib.parse.urlencode({'form_key': form_key, 'login[username]': 'test.buyer@example.test', 'login[password]': pw}).encode())
mask = lambda h: re.sub(r'\$\s?\d[\d,]*(\.\d+)?', '$0.00', h)
snap.get = lambda url: fetch(url) if url.startswith(B) and not re.search(r'\.(css|woff2?|ttf|svg|png|jpe?g|gif)(\?|$)', url) else snap.urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url, timeout=120).read()
snap.page('/matte-banner-13oz-scrim-101-1001.html', 'product-signed-in.html', 'Product, signed in: Magento preview', transform=mask)
snap.page('/customer/account/', 'account.html', 'My Account: Magento preview', transform=mask)
cookies.clear()
snap.page('/customer/account/login/', 'login.html', 'Sign in: Magento preview', transform=mask)
