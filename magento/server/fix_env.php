<?php
// Points the moved store's settings file (app/etc/env.php) at this server's database (host db, user root,
// the password setup.sh made). Keeps everything else, including the store's secret key. Prints no secret.
$file = $argv[1] ?? '';
$pass = getenv('DB_PASS');
if (!is_file($file) || $pass === false || $pass === '') {
    fwrite(STDERR, "env.php or the database password is missing\n");
    exit(1);
}
$env = include $file;
if (!is_array($env) || empty($env['db']['connection']) || !is_array($env['db']['connection'])) {
    fwrite(STDERR, "env.php has no database settings\n");
    exit(1);
}
foreach (array_keys($env['db']['connection']) as $name) {
    $env['db']['connection'][$name]['host'] = 'db';
    $env['db']['connection'][$name]['dbname'] = 'magento2';
    $env['db']['connection'][$name]['username'] = 'root';
    $env['db']['connection'][$name]['password'] = $pass;
}
if (file_put_contents($file, "<?php\nreturn " . var_export($env, true) . ";\n") === false) {
    fwrite(STDERR, "Could not write env.php\n");
    exit(1);
}
echo "Store settings now point at this server's database\n";
