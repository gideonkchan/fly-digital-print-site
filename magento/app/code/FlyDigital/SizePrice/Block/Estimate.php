<?php
namespace FlyDigital\SizePrice\Block;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Catalog\Block\Product\View;

class Estimate extends View
{
    public function isSizePriced(): bool
    {
        $product = $this->getProduct();
        return $product && (string)$product->getData(Calculator::ATTR_RATES) !== '';
    }

    public function getMinArea(): float
    {
        return (float)$this->getProduct()->getData(Calculator::ATTR_MIN_AREA);
    }

    public function getConfigJson(): string
    {
        $product = $this->getProduct();
        $calc = new Calculator();
        $options = [];
        foreach ($product->getOptions() ?: [] as $option) {
            $title = ltrim((string)$option->getTitle(), '*');
            $kind = Calculator::isWidth($title) ? 'width' : (Calculator::isHeight($title) ? 'height'
                : ($title === Calculator::OPT_MEDIA ? 'media' : 'addon'));
            $values = [];
            $i = 0;
            foreach ($option->getValues() ?: [] as $v) {
                $values[(string)$v->getOptionTypeId()] = [
                    'i' => $i++,
                    'price' => (float)$v->getPrice(),
                    'percent' => $v->getPriceType() === 'percent',
                    'line' => Calculator::isPerLine($title, (string)$v->getTitle()),
                    'piece' => (string)$v->getSku() === Calculator::PER_PIECE_SKU,
                ];
            }
            $options[] = ['id' => (int)$option->getId(), 'kind' => $kind, 'values' => $values];
        }
        $rates = $calc->rates($product);
        $byId = [];
        foreach ($rates as $r) {
            if (isset($r['id'])) {
                $byId[(string)$r['id']] = (float)$r['rate'];
            }
        }
        return json_encode([
            'rates' => array_column($rates, 'rate'),
            'ratesById' => (object)$byId,
            'minArea' => $this->getMinArea(),
            'steps' => $calc->steps($product),
            'options' => $options,
            // Order rules come in as a layout argument (only the estimate block needs them).
            'order' => ($rules = $this->getData('order_rules')) ? $rules->get() : (object)[],
        ]);
    }
}
