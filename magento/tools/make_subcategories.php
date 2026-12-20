<?php
// Local demo: one subcategory per product group of each category (as the current site's menus), products assigned.
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$om->get(Magento\Store\Model\StoreManagerInterface::class)->setCurrentStore(0);
$cats = json_decode(file_get_contents(__DIR__.'/catalog.json'), true);
$catF = $om->get(Magento\Catalog\Model\CategoryFactory::class);
$catRepo = $om->get(Magento\Catalog\Api\CategoryRepositoryInterface::class);
$db = $om->get(Magento\Framework\App\ResourceConnection::class)->getConnection();
$top = []; foreach ($om->create(Magento\Catalog\Model\ResourceModel\Category\Collection::class)->addAttributeToSelect(['name','url_key'])->addFieldToFilter('level', 2) as $c) $top[$c->getUrlKey()] = $c;
$existing = []; foreach ($om->create(Magento\Catalog\Model\ResourceModel\Category\Collection::class)->addAttributeToSelect('name')->addFieldToFilter('level', 3) as $c) $existing[$c->getParentId().'/'.$c->getName()] = $c->getId();
$made = 0; $assigned = 0; $pos = [];
foreach ($cats as $c) {
  $parent = $top[$c['path']] ?? null; if (!$parent) continue;
  $i = 0;
  foreach ($c['groups'] as $g) {
    $key = $parent->getId().'/'.$g['title'];
    if (isset($existing[$key])) { $id = $existing[$key]; }
    else {
      $sub = $catF->create();
      $slug = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($g['title'])), '-');
      $sub->setName($g['title'])->setParentId($parent->getId())->setIsActive(true)->setIncludeInMenu(true)->setIsAnchor(true)->setPosition(++$i)->setUrlKey($c['path'].'-'.$slug);
      $id = $catRepo->save($sub)->getId(); $existing[$key] = $id; $made++;
    }
    foreach ($g['items'] as $it) {
      $sku = $it['sku'] ?: ('NOSKU-'.substr(md5($it['title']),0,8));
      $pid = $db->fetchOne('SELECT entity_id FROM catalog_product_entity WHERE sku = ?', [$sku]);
      if (!$pid) continue;
      $db->insertOnDuplicate('catalog_category_product', ['category_id' => $id, 'product_id' => $pid, 'position' => 0], ['position']);
      $assigned++;
    }
  }
  $parent->setIsAnchor(true); $catRepo->save($parent);
}
echo "subcategories made $made, product links $assigned\n";
