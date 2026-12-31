<?php
// Writes the move tool's settings file: database names, our own map file, and the Magento 1 crypt key read from
// ./private/crypt_key.txt (the owner copies it there from app/etc/local.xml; it is never printed).
[$self, $tool, $host, $pass] = $argv;
$ver = getenv('M1_VERSION') ?: '1.9.4.5';
$base = "$tool/etc/opensource-to-opensource";
$xml = file_get_contents("$base/$ver/config.xml.dist");
$xml = preg_replace('#<source>\s*<database[^>]*/>#', "<source>\n        <database host=\"$host\" name=\"magento1\" user=\"root\" password=\"$pass\"/>", $xml);
$xml = preg_replace('#<destination>\s*<database[^>]*/>#', "<destination>\n        <database host=\"$host\" name=\"magento2\" user=\"root\" password=\"$pass\"/>", $xml);
if (!is_file("$base/$ver/fdp-map.xml")) {
    copy("$base/$ver/map.xml.dist", "$base/$ver/fdp-map.xml");
}
$xml = str_replace("$ver/map.xml.dist", "$ver/fdp-map.xml", $xml);
// Windows hides known extensions, so Notepad may have saved crypt_key.txt.txt; it may also add a BOM.
$key = '';
foreach (['/kit/private/crypt_key.txt', '/kit/private/crypt_key.txt.txt', '/kit/private/crypt_key'] as $f) {
    if (is_file($f)) {
        $key = trim(preg_replace('/^\xEF\xBB\xBF/', '', file_get_contents($f)));
        break;
    }
}
if (!preg_match('/^[A-Za-z0-9]{16,64}$/', $key)) {
    // The move tool refuses to start without it, so stop here with a clear message (the key is never printed).
    fwrite(STDERR, "The Magento 1 crypt key was not found: save it alone in private\\crypt_key.txt (see README step 4), then run again.\n");
    exit(1);
}
$xml = preg_replace('#<crypt_key\s*/>|<crypt_key>\s*</crypt_key>#', '<crypt_key>' . $key . '</crypt_key>', $xml);
file_put_contents("$base/fdp-config.xml", $xml);
echo "Settings written for Magento $ver, with the crypt key\n";
