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
                : ($title === Calculator::OPT_MEDIA ? 'media' : (Calculator::isPerLine($title) ? 'line' : 'sqft')));
            $values = [];
            $i = 0;
            foreach ($option->getValues() ?: [] as $v) {
                $values[(string)$v->getOptionTypeId()] = [
                    'i' => $i++,
                    'price' => (float)$v->getPrice(),
                    'percent' => $v->getPriceType() === 'percent',
                    'piece' => (string)$v->getSku() === Calculator::PER_PIECE_SKU,
                ];
            }
            $options[] = ['id' => (int)$option->getId(), 'kind' => $kind, 'values' => $values];
        }
        return json_encode([
            'rates' => array_column($calc->rates($product), 'rate'),
            'minArea' => $this->getMinArea(),
            'steps' => $calc->steps($product),
            'options' => $options,
        ]);
    }
}
