define(['jquery', 'Magento_Catalog/js/price-utils'], function ($, priceUtils) {
    'use strict';

    // Same rule as FlyDigital\SizePrice\Model\Calculator::quote (the server's price is the one charged).
    function quote(w, h, qty, rate, minArea, steps, perSqFt, percent, perLine, perPiece, order) {
        if (!(w > 0 && h > 0 && qty > 0 && rate > 0)) {
            return null;
        }
        var area = w * h / 144 * qty, billed = Math.max(area, minArea), pct = 0, i;
        for (i = 0; i < steps.length; i++) {
            if (billed >= steps[i][0]) { pct = steps[i][1]; break; }
        }
        var printed = billed * rate * (1 - pct / 100);
        var line = (printed + billed * perSqFt + perLine + perPiece * qty) * (1 + percent / 100);
        order = order || {};
        if (order.bulkQty > 0 && qty >= order.bulkQty) { line *= 1 - (order.bulkPercent || 0) / 100; }
        if (order.cutOver > 0 && order.cutEvery > 0 && qty > order.cutOver) { line += (order.cutFee || 0) * Math.ceil(qty / order.cutEvery); }
        var unit = Math.round((line / qty + Number.EPSILON) * 100) / 100;
        return {area: area, product: printed, options: unit * qty - printed, line: unit * qty, unit: unit};
    }

    return function (config, element) {
        var $root = $(element), $form = $root.closest('form');
        var fmt = {pattern: '$%s', precision: 2, requiredPrecision: 2, decimalSymbol: '.', groupSymbol: ',', groupLength: 3, integerRequired: false};
        var money = function (n) { return priceUtils.formatPrice(n || 0, fmt); };

        function chosen(id) {
            var $f = $form.find('[name="options[' + id + ']"], [name="options[' + id + '][]"]');
            if ($f.is(':radio') || $f.is(':checkbox')) {
                return $f.filter(':checked').map(function () { return this.value; }).get();
            }
            var v = $f.val();
            return Array.isArray(v) ? v : [v]; // a multi-select gives a list
        }

        function update() {
            var w = 0, h = 0, media = 0, mediaId = null, perSqFt = 0, percent = 0, perLine = 0, perPiece = 0;
            var qty = parseFloat($form.find('[name="qty"]').val()) || 1;
            config.options.forEach(function (o) {
                var vals = chosen(o.id);
                if (o.kind === 'width') { w = parseFloat(vals[0]) || 0; return; }
                if (o.kind === 'height') { h = parseFloat(vals[0]) || 0; return; }
                vals.forEach(function (id) {
                    var v = o.values[id];
                    if (!v) { return; }
                    if (o.kind === 'media') { media = v.i; mediaId = id; }
                    else if (v.percent) { percent += v.price; }
                    else if (v.line) { perLine += v.price; }
                    else if (v.piece) { perPiece += v.price; }
                    else { perSqFt += v.price; }
                });
            });
            var rate = (mediaId !== null && config.ratesById && config.ratesById[mediaId] !== undefined) ? config.ratesById[mediaId] : (config.rates[media] || 0);
            var hasMedia = config.options.some(function (o) { return o.kind === 'media'; });
            // Same rule as the server: with a Media option on the form, no price until one is chosen.
            var q = (hasMedia && mediaId === null) ? null : quote(w, h, qty, rate, config.minArea || 0, config.steps || [], perSqFt, percent, perLine, perPiece, config.order);
            $root.find('[data-role=area]').text((q ? Math.round(q.area * 100) / 100 : 0) + 'ft\u00b2');
            $root.find('[data-role=product]').text(money(q && q.product));
            $root.find('[data-role=options]').text(money(q && q.options));
            $root.find('[data-role=line]').text(money(q && q.line));
            $root.find('[data-role=each]').text(money(q && q.unit));
        }

        $form.on('input change', 'input, select, textarea', update);
        update();
    };
});
