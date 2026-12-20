<?php
// Local demo import: categories and products from the site's catalog.json (no prices).
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$bootstrap = Bootstrap::create(BP, $_SERVER);
$om = $bootstrap->getObjectManager();
$state = $om->get(Magento\Framework\App\State::class);
$state->setAreaCode('adminhtml');
$om->get(Magento\Store\Model\StoreManagerInterface::class)->setCurrentStore(0);
$cats = json_decode(file_get_contents(__DIR__.'/catalog.json'), true);
$catFactory = $om->get(Magento\Catalog\Model\CategoryFactory::class);
$catRepo = $om->get(Magento\Catalog\Api\CategoryRepositoryInterface::class);
$prodRepo = $om->get(Magento\Catalog\Api\ProductRepositoryInterface::class);
$prodFactory = $om->get(Magento\Catalog\Model\ProductFactory::class);
$rootId = 2; $catIds = []; $pos = 1;
$coll = $om->create(Magento\Catalog\Model\ResourceModel\Category\Collection::class)->addAttributeToSelect('name');
$existing = []; foreach ($coll as $c) { $existing[$c->getName()] = $c->getId(); }
foreach ($cats as $c) {
  if (isset($existing[$c['title']])) { $catIds[$c['path']] = $existing[$c['title']]; continue; }
  $cat = $catFactory->create();
  $cat->setName($c['title'])->setParentId($rootId)->setIsActive(true)->setIncludeInMenu(true)
      ->setPosition($pos++)->setUrlKey($c['path'])->setDescription($c['intro']['body'] ?? '')
      ->setMetaDescription($c['description'] ?? '')->setPath('1/2');
  $cat = $catRepo->save($cat);
  $catIds[$c['path']] = $cat->getId();
}
$mediaDir = BP.'/pub/media/import'; @mkdir($mediaDir, 0777, true);
$bySku = [];
foreach ($cats as $c) foreach ($c['groups'] as $g) foreach ($g['items'] as $it) {
  $sku = $it['sku'] ?: ('NOSKU-'.substr(md5($it['title']),0,8));
  if (!isset($bySku[$sku])) $bySku[$sku] = ['it'=>$it,'cats'=>[]];
  $bySku[$sku]['cats'][] = $catIds[$c['path']];
}
$made = 0; $skipped = 0;
foreach ($bySku as $sku => $row) {
  $it = $row['it'];
  try { $prodRepo->get($sku); $skipped++; continue; } catch (\Exception $e) {}
  $p = $prodFactory->create();
  $key = $it['handle'] ?: trim(preg_replace('/[^a-z0-9]+/','-',strtolower($it['title'])),'-');
  $p->setSku($sku)->setName($it['title'])->setAttributeSetId(4)->setTypeId('simple')
    ->setStatus(1)->setVisibility(4)->setPrice(0)->setWebsiteIds([1])->setUrlKey($key.'-'.strtolower($sku))
    ->setCategoryIds(array_values(array_unique($row['cats'])))
    ->setStockData(['use_config_manage_stock'=>0,'manage_stock'=>0,'is_in_stock'=>1,'qty'=>0]);
  if ($it['photo']) {
    $src = '/home/user/site/public'.$it['photo'];
    if (is_file($src)) { $dst = $mediaDir.'/'.basename($src); copy($src,$dst);
      $p->addImageToMediaGallery($dst, ['image','small_image','thumbnail'], false, false); }
  }
  $prodRepo->save($p); $made++;
}
echo "categories ".count($catIds).", products made $made, already there $skipped\n";
