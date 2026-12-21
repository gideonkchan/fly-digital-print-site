define(['Magento_Customer/js/customer-data'], function (customerData) {
    'use strict';

    // Fills the header's "Logged in as", Client ID, Log Out and cart count from Magento's private data.
    return function () {
        function setText(selector, text) {
            document.querySelectorAll(selector).forEach(function (el) { el.textContent = text; });
        }

        customerData.get('customer').subscribe(render);
        customerData.get('cart').subscribe(renderCart);
        render(customerData.get('customer')());
        renderCart(customerData.get('cart')());

        function render(c) {
            var signedIn = !!(c && c.fullname);
            document.querySelectorAll('[data-fdp-signed-in]').forEach(function (el) { el.hidden = !signedIn; });
            document.querySelectorAll('[data-fdp-signed-out]').forEach(function (el) { el.hidden = signedIn; });
            setText('[data-fdp-name]', signedIn ? c.fullname : 'Not Logged');
            setText('[data-fdp-client-id]', signedIn && c.fdp_client_id ? String(c.fdp_client_id) : 'None');
        }

        function renderCart(cart) {
            var n = cart && cart.summary_count;
            setText('[data-fdp-cart-count]', n ? '(' + n + ')' : '');
            var empty = document.querySelector('[data-fdp-cart-empty]'), full = document.querySelector('[data-fdp-cart-full]');
            if (empty && full) {
                empty.hidden = !!n;
                full.hidden = !n;
                if (n) { full.querySelector('a').textContent = 'There ' + (n == 1 ? 'is 1 item' : 'are ' + n + ' items') + ' in your cart.'; }
            }
        }
    };
});
