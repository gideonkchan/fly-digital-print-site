<?php
namespace FlyDigital\SizePrice\Plugin;

use FlyDigital\SizePrice\Observer\ApplySizePrice;
use Magento\Catalog\Model\Product\Type\Price;

/**
 * Magento adds the option prices after its final-price event, as fixed amounts. For a product
 * priced by width x height the add-ons are per square foot, so the whole price is set here instead.
 */
class FinalPrice
{
    public function __construct(private ApplySizePrice $sizePrice)
    {
    }

    public function afterGetFinalPrice(Price $subject, $result, $qty, $product)
    {
        $price = $this->sizePrice->apply($product, $qty);
        return $price ?? $result;
    }
}
