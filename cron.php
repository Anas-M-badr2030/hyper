<?php
/**
 * نقطة تشغيل مجدولة عامة — بيتنده من الكرون على السيرفر كل ربع ساعة،
 * والنظام بيقرر لوحده إذا كان ميعاد النسخة التلقائية جه حسب إعدادات صاحب النشاط.
 * مفيش أي بيانات بتظهر هنا.
 */
declare(strict_types=1);
require_once __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/backup.php';

try {
    ensure_schema();
    migrate();
} catch (Throwable $e) {
    error_log('cron schema: ' . $e->getMessage());
    http_response_code(204);
    exit;
}

try {
    backup_tick();
} catch (Throwable $e) {
    error_log('cron: ' . $e->getMessage());
}
http_response_code(204);
