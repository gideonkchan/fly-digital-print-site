<?php
namespace FlyDigital\SizePrice\Setup\Patch\Data;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Catalog\Model\Product;
use Magento\Eav\Setup\EavSetupFactory;
use Magento\Framework\Setup\ModuleDataSetupInterface;
use Magento\Framework\Setup\Patch\DataPatchInterface;

/**
 * Stores set up before this patch had the size fields "used in product listing", which also puts
 * them in GraphQL for anyone to read. Prices are for signed-in customers only, so turn that off.
 */
class HideSizeAttributes implements DataPatchInterface
{
    public function __construct(
        private ModuleDataSetupInterface $setup,
        private EavSetupFactory $eavSetupFactory
    ) {
    }

    public function apply()
    {
        $eav = $this->eavSetupFactory->create(['setup' => $this->setup]);
        foreach ([Calculator::ATTR_RATES, Calculator::ATTR_MIN_AREA, Calculator::ATTR_STEPS] as $code) {
            if ($eav->getAttributeId(Product::ENTITY, $code)) {
                $eav->updateAttribute(Product::ENTITY, $code, 'used_in_product_listing', 0);
            }
        }
        return $this;
    }

    public static function getDependencies()
    {
        return [AddSizeAttributes::class];
    }

    public function getAliases()
    {
        return [];
    }
}
