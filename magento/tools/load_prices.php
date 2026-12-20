<?php
// Local demo only: reads the private price files at run time and writes them into this computer's
// Magento database. Prints counts only. No price is kept in this script or in any repo.
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$om->get(Magento\Store\Model\StoreManagerInterface::class)->setCurrentStore(0);
$dir = '/home/user/.scratch-prices/';
$prices = json_decode(file_get_contents($dir.'prices.json'), true);
$regular = json_decode(file_get_contents($dir.'regular.json'), true);
$rates = json_decode(file_get_contents($dir.'size-rates.json'), true);
$minArea = json_decode(file_get_contents($dir.'min-area.json'), true);
$repo = $om->get(Magento\Catalog\Api\ProductRepositoryInterface::class);
$optFactory = $om->get(Magento\Catalog\Api\Data\ProductCustomOptionInterfaceFactory::class);
$valFactory = $om->get(Magento\Catalog\Api\Data\ProductCustomOptionValuesInterfaceFactory::class);
$optRepo = $om->get(Magento\Catalog\Api\ProductCustomOptionRepositoryInterface::class);
$fixed = $size = $missing = 0;
$coll = $om->create(Magento\Catalog\Model\ResourceModel\Product\Collection::class)->addAttributeToSelect('*');
foreach ($coll as $row) {
  $sku = $row->getSku();
  $p = $repo->get($sku, true, 0, true);
  if (isset($rates[$sku])) {
    $list = [];
    foreach (array_values($rates[$sku]) as $i => $r) { $list[] = ['label' => 'Media choice '.($i+1), 'rate' => (float)$r]; }
    $p->setData('fdp_media_rates', json_encode($list));
    $p->setData('fdp_min_area', (float)($minArea[$sku] ?? 0));
    $p->setPrice(0);
    $p->setHasOptions(1)->setRequiredOptions(1);
    $repo->save($p);
    foreach ($optRepo->getProductOptions($p) as $o) { $optRepo->delete($o); }
    $sort = 1;
    foreach (['Width (in)', 'Height (in)'] as $title) {
      $o = $optFactory->create();
      $o->setProductSku($sku)->setTitle($title)->setType('field')->setIsRequire(true)->setSortOrder($sort++)->setPrice(0)->setPriceType('fixed')->setMaxCharacters(8);
      $optRepo->save($o);
    }
    if (count($list) > 1) {
      $o = $optFactory->create();
      $o->setProductSku($sku)->setTitle('Media')->setType('drop_down')->setIsRequire(true)->setSortOrder($sort++);
      $vals = [];
      foreach ($list as $i => $m) { $v = $valFactory->create(); $v->setTitle($m['label'])->setPrice(0)->setPriceType('fixed')->setSortOrder($i+1); $vals[] = $v; }
      $o->setValues($vals);
      $optRepo->save($o);
    }
    $om->get(Magento\Framework\App\ResourceConnection::class)->getConnection()->update("catalog_product_entity", ["has_options" => 1, "required_options" => 1], ["sku = ?" => $sku]);
    $size++;
  } elseif (isset($prices[$sku])) {
    if (isset($regular[$sku])) { $p->setPrice((float)$regular[$sku])->setSpecialPrice((float)$prices[$sku]); }
    else { $p->setPrice((float)$prices[$sku]); }
    $repo->save($p); $fixed++;
  } else { $missing++; }
}
echo "fixed-price set $fixed, size-priced set $size, no price found $missing\n";
