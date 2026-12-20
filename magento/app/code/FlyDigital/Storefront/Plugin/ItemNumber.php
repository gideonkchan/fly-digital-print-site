<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Catalog\Block\Product\ListProduct;
use Magento\Framework\Escaper;

/** The item number under each product name in category grids, as on the current site. */
class ItemNumber
{
    public function __construct(private Escaper $escaper)
    {
    }

    public function afterGetProductDetailsHtml(ListProduct $subject, $result, $product)
    {
        $sku = (string)$product->getSku();
        if (str_starts_with($sku, 'NOSKU-')) {
            return $result;
        }
        return '<p class="fdp-sku">' . $this->escaper->escapeHtml($sku) . '</p>' . $result;
    }
}
