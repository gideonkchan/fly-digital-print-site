<?php
namespace FlyDigital\SizePrice\Observer;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;

/**
 * After cart totals: a size-priced line that can no longer be priced (for example its media was
 * removed, or it came over from the old site without sizes) is marked with an error. That blocks
 * checkout but keeps the cart, mini cart and login working, so the customer can fix or remove it.
 */
class CheckCart implements ObserverInterface
{
    private const ORIGIN = 'fdp_sizeprice';

    public function __construct(private ApplySizePrice $sizePrice, private Calculator $calculator)
    {
    }

    public function execute(Observer $observer)
    {
        $quote = $observer->getEvent()->getQuote();
        if (!$quote) {
            return;
        }
        $quote->removeErrorInfosByParams(null, ['origin' => self::ORIGIN]);
        foreach ($quote->getAllVisibleItems() as $item) {
            $item->removeErrorInfosByParams(['origin' => self::ORIGIN]);
            $product = $item->getProduct();
            if (!$product || !$this->calculator->isSizePriced($product)) {
                continue;
            }
            if ($this->sizePrice->quoteFor($product, $item->getBuyRequest()->getData(), (float)$item->getQty()) === null) {
                $item->addErrorInfo(self::ORIGIN, 1, __(ApplySizePrice::MESSAGE));
                $quote->addErrorInfo('error', self::ORIGIN, 1, __('Please update or remove the item marked in your cart before checking out.'));
            }
        }
    }
}
