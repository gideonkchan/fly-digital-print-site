<?php
namespace FlyDigital\Storefront\Observer;

use Magento\Customer\Model\Context;
use Magento\Framework\App\Http\Context as HttpContext;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;
use Magento\Framework\View\Page\Config as PageConfig;

/**
 * For guests: no product form (its price config), recently-viewed counter (its price data), price meta tag,
 * add-to-cart or options on product pages, and a body class for the grids.
 */
class GuestLayout implements ObserverInterface
{
    private const PRODUCT_BLOCKS = ['product.info', 'product_viewed_counter', 'product.info.addtocart', 'product.info.addtocart.additional', 'product.info.options.wrapper', 'product.info.options.wrapper.bottom', 'product.info.mailto', 'fdp.size.estimate', 'fdp.size.intro'];

    public function __construct(private HttpContext $httpContext, private PageConfig $pageConfig)
    {
    }

    public function execute(Observer $observer)
    {
        if ($this->httpContext->getValue(Context::CONTEXT_AUTH)) {
            return;
        }
        $this->pageConfig->addBodyClass('fdp-guest');
        $layout = $observer->getEvent()->getLayout();
        $openGraph = $layout->getBlock('opengraph.general');
        if ($openGraph) {
            // The tag template asks the product, so mark the page's product: keeps the other sharing tags, drops the price tag.
            $product = $openGraph->getProduct();
            if ($product) {
                $product->setCanShowPrice(false);
            }
        }
        foreach (self::PRODUCT_BLOCKS as $name) {
            if ($layout->getBlock($name)) {
                $layout->unsetElement($name);
            }
        }
    }
}
