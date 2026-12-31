<?php
// Copies the product and category pictures from the current store's public addresses into the moved store's
// media folder (/work/m249/pub/media). It only reads the live site, one picture at a time, and skips
// pictures already copied, so it can be run again. Prints counts only.
[$self, $host, $pass] = $argv;
$pdo = fn($db) => new PDO("mysql:host=$host;dbname=$db;charset=utf8", 'root', $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$m1 = $pdo('magento1'); $m2 = $pdo('magento2');

// The old store's own address, from its settings (the secure one, else the plain one).
$base = '';
foreach (['web/secure/base_url', 'web/unsecure/base_url'] as $path) {
    $v = $m1->query("SELECT value FROM core_config_data WHERE path=" . $m1->quote($path) . " AND scope='default'")->fetchColumn();
    if (is_string($v) && preg_match('#^https?://[a-z0-9.-]+/$#i', $v)) { $base = $v; break; }
}
if ($base === '') { fwrite(STDERR, "The old store's web address wasn't found in its settings in a supported form: stopping\n"); exit(1); }
$base = preg_replace('#^http://#i', 'https://', $base);
echo "Copying pictures from " . parse_url($base, PHP_URL_HOST) . "\n";

$files = [];
foreach ($m2->query("SELECT DISTINCT value FROM catalog_product_entity_media_gallery WHERE value LIKE '/%'")->fetchAll(PDO::FETCH_COLUMN) as $v) {
    $files[] = 'catalog/product' . $v;
}
$catImage = $m2->query("SELECT attribute_id FROM eav_attribute WHERE entity_type_id=3 AND attribute_code='image'")->fetchColumn();
if ($catImage) {
    foreach ($m2->query("SELECT DISTINCT value FROM catalog_category_entity_varchar WHERE attribute_id=" . (int)$catImage . " AND value<>''")->fetchAll(PDO::FETCH_COLUMN) as $v) {
        $v = preg_replace('#^/?(pub/)?media/catalog/category/#', '', $v);
        $files[] = 'catalog/category/' . ltrim($v, '/');
    }
}

$ctx = stream_context_create(['http' => ['timeout' => 30, 'user_agent' => 'store-move-kit', 'ignore_errors' => true, 'max_redirects' => 3]]);
$got = $had = $missing = $failed = $skipped = 0;
$inARow = 0;
$report = function () use (&$files, &$got, &$had, &$missing, &$failed, &$skipped) {
    echo "Pictures: " . count($files) . " listed; copied $got, already there $had, not on the old site $missing, failed $failed, skipped $skipped\n";
};
foreach ($files as $rel) {
    // Only plain file paths: letters, digits and . _ - / (no "..", no address parts).
    if (!preg_match('#^[A-Za-z0-9._/-]+$#', $rel) || str_contains($rel, '..')) { $skipped++; continue; }
    $dest = '/work/m249/pub/media/' . $rel;
    if (is_file($dest) && filesize($dest) > 0) { $had++; continue; }
    unset($http_response_header);
    $data = @file_get_contents($base . 'media/' . $rel, false, $ctx);
    usleep(100000); // a tenth of a second after every request, to go easy on the live site
    $status = 0; $type = '';
    foreach ($http_response_header ?? [] as $h) { // the last status line counts (after redirects)
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) { $status = (int)$m[1]; $type = ''; }
        elseif (stripos($h, 'content-type:') === 0) { $type = strtolower(trim(substr($h, 13))); }
    }
    if ($status === 429 || $status === 503) { $report(); fwrite(STDERR, "The site asked to slow down (status $status): stopping. Run it again later.\n"); exit(1); }
    if ($status === 404) { $missing++; $inARow = 0; continue; }
    if ($data === false || $data === '' || $status !== 200 || !str_starts_with($type, 'image/')) {
        $failed++;
        if (++$inARow >= 20) { $report(); fwrite(STDERR, "20 pictures in a row failed (site down or blocking): stopping. Run it again later.\n"); exit(1); }
        continue;
    }
    $inARow = 0;
    @mkdir(dirname($dest), 0775, true);
    // Written to a .part file first, so a run that stops half way never leaves a broken picture behind.
    if (file_put_contents($dest . '.part', $data) !== strlen($data) || !rename($dest . '.part', $dest)) { $failed++; continue; }
    $got++;
}
$report();
