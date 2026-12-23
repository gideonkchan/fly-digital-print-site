<?php
namespace FlyDigital\SizePrice\Model;

use Magento\Framework\App\Config\ScopeConfigInterface;
use Magento\Framework\View\Element\Block\ArgumentInterface;
use Magento\Store\Model\ScopeInterface;

/**
 * The order rules for size-priced items, set in Stores > Configuration > Catalog > Size Pricing:
 * a percent off each piece from a set quantity, and a cutting fee for every started block of
 * pieces once a cart line passes a set quantity. The amounts live in the store's settings only.
 */
class OrderRules implements ArgumentInterface
{
    private const PATH = 'fdp_sizeprice/order/';

    public function __construct(private ScopeConfigInterface $config)
    {
    }

    public function get(): array
    {
        $v = fn(string $key) => (float)$this->config->getValue(self::PATH . $key, ScopeInterface::SCOPE_STORE);
        return [
            'bulkQty' => $v('bulk_qty'),
            'bulkPercent' => min(max($v('bulk_percent'), 0.0), 99.0), // never 100% off or more
            'cutOver' => $v('cut_over'),
            'cutEvery' => $v('cut_every'),
            'cutFee' => $v('cut_fee'),
        ];
    }
}
