<?php
namespace FlyDigital\SizePrice\Setup\Patch\Data;

use FlyDigital\SizePrice\Model\Calculator;
use Magento\Catalog\Model\Product;
use Magento\Eav\Model\Entity\Attribute\ScopedAttributeInterface;
use Magento\Eav\Setup\EavSetupFactory;
use Magento\Framework\Setup\ModuleDataSetupInterface;
use Magento\Framework\Setup\Patch\DataPatchInterface;

class AddSizeAttributes implements DataPatchInterface
{
    public function __construct(
        private ModuleDataSetupInterface $setup,
        private EavSetupFactory $eavSetupFactory
    ) {
    }

    public function apply()
    {
        $eav = $this->eavSetupFactory->create(['setup' => $this->setup]);
        $common = [
            'group' => 'Size Pricing',
            'required' => false,
            'user_defined' => true,
            'global' => ScopedAttributeInterface::SCOPE_GLOBAL,
            'visible_on_front' => false,
            'used_in_product_listing' => false, // keeps the rates out of listings and GraphQL; cart lines load them through catalog_attributes.xml
            'searchable' => false,
            'filterable' => false,
            'comparable' => false,
        ];
        $eav->addAttribute(Product::ENTITY, Calculator::ATTR_RATES, $common + [
            'type' => 'text', 'input' => 'textarea', 'label' => 'Media rates ($ per sq ft, JSON list of label and rate)',
        ]);
        $eav->addAttribute(Product::ENTITY, Calculator::ATTR_MIN_AREA, $common + [
            'type' => 'decimal', 'input' => 'text', 'label' => 'Minimum billed area (sq ft per cart line)',
        ]);
        $eav->addAttribute(Product::ENTITY, Calculator::ATTR_STEPS, $common + [
            'type' => 'text', 'input' => 'textarea', 'label' => 'Area discounts (JSON list of [sq ft, percent off])',
        ]);
        return $this;
    }

    public static function getDependencies()
    {
        return [];
    }

    public function getAliases()
    {
        return [];
    }
}
