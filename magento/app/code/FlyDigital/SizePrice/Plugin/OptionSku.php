<?php
namespace FlyDigital\SizePrice\Plugin;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Catalog\Model\Product\Type\AbstractType;

/** The per-piece marker is kept in an add-on value's SKU; keep it out of the item number on orders and invoices. */
class OptionSku
{
    public function afterGetOptionSku(AbstractType $subject, $result)
    {
        return is_string($result) ? str_replace('-' . Calculator::PER_PIECE_SKU, '', $result) : $result;
    }
}
