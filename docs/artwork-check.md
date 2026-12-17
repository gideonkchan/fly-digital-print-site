# Artwork check page

`/artwork-check/` lets a customer check that an artwork file is the size they ordered, before sending it. It is not in the menu or the footer (role `unlisted`) and is reached by a link, for example from the order confirmation email:

`https://<site>/artwork-check/?order=1234&w=24&h=36`

`order` is the order number; `w` and `h` are the ordered width and height in inches. The page fills the boxes from the link; the customer can correct them.

- **Reading the file:** in the browser, from the file's own header; nothing is uploaded until the customer presses Send. PNG, JPEG and TIFF by pixels and saved resolution (72 dpi assumed, and said, when none is saved); PDF by the first page's TrimBox, else MediaBox (PDFs that pack their page objects, and AI and EPS files, are marked "staff to check").
- **Match:** each side up to 1/8 in under the ordered side, or up to 3/8 in over it (bleed), either way round.
- **Mismatch:** a warning with **Upload a different file** and **Use this file anyway**. The second shows a tick box with fixed wording (`labels.checkAckWording`); the form cannot be sent until it is ticked.
- **What is sent:** through the same Midas Forms quote path as the quote form (the file, up to 50 MB, kept for the form's retention period), with a message that records: order, ordered size, file name, measured size, result, whether responsibility was accepted, the wording shown, and the time.
- **Not built here:** adding the link to Patrick's Shopify order confirmation (a template edit on his store; needs the owner's yes first).
