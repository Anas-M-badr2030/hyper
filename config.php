<?php
/**
 * إعدادات نظام هايبر ابن الوليد
 * -------------------------------------------------
 * على الاستضافة (Hostinger): اعمل ملف config.local.php جنب الملف ده وحط فيه بيانات قاعدة MySQL،
 * أو استخدم صفحة install.php مرة واحدة وهي هتعمله لوحدها.
 * على جهاز التطوير: من غير أي إعداد — بيشتغل بـ SQLite تلقائي.
 */
$base = [
    'driver' => getenv('HYPER_DB') ?: 'sqlite',

    'sqlite_path' => __DIR__ . '/data/hyper.sqlite',

    'mysql' => [
        'host'   => 'localhost',
        'port'   => 3306,
        'name'   => 'hyper_pos',
        'user'   => 'hyper_user',
        'pass'   => '',
        'charset'=> 'utf8mb4',
    ],

    'store' => [
        'name'   => 'هايبر ابن الوليد',
        'branch' => 'الفرع الرئيسي',
        'phone'  => '',
        'address'=> '',
    ],

    'timezone' => 'Africa/Cairo',
    'version'  => '1.0.0',
];

$localFile = __DIR__ . '/config.local.php';
if (is_file($localFile)) {
    $local = require $localFile;
    if (is_array($local)) {
        $base = array_replace_recursive($base, $local);
    }
}

return $base;
