<?php
declare(strict_types=1);
/**
 * النسخ الاحتياطي والجدولة — مشترك بين واجهة النظام والكرون.
 */

// ============================================================ النسخ الاحتياطي

function backup_dir(): string
{
    $dir = dirname(__DIR__) . '/backups';
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    $ht = $dir . '/.htaccess';
    if (!file_exists($ht)) {
        @file_put_contents($ht, "Require all denied\nDeny from all\n");
    }
    return $dir;
}

function backup_tables(): array
{
    return ['users', 'sections', 'items', 'warehouses', 'stock', 'stock_moves', 'invoices', 'invoice_lines',
        'shifts', 'machines', 'payment_methods', 'suppliers', 'purchases', 'purchase_lines', 'supplier_ledger',
        'cash_accounts', 'cash_moves', 'expenses', 'customers', 'points_log', 'recipes', 'recipe_lines',
        'productions', 'orders', 'employees', 'emp_moves', 'emp_attendance', 'acc_journal', 'acc_periods',
        'stocktake_sessions', 'stocktake_lines', 'audit_log', 'settings'];
}

function backup_dump(): string
{
    $pdo = db();
    $mysql = (cfg('driver') === 'mysql');
    $out = "-- نسخة احتياطية — " . (settings_map()['store_name'] ?? '') . "\n";
    $out .= "-- تاريخ: " . now_iso() . "\n";
    if ($mysql) {
        $out .= "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n";
    }
    foreach (backup_tables() as $t) {
        try {
            $ddl = '';
            if ($mysql) {
                $row = one("SHOW CREATE TABLE `$t`");
                $ddl = $row['Create Table'] ?? '';
            } else {
                $ddl = (string)val("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [$t], '');
            }
            if ($ddl !== '') {
                $out .= "\nDROP TABLE IF EXISTS `$t`;\n" . $ddl . ";\n";
            }
            $rows = all("SELECT * FROM `$t`");
            if (!$rows) {
                continue;
            }
            $cols = array_keys($rows[0]);
            $colSql = '`' . implode('`,`', $cols) . '`';
            foreach ($rows as $r) {
                $vals = [];
                foreach ($cols as $c) {
                    $v = $r[$c];
                    $vals[] = ($v === null) ? 'NULL' : $pdo->quote((string)$v);
                }
                $out .= "INSERT INTO `$t` ($colSql) VALUES (" . implode(',', $vals) . ");\n";
            }
        } catch (Throwable $e) {
            $out .= "-- خطأ في الجدول $t: " . $e->getMessage() . "\n";
        }
    }
    if ($mysql) {
        $out .= "\nSET FOREIGN_KEY_CHECKS=1;\n";
    }
    return $out;
}

function backup_run(string $kind = 'manual'): array
{
    $dir = backup_dir();
    if (!is_writable($dir)) {
        fail('مجلد النسخ الاحتياطي مش قابل للكتابة على السيرفر');
    }
    $name = 'backup-' . date('Y-m-d_His') . '-' . $kind . '.sql';
    $sql = backup_dump();
    $path = $dir . '/' . $name;
    if (@file_put_contents($path, $sql) === false) {
        fail('مش قدرنا نكتب ملف النسخة الاحتياطية');
    }
    if (function_exists('gzencode')) {
        $gz = gzencode($sql, 6);
        if ($gz !== false && @file_put_contents($path . '.gz', $gz) !== false) {
            @unlink($path);
            $path .= '.gz';
            $name .= '.gz';
        }
    }
    $keep = (int)val("SELECT v FROM settings WHERE k = 'backup_keep'", [], 14);
    if ($keep < 3) { $keep = 14; }
    $files = glob($dir . '/backup-*.sql*') ?: [];
    usort($files, function ($a, $b) { return filemtime($b) <=> filemtime($a); });
    foreach (array_slice($files, $keep) as $f) {
        @unlink($f);
    }
    if (!one("SELECT k FROM settings WHERE k = ?", ['backup_last'])) {
        q("INSERT INTO settings (k, v) VALUES (?, ?)", ['backup_last', now_iso()]);
    } else {
        q("UPDATE settings SET v = ? WHERE k = ?", [now_iso(), 'backup_last']);
    }
    return ['file' => $name, 'size' => (int)filesize($path), 'at' => now_iso(), 'kind' => $kind];
}

function backup_setting(string $k, string $v): void
{
    if (!one("SELECT k FROM settings WHERE k = ?", [$k])) {
        q("INSERT INTO settings (k, v) VALUES (?, ?)", [$k, $v]);
    } else {
        q("UPDATE settings SET v = ? WHERE k = ?", [$v, $k]);
    }
}

/**
 * هل ميعاد النسخة التلقائية جه حسب إعدادات صاحب النشاط؟
 */
function backup_due(): bool
{
    $st = settings_map();
    if ((string)($st['backup_enabled'] ?? '1') !== '1') {
        return false;
    }
    $freq = (string)($st['backup_freq'] ?? 'daily');
    $hour = (int)($st['backup_hour'] ?? 3);
    $last = trim((string)($st['backup_last'] ?? ''));
    $now  = time();
    $todayAt = strtotime(date('Y-m-d') . ' ' . str_pad((string)$hour, 2, '0', STR_PAD_LEFT) . ':00:00');
    if ($freq === 'weekly') {
        if ($last === '') { return $now >= $todayAt; }
        return (strtotime($last) + 7 * 86400) <= $now;
    }
    if ($last === '') { return $now >= $todayAt; }
    if (substr($last, 0, 10) === date('Y-m-d')) { return false; }
    return $now >= $todayAt;
}

/**
 * بيتنده مع كل استخدام للنظام (وكمان من cron.php) — بينفّذ النسخة لو الميعاد جه.
 */
function backup_tick(): void
{
    $st = settings_map();
    $tick = trim((string)($st['backup_tick'] ?? ''));
    if ($tick !== '' && (time() - strtotime($tick)) < 300) {
        return;
    }
    backup_setting('backup_tick', now_iso());
    if (!backup_due()) {
        return;
    }
    backup_run('auto');
}

function cron_base_url(): string
{
    $set = (string)val("SELECT v FROM settings WHERE k = 'backup_url'", [], '');
    if ($set !== '') {
        return rtrim($set, '/');
    }
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    $host = (string)($_SERVER['HTTP_HOST'] ?? 'localhost');
    $dir = rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api.php'))), '/');
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}

/**
 * العروض الفعّالة النهارده (تاريخ + أيام الأسبوع).
 */
