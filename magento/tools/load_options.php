<?php
// Local demo: rebuilds the option form of the products named in a private options file
// (php load_options.php /home/user/.scratch-prices/options-banners.json). Prints counts only.
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$om->get(Magento\Store\Model\StoreManagerInterface::class)->setCurrentStore(0);
$cfg = json_decode(file_get_contents($argv[1]), true);
$repo = $om->get(Magento\Catalog\Api\ProductRepositoryInterface::class);
$optRepo = $om->get(Magento\Catalog\Api\ProductCustomOptionRepositoryInterface::class);
$optF = $om->get(Magento\Catalog\Api\Data\ProductCustomOptionInterfaceFactory::class);
$valF = $om->get(Magento\Catalog\Api\Data\ProductCustomOptionValuesInterfaceFactory::class);
$done = 0;
foreach ($cfg['dims'] as $sku => [$wTitle, $hTitle, $wMax, $hMax]) {
  $p = $repo->get($sku, true, 0, true);
  $rates = json_decode((string)$p->getData('fdp_media_rates'), true) ?: [];
  foreach ($optRepo->getProductOptions($p) as $o) { $optRepo->delete($o); }
  $sort = 1;
  foreach ([[$wTitle, $wMax], [$hTitle, $hMax]] as [$t, $max]) {
    $o = $optF->create();
    $o->setProductSku($sku)->setTitle($t)->setType('field')->setIsRequire(true)->setSortOrder($sort++)->setPrice(0)->setPriceType('fixed')->setMaxCharacters(8);
    $optRepo->save($o);
  }
  $o = $optF->create();
  $o->setProductSku($sku)->setTitle('Media')->setType('radio')->setIsRequire(true)->setSortOrder($sort++);
  $vals = [];
  foreach ($rates as $i => $r) {
    $label = ($i === 0 && isset($cfg['media'][$sku])) ? $cfg['media'][$sku] : $r['label'];
    $v = $valF->create(); $v->setTitle(sprintf('%s ($%.2f/ft²)', $label, $r['rate']))->setPrice(0)->setPriceType('fixed')->setSortOrder($i + 1); $vals[] = $v;
  }
  $o->setValues($vals); $optRepo->save($o);
  foreach ($cfg['options'] as $def) {
    $o = $optF->create();
    $o->setProductSku($sku)->setTitle($def['title'])->setType($def['type'])->setIsRequire($def['required'])->setSortOrder($sort++);
    if ($def['type'] === 'area') { $o->setPrice(0)->setPriceType('fixed'); }
    else {
      $vals = [];
      foreach ($def['values'] as $i => $val) {
        $v = $valF->create(); $v->setTitle($val[0])->setPrice($val[1])->setPriceType($val[2] ?? 'fixed')->setSortOrder($i + 1); $vals[] = $v;
      }
      $o->setValues($vals);
    }
    $optRepo->save($o);
  }
  $db = $om->get(Magento\Framework\App\ResourceConnection::class)->getConnection();
  $db->update("catalog_product_entity", ["has_options" => 1, "required_options" => 1], ["sku = ?" => $sku]);
  $done++;
}
echo "option forms rebuilt: $done\n";
