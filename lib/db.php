<?php
declare(strict_types=1);
/**
 * طبقة قاعدة البيانات — MySQL على الاستضافة، SQLite على جهاز التطوير.
 * كل الاستعلامات مكتوبة بصيغة تعمل على الاثنين.
 */

function cfg(?string $key = null)
{
    static $c = null;
    if ($c === null) {
        $c = require __DIR__ . '/../config.php';
        date_default_timezone_set($c['timezone'] ?? 'Africa/Cairo');
    }
    return $key === null ? $c : ($c[$key] ?? null);
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $c = cfg();
    $opts = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        // على MariaDB/MySQL بنستخدم التحضير المُحاكى عشان SHOW/DDL تشتغل مع كل الإصدارات
        PDO::ATTR_EMULATE_PREPARES   => (($c['driver'] ?? 'sqlite') === 'mysql'),
    ];
    if (($c['driver'] ?? 'sqlite') === 'mysql') {
        $m = $c['mysql'];
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $m['host'], (int)$m['port'], $m['name'], $m['charset']);
        $pdo = new PDO($dsn, $m['user'], $m['pass'], $opts);
        $pdo->exec("SET time_zone = '+02:00'");
    } else {
        $path = $c['sqlite_path'];
        if (!is_dir(dirname($path))) {
            @mkdir(dirname($path), 0775, true);
        }
        $pdo = new PDO('sqlite:' . $path, null, null, $opts);
        $pdo->exec('PRAGMA journal_mode=WAL');
        $pdo->exec('PRAGMA busy_timeout=8000');
        $pdo->exec('PRAGMA foreign_keys=ON');
    }
    return $pdo;
}

function db_driver(): string
{
    return (string)(cfg('driver') ?? 'sqlite');
}

/**
 * تفريغ قاعدة البيانات بالكامل — بتمسح كل الجداول الموجودة (لو كان في محاولة تثبيت قديمة).
 * بترجع عدد الجداول اللي اتمسحت.
 */
function db_wipe_all(): int
{
    $pdo = db();
    $n = 0;
    if (db_driver() === 'mysql') {
        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tables as $t) {
            $name = str_replace('`', '', (string)$t);
            if ($name === '') {
                continue;
            }
            $pdo->exec('DROP TABLE IF EXISTS `' . $name . '`');
            $n++;
        }
        $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
    } else {
        $pdo->exec('PRAGMA foreign_keys=OFF');
        $tables = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($tables as $t) {
            $name = str_replace('"', '', (string)$t);
            if ($name === '') {
                continue;
            }
            $pdo->exec('DROP TABLE IF EXISTS "' . $name . '"');
            $n++;
        }
        $pdo->exec('PRAGMA foreign_keys=ON');
    }
    return $n;
}

function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

function all(string $sql, array $params = []): array
{
    return q($sql, $params)->fetchAll();
}

function one(string $sql, array $params = []): ?array
{
    $r = q($sql, $params)->fetch();
    return $r === false ? null : $r;
}

function val(string $sql, array $params = [], $default = null)
{
    $r = q($sql, $params)->fetch(PDO::FETCH_NUM);
    return ($r === false || $r[0] === null) ? $default : $r[0];
}

function now_iso(): string
{
    static $tzDone = false;
    if (!$tzDone) {
        @date_default_timezone_set((string)(cfg('timezone') ?: 'Africa/Cairo'));
        $tzDone = true;
    }
    return date('Y-m-d H:i:s');
}

function ensure_schema(): void
{
    $pdo = db();
    $mysql = (cfg('driver') === 'mysql');

    $id    = $mysql ? 'INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $int   = $mysql ? 'INT' : 'INTEGER';
    $money = $mysql ? 'DECIMAL(14,2)' : 'REAL';
    $qty   = $mysql ? 'DECIMAL(14,3)' : 'REAL';
    $str   = function (int $n) use ($mysql) { return $mysql ? "VARCHAR($n)" : 'TEXT'; };
    $txt   = 'TEXT';
    $tail  = $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '';

    $tables = [];

    $tables[] = "CREATE TABLE IF NOT EXISTS users (
        id $id,
        name {$str(120)} NOT NULL,
        username {$str(60)} NOT NULL,
        pin_hash {$str(255)} NOT NULL,
        role {$str(20)} NOT NULL DEFAULT 'cashier',
        permissions $txt,
        branch {$str(120)},
        branch_locked $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS sessions (
        token {$str(64)} NOT NULL PRIMARY KEY,
        user_id $int NOT NULL,
        device {$str(80)},
        created_at {$str(19)},
        last_seen {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS sections (
        id $id,
        name {$str(120)} NOT NULL,
        parent_id $int,
        sort $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS items (
        id $id,
        name {$str(160)} NOT NULL,
        code {$str(40)},
        barcode {$str(40)},
        section_id $int,
        unit {$str(20)} NOT NULL DEFAULT 'قطعة',
        is_weighed $int NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        price $money NOT NULL DEFAULT 0,
        min_qty $qty NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1,
        created_at {$str(19)},
        updated_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS warehouses (
        id $id,
        name {$str(120)} NOT NULL,
        is_default $int NOT NULL DEFAULT 0
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS branches (
        id $id,
        name {$str(120)} NOT NULL,
        phone {$str(40)},
        address {$str(255)},
        sort $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS stock (
        item_id $int NOT NULL,
        warehouse_id $int NOT NULL,
        qty $qty NOT NULL DEFAULT 0,
        PRIMARY KEY (item_id, warehouse_id)
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS stock_moves (
        id $id,
        item_id $int NOT NULL,
        warehouse_id $int NOT NULL DEFAULT 1,
        qty $qty NOT NULL,
        kind {$str(24)} NOT NULL,
        ref_type {$str(24)},
        ref_id $int,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS invoices (
        id $id,
        no $int NOT NULL DEFAULT 0,
        kind {$str(12)} NOT NULL DEFAULT 'sale',
        device {$str(80)},
        user_id $int,
        shift_id $int,
        customer_phone {$str(30)},
        subtotal $money NOT NULL DEFAULT 0,
        discount $money NOT NULL DEFAULT 0,
        total $money NOT NULL DEFAULT 0,
        pay_cash $money NOT NULL DEFAULT 0,
        pay_visa $money NOT NULL DEFAULT 0,
        pay_fawry $money NOT NULL DEFAULT 0,
        pay_makseb $money NOT NULL DEFAULT 0,
        change_due $money NOT NULL DEFAULT 0,
        status {$str(16)} NOT NULL DEFAULT 'closed',
        uuid {$str(64)},
        ref_invoice $int,
        note {$str(255)},
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS invoice_lines (
        id $id,
        invoice_id $int NOT NULL,
        item_id $int,
        name {$str(160)},
        qty $qty NOT NULL DEFAULT 0,
        price $money NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        discount $money NOT NULL DEFAULT 0,
        total $money NOT NULL DEFAULT 0,
        returned $qty NOT NULL DEFAULT 0,
        batch_info TEXT
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS shifts (
        id $id,
        user_id $int NOT NULL,
        device {$str(80)},
        opened_at {$str(19)},
        closed_at {$str(19)},
        opening_cash $money NOT NULL DEFAULT 0,
        expected_cash $money NOT NULL DEFAULT 0,
        counted_cash $money NOT NULL DEFAULT 0,
        diff $money NOT NULL DEFAULT 0,
        sales_total $money NOT NULL DEFAULT 0,
        invoices_count $int NOT NULL DEFAULT 0,
        note $txt,
        status {$str(12)} NOT NULL DEFAULT 'open'
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS machines (
        id $id,
        code {$str(30)} NOT NULL,
        name {$str(120)} NOT NULL,
        color {$str(9)},
        sort $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1
    )$tail";

    // حساب كل خدمة مدفوعات: رصيد بيتحمّل من الدرج أو الخزينة، ومصروف على الفواتير
    $tables[] = "CREATE TABLE IF NOT EXISTS machine_moves (
        id $id,
        machine_id $int NOT NULL,
        ts {$str(19)},
        kind {$str(16)} NOT NULL DEFAULT 'load',
        dir {$str(4)} NOT NULL DEFAULT 'in',
        amount $money NOT NULL DEFAULT 0,
        ref_type {$str(20)},
        ref_id $int,
        note $txt,
        user_id $int,
        user_name {$str(120)},
        shift_id $int,
        closing_id $int,
        branch {$str(120)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS machine_closings (
        id $id,
        machine_id $int NOT NULL,
        from_at {$str(19)},
        closed_at {$str(19)},
        opening $money NOT NULL DEFAULT 0,
        in_total $money NOT NULL DEFAULT 0,
        out_total $money NOT NULL DEFAULT 0,
        commission $money NOT NULL DEFAULT 0,
        expected $money NOT NULL DEFAULT 0,
        counted $money NOT NULL DEFAULT 0,
        diff $money NOT NULL DEFAULT 0,
        note $txt,
        user_id $int,
        user_name {$str(120)},
        branch {$str(120)},
        last_move_id $int
    )$tail";

    // تحصيل فاتورة خدمة: المبلغ اللي دفعه العميل + نصيب المزود + العمولة
    $tables[] = "CREATE TABLE IF NOT EXISTS service_payments (
        id $id,
        machine_id $int NOT NULL,
        item_id $int,
        name {$str(160)},
        collected $money NOT NULL DEFAULT 0,
        bill $money NOT NULL DEFAULT 0,
        commission $money NOT NULL DEFAULT 0,
        invoice_id $int,
        shift_id $int,
        user_id $int,
        user_name {$str(120)},
        branch {$str(120)},
        note $txt,
        created_at {$str(19)}
    )$tail";

    // طلبات إلغاء فواتير: الكاشير بيطلب، والمدير يوافق أو يرفض
    $tables[] = "CREATE TABLE IF NOT EXISTS cancel_requests (
        id $id,
        invoice_id $int NOT NULL,
        invoice_no $int,
        invoice_total $money NOT NULL DEFAULT 0,
        reason $txt,
        status {$str(12)} NOT NULL DEFAULT 'pending',
        requested_by $int,
        requested_name {$str(120)},
        requested_at {$str(19)},
        decided_by $int,
        decided_name {$str(120)},
        decided_at {$str(19)},
        decision_note $txt,
        branch {$str(120)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS suppliers (
        id $id,
        name {$str(160)} NOT NULL,
        phone {$str(40)},
        address {$str(255)},
        opening_balance $money NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS purchases (
        id $id,
        no $int NOT NULL DEFAULT 0,
        supplier_id $int,
        invoice_no {$str(60)},
        pdate {$str(19)},
        total $money NOT NULL DEFAULT 0,
        paid $money NOT NULL DEFAULT 0,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS purchase_lines (
        id $id,
        purchase_id $int NOT NULL,
        item_id $int,
        name {$str(160)},
        qty $qty NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        total $money NOT NULL DEFAULT 0,
        expiry_date {$str(10)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS supplier_ledger (
        id $id,
        supplier_id $int NOT NULL,
        kind {$str(20)} NOT NULL,
        amount $money NOT NULL DEFAULT 0,
        ref_type {$str(20)},
        ref_id $int,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS cash_accounts (
        id $id,
        name {$str(120)} NOT NULL,
        kind {$str(20)} NOT NULL DEFAULT 'cash',
        opening $money NOT NULL DEFAULT 0,
        sort $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS cash_moves (
        id $id,
        account_id $int NOT NULL,
        dir {$str(6)} NOT NULL DEFAULT 'out',
        amount $money NOT NULL DEFAULT 0,
        ref_type {$str(20)},
        ref_id $int,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS expenses (
        id $id,
        account_id $int,
        category {$str(60)},
        amount $money NOT NULL DEFAULT 0,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS customers (
        id $id,
        phone {$str(30)} NOT NULL,
        name {$str(120)},
        points $qty NOT NULL DEFAULT 0,
        total_spent $money NOT NULL DEFAULT 0,
        visits $int NOT NULL DEFAULT 0,
        created_at {$str(19)},
        updated_at {$str(19)}
    )$tail";

    // طلبات استرجاع كلمة سر حسابات العملاء: العميل بيطلب، والفرع بيعمل كلمة سر ويبعتها له على واتساب
    $tables[] = "CREATE TABLE IF NOT EXISTS pass_requests (
        id $id,
        customer_id $int,
        phone {$str(30)} NOT NULL,
        status {$str(12)} NOT NULL DEFAULT 'new',
        note {$str(200)},
        created_at {$str(19)},
        expires_at {$str(19)},
        done_at {$str(19)},
        done_by $int
    )$tail";

    // جلسات دخول عملاء تطبيق الطلبات: بيانات الولاء تطلع بس لصاحب الحساب
    $tables[] = "CREATE TABLE IF NOT EXISTS customer_sessions (
        token {$str(64)} NOT NULL,
        customer_id $int NOT NULL,
        device {$str(80)},
        created_at {$str(19)},
        last_seen {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS points_log (
        id $id,
        customer_id $int NOT NULL,
        invoice_id $int,
        kind {$str(12)} NOT NULL,
        points $qty NOT NULL DEFAULT 0,
        note {$str(255)},
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS recipes (
        id $id,
        item_id $int NOT NULL,
        qty_out $qty NOT NULL DEFAULT 1,
        note {$str(255)},
        active $int NOT NULL DEFAULT 1,
        updated_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS recipe_lines (
        id $id,
        recipe_id $int NOT NULL,
        component_id $int NOT NULL,
        qty $qty NOT NULL DEFAULT 0
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS productions (
        id $id,
        no $int NOT NULL DEFAULT 0,
        item_id $int NOT NULL,
        qty $qty NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS payment_methods (
        id $id,
        code {$str(30)} NOT NULL,
        name {$str(60)} NOT NULL,
        is_cash $int NOT NULL DEFAULT 0,
        sort $int NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS orders (
        id $id,
        no $int NOT NULL DEFAULT 0,
        customer_name {$str(120)},
        phone {$str(30)},
        address {$txt},
        note {$str(255)},
        total $money NOT NULL DEFAULT 0,
        status {$str(16)} NOT NULL DEFAULT 'new',
        items_json $txt,
        invoice_id $int,
        created_at {$str(19)},
        confirmed_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS employees (
        id $id,
        name {$str(120)} NOT NULL,
        phone {$str(30)},
        job {$str(80)},
        branch {$str(80)},
        salary $money NOT NULL DEFAULT 0,
        hire_date {$str(19)},
        user_id $int,
        active $int NOT NULL DEFAULT 1,
        note {$str(255)},
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS emp_moves (
        id $id,
        employee_id $int NOT NULL,
        kind {$str(16)} NOT NULL DEFAULT 'advance',
        amount $money NOT NULL DEFAULT 0,
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS emp_attendance (
        id $id,
        employee_id $int NOT NULL,
        day {$str(10)} NOT NULL,
        in_at {$str(8)},
        out_at {$str(8)},
        note {$str(120)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS acc_journal (
        id $id,
        pdate {$str(10)} NOT NULL,
        period {$str(7)} NOT NULL,
        code {$str(10)} NOT NULL,
        debit $money NOT NULL DEFAULT 0,
        credit $money NOT NULL DEFAULT 0,
        ref_type {$str(20)},
        ref_id $int,
        note {$str(255)},
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS acc_periods (
        id $id,
        period {$str(7)} NOT NULL,
        status {$str(12)} NOT NULL DEFAULT 'open',
        closed_at {$str(19)},
        closed_by $int,
        snapshot $txt,
        note {$str(255)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS settings (
        k {$str(60)} NOT NULL PRIMARY KEY,
        v $txt
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS stocktake_sessions (
        id $id,
        no $int NOT NULL,
        warehouse_id $int NOT NULL,
        note $txt,
        status {$str(20)} NOT NULL DEFAULT 'open',
        user_id $int,
        created_at {$str(25)},
        closed_at {$str(25)},
        closed_by $int
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS stocktake_lines (
        id $id,
        session_id $int NOT NULL,
        item_id $int NOT NULL,
        system_qty $qty NOT NULL DEFAULT 0,
        counted_qty $qty NOT NULL DEFAULT 0,
        note $txt,
        counted_at {$str(25)},
        counted_by $int,
        applied $int NOT NULL DEFAULT 0
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS audit_log (
        id $id,
        ts {$str(19)},
        user_id $int,
        user_name {$str(120)},
        kind {$str(20)} NOT NULL DEFAULT 'admin',
        action {$str(160)} NOT NULL,
        entity {$str(60)},
        entity_id $int,
        amount $money NOT NULL DEFAULT 0,
        detail $txt
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS purchase_instalments (
        id $id,
        supplier_id $int NOT NULL,
        purchase_id $int,
        seq $int NOT NULL DEFAULT 1,
        due_date {$str(10)},
        amount $money NOT NULL DEFAULT 0,
        paid $money NOT NULL DEFAULT 0,
        status {$str(12)} NOT NULL DEFAULT 'open',
        note {$str(255)},
        user_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS loyalty_offers (
        id $id,
        name {$str(120)} NOT NULL,
        kind {$str(16)} NOT NULL DEFAULT 'multiplier',
        scope {$str(12)} NOT NULL DEFAULT 'all',
        target_id $int,
        value $qty NOT NULL DEFAULT 2,
        min_total $money NOT NULL DEFAULT 0,
        days {$str(20)},
        from_date {$str(10)},
        to_date {$str(10)},
        active $int NOT NULL DEFAULT 1,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS order_banners (
        id $id,
        title {$str(120)},
        image {$str(255)},
        link_type {$str(12)} NOT NULL DEFAULT 'none',
        link_id $int,
        from_date {$str(10)},
        to_date {$str(10)},
        active $int NOT NULL DEFAULT 1,
        sort $int NOT NULL DEFAULT 0,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS held_invoices (
        id $id,
        uuid {$str(64)},
        device {$str(80)},
        user_id $int,
        phone {$str(30)},
        total $money NOT NULL DEFAULT 0,
        reason {$txt},
        payload $txt,
        status {$str(12)} NOT NULL DEFAULT 'pending',
        note {$txt},
        created_at {$str(19)},
        decided_at {$str(19)},
        decided_by $int,
        invoice_id $int
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS item_units (
        id $id,
        item_id $int NOT NULL,
        name {$str(40)} NOT NULL,
        factor $qty NOT NULL DEFAULT 1,
        price $money NOT NULL DEFAULT 0,
        barcode {$str(40)},
        active $int NOT NULL DEFAULT 1
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS loyalty_rewards (
        id $id,
        item_id $int NOT NULL,
        points $qty NOT NULL DEFAULT 0,
        active $int NOT NULL DEFAULT 1
    )$tail";

    // دفعات الإنتاج: كل تشغيلة بكميتها وتكلفتها وتاريخ صلاحيتها — البيع بيخرج من أقرب تاريخ انتهاء أولاً
    $tables[] = "CREATE TABLE IF NOT EXISTS batches (
        id $id,
        item_id $int NOT NULL,
        warehouse_id $int NOT NULL,
        production_id $int,
        qty_in $qty NOT NULL DEFAULT 0,
        qty_left $qty NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        expiry_date {$str(10)},
        created_at {$str(19)}
    )$tail";

    // طلبات التالف: الكاشير بيطلب، والمدير يوافق أو يرفض، والمخزون بيتخصم عند الموافقة بس
    $tables[] = "CREATE TABLE IF NOT EXISTS writeoff_requests (
        id $id,
        item_id $int NOT NULL,
        batch_id $int,
        warehouse_id $int,
        qty $qty NOT NULL DEFAULT 0,
        cost $money NOT NULL DEFAULT 0,
        value $money NOT NULL DEFAULT 0,
        expiry_date {$str(10)},
        reason {$str(120)},
        origin {$str(20)},
        supplier_id $int,
        status {$str(12)} NOT NULL DEFAULT 'pending',
        requested_by $int,
        requested_name {$str(120)},
        requested_at {$str(19)},
        decided_by $int,
        decided_name {$str(120)},
        decided_at {$str(19)},
        decision_note {$str(255)}
    )$tail";

    // قطعة رجعت من التالف بخصم حدده المدير — السعر بيتطبق على القطعة دي بس
    $tables[] = "CREATE TABLE IF NOT EXISTS damage_returns (
        id $id,
        item_id $int NOT NULL,
        batch_id $int,
        warehouse_id $int,
        qty $qty NOT NULL DEFAULT 1,
        price $money NOT NULL DEFAULT 0,
        note {$str(255)},
        request_id $int,
        manager_id $int,
        manager_name {$str(120)},
        status {$str(12)} NOT NULL DEFAULT 'available',
        barcode {$str(40)},
        invoice_id $int,
        created_at {$str(19)}
    )$tail";

    $tables[] = "CREATE TABLE IF NOT EXISTS counters (
        k {$str(40)} NOT NULL PRIMARY KEY,
        v $int NOT NULL DEFAULT 0
    )$tail";

    foreach ($tables as $sql) {
        $pdo->exec($sql);
    }

    // فهارس مفيدة
    $indexes = [
        'CREATE INDEX IF NOT EXISTS ix_items_section ON items (section_id)',
        'CREATE INDEX IF NOT EXISTS ix_items_barcode ON items (barcode)',
        'CREATE INDEX IF NOT EXISTS ix_lines_invoice ON invoice_lines (invoice_id)',
        'CREATE INDEX IF NOT EXISTS ix_moves_item ON stock_moves (item_id)',
        'CREATE INDEX IF NOT EXISTS ix_inv_created ON invoices (created_at)',
    ];
    foreach ($indexes as $sql) {
        try {
            $pdo->exec($sql);
        } catch (Throwable $e) {
            // MySQL لا يدعم IF NOT EXISTS للفهرس في بعض الإصدارات — الفشل هنا غير مؤثر
        }
    }

    if (!one("SELECT id FROM payment_methods WHERE active = 1")) {
        q("INSERT INTO payment_methods (code, name, is_cash, sort, active) VALUES (?,?,?,?,1)", ['cash', 'كاش', 1, 1]);
        q("INSERT INTO payment_methods (code, name, is_cash, sort, active) VALUES (?,?,?,?,1)", ['visa', 'فيزا', 0, 2]);
        q("INSERT INTO payment_methods (code, name, is_cash, sort, active) VALUES (?,?,?,?,1)", ['wallet', 'محفظة', 0, 3]);
        q("INSERT INTO payment_methods (code, name, is_cash, sort, active) VALUES (?,?,?,?,1)", ['instapay', 'إنستاباي', 0, 4]);
    }
    if (!one("SELECT id FROM machines WHERE active = 1")) {
        q("INSERT INTO machines (code, name, color, sort, active) VALUES (?,?,?,?,1)", ['fawry', 'فوري', '#0d7a52', 1]);
        q("INSERT INTO machines (code, name, color, sort, active) VALUES (?,?,?,?,1)", ['makseb', 'مكسب', '#7a3fa8', 2]);
    }
    if (!one("SELECT k FROM counters WHERE k = ?", ['order_seq'])) {
        q("INSERT INTO counters (k, v) VALUES (?, ?)", ['order_seq', 0]);
    }
    if (!one("SELECT id FROM cash_accounts WHERE active = 1")) {
        q("INSERT INTO cash_accounts (name, kind, opening, sort, active) VALUES (?,?,?,?,1)", ['الخزينة الرئيسية', 'cash', 0, 1]);
    }
    if (!one("SELECT k FROM counters WHERE k = ?", ['production_seq'])) {
        q("INSERT INTO counters (k, v) VALUES (?, ?)", ['production_seq', 5000]);
    }
    if (!one("SELECT k FROM counters WHERE k = ?", ['purchase_seq'])) {
        q("INSERT INTO counters (k, v) VALUES (?, ?)", ['purchase_seq', 2000]);
    }
    if (!one("SELECT k FROM settings WHERE k = ?", ['backup_token'])) {
        q("INSERT INTO settings (k, v) VALUES (?, ?)", ['backup_token', bin2hex(random_bytes(16))]);
    }
    if (!one("SELECT k FROM counters WHERE k = ?", ['stocktake_seq'])) {
        q("INSERT INTO counters (k, v) VALUES (?, ?)", ['stocktake_seq', 3000]);
    }
    if (!one("SELECT k FROM counters WHERE k = ?", ['invoice_seq'])) {
        q("INSERT INTO counters (k, v) VALUES (?, ?)", ['invoice_seq', 1000]);
    }
    if (!one("SELECT id FROM warehouses WHERE is_default = 1")) {
        q("INSERT INTO warehouses (name, is_default) VALUES (?, 1)", ['مخزن البيع']);
    } else {
        q("UPDATE warehouses SET name = ? WHERE is_default = 1 AND name IN (?, ?)", ['مخزن البيع', 'المخزن الرئيسي', 'مخزن الكاشير']);
    }
    if (!one("SELECT id FROM warehouses WHERE name = ?", ['مخزن التصنيع'])) {
        q("INSERT INTO warehouses (name, is_default) VALUES (?, 0)", ['مخزن التصنيع']);
    }
    $defaults = [
        'store_name'        => cfg('store')['name'] ?? 'هايبر ابن الوليد',
        'branch'            => cfg('store')['branch'] ?? 'الفرع الرئيسي',
        'currency'          => 'ج.م',
        'receipt_footer'    => 'شكراً لتعاملكم معنا',
        'scale_prefix'      => '2',
        'scale_code_len'    => '5',
        'scale_weight_len'  => '5',
        'scale_decimals'    => '3',
        'allow_negative'    => '0',
        'cashier_can_discount' => '0',
        'low_stock_alerts'  => '1',
        'loyalty_enabled'   => '1',
        'points_per_egp'    => '0.1',
        'point_value'       => '0.05',
        'loyalty_min_redeem' => '100',
        'loyalty_on_services' => '0',
        'loyalty_max_pct'   => '100',
        'order_accept'      => '1',
        'delivery_fee'      => '0',
        'min_order'         => '0',
        'orders_note'       => 'الطلب بيوصل الكاشير فوراً، وبنأكده بالتليفون قبل التحضير.',
        'store_phone'       => '',
        'store_address'     => '',
        'machine_colors'    => '{"fawry":"#0d7a52","makseb":"#7a3fa8"}',
        'backup_enabled'    => '1',
        'backup_freq'       => 'daily',
        'backup_hour'       => '03',
        'backup_keep'       => '14',
    ];
    foreach ($defaults as $k => $v) {
        if (!one("SELECT k FROM settings WHERE k = ?", [$k])) {
            q("INSERT INTO settings (k, v) VALUES (?, ?)", [$k, $v]);
        }
    }
}

function add_column(string $table, string $col, string $ddl): void
{
    if (!preg_match('/^[A-Za-z0-9_]+$/', $table) || !preg_match('/^[A-Za-z0-9_]+$/', $col)) {
        return;
    }
    if (cfg('driver') === 'mysql') {
        // MariaDB/MySQL مش بيقبلوا علامة استفهام جوه SHOW COLUMNS، فبنكتب القيمة مقتبسة بأمان
        $r = all("SHOW COLUMNS FROM `$table` LIKE " . db()->quote($col));
        if (!$r) {
            db()->exec("ALTER TABLE `$table` ADD COLUMN `$col` $ddl");
        }
        return;
    }
    foreach (all("PRAGMA table_info($table)") as $c) {
        if (($c['name'] ?? '') === $col) {
            return;
        }
    }
    db()->exec("ALTER TABLE $table ADD COLUMN $col $ddl");
}

function migrate(): void
{
    // خدمات المدفوعات (فوري / مكسب): صنف خدمة بدون مخزون، وبيتحسب على مكنته
    add_column('items', 'kind', "VARCHAR(20) NOT NULL DEFAULT 'stock'");
    add_column('items', 'machine', 'TEXT');
    add_column('sections', 'color', 'TEXT');
    add_column('users', 'botnav', 'TEXT');
    add_column('invoices', 'pay_machines', 'TEXT');
    add_column('invoices', 'pay_split', 'TEXT');
    add_column('items', 'price_wholesale', 'REAL NOT NULL DEFAULT 0');
    add_column('items', 'price_half', 'REAL NOT NULL DEFAULT 0');
    add_column('invoices', 'customer_id', 'INTEGER');
    add_column('invoices', 'points_used', 'REAL NOT NULL DEFAULT 0');
    add_column('invoices', 'points_earned', 'REAL NOT NULL DEFAULT 0');
    add_column('items', 'ask_amount', 'INT NOT NULL DEFAULT 0');
    add_column('items', 'roles', 'TEXT');
    add_column('items', 'show_cashier', 'INT NOT NULL DEFAULT 1');
    add_column('invoice_lines', 'kind', "VARCHAR(20) NOT NULL DEFAULT 'stock'");
    add_column('invoice_lines', 'machine', 'TEXT');
    add_column('productions', 'warehouse_id', 'INTEGER');
    add_column('orders', 'otype', "VARCHAR(20) NOT NULL DEFAULT 'delivery'");
    add_column('orders', 'delivery_fee', 'REAL NOT NULL DEFAULT 0');
    add_column('orders', 'status_at', 'TEXT');
    add_column('orders', 'cancel_reason', 'TEXT');
    add_column('orders', 'seen', 'INT NOT NULL DEFAULT 0');
    add_column('invoices', 'review_state', "VARCHAR(12) NOT NULL DEFAULT 'ok'");
    add_column('invoices', 'flag_reason', 'TEXT');
    add_column('invoices', 'offline_at', 'TEXT');
    add_column('invoices', 'reviewed_by', 'INTEGER');
    add_column('invoices', 'reviewed_at', 'TEXT');

    // رقم الفاتورة لازم يكون فريد لكل نوع (بيع/مرتجع) — حماية من تزامن الأجهزة
    try {
        if (db_driver() === 'mysql') {
            q("CREATE UNIQUE INDEX ux_inv_kind_no ON invoices (kind, no)");
        } else {
            q("CREATE UNIQUE INDEX IF NOT EXISTS ux_inv_kind_no ON invoices (kind, no)");
        }
    } catch (Throwable $e) {
        // الفهرس موجود بالفعل أو في بيانات قديمة مكررة — مش بنوقف التثبيت
    }
    add_column('users', 'branch', 'TEXT');
    add_column('expenses', 'emp_move_id', 'INTEGER');
    add_column('items', 'expiry_date', 'TEXT');
    add_column('invoice_lines', 'batch_info', 'TEXT');
    add_column('batches', 'flag', 'TEXT');
    add_column('damage_returns', 'barcode', 'TEXT');
    add_column('purchase_lines', 'expiry_date', 'TEXT');
    // مخزن البيع بدل مخزن الكاشير — نفس المخزن، الاسم بس اللي بيتغير
    if ((int)val("SELECT COUNT(*) FROM warehouses WHERE name = ?", ['مخزن الكاشير'], 0) > 0
        && (int)val("SELECT COUNT(*) FROM warehouses WHERE name = ?", ['مخزن البيع'], 0) === 0) {
        q("UPDATE warehouses SET name = ? WHERE name = ?", ['مخزن البيع', 'مخزن الكاشير']);
    }
    add_column('batches', 'flag_note', 'TEXT');
    add_column('items', 'shelf_life_days', 'INTEGER');
    add_column('items', 'image', 'TEXT');
    add_column('items', 'offer_price', 'REAL NOT NULL DEFAULT 0');
    add_column('sections', 'image', 'TEXT');
    add_column('purchases', 'due_date', 'TEXT');
    add_column('purchase_lines', 'returned', 'REAL NOT NULL DEFAULT 0');
    add_column('users', 'discount_limit', 'REAL NOT NULL DEFAULT 0');
    add_column('warehouses', 'branch', 'TEXT');
    add_column('invoices', 'branch', 'TEXT');
    add_column('purchases', 'branch', 'TEXT');
    add_column('expenses', 'branch', 'TEXT');
    add_column('stock_moves', 'branch', 'TEXT');
    add_column('shifts', 'branch', 'TEXT');
    add_column('shifts', 'note', 'TEXT');
    add_column('users', 'branch_locked', 'INTEGER NOT NULL DEFAULT 0');
    add_column('cash_accounts', 'branch', 'TEXT');
    add_column('audit_log', 'branch', 'TEXT');
    add_column('machines', 'fee_pct', 'REAL NOT NULL DEFAULT 0');
    add_column('invoices', 'service_total', 'REAL NOT NULL DEFAULT 0');
    add_column('order_banners', 'position_section_id', 'INT NOT NULL DEFAULT 0');
    add_column('productions', 'expiry_date', 'TEXT');
    add_column('machines', 'fee_fixed', 'REAL NOT NULL DEFAULT 0');
    add_column('machines', 'opening', 'REAL NOT NULL DEFAULT 0');
    add_column('users', 'branch_id', 'INTEGER');
    add_column('warehouses', 'branch_id', 'INTEGER');
    add_column('employees', 'branch_id', 'INTEGER');
    // سجل الاستبدال: مين الكاشير اللي استبدل، وقيمة النقاط وقت الاستبدال، ومنين (الفرع/أونلاين)
    add_column('points_log', 'source', "TEXT NOT NULL DEFAULT 'pos'");
    // حساب العميل في تطبيق الطلبات: كلمة سر مشفّرة — بدونها مفيش وصول لبيانات الولاء
    add_column('customers', 'pass_hash', 'TEXT');
    add_column('customers', 'acc_at', 'TEXT');
    // نقاط مستخدمة في طلب أونلاين: بتتحسب على الفاتورة وقت تأكيد الفرع
    add_column('orders', 'points_used', 'REAL NOT NULL DEFAULT 0');
    add_column('orders', 'points_discount', 'REAL NOT NULL DEFAULT 0');
    add_column('points_log', 'user_id', 'INTEGER');
    add_column('points_log', 'user_name', 'TEXT');
    add_column('points_log', 'value', 'REAL NOT NULL DEFAULT 0');
    // إعدادات النقاط: المالك بيظبطها من الشاشة — بنضمن إن كل المفاتيح موجودة
    foreach (['loyalty_enabled' => '1', 'points_per_egp' => '0.1', 'point_value' => '0.05',
                 'loyalty_min_redeem' => '100', 'loyalty_on_services' => '0', 'loyalty_max_pct' => '100'] as $lk => $lv) {
        if (val("SELECT v FROM settings WHERE k = ?", [$lk], null) === null) {
            q("INSERT INTO settings (k, v) VALUES (?, ?)", [$lk, $lv]);
        }
    }

    // الفروع: سجل حقيقي بدل النص الحر — بننشئ الفرع الرئيسي وبنربط اللي اسمه متسجل بالفعل
    // (مرة واحدة بس، عشان فصل موظف أو مخزن عن فرع مايترجعش لوحده)
    if ((int)val("SELECT COUNT(*) FROM branches", [], 0) === 0) {
        q("INSERT INTO branches (name, phone, address, sort, active, created_at) VALUES (?,?,?,?,1,?)",
            ['الفرع الرئيسي', '', '', 1, now_iso()]);
    }
    $branchesSeeded = (string)val("SELECT v FROM settings WHERE k = ?", ['branches_seeded'], '');
    foreach ($branchesSeeded === '1' ? [] : ['users', 'warehouses', 'employees'] as $tbl) {
        foreach (all("SELECT DISTINCT branch AS b FROM $tbl WHERE COALESCE(branch,'') <> ''") as $r) {
            $name = trim((string)$r['b']);
            if ($name === '') {
                continue;
            }
            $bid = (int)val("SELECT id FROM branches WHERE name = ?", [$name], 0);
            if (!$bid) {
                q("INSERT INTO branches (name, sort, active, created_at) VALUES (?,?,1,?)", [$name, 5, now_iso()]);
                $bid = (int)db()->lastInsertId();
            }
            q("UPDATE $tbl SET branch_id = ? WHERE branch = ? AND (branch_id IS NULL OR branch_id = 0)", [$bid, $name]);
        }
    }
    if ($branchesSeeded !== '1') {
        q("DELETE FROM settings WHERE k = ?", ['branches_seeded']);
        q("INSERT INTO settings (k, v) VALUES (?, ?)", ['branches_seeded', '1']);
    }
}

function settings_map(): array
{
    $out = [];
    foreach (all("SELECT k, v FROM settings") as $r) {
        $out[$r['k']] = $r['v'];
    }
    return $out;
}

function default_warehouse(): int
{
    return (int)val("SELECT id FROM warehouses WHERE is_default = 1", [], 1);
}

function manufacturing_warehouse(): int
{
    $id = (int)val("SELECT id FROM warehouses WHERE is_default = 0 AND name = ?", ['مخزن التصنيع'], 0);
    return $id ?: default_warehouse();
}

function stock_qty(int $item_id, ?int $wh = null): float
{
    $wh = $wh ?: default_warehouse();
    return (float)val("SELECT qty FROM stock WHERE item_id = ? AND warehouse_id = ?", [$item_id, $wh], 0);
}

function warehouse_branch(int $wh): string
{
    static $cache = [];
    if (!isset($cache[$wh])) {
        $cache[$wh] = (string)val("SELECT COALESCE(branch,'') FROM warehouses WHERE id = ?", [$wh], '');
    }
    return $cache[$wh];
}

function stock_add(int $item_id, float $delta, string $kind, ?string $ref_type = null, ?int $ref_id = null, ?string $note = null, ?int $user_id = null, ?int $wh = null): void
{
    $wh = $wh ?: default_warehouse();
    $br = warehouse_branch($wh);
    $row = one("SELECT qty FROM stock WHERE item_id = ? AND warehouse_id = ?", [$item_id, $wh]);
    if ($row) {
        q("UPDATE stock SET qty = qty + ? WHERE item_id = ? AND warehouse_id = ?", [round($delta, 3), $item_id, $wh]);
    } else {
        q("INSERT INTO stock (item_id, warehouse_id, qty) VALUES (?, ?, ?)", [$item_id, $wh, round($delta, 3)]);
    }
    q("INSERT INTO stock_moves (item_id, warehouse_id, qty, kind, ref_type, ref_id, note, user_id, created_at, branch) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [$item_id, $wh, round($delta, 3), $kind, $ref_type, $ref_id, $note, $user_id, now_iso(), $br]);
}

/**
 * الدفعات (Batches): كل تشغيلة إنتاج ليها كمية وتكلفة وتاريخ صلاحية،
 * والبيع بيخرج من الدفعة الأقرب انتهاءً الأول (FEFO).
 */
function batch_add(int $item_id, int $wh, float $qty, float $cost, ?string $expiry, ?int $production_id = null): int
{
    q("INSERT INTO batches (item_id, warehouse_id, production_id, qty_in, qty_left, cost, expiry_date, created_at)
       VALUES (?,?,?,?,?,?,?,?)",
        [$item_id, $wh, $production_id, round($qty, 3), round($qty, 3), round($cost, 2), $expiry ?: null, now_iso()]);
    return (int)db()->lastInsertId();
}

/** الدفعات المتاحة من صنف في مخزن، الأقرب انتهاءً الأول. $valid_only يستثني المنتهي */
function batch_rows(int $item_id, ?int $wh = null, bool $valid_only = false): array
{
    $wh = $wh ?: default_warehouse();
    if ($valid_only) {
        return all("SELECT id, item_id, warehouse_id, production_id, qty_in, qty_left, cost, expiry_date, created_at
                    FROM batches
                    WHERE item_id = ? AND warehouse_id = ? AND qty_left > 0.0005
                          AND COALESCE(flag,'') <> 'expired_hold'
                          AND NOT EXISTS (SELECT 1 FROM writeoff_requests w WHERE w.batch_id = batches.id AND w.status = 'pending')
                          AND (expiry_date IS NULL OR expiry_date = '' OR expiry_date >= ? OR COALESCE(flag,'') = 'damage_return')
                    ORDER BY (CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END), expiry_date, id",
            [$item_id, $wh, date('Y-m-d')]);
    }
    return all("SELECT id, item_id, warehouse_id, production_id, qty_in, qty_left, cost, expiry_date, created_at
                FROM batches
                WHERE item_id = ? AND warehouse_id = ? AND qty_left > 0.0005
                ORDER BY (CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END), expiry_date, id",
        [$item_id, $wh]);
}

/** الرصيد الصالح للبيع (غير منتهي) من دفعات صنف */
function batch_valid_qty(int $item_id, ?int $wh = null): float
{
    $wh = $wh ?: default_warehouse();
    $t = date('Y-m-d');
    return (float)val("SELECT COALESCE(SUM(qty_left),0) FROM batches b
                       WHERE b.item_id = ? AND b.warehouse_id = ? AND b.qty_left > 0.0005
                             AND COALESCE(b.flag,'') <> 'expired_hold'
                             AND NOT EXISTS (SELECT 1 FROM writeoff_requests w WHERE w.batch_id = b.id AND w.status = 'pending')
                             AND (b.expiry_date IS NULL OR b.expiry_date = '' OR b.expiry_date >= ? OR COALESCE(b.flag,'') = 'damage_return')", [$item_id, $wh, $t], 0);
}

/** تاريخ انتهاء الدفعة اللي هتتباع فعلاً (الأقرب انتهاءً) — أو تاريخ الصنف لو مفيش دفعات */
function batch_expiry(int $item_id, ?int $wh = null): ?string
{
    $rows = batch_rows($item_id, $wh, true);
    if ($rows) {
        $e = (string)($rows[0]['expiry_date'] ?? '');
        return $e !== '' ? $e : null;
    }
    $e = (string)val("SELECT COALESCE(expiry_date,'') FROM items WHERE id = ?", [$item_id], '');
    return $e !== '' ? $e : null;
}

/** إجمالي الرصيد المسجل في دفعات (عشان نعرف لو فيه رصيد بدون دفعة) */
function batch_qty(int $item_id, ?int $wh = null): float
{
    $wh = $wh ?: default_warehouse();
    return (float)val("SELECT COALESCE(SUM(qty_left),0) FROM batches WHERE item_id = ? AND warehouse_id = ? AND qty_left > 0.0005", [$item_id, $wh], 0);
}

/**
 * صرف كمية من الدفعات بالترتيب (الأقرب انتهاءً الأول).
 * بيرجع مصفوفة [batch_id => qty]. لو الدفعات مش كافية بيرجع اللي اتاح منها بس.
 */
function batch_consume(int $item_id, float $qty, ?int $wh = null): array
{
    $wh = $wh ?: default_warehouse();
    $out = [];
    $left = round($qty, 3);
    foreach (batch_rows($item_id, $wh, true) as $b) {
        if ($left <= 0.0005) {
            break;
        }
        $take = min($left, (float)$b['qty_left']);
        if ($take <= 0.0005) {
            continue;
        }
        q("UPDATE batches SET qty_left = qty_left - ? WHERE id = ?", [round($take, 3), (int)$b['id']]);
        $out[(int)$b['id']] = round($take, 3);
        $left = round($left - $take, 3);
    }
    return $out;
}

/** تالف من دفعة بعينها (أو الأقرب انتهاءً) — بيرجع الكمية اللي اتخصمت من الدفعة */
function batch_writeoff(int $item_id, float $qty, ?int $wh = null, ?int $batch_id = null): float
{
    $wh = $wh ?: default_warehouse();
    if ($batch_id) {
        $b = one("SELECT * FROM batches WHERE id = ? AND item_id = ?", [$batch_id, $item_id]);
    } else {
        $rows = batch_rows($item_id, $wh);
        $b = $rows ? $rows[0] : null;
    }
    if (!$b) {
        return 0.0;
    }
    $take = min(round($qty, 3), (float)$b['qty_left']);
    if ($take <= 0.0005) {
        return 0.0;
    }
    q("UPDATE batches SET qty_left = qty_left - ? WHERE id = ?", [round($take, 3), (int)$b['id']]);
    return round($take, 3);
}

/**
 * تسجيل حركة في سجل المراجعة الموحد (العمليات الإدارية اللي مالهاش سجل تاني).
 */
function audit_add(?array $u, string $kind, string $action, ?string $entity = null, ?int $entity_id = null, float $amount = 0.0, string $detail = ''): void
{
    q("INSERT INTO audit_log (ts, user_id, user_name, kind, action, entity, entity_id, amount, detail, branch)
       VALUES (?,?,?,?,?,?,?,?,?,?)",
        [now_iso(), $u ? (int)($u['user_id'] ?? 0) : null, $u ? (string)($u['name'] ?? '') : '',
         $kind, $action, $entity, $entity_id, round($amount, 2), $detail,
         $u ? trim((string)($u['branch'] ?? '')) : '']);
}
