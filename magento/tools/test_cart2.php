<?php
// Checks the cart price of a banner with add-ons against the calculator (prints MATCHES or DIFFERS only).
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('frontend');
$repo = $om->get(Magento\Catalog\Api\ProductRepositoryInterface::class);
$calc = new FlyDigital\SizePrice\Model\Calculator();
foreach ([[36, 72, 1, 'Hemmed Edges', '2” | Sewn | Top Only', true, false], [24, 36, 10, 'Trim to Size', 'None', false, true], [120, 240, 1, 'Hemmed Edges', '3” | Taped | All 4 Sides', true, true]] as [$w, $h, $q, $fin, $pocket, $proof, $nextDay]) {
  $p = $repo->get('101-1001', false, 1, true);
  $opts = []; $sqft = 0; $pct = 0; $line = 0;
  foreach ($p->getOptions() as $o) {
    $t = $o->getTitle();
    if (str_starts_with($t, 'Width')) { $opts[$o->getId()] = $w; continue; }
    if (str_starts_with($t, 'Height')) { $opts[$o->getId()] = $h; continue; }
    $vals = array_values($o->getValues() ?: []);
    if (!$vals) continue;
    $pick = $vals[0];
    foreach ($vals as $v) {
      if ($t === 'Finishing' && $v->getTitle() === $fin) $pick = $v;
      if (str_starts_with($t, 'Pole Pockets') && $v->getTitle() === $pocket) $pick = $v;
      if ($t === 'PDF Proof' && $proof && $v->getPrice() > 0) $pick = $v;
      if ($t === 'Turn Around' && $nextDay && $v->getPriceType() === 'percent') $pick = $v;
    }
    $opts[$o->getId()] = $pick->getOptionTypeId();
    if ($t === 'Media') continue;
    if ($pick->getPriceType() === 'percent') $pct += $pick->getPrice(); elseif ($t === 'PDF Proof') $line += $pick->getPrice(); else $sqft += $pick->getPrice();
  }
  $quote = $om->create(Magento\Quote\Model\Quote::class); $quote->setStoreId(1);
  $item = $quote->addProduct($p, new Magento\Framework\DataObject(['qty' => $q, 'options' => $opts]));
  if (is_string($item)) { echo "error: $item\n"; continue; }
  $quote->collectTotals();
  $exp = $calc->quote($w, $h, $q, $calc->rates($p)[0]['rate'], (float)$p->getData('fdp_min_area'), [], $sqft, $pct, $line, 0, $om->get(FlyDigital\SizePrice\Model\OrderRules::class)->get())['unit'];
  $got = round((float)$item->getPrice(), 2);
  echo "{$w}x{$h} qty $q ($fin, $pocket" . ($proof ? ', proof' : '') . ($nextDay ? ', next day' : '') . "): cart " . ($got == $exp && $got > 0 ? 'MATCHES' : 'DIFFERS') . "\n";
}
