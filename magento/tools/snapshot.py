"""Save guest pages of the local Magento copy as static files (no scripts) for a private preview page."""
import os, re, sys, hashlib, urllib.request, urllib.parse
BASE = 'http://localhost:8080'
OUT = '/home/user/magento/snapshot2'
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
seen = {}

def get(url):
    with opener.open(url, timeout=120) as r:
        return r.read()

def asset(url, kind=''):
    url = url.split('#')[0]
    if url in seen: return seen[url]
    path = urllib.parse.urlparse(url).path
    ext = os.path.splitext(path)[1].lower() or '.bin'
    name = 'assets/' + hashlib.md5(url.encode()).hexdigest()[:12] + ext
    seen[url] = name
    try:
        data = get(url)
    except Exception as e:
        print('skip', path, e); return name
    if ext == '.css':
        text = data.decode('utf-8', 'replace')
        def fix(m):
            ref = m.group(2).strip()
            if ref.startswith('data:') or ref.startswith('http') and 'localhost' not in ref: return m.group(0)
            absu = urllib.parse.urljoin(url, ref)
            return 'url(%s../%s%s)' % (m.group(1), asset(absu), m.group(1))
        text = re.sub(r'url\((["\']?)([^)"\']+)\1\)', fix, text)
        text = re.sub(r'@import url\([^)]*fonts\.googleapis[^)]*\);?', '', text)
        data = text.encode()
    os.makedirs(os.path.dirname(os.path.join(OUT, name)), exist_ok=True)
    open(os.path.join(OUT, name), 'wb').write(data)
    return name

def page(path, out, title, transform=None, fresh=False):
    html = (urllib.request.build_opener(urllib.request.ProxyHandler({})).open(BASE + path, timeout=120).read() if fresh else get(BASE + path)).decode('utf-8')
    if transform: html = transform(html)
    html = re.sub(r'<script\b[^>]*>.*?</script>', '', html, flags=re.S | re.I)
    html = re.sub(r'<link[^>]+rel="(preload|preconnect|alternate|icon|shortcut icon)"[^>]*>', '', html)
    def css(m):
        return m.group(1) + asset(urllib.parse.urljoin(BASE + path, m.group(2))) + m.group(3)
    html = re.sub(r'(<link[^>]+href=")([^"]+\.css)("[^>]*>)', css, html)
    def img(m):
        u = urllib.parse.urljoin(BASE + path, m.group(2))
        if not u.startswith(BASE): return m.group(0)
        return m.group(1) + asset(u) + m.group(3)
    html = re.sub(r'(<img[^>]+src=")([^"]+)(")', img, html)
    html = re.sub(r'\s(srcset|data-src)="[^"]*"', '', html)
    links = {'/': 'index.html', '/banners.html': 'banners.html'}
    def href(m):
        u = m.group(2); p = urllib.parse.urlparse(u).path or '/'
        if u.startswith(BASE) or u.startswith('/'):
            for k, v in links.items():
                if p == k: return m.group(1) + v + m.group(3)
            if p.endswith('.html') and 'product' in out: pass
            return m.group(1) + '#' + m.group(3)
        return m.group(0)
    html = re.sub(r'(<a[^>]+href=")([^"]+)(")', href, html)
    html = html.replace('<head>', '<head>\n<link href="https://fonts.googleapis.com/css?family=Montserrat:400,500,700&display=swap" rel="stylesheet">', 1)
    html = re.sub(r'<title>.*?</title>', '<title>%s</title>\n<meta name="claude:search" content="A static preview of the Fly Digital Print store rebuilt on Magento 2.4.9, shown as a guest sees it. It has the header, the black turnaround notice, the blue category menu, product grids with a login-to-view-pricing button, and the grey footer. Links between the preview pages work; other links do nothing.">' % title, html, count=1, flags=re.S)
    banner = '<div style="background:#FFF7D6;border-bottom:1px solid #E8D48A;padding:8px 14px;font:13px Verdana,sans-serif;color:#333;text-align:center">Preview of the Magento 2.4.9 copy, as a guest sees it. Pages: <a href="index.html">Home</a> &middot; <a href="banners.html">Banners</a> &middot; <a href="product.html">A banner product</a> &middot; <a href="login.html">Sign in</a> &middot; <a href="product-signed-in.html">The banner, signed in</a> &middot; <a href="account.html">My Account</a> (signed-in pages use a made-up test customer, with every price shown as $0.00)</div>'
    html = re.sub(r'(<body[^>]*>)', r'\1' + banner, html, count=1)
    open(os.path.join(OUT, out), 'w').write(html)
    print('saved', out, len(html))

page('/', 'index.html', 'Fly Digital Print: Magento preview')
page('/banners.html', 'banners.html', 'Banners: Magento preview')
prod = sys.argv[1] if len(sys.argv) > 1 else '/'
page(prod, 'product.html', 'Product: Magento preview')
print('assets', len(seen))
