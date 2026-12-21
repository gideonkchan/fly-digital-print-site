<?php
namespace FlyDigital\SizePrice\Observer;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;
use Magento\Framework\Exception\LocalizedException;

/**
 * Works out the final price of a product priced by width x height from the customer's choices
 * (it replaces Magento's own option sum, since add-ons here are per square foot).
 */
class ApplySizePrice implements ObserverInterface
{
    public function __construct(private Calculator $calculator)
    {
    }

    public function execute(Observer $observer)
    {
        $this->apply($observer->getEvent()->getProduct(), $observer->getEvent()->getQty());
    }

    /** Works out and sets the final price; returns it, or null for other products. */
    public function apply($product, $eventQty = null): ?float
    {
        if (!$product || !$this->calculator->isSizePriced($product)) {
            return null;
        }
        $buy = $product->getCustomOption('info_buyRequest');
        if (!$buy) {
            return null;
        }
        $request = json_decode((string)$buy->getValue(), true) ?: [];
        $chosen = $request['options'] ?? [];
        $width = $height = $perSqFt = $percent = $perLine = $perPiece = 0.0;
        $mediaIndex = 0;
        $mediaId = null;
        foreach ($product->getOptions() ?: [] as $option) {
            $value = $chosen[$option->getId()] ?? null;
            if ($value === null || $value === '' || $value === []) {
                continue;
            }
            $title = ltrim((string)$option->getTitle(), '*');
            if (Calculator::isWidth($title)) {
                $width = (float)$value;
                continue;
            }
            if (Calculator::isHeight($title)) {
                $height = (float)$value;
                continue;
            }
            $ids = array_map('strval', (array)$value);
            $i = 0;
            foreach ($option->getValues() ?: [] as $v) {
                if (in_array((string)$v->getOptionTypeId(), $ids, true)) {
                    if ($title === Calculator::OPT_MEDIA) {
                        $mediaIndex = $i;
                        $mediaId = (string)$v->getOptionTypeId();
                    } elseif ($v->getPriceType() === 'percent') {
                        $percent += (float)$v->getPrice();
                    } elseif (Calculator::isPerLine($title, (string)$v->getTitle())) {
                        $perLine += (float)$v->getPrice();
                    } elseif ((string)$v->getSku() === Calculator::PER_PIECE_SKU) {
                        $perPiece += (float)$v->getPrice();
                    } else {
                        $perSqFt += (float)$v->getPrice();
                    }
                }
                $i++;
            }
        }
        $qty = max(1.0, (float)($eventQty ?: ($request['qty'] ?? 1)));
        $quote = $this->calculator->quote($width, $height, $qty, $this->calculator->rateFor($product, $mediaId, $mediaIndex),
            (float)$product->getData(Calculator::ATTR_MIN_AREA), $this->calculator->steps($product),
            $perSqFt, $percent, $perLine, $perPiece);
        if ($quote === null || $quote['unit'] <= 0) {
            // Never sell a size-priced item at 0: a size or a rate is missing or not a number.
            throw new LocalizedException(__('Please enter the width and height in inches and choose the media.'));
        }
        $product->setFinalPrice($quote['unit']);
        return $quote['unit'];
    }
}
