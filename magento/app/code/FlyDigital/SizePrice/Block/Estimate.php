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

    public function getConfigJson(): string
    {
        $product = $this->getProduct();
        $calc = new Calculator();
        $ids = ['width' => null, 'height' => null, 'media' => null, 'mediaValues' => []];
        foreach ($product->getOptions() ?: [] as $option) {
            if ($option->getTitle() === Calculator::OPT_WIDTH) {
                $ids['width'] = (int)$option->getId();
            } elseif ($option->getTitle() === Calculator::OPT_HEIGHT) {
                $ids['height'] = (int)$option->getId();
            } elseif ($option->getTitle() === Calculator::OPT_MEDIA) {
                $ids['media'] = (int)$option->getId();
                foreach ($option->getValues() ?: [] as $v) {
                    $ids['mediaValues'][] = (int)$v->getOptionTypeId();
                }
            }
        }
        return json_encode([
            'rates' => array_column($calc->rates($product), 'rate'),
            'minArea' => (float)$product->getData(Calculator::ATTR_MIN_AREA),
            'steps' => $calc->steps($product),
            'options' => $ids,
        ]);
    }
}
