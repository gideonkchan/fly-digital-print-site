<?php
// Reads the move tool's log and tells it to skip the tables and fields of Magento 1 add-ons that Magento 2
// has no place for (store credit, reward points, the custom-size add-on and others). Prints what it skipped.
// Store credit balances and the custom-size settings are moved by our own steps, not lost.
[$self, $tool, $log] = $argv;
$ver = getenv('M1_VERSION') ?: '1.9.4.5';
$mapFile = "$tool/etc/opensource-to-opensource/$ver/fdp-map.xml";
$text = is_file($log) ? file_get_contents($log) : '';
$dom = new DOMDocument(); $dom->preserveWhiteSpace = false; $dom->formatOutput = true; $dom->load($mapFile);
$xp = new DOMXPath($dom);
$added = 0;
$add = function (string $side, string $kind, string $value) use ($dom, $xp, &$added) {
    $rules = $kind === 'document' ? 'document_rules' : 'field_rules';
    $root = $xp->query("/map/$side/$rules")->item(0);
    foreach ($xp->query("/map/$side/$rules/ignore/$kind") as $n) {
        if (trim($n->textContent) === $value) { return; }
    }
    $ignore = $dom->createElement('ignore'); $ignore->appendChild($dom->createElement($kind, $value));
    $root->insertBefore($ignore, $root->firstChild); $added++;
};
foreach (['Source' => 'source', 'Destination' => 'destination'] as $label => $side) {
    if (preg_match_all("/$label documents are not mapped: ([^\n]+)/", $text, $m)) {
        foreach ($m[1] as $list) foreach (preg_split('/\s*,\s*/', trim($list)) as $doc) if ($doc !== '') $add($side, 'document', $doc);
    }
    if (preg_match_all("/$label fields are not mapped\. Document: ([^.\s]+)\. Fields: ([^\n]+)/", $text, $m, PREG_SET_ORDER)) {
        foreach ($m as [, $doc, $list]) foreach (preg_split('/\s*,\s*/', trim($list)) as $f) if ($f !== '') $add($side, 'field', "$doc.$f");
    }
}
$dom->save($mapFile);
echo "Skipped $added add-on tables or fields\n";
