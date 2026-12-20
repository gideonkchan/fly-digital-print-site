<?php
namespace FlyDigital\SizePrice\Model;

/**
 * Price per piece for a product priced by width x height.
 *
 * area   = width x height / 144 x qty           (square feet on the cart line)
 * billed = max(area, minimum area)
 * unit   = billed x rate x (1 - area step percent / 100) / qty, rounded half up to the cent
 */
class Calculator
{
    public const ATTR_RATES = 'fdp_media_rates';
    public const ATTR_MIN_AREA = 'fdp_min_area';
    public const ATTR_STEPS = 'fdp_area_steps';
    public const OPT_WIDTH = 'Width (in)';
    public const OPT_HEIGHT = 'Height (in)';
    public const OPT_MEDIA = 'Media';

    public function isSizePriced($product): bool
    {
        return (string)$product->getData(self::ATTR_RATES) !== '';
    }

    /** @return array<int,array{label:string,rate:float}> */
    public function rates($product): array
    {
        $rates = json_decode((string)$product->getData(self::ATTR_RATES), true);
        return is_array($rates) ? array_values($rates) : [];
    }

    /** @return array<int,array{0:float,1:float}> square feet reached => percent off, largest step first */
    public function steps($product): array
    {
        $steps = json_decode((string)$product->getData(self::ATTR_STEPS), true);
        if (!is_array($steps)) {
            return [];
        }
        usort($steps, fn($a, $b) => $b[0] <=> $a[0]);
        return $steps;
    }

    public function unitPrice(float $width, float $height, float $qty, float $rate, float $minArea, array $steps): float
    {
        if ($width <= 0 || $height <= 0 || $qty <= 0 || $rate <= 0) {
            return 0.0;
        }
        $area = $width * $height / 144 * $qty;
        $billed = max($area, $minArea);
        $pct = 0.0;
        foreach ($steps as [$sqft, $percent]) {
            if ($billed >= (float)$sqft) {
                $pct = (float)$percent;
                break;
            }
        }
        return round($billed * $rate * (1 - $pct / 100) / $qty, 2, PHP_ROUND_HALF_UP);
    }
}
