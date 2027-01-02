<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Catalog\Pricing\Render\FinalPriceBox;
use Magento\Customer\Model\Context;
use Magento\Framework\App\Http\Context as HttpContext;
use Magento\Framework\Escaper;
use Magento\Framework\UrlInterface;

/**
 * Guests see "Login to view pricing" in place of a price, as on the current site.
 * Signed-in customers see "Priced by size" for products with no fixed price (their price comes from the
 * width x height calculator), in place of "$0.00".
 */
class LoginToViewPricing
{
    public function __construct(private HttpContext $httpContext, private UrlInterface $url, private Escaper $escaper)
    {
    }

    public function aroundToHtml(FinalPriceBox $subject, callable $proceed)
    {
        if ($this->httpContext->getValue(Context::CONTEXT_AUTH)) {
            if ($this->hasNoFixedPrice($subject)) {
                return sprintf('<span class="fdp-size-priced">%s</span>', $this->escaper->escapeHtml(__('Priced by size')));
            }
            return $proceed();
        }
        $big = $subject->getData('zone') === 'item_view';
        return sprintf(
            '<a class="fdp-login-price%s" href="%s">%s</a>',
            $big ? ' fdp-login-price--big' : '',
            $this->escaper->escapeUrl($this->url->getUrl('customer/account/login')),
            $this->escaper->escapeHtml(__('Login to view pricing'))
        );
    }

    private function hasNoFixedPrice(FinalPriceBox $subject): bool
    {
        try {
            $item = $subject->getSaleableItem();
            // A configured item (wishlist, cart edit) shows the price of the chosen size, so leave it alone.
            if (!$item || $item->getTypeId() !== 'simple' || $subject instanceof \Magento\Catalog\Pricing\Render\ConfiguredPriceBox) {
                return false;
            }
            return (float)$item->getPriceInfo()->getPrice('final_price')->getAmount()->getValue() <= 0.0;
        } catch (\Throwable $e) {
            return false;
        }
    }
}
