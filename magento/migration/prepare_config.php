<?php
// Writes the move tool's settings file: database names, our own map file, and the Magento 1 crypt key read from
// ./private/crypt_key.txt (the owner copies it there from app/etc/local.xml; it is never printed).
// Reads the Magento 1 crypt key from private\crypt_key.txt (never printed). Windows hides known extensions,
// so Notepad may have saved crypt_key.txt.txt, and it may save UTF-16 or add a BOM.
function fdp_crypt_key(): string
{
    $found = false;
    foreach (['/kit/private/crypt_key.txt', '/kit/private/crypt_key.txt.txt', '/kit/private/crypt_key'] as $f) {
        if (!is_file($f)) {
            continue;
        }
        $found = true;
        $raw = (string)file_get_contents($f);
        if (str_starts_with($raw, "\xFF\xFE") || str_starts_with($raw, "\xFE\xFF")) {
            $raw = mb_convert_encoding(substr($raw, 2), 'UTF-8', str_starts_with($raw, "\xFF\xFE") ? 'UTF-16LE' : 'UTF-16BE');
        }
        $key = trim(preg_replace('/^\xEF\xBB\xBF/', '', $raw));
        if ($key === '') {
            continue;
        }
        // Usually 32 letters and digits; admins could type their own, so any printable text up to 56 characters.
        if (preg_match('/^[\x21-\x7E]{1,56}$/', $key)) {
            return $key;
        }
        fwrite(STDERR, "The crypt key file was found but isn't readable as one line of plain text: save it again in Notepad as UTF-8, with only the key in it.\n");
        exit(1);
    }
    fwrite(STDERR, $found
        ? "The crypt key file is empty: copy the key from app/etc/local.xml into private\\crypt_key.txt (README step 5), then run again.\n"
        : "The Magento 1 crypt key was not found: save it alone in private\\crypt_key.txt (README step 5), then run again.\n");
    exit(1);
}

if (($argv[1] ?? '') === '--check-key') {
    fdp_crypt_key();
    echo "Crypt key found\n";
    exit(0);
}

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
$key = fdp_crypt_key();
$xml = preg_replace_callback('#<crypt_key\s*/>|<crypt_key>\s*</crypt_key>#', fn() => '<crypt_key>' . htmlspecialchars($key, ENT_XML1) . '</crypt_key>', $xml);
file_put_contents("$base/fdp-config.xml", $xml);
echo "Settings written for Magento $ver, with the crypt key\n";
