<?php
// After the move: turns the Magento 1 custom-size add-on's settings into our pricing add-on's.
// On the current site a size-priced product has a Media option whose value price is the rate per sq ft,
// add-on values priced per sq ft (price type "area"), per piece ("fixed") or as a percent, and a PDF proof
// whose fee is named in its label ("$5 Fee added at Cart"). Prints counts only.
[$self, $host, $pass] = $argv;
$db = new PDO("mysql:host=$host;dbname=" . (getenv('DB_NAME') ?: 'magento2') . ";charset=utf8", getenv('DB_USER') ?: 'root', $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$attr = fn($code) => $db->query("SELECT attribute_id FROM eav_attribute WHERE entity_type_id=4 AND attribute_code=" . $db->quote($code))->fetchColumn();
$ratesAttr = $attr('fdp_media_rates'); $minAttr = $attr('fdp_min_area');
if (!$ratesAttr || !$minAttr) { fwrite(STDERR, "Our pricing add-on's fields are missing: run setup:upgrade first\n"); exit(1); }

// The Magento 1 add-on's minimum-area field: the first product attribute whose code mentions min and area or sqft.
$minSource = getenv('MIN_AREA_ATTRIBUTE') ?: $db->query("SELECT attribute_code FROM eav_attribute WHERE entity_type_id=4 AND attribute_code REGEXP 'min.*(area|sqft|ft)' AND attribute_code<>'fdp_min_area' LIMIT 1")->fetchColumn();
echo "Minimum-area field from Magento 1: " . ($minSource ?: 'none found (set MIN_AREA_ATTRIBUTE)') . "\n";

$media = $db->query("SELECT o.option_id, o.product_id FROM catalog_product_option o JOIN catalog_product_option_title t ON t.option_id=o.option_id AND t.store_id=0 WHERE TRIM(LEADING '*' FROM t.title)='Media'")->fetchAll(PDO::FETCH_ASSOC);
$sized = $area = $piece = $proof = 0;
foreach ($media as $m) {
    $pid = (int)$m['product_id'];
    $vals = $db->query("SELECT v.option_type_id, tt.title, p.price FROM catalog_product_option_type_value v JOIN catalog_product_option_type_title tt ON tt.option_type_id=v.option_type_id AND tt.store_id=0 LEFT JOIN catalog_product_option_type_price p ON p.option_type_id=v.option_type_id AND p.store_id=0 WHERE v.option_id={$m['option_id']} ORDER BY v.sort_order, v.option_type_id")->fetchAll(PDO::FETCH_ASSOC);
    $rates = [];
    foreach ($vals as $v) {
        $rates[] = ['id' => (int)$v['option_type_id'], 'label' => trim(preg_replace('/\s*\(\$[\d.]+\/ft²\)\s*$/u', '', $v['title'])), 'rate' => (float)$v['price']];
    }
    if (!array_filter($rates, fn($r) => $r['rate'] > 0)) {
        continue; // already set up (no rate left in the option prices): a second run leaves it alone
    }
    // Every change to one product is in one transaction, so a product is either fully set up or untouched.
    $db->beginTransaction();
    foreach ($vals as $v) {
        $db->exec("UPDATE catalog_product_option_type_price SET price=0, price_type='fixed' WHERE option_type_id={$v['option_type_id']}");
    }
    $ins = $db->prepare("INSERT INTO catalog_product_entity_text (attribute_id, store_id, entity_id, value) VALUES (?,0,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)");
    $ins->execute([$ratesAttr, $pid, json_encode($rates)]);
    if ($minSource) {
        $min = $db->query("SELECT COALESCE((SELECT value FROM catalog_product_entity_varchar WHERE entity_id=$pid AND store_id=0 AND attribute_id=(SELECT attribute_id FROM eav_attribute WHERE entity_type_id=4 AND attribute_code=" . $db->quote($minSource) . ")),(SELECT value FROM catalog_product_entity_decimal WHERE entity_id=$pid AND store_id=0 AND attribute_id=(SELECT attribute_id FROM eav_attribute WHERE entity_type_id=4 AND attribute_code=" . $db->quote($minSource) . ")),(SELECT value FROM catalog_product_entity_int WHERE entity_id=$pid AND store_id=0 AND attribute_id=(SELECT attribute_id FROM eav_attribute WHERE entity_type_id=4 AND attribute_code=" . $db->quote($minSource) . ")))")->fetchColumn();
        if ($min !== null && $min !== false) {
            $db->prepare("INSERT INTO catalog_product_entity_decimal (attribute_id, store_id, entity_id, value) VALUES (?,0,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)")->execute([$minAttr, $pid, (float)$min]);
        }
    }
    // Add-ons: Magento 1 "fixed" (non-zero, not Media, not the PDF proof fee) becomes per piece first,
    // then "area" becomes our per-sq-ft (fixed with no marker).
    $piece += $db->exec("UPDATE catalog_product_option_type_value v JOIN catalog_product_option_type_price p ON p.option_type_id=v.option_type_id AND p.store_id=0 JOIN catalog_product_option o ON o.option_id=v.option_id JOIN catalog_product_option_title t ON t.option_id=o.option_id AND t.store_id=0 SET v.sku='fdp:piece' WHERE o.product_id=$pid AND p.price_type='fixed' AND p.price>0 AND TRIM(LEADING '*' FROM t.title)<>'Media' AND t.title NOT LIKE '%PDF Proof%' AND NOT EXISTS (SELECT 1 FROM catalog_product_option_type_title vt WHERE vt.option_type_id=v.option_type_id AND vt.store_id=0 AND vt.title LIKE '%Fee added at Cart%') AND (v.sku IS NULL OR v.sku='')");
    $area += $db->exec("UPDATE catalog_product_option_type_price p JOIN catalog_product_option_type_value v ON v.option_type_id=p.option_type_id JOIN catalog_product_option o ON o.option_id=v.option_id SET p.price_type='fixed' WHERE o.product_id=$pid AND p.price_type='area'");
    $area += $db->exec("UPDATE catalog_product_option_price p JOIN catalog_product_option o ON o.option_id=p.option_id SET p.price_type='fixed' WHERE o.product_id=$pid AND p.price_type='area'");
    // PDF proof: the fee is in the label; charge it once per cart line.
    foreach ($db->query("SELECT v.option_type_id, tt.title FROM catalog_product_option_type_value v JOIN catalog_product_option_type_title tt ON tt.option_type_id=v.option_type_id AND tt.store_id=0 JOIN catalog_product_option o ON o.option_id=v.option_id WHERE o.product_id=$pid")->fetchAll(PDO::FETCH_ASSOC) as $v) {
        if (preg_match('/\$([\d.]+)\s*Fee added at Cart/i', $v['title'], $mm)) {
            $db->exec("UPDATE catalog_product_option_type_price SET price=" . (float)$mm[1] . ", price_type='fixed' WHERE option_type_id={$v['option_type_id']} AND store_id=0");
            $proof++;
        }
    }
    $db->exec("UPDATE catalog_product_entity SET has_options=1, required_options=1 WHERE entity_id=$pid");
    $db->commit();
    $sized++;
}
echo "Size-priced products set up: $sized; per-sq-ft add-ons: $area; per-piece add-ons: $piece; PDF proof fees: $proof\n";
$left = $db->query("SELECT COUNT(*) FROM catalog_product_option_type_price WHERE price_type NOT IN ('fixed','percent')")->fetchColumn();
echo "Option prices with an unknown price type left: $left (should be 0)\n";
