<?php
namespace FlyDigital\SizePrice\Observer;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;

/**
 * Adds the width x height price to the final price Magento has worked out
 * (base price 0 plus any fixed add-on options), for products that carry media rates.
 */
class ApplySizePrice implements ObserverInterface
{
    public function __construct(private Calculator $calculator)
    {
    }

    public function execute(Observer $observer)
    {
        $product = $observer->getEvent()->getProduct();
        if (!$product || !$this->calculator->isSizePriced($product)) {
            return;
        }
        $buy = $product->getCustomOption('info_buyRequest');
        if (!$buy) {
            return;
        }
        $request = json_decode((string)$buy->getValue(), true) ?: [];
        $chosen = $request['options'] ?? [];
        $width = $height = 0.0;
        $mediaIndex = 0;
        foreach ($product->getOptions() ?: [] as $option) {
            $value = $chosen[$option->getId()] ?? null;
            if ($value === null || $value === '') {
                continue;
            }
            switch ($option->getTitle()) {
                case Calculator::OPT_WIDTH:
                    $width = (float)$value;
                    break;
                case Calculator::OPT_HEIGHT:
                    $height = (float)$value;
                    break;
                case Calculator::OPT_MEDIA:
                    $i = 0;
                    foreach ($option->getValues() ?: [] as $v) {
                        if ((string)$v->getOptionTypeId() === (string)$value) {
                            $mediaIndex = $i;
                        }
                        $i++;
                    }
                    break;
            }
        }
        $rates = $this->calculator->rates($product);
        $rate = (float)($rates[$mediaIndex]['rate'] ?? 0);
        $qty = (float)($observer->getEvent()->getQty() ?: ($request['qty'] ?? 1));
        $unit = $this->calculator->unitPrice(
            $width,
            $height,
            max($qty, 1),
            $rate,
            (float)$product->getData(Calculator::ATTR_MIN_AREA),
            $this->calculator->steps($product)
        );
        $product->setFinalPrice((float)$product->getData('final_price') + $unit);
    }
}
