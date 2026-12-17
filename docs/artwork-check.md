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

Where: Shopify admin, **Settings > Notifications > Customer notifications > Order confirmation > Edit code**. Paste the block below where the email should show the links, for example just after the order summary. Change nothing else in the template, and use **Send test email** before saving.

The block makes one link for each printed item in the order:

- **Order number:** `order_number` (the number without `#`).
- **Ordered size, from the pricing app:** the line item properties whose names contain `Width` and `Height` (FormulaPrice saves the sizes the customer typed there; see `scripts/app-price.mjs`).
- **Ordered size, from a fixed size:** otherwise the variant name, when it reads like `24" x 36"` or `24 x 36`.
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
  {% for p in line.properties %}
    {% assign p_name = p.first | downcase %}
    {% if p_name contains 'width' %}{% assign art_w = p.last | strip | plus: 0 %}{% endif %}
    {% if p_name contains 'height' %}{% assign art_h = p.last | strip | plus: 0 %}{% endif %}
  {% endfor %}
  {% if art_w == 0 or art_h == 0 %}
    {% assign size_parts = line.variant.title | downcase | remove: '"' | remove: 'in' | split: 'x' %}
    {% if size_parts.size == 2 %}
      {% assign art_w = size_parts[0] | strip | plus: 0 %}
      {% assign art_h = size_parts[1] | strip | plus: 0 %}
    {% endif %}
  {% endif %}
  {% if art_w > 0 and art_h > 0 %}
    {% capture art_link %}{{ artwork_site }}/artwork-check/?order={{ order_number }}&amp;w={{ art_w }}&amp;h={{ art_h }}{% endcapture %}
  {% else %}
    {% capture art_link %}{{ artwork_site }}/artwork-check/?order={{ order_number }}{% endcapture %}
  {% endif %}
  <li><a href="{{ art_link }}">{{ line.product.title }}</a></li>
{% endfor %}
</ul>
```

Notes:

- Items that need no artwork (accessories, stands) still get a link; a customer who has nothing to send can ignore it. If Patrick wants them left out, tag those products and add `{% unless line.product.tags contains 'no-artwork' %}` around the `<li>`.
- The variant check needs both sides in the name; a name with one side, like `24"`, gives a link with the order number only.
- The page never trusts the link: the customer can correct the size, and the record says what was typed.
