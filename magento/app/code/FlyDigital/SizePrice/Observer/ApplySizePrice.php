<?php
namespace FlyDigital\SizePrice\Observer;

use FlyDigital\SizePrice\Model\Calculator;
use FlyDigital\SizePrice\Model\OrderRules;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;
use Magento\Framework\Exception\LocalizedException;

/**
 * Works out the final price of a product priced by width x height from the customer's choices
 * (it replaces Magento's own option sum, since add-ons here are per square foot).
 */
class ApplySizePrice implements ObserverInterface
{
    public const MESSAGE = 'Please enter the width and height in inches and choose the media.';

    public function __construct(private Calculator $calculator, private OrderRules $orderRules)
    {
    }

    /** Add to cart: refuse an item whose sizes or media are missing, so it never enters the cart at 0. */
    public function execute(Observer $observer)
    {
        $product = $observer->getEvent()->getProduct();
        $buyRequest = $observer->getEvent()->getBuyRequest();
        if (!$product || !$buyRequest || !$this->calculator->isSizePriced($product)) {
            return;
        }
        if ($this->quoteFor($product, $buyRequest->getData(), (float)$buyRequest->getQty()) === null) {
            throw new LocalizedException(__(self::MESSAGE));
        }
    }

    /** Works out and sets the final price; returns it, or null for other products and for lines it can't price. */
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
        $quote = $this->quoteFor($product, $request, (float)$eventQty);
        if ($quote === null) {
            // A line already in a cart that can no longer be priced (a size, the media or its rate is
            // missing): leave the price alone. The cart check marks the line, which blocks checkout
            // but keeps the cart usable, so the customer can fix or remove it.
            return null;
        }
        $product->setFinalPrice($quote['unit']);
        return $quote['unit'];
    }

    /**
     * The price breakdown for the choices in a buy request, or null when it can't be priced:
     * a size missing or not a number, no media chosen, or a total of 0.
     */
    public function quoteFor($product, array $request, float $qty = 0): ?array
    {
        $chosen = $request['options'] ?? [];
        $width = $height = $perSqFt = $percent = $perLine = $perPiece = 0.0;
        $mediaIndex = 0;
        $mediaId = null;
        $hasMedia = false;
        foreach ($product->getOptions() ?: [] as $option) {
            $title = ltrim((string)$option->getTitle(), '*');
            if ($title === Calculator::OPT_MEDIA) {
                $hasMedia = true;
            }
            $value = $chosen[$option->getId()] ?? null;
            if ($value === null || $value === '' || $value === []) {
                continue;
            }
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
        if ($hasMedia && $mediaId === null) {
            return null;
        }
        $qty = max(1.0, $qty ?: (float)($request['qty'] ?? 1));
        $quote = $this->calculator->quote($width, $height, $qty, $this->calculator->rateFor($product, $mediaId, $mediaIndex),
            (float)$product->getData(Calculator::ATTR_MIN_AREA), $this->calculator->steps($product),
            $perSqFt, $percent, $perLine, $perPiece, $this->orderRules->get());
        if ($quote === null || $quote['unit'] <= 0) {
            return null;
        }
        return $quote;
    }
}
