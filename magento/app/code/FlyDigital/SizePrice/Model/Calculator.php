<?php
namespace FlyDigital\SizePrice\Model;

/**
 * Price per piece for a product priced by width x height, as on the current site.
 *
 * area     = width x height / 144 x qty                     (square feet on the cart line)
 * billed   = max(area, minimum area)
 * printed  = billed x media rate x (1 - area step percent / 100)
 * add-ons  = billed x (sum of chosen add-on prices per sq ft)
 * line     = (printed + add-ons + per-line fees (PDF proof) + per-piece add-ons x qty)
 *            x (1 + sum of chosen percent add-ons / 100)                       (Next Day, on the whole price)
 * line     = line x (1 - quantity discount / 100) when qty reaches the set quantity
 * line     = line + cutting fee x ceil(qty / block) when qty is above the set quantity (never discounted)
 * unit     = line / qty, rounded half up to the cent

 * An add-on value is per square foot unless its option is a per-line fee (PDF proof), its price type is
 * percent, or its value SKU is "fdp:piece" (per piece, like a D-ring or a banner stand).
 */
class Calculator
{
    public const ATTR_RATES = 'fdp_media_rates';
    public const ATTR_MIN_AREA = 'fdp_min_area';
    public const ATTR_STEPS = 'fdp_area_steps';
    public const OPT_MEDIA = 'Media';
    public const PER_PIECE_SKU = 'fdp:piece';

    public function isSizePriced($product): bool
    {
        return (string)$product->getData(self::ATTR_RATES) !== '';
    }

    public static function isWidth(string $title): bool
    {
        return stripos($title, 'Width') === 0;
    }

    public static function isHeight(string $title): bool
    {
        return stripos($title, 'Height') === 0;
    }

    /**
     * A fee charged once per cart line, not per square foot: the PDF proof option, or any value
     * labelled as a fee added at the cart. ("Waterproof" and the like are not fees.)
     */
    public static function isPerLine(string $title, string $valueTitle = ''): bool
    {
        return stripos($title, 'PDF Proof') !== false || stripos($valueTitle, 'Fee added at Cart') !== false;
    }

    /**
     * The rate of the chosen Media value: by its option value id where the rates carry ids
     * (set by the move from Magento 1), otherwise by its position.
     */
    public function rateFor($product, ?string $valueId, int $index): float
    {
        $rates = $this->rates($product);
        if ($valueId !== null) {
            foreach ($rates as $r) {
                if (isset($r['id']) && (string)$r['id'] === $valueId) {
                    return (float)$r['rate'];
                }
            }
        }
        return (float)($rates[$index]['rate'] ?? 0);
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

    /**
     * @param float $perSqFt sum of chosen add-ons charged per square foot
     * @param float $percent sum of chosen percent add-ons
     * @param float $perLine sum of chosen once-per-line fees
     * @param float $perPiece sum of chosen per-piece add-ons
     * @param array $order order rules: bulkQty, bulkPercent, cutOver, cutEvery, cutFee (all optional)
     * @return array{area:float,billed:float,product:float,options:float,line:float,unit:float}|null
     */
    public function quote(float $width, float $height, float $qty, float $rate, float $minArea, array $steps,
        float $perSqFt = 0.0, float $percent = 0.0, float $perLine = 0.0, float $perPiece = 0.0, array $order = []): ?array
    {
        if ($width <= 0 || $height <= 0 || $qty <= 0 || $rate <= 0) {
            return null;
        }
        $area = $width * $height / 144 * $qty;
        $billed = max($area, $minArea);
        $pct = 0.0;
        foreach ($steps as [$sqft, $p]) {
            if ($billed >= (float)$sqft) {
                $pct = (float)$p;
                break;
            }
        }
        $printed = $billed * $rate * (1 - $pct / 100);
        $addons = $billed * $perSqFt;
        // Turnaround (a percent) is taken on the whole price, fixed extras included: the PDF proof
        // (once per line) and per-piece add-ons (Patrick, 18 Dec; owner's option 2, 20 Dec).
        $line = ($printed + $addons + $perLine + $perPiece * $qty) * (1 + $percent / 100);
        // Order rules (amounts set in the admin, see OrderRules): a percent off each piece from a set
        // quantity, then a cutting fee for every started block of pieces once a line passes a set
        // quantity. The cutting fee is added after the discount, so it is never discounted.
        $bulkQty = (float)($order['bulkQty'] ?? 0);
        if ($bulkQty > 0 && $qty >= $bulkQty) {
            $line *= 1 - (float)($order['bulkPercent'] ?? 0) / 100;
        }
        $cutOver = (float)($order['cutOver'] ?? 0);
        $cutEvery = (float)($order['cutEvery'] ?? 0);
        if ($cutOver > 0 && $cutEvery > 0 && $qty > $cutOver) {
            $line += (float)($order['cutFee'] ?? 0) * ceil($qty / $cutEvery);
        }
        $unit = round($line / $qty, 2, PHP_ROUND_HALF_UP);
        return ['area' => $area, 'billed' => $billed, 'product' => $printed, 'options' => $line - $printed,
            'line' => $unit * $qty, 'unit' => $unit];
    }

    /** Kept for the earlier tests: media only. */
    public function unitPrice(float $width, float $height, float $qty, float $rate, float $minArea, array $steps): float
    {
        return $this->quote($width, $height, $qty, $rate, $minArea, $steps)['unit'] ?? 0.0;
    }
}
