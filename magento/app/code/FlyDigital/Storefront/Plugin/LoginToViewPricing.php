<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Catalog\Pricing\Render\FinalPriceBox;
use Magento\Customer\Model\Context;
use Magento\Framework\App\Http\Context as HttpContext;
use Magento\Framework\Escaper;
use Magento\Framework\UrlInterface;

/** Guests see "Login to view pricing" in place of a price, as on the current site. */
class LoginToViewPricing
{
    public function __construct(private HttpContext $httpContext, private UrlInterface $url, private Escaper $escaper)
    {
    }

    public function aroundToHtml(FinalPriceBox $subject, callable $proceed)
    {
        if ($this->httpContext->getValue(Context::CONTEXT_AUTH)) {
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
}
