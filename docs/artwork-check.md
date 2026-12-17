# Artwork check page

`/artwork-check/` lets a customer check that an artwork file is the size they ordered, before sending it. It is not in the menu or the footer (role `unlisted`) and is reached by a link, for example from the order confirmation email:

`https://<site>/artwork-check/?order=1234&w=24&h=36`

`order` is the order number; `w` and `h` are the ordered width and height in inches. The page fills the boxes from the link; the customer can correct them.

- **Reading the file:** in the browser, from the file's own header; nothing is uploaded until the customer presses Send. PNG, JPEG and TIFF by pixels and saved resolution (72 dpi assumed, and said, when none is saved); PDF by the first page's TrimBox, else MediaBox (PDFs that pack their page objects, and AI and EPS files, are marked "staff to check").
- **Match:** each side up to 1/8 in under the ordered side, or up to 3/8 in over it (bleed), either way round.
- **Mismatch:** a warning with **Upload a different file** and **Use this file anyway**. The second shows a tick box with fixed wording (`labels.checkAckWording`); the form cannot be sent until it is ticked.
- **What is sent:** through the same Midas Forms quote path as the quote form (the file, up to 50 MB, kept for the form's retention period), with a message that records: order, ordered size, file name, measured size, result, whether responsibility was accepted, the wording shown, and the time.
- **Not done here:** adding the link to Patrick's Shopify order confirmation. It is a template edit on his store, so it needs the owner's yes first. The code to paste is below.

## Link in the order confirmation email

Where: Shopify admin, **Settings > Notifications > Customer notifications > Order confirmation > Edit code**. Paste the block below where the email should show the links, for example just after the order summary. Change nothing else in the template, and use **Send test email** before saving: on a test order, check that the links carry the right size for one item with a typed size (including a decimal like 24.5) and one with a fixed size.

The block makes one link for each printed item in the order:

- **Order number:** `order_number` (the number without `#`).
- **Ordered size, from the pricing app:** the first line item properties whose names start with `Width` and `Height`, when the value is a plain number of inches. This assumes the pricing app saves the typed sizes as line item properties with those names: check the names on a test order before relying on it.
- **Ordered size, from a fixed size:** otherwise the size part of the variant name, when it is two plain numbers like `24" x 36"` or `24 x 36` (inches assumed). Names with other units, like `4' x 8'` or `60cm x 90cm`, give no size.
- **No size found:** the link carries only the order number, and the customer types the size on the page.

Set `artwork_site` to the site's address before saving: the preview address while testing, the real domain only after launch.

```liquid
{% comment %} Artwork check links (Fly Digital Print site, docs/artwork-check.md) {% endcomment %}
{% assign artwork_site = 'https://SITE-ADDRESS' %}
<p><strong>Send your artwork</strong><br>
Check that each file is the size you ordered and send it to us:</p>
<ul>
{% for line in subtotal_line_items %}
  {% assign art_w = 0 %}
  {% assign art_h = 0 %}
  {% assign has_size_props = false %}
  {% for p in line.properties %}
    {% assign p_name = p.first | downcase | strip %}
    {% assign p_w = p_name | slice: 0, 5 %}
    {% assign p_h = p_name | slice: 0, 6 %}
    {% if p_w == 'width' or p_h == 'height' %}{% assign has_size_props = true %}{% endif %}
    {% assign v = p.last | strip %}
    {% assign n = v | plus: 0 %}
    {% assign back = n | append: '' %}
    {% assign ip = v | split: '.' | first %}
    {% assign dp = v | remove_first: ip | remove_first: '.' %}
    {% if back == v and n > 0 and ip.size < 5 and dp.size < 4 %}
      {% if p_w == 'width' and art_w == 0 %}{% assign art_w = n %}{% endif %}
      {% if p_h == 'height' and art_h == 0 %}{% assign art_h = n %}{% endif %}
    {% endif %}
  {% endfor %}
  {% if art_w == 0 or art_h == 0 %}
    {% assign art_w = 0 %}
    {% assign art_h = 0 %}
  {% endif %}
  {% if has_size_props == false %}
    {% assign size_name = line.variant_title | split: '/' | first | downcase | replace: '×', 'x' | remove: '"' | remove: ' ' %}
    {% assign size_parts = size_name | split: 'x' %}
    {% if size_parts.size == 2 %}
      {% assign a = size_parts[0] %}
      {% assign b = size_parts[1] %}
      {% assign na = a | plus: 0 %}
      {% assign nb = b | plus: 0 %}
      {% assign back_a = na | append: '' %}
      {% assign back_b = nb | append: '' %}
      {% assign ia = a | split: '.' | first %}
      {% assign da = a | remove_first: ia | remove_first: '.' %}
      {% assign ib = b | split: '.' | first %}
      {% assign db = b | remove_first: ib | remove_first: '.' %}
      {% if back_a == a and back_b == b and na > 0 and nb > 0 and ia.size < 5 and da.size < 4 and ib.size < 5 and db.size < 4 %}
        {% assign art_w = na %}
        {% assign art_h = nb %}
      {% endif %}
    {% endif %}
  {% endif %}
  {% if art_w > 0 and art_h > 0 %}
    {% capture art_link %}{{ artwork_site }}/artwork-check/?order={{ order_number }}&amp;w={{ art_w }}&amp;h={{ art_h }}{% endcapture %}
  {% else %}
    {% capture art_link %}{{ artwork_site }}/artwork-check/?order={{ order_number }}{% endcapture %}
  {% endif %}
  <li><a href="{{ art_link }}">{{ line.title | escape }}</a></li>
{% endfor %}
</ul>
```

Notes:

- Items that need no artwork (accessories, stands) still get a link; a customer who has nothing to send can ignore it. If Patrick wants them left out, tag those products and add `{% unless line.product.tags contains 'no-artwork' %}` around the `<li>`.
- A value that is not a plain number of up to 4 digits and 3 decimals (`24.5 in`, `24 1/2`) is skipped rather than rounded, and when the item has Width or Height properties the variant name is not used, so the link never carries a wrong size; the customer types it on the page instead. A name with one side, like `24"`, also gives the order number only.
- The page never trusts the link: the customer can correct the size, and the record says what was typed.
