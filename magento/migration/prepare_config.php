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
$key = is_file('/kit/private/crypt_key.txt') ? trim(file_get_contents('/kit/private/crypt_key.txt')) : '';
$xml = preg_replace('#<crypt_key\s*/>#', '<crypt_key>' . htmlspecialchars($key) . '</crypt_key>', $xml);
file_put_contents("$base/fdp-config.xml", $xml);
echo "Settings written for Magento $ver" . ($key === '' ? ' (no crypt key found: encrypted settings will not move)' : '') . "\n";
