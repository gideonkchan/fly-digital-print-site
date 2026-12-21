<?php
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('frontend');
$repo = $om->get(Magento\Catalog\Api\ProductRepositoryInterface::class);
$calc = new FlyDigital\SizePrice\Model\Calculator();
$ok = 0; $bad = 0;
foreach ([['101-1004',36,72,1],['101-1004',12,12,1],['101-1004',24,36,25],['601-1022',18,24,10]] as [$sku,$w,$h,$q]) {
  $quote = $om->create(Magento\Quote\Model\Quote::class); $quote->setStoreId(1);
  $p = $repo->get($sku, false, 1, true);
  $opts = []; $media = null;
  foreach ($p->getOptions() as $o) { if ($o->getTitle()=='Width (in)') $opts[$o->getId()]=$w; if ($o->getTitle()=='Height (in)') $opts[$o->getId()]=$h; if ($o->getTitle()=='Media') { $v=array_values($o->getValues())[0]; $opts[$o->getId()]=$v->getOptionTypeId(); } }
  $item = $quote->addProduct($p, new Magento\Framework\DataObject(['qty'=>$q,'options'=>$opts]));
  if (is_string($item)) { echo "$sku error: $item\n"; continue; }
  $quote->collectTotals();
  $expect = $calc->quote($w,$h,$q,$calc->rates($p)[0]['rate'],(float)$p->getData('fdp_min_area'),[],0,0,0,0,$om->get(FlyDigital\SizePrice\Model\OrderRules::class)->get())['unit'];
  $got = round((float)$item->getPrice(),2);
  echo "$sku {$w}x{$h} qty $q: cart price ".($got==$expect?'MATCHES':'DIFFERS')." the formula\n";
}
