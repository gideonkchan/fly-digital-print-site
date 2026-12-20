define(['jquery', 'Magento_Catalog/js/price-utils'], function ($, priceUtils) {
    'use strict';

    // Same rule as FlyDigital\SizePrice\Model\Calculator (the server's price is the one charged).
    function unitPrice(w, h, qty, rate, minArea, steps) {
        if (!(w > 0 && h > 0 && qty > 0 && rate > 0)) {
            return null;
        }
        var billed = Math.max(w * h / 144 * qty, minArea), pct = 0, i;
        for (i = 0; i < steps.length; i++) {
            if (billed >= steps[i][0]) { pct = steps[i][1]; break; }
        }
        return Math.round((billed * rate * (1 - pct / 100) / qty + Number.EPSILON) * 100) / 100;
    }

    return function (config, element) {
        var $root = $(element), $form = $root.closest('form'), o = config.options;
        var fmt = {pattern: '$%s', precision: 2, requiredPrecision: 2, decimalSymbol: '.', groupSymbol: ',', groupLength: 3, integerRequired: false};

        function field(id) { return $form.find('[name="options[' + id + ']"]'); }

        function update() {
            var w = parseFloat(field(o.width).val()), h = parseFloat(field(o.height).val());
            var qty = parseFloat($form.find('[name="qty"]').val()) || 1, idx = 0;
            if (o.media) {
                idx = Math.max(0, o.mediaValues.indexOf(parseInt(field(o.media).val(), 10)));
            }
            var unit = unitPrice(w, h, qty, config.rates[idx] || 0, config.minArea || 0, config.steps || []);
            $root.find('[data-role=each]').text(unit === null ? '\u2014' : priceUtils.formatPrice(unit, fmt));
            $root.find('[data-role=line]').text(unit === null ? '\u2014' : priceUtils.formatPrice(unit * qty, fmt));
            $root.find('[data-role=hint]').toggle(unit === null);
        }

        $form.on('input change', 'input, select', update);
        update();
    };
});
