<?php
declare(strict_types=1);
/**
 * واجهة النظام (API) — كل الطلبات POST بجسم JSON فيه action
 */
require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/xlsx.php';
require __DIR__ . '/lib/backup.php';

$raw = file_get_contents('php://input');
$IN  = json_decode($raw ?: '[]', true);
if (!is_array($IN)) {
    $IN = [];
}
$ACTION = (string)($_GET['action'] ?? ($IN['action'] ?? ''));

function body(string $k, $def = null)
{
    global $IN;
    return array_key_exists($k, $IN) ? $IN[$k] : $def;
}

function ok(array $data = []): void
{
    echo json_encode(['ok' => true] + $data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(string $msg, int $code = 400, array $extra = []): void
{
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $msg] + $extra, JSON_UNESCAPED_UNICODE);
    exit;
}

function token(): string
{
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (stripos($h, 'Bearer ') === 0) {
        return trim(substr($h, 7));
    }
    return (string)body('token', '');
}

function auth(bool $need = true): ?array
{
    $t = token();
    if ($t === '') {
        if ($need) fail('الجلسة منتهية، سجّل الدخول مرة أخرى', 401);
        return null;
    }
    $row = one("SELECT s.token, s.user_id, u.name, u.role, u.permissions, u.branch, u.branch_locked, u.active
                FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token = ?", [$t]);
    if (!$row || (int)$row['active'] !== 1) {
        if ($need) fail('الجلسة منتهية، سجّل الدخول مرة أخرى', 401);
        return null;
    }
    q("UPDATE sessions SET last_seen = ? WHERE token = ?", [now_iso(), $t]);
    $row['token'] = $t;
    return $row;
}

function is_manager(array $u): bool
{
    return in_array($u['role'], ['owner', 'manager'], true);
}

function need_manager(array $u): void
{
    if (!is_manager($u)) {
        fail('العملية دي تحتاج صلاحية مدير', 403);
    }
}

// الصلاحيات التفصيلية: بيع، مرتجع، خصم، أصناف، مخزون، مشتريات، تقارير، ولاء
const PERMS_ALL = ['sell', 'return', 'discount', 'items', 'stock', 'purchases', 'reports', 'loyalty', 'loyalty_offers', 'loyalty_redeem', 'damage_discount'];

function role_default_perms(string $role): array
{
    if ($role === 'owner' || $role === 'manager') {
        return PERMS_ALL;
    }
    if ($role === 'stock') {
        return ['stock'];
    }
    // الكاشير: استبدال النقاط مقفول افتراضياً — المالك بيفتحه لكل كاشير من شاشة المستخدمين
    return ['sell', 'return'];
}

function user_perms(array $u): array
{
    $raw = trim((string)($u['permissions'] ?? ''));
    if ($raw === '') {
        return role_default_perms((string)($u['role'] ?? 'cashier'));
    }
    $list = array_values(array_filter(array_map('trim', explode(',', $raw))));
    return $list;
}

function can(array $u, string $perm): bool
{
    if (($u['role'] ?? '') === 'owner') {
        return true;
    }
    return in_array($perm, user_perms($u), true);
}

function need_perm(array $u, string $perm): void
{
    if (!can($u, $perm)) {
        fail('مش مسموح لك بالعملية دي — كلم صاحب النشاط', 403);
    }
}

/**
 * الفرع اللي المستخدم بيشوف بياناته: المالك بيختار، وغيره متقفل على فرعه.
 */
function branch_scope(array $u): string
{
    if (($u['role'] ?? '') === 'owner') {
        return trim((string)body('branch', ''));
    }
    return trim((string)($u['branch'] ?? ''));
}

function branch_where(string $br, string $col = 'branch'): array
{
    if ($br === '') {
        return ['', []];
    }
    return [" AND COALESCE($col,'') = ?", [$br]];
}

function need_owner(array $u): void
{
    if (($u['role'] ?? '') !== 'owner') {
        fail('العملية دي لصاحب النشاط بس', 403);
    }
}

function money($v): float
{
    return round((float)$v, 2);
}

function qty3($v): float
{
    return round((float)$v, 3);
}

try {
    ensure_schema();
    migrate();
} catch (Throwable $e) {
    error_log('schema: ' . $e->getMessage());
    fail('حصلت مشكلة مؤقتة في التشغيل، جرّب تاني بعد لحظات', 500);
}

// الجدولة بتتنفذ على السيرفر حسب إعدادات صاحب النشاط — الفحص ده رخيص ومحدود
if ($ACTION !== 'backup_cron') {
    try {
        backup_tick();
    } catch (Throwable $e) {
        error_log('backup tick: ' . $e->getMessage());
    }
}

try {
    switch ($ACTION) {

        // -------------------------------------------------- رفع صور (أصناف/أقسام/بنرات)
        case 'upload_image': {
            $u = auth();
            need_manager($u);
            if (empty($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
                fail('مفيش صورة مرفوعة');
            }
            $f = $_FILES['file'];
            if ((int)$f['size'] > 8 * 1024 * 1024) { fail('الصورة كبيرة — الحد ٨ ميجا'); }
            $info = @getimagesize($f['tmp_name']);
            if (!$info) { fail('الملف مش صورة'); }
            $max = (int)($_POST['max'] ?? 900);
            if ($max < 200 || $max > 1600) { $max = 900; }
            $dir = __DIR__ . '/assets/uploads';
            if (!is_dir($dir)) { @mkdir($dir, 0775, true); }
            $src = null;
            switch ($info[2]) {
                case IMAGETYPE_JPEG: $src = @imagecreatefromjpeg($f['tmp_name']); break;
                case IMAGETYPE_PNG:  $src = @imagecreatefrompng($f['tmp_name']); break;
                case IMAGETYPE_WEBP: $src = function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($f['tmp_name']) : null; break;
            }
            if (!$src) { fail('نوع الصورة مش مدعوم — استخدم JPG أو PNG'); }
            $w = imagesx($src); $h = imagesy($src);
            $scale = $w > $max ? $max / $w : 1;
            $nw = max(1, (int)round($w * $scale)); $nh = max(1, (int)round($h * $scale));
            $dst = imagecreatetruecolor($nw, $nh);
            imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
            imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
            $name = 'img-' . date('Ymd-His') . '-' . bin2hex(random_bytes(3)) . '.jpg';
            imagejpeg($dst, $dir . '/' . $name, 82);
            imagedestroy($src); imagedestroy($dst);
            ok(['url' => 'assets/uploads/' . $name]);
        }

        case 'banner_list': {
            $u = auth();
            need_manager($u);
            $rows = all("SELECT * FROM order_banners ORDER BY sort, id DESC");
            ok(['banners' => $rows]);
        }

        case 'banner_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $title = trim((string)body('title', ''));
            $image = trim((string)body('image', ''));
            if ($image === '') { fail('ارفع صورة البنر الأول'); }
            $linkType = in_array((string)body('link_type', 'none'), ['none', 'section', 'item'], true) ? (string)body('link_type', 'none') : 'none';
            $linkId = $linkType === 'none' ? null : ((int)body('link_id', 0) ?: null);
            $from = trim((string)body('from_date', '')) ?: null;
            $to = trim((string)body('to_date', '')) ?: null;
            $active = body('active', true) ? 1 : 0;
            $sort = (int)body('sort', 0);
            // مكان البانر في تطبيق الطلبات: 0 = أعلى الصفحة، أو رقم القسم اللي يظهر فوقه
            $pos = (int)body('position_section_id', 0);
            if ($id > 0) {
                q("UPDATE order_banners SET title=?, image=?, link_type=?, link_id=?, from_date=?, to_date=?, active=?, sort=?, position_section_id=? WHERE id=?",
                    [$title, $image, $linkType, $linkId, $from, $to, $active, $sort, $pos, $id]);
            } else {
                q("INSERT INTO order_banners (title, image, link_type, link_id, from_date, to_date, active, sort, position_section_id, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)",
                    [$title, $image, $linkType, $linkId, $from, $to, $active, $sort, $pos, now_iso()]);
                $id = (int)db()->lastInsertId();
            }
            ok(['id' => $id]);
        }

        case 'banner_delete': {
            $u = auth();
            need_manager($u);
            q("DELETE FROM order_banners WHERE id = ?", [(int)body('id', 0)]);
            ok();
        }

        // ---------------------------------------------------------------- دخول
        case 'bootstrap': {
            $s = settings_map();
            $users = all("SELECT id, name, role, username FROM users WHERE active = 1 ORDER BY (CASE WHEN role = 'cashier' THEN 1 ELSE 0 END), id");
            ok([
                'store'       => [
                    'name'   => $s['store_name'] ?? 'هايبر ابن الوليد',
                    'branch' => $s['branch'] ?? 'الفرع الرئيسي',
                ],
                'users'       => $users,
                'settings'    => $s,
                'warehouses'  => warehouses_all(),
                'server_time' => now_iso(),
                'version'     => cfg('version'),
            ]);
        }

        case 'login': {
            $username = trim((string)body('username', ''));
            $pin      = trim((string)body('pin', ''));
            $device   = trim((string)body('device', ''));
            if ($username === '' || $pin === '') {
                fail('اكتب اسم المستخدم والرقم السري');
            }
            $u = one("SELECT * FROM users WHERE username = ? AND active = 1", [$username]);
            if (!$u || !password_verify($pin, $u['pin_hash'])) {
                fail('اسم المستخدم أو الرقم السري غير صحيح', 401);
            }
            $t = bin2hex(random_bytes(24));
            q("INSERT INTO sessions (token, user_id, device, created_at, last_seen) VALUES (?,?,?,?,?)",
                [$t, $u['id'], $device, now_iso(), now_iso()]);
            ok([
                'token' => $t,
                'user'  => [
                    'id' => (int)$u['id'], 'name' => $u['name'], 'role' => $u['role'], 'username' => $u['username'],
                    'botnav' => botnav_of($u), 'perms' => user_perms($u),
                    'branch' => trim((string)($u['branch'] ?? '')),
                    'branch_locked' => (int)($u['branch_locked'] ?? 0),
                ],
            ]);
        }

        case 'logout': {
            $u = auth(false);
            if ($u) {
                q("DELETE FROM sessions WHERE token = ?", [$u['token']]);
            }
            ok();
        }

        case 'me': {
            $u = auth();
            $full = one("SELECT botnav FROM users WHERE id = ?", [$u['user_id']]);
            ok(['user' => ['id' => (int)$u['user_id'], 'name' => $u['name'], 'role' => $u['role'], 'botnav' => botnav_of($full ?: []),
                'perms' => user_perms($u), 'branch' => trim((string)($u['branch'] ?? '')),
                'branch_locked' => (int)($u['branch_locked'] ?? 0)]]);
        }

        // ------------------------------------------------------------ الموظفون
        case 'employees_list': {
            $u = auth();
            need_manager($u);
            $month = (string)body('month', date('Y-m'));
            $from = $month . '-01 00:00:00';
            $to = $month . '-31 23:59:59';
            $out = [];
            foreach (all("SELECT * FROM employees ORDER BY active DESC, name") as $e) {
                $adv = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind = 'advance' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $ded = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind = 'deduction' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $bon = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind = 'bonus' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $out[] = [
                    'id' => (int)$e['id'], 'name' => $e['name'], 'phone' => (string)$e['phone'],
                    'job' => (string)$e['job'], 'branch' => (string)$e['branch'],
                    'salary' => money($e['salary']), 'hire_date' => (string)$e['hire_date'],
                    'active' => (int)$e['active'] === 1, 'user_id' => (int)$e['user_id'] ?: null,
                    'advances' => money($adv), 'deductions' => money($ded), 'bonus' => money($bon),
                    'net' => money((float)$e['salary'] - $adv - $ded + $bon),
                ];
            }
            ok(['employees' => $out, 'month' => $month]);
        }

        case 'employee_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            if (mb_strlen($name) < 2) {
                fail('اكتب اسم الموظف');
            }
            $salary = money(body('salary', 0));
            $fields = [$name, (string)body('phone', ''), (string)body('job', ''), (string)body('branch', ''),
                $salary, (string)body('hire_date', ''), (int)body('user_id', 0) ?: null, (string)body('note', '')];
            if ($id) {
                q("UPDATE employees SET name = ?, phone = ?, job = ?, branch = ?, salary = ?, hire_date = ?, user_id = ?, note = ? WHERE id = ?",
                    array_merge($fields, [$id]));
                ok(['id' => $id]);
            }
            q("INSERT INTO employees (name, phone, job, branch, salary, hire_date, user_id, note, active, created_at)
               VALUES (?,?,?,?,?,?,?,?,1,?)", array_merge($fields, [now_iso()]));
            ok(['id' => (int)db()->lastInsertId()]);
        }

        case 'employee_toggle': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $row = one("SELECT active FROM employees WHERE id = ?", [$id]);
            if (!$row) {
                fail('الموظف غير موجود', 404);
            }
            $new = (int)$row['active'] === 1 ? 0 : 1;
            q("UPDATE employees SET active = ? WHERE id = ?", [$new, $id]);
            ok(['active' => $new === 1]);
        }

        case 'emp_move_save': {
            $u = auth();
            acc_assert_open(now_iso());
            need_manager($u);
            $id = (int)body('employee_id', 0);
            $kind = (string)body('kind', 'advance');
            $amount = money(body('amount', 0));
            if (!$id || $amount <= 0) {
                fail('حدد الموظف والمبلغ');
            }
            if (!in_array($kind, ['advance', 'deduction', 'bonus', 'salary'], true)) {
                fail('نوع الحركة غير معروف');
            }
            $when = trim((string)body('date', ''));
            $when = $when !== '' ? str_replace('T', ' ', $when) . (strlen($when) <= 10 ? ' 12:00:00' : '') : now_iso();
            $emp = one("SELECT name FROM employees WHERE id = ?", [$id]);
            $empName = $emp ? (string)$emp['name'] : '';
            $pdo = db();
            $pdo->beginTransaction();
            q("INSERT INTO emp_moves (employee_id, kind, amount, note, user_id, created_at) VALUES (?,?,?,?,?,?)",
                [$id, $kind, $amount, (string)body('note', ''), (int)$u['user_id'], $when]);
            $mid = (int)$pdo->lastInsertId();
            // سداد المرتب بيتسجل مصروف في الخزينة على بند الرواتب تلقائي
            if ($kind === 'salary') {
                $accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);
                q("INSERT INTO expenses (account_id, category, amount, note, user_id, created_at, emp_move_id)
                   VALUES (?,?,?,?,?,?,?)",
                    [$accId, 'رواتب', $amount, 'سداد مرتب — ' . $empName, (int)$u['user_id'], $when, $mid]);
                cash_add($accId, 'out', $amount, 'emp_salary', $mid, 'سداد مرتب — ' . $empName, (int)$u['user_id']);
            }
            $pdo->commit();
            ok(['id' => $mid, 'expense' => $kind === 'salary']);
        }

        case 'emp_move_delete': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('id', 0);
            $pdo = db();
            $pdo->beginTransaction();
            $exp = one("SELECT id FROM expenses WHERE emp_move_id = ?", [$mid]);
            if ($exp) {
                q("DELETE FROM cash_moves WHERE ref_type = 'emp_salary' AND ref_id = ?", [$mid]);
                q("DELETE FROM expenses WHERE id = ?", [(int)$exp['id']]);
            }
            q("DELETE FROM emp_moves WHERE id = ?", [$mid]);
            $pdo->commit();
            ok();
        }

        case 'employee_statement': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $e = one("SELECT * FROM employees WHERE id = ?", [$id]);
            if (!$e) {
                fail('الموظف غير موجود', 404);
            }
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to = (string)body('to', date('Y-m-t') . ' 23:59:59');
            $moves = [];
            $adv = 0.0;
            $ded = 0.0;
            $bon = 0.0;
            $paid = 0.0;
            foreach (all("SELECT m.*, COALESCE(u.name,'') AS user_name FROM emp_moves m
                          LEFT JOIN users u ON u.id = m.user_id
                          WHERE m.employee_id = ? AND m.created_at BETWEEN ? AND ?
                          ORDER BY m.created_at DESC", [$id, $from, $to]) as $r) {
                $amt = (float)$r['amount'];
                if ($r['kind'] === 'advance') { $adv += $amt; }
                elseif ($r['kind'] === 'deduction') { $ded += $amt; }
                elseif ($r['kind'] === 'bonus') { $bon += $amt; }
                elseif ($r['kind'] === 'salary') { $paid += $amt; }
                $moves[] = ['id' => (int)$r['id'], 'kind' => $r['kind'], 'amount' => money($amt),
                    'note' => (string)$r['note'], 'created_at' => $r['created_at'], 'user' => $r['user_name']];
            }
            $att = [];
            foreach (all("SELECT * FROM emp_attendance WHERE employee_id = ? AND day BETWEEN ? AND ? ORDER BY day DESC",
                [$id, substr($from, 0, 10), substr($to, 0, 10)]) as $r) {
                $att[] = ['day' => $r['day'], 'in' => (string)$r['in_at'], 'out' => (string)$r['out_at'], 'note' => (string)$r['note']];
            }
            ok(['employee' => [
                'id' => (int)$e['id'], 'name' => $e['name'], 'phone' => (string)$e['phone'],
                'job' => (string)$e['job'], 'branch' => (string)$e['branch'],
                'salary' => money($e['salary']), 'hire_date' => (string)$e['hire_date'],
                'active' => (int)$e['active'] === 1, 'note' => (string)$e['note'],
            ], 'moves' => $moves, 'attendance' => $att,
                'totals' => ['salary' => money($e['salary']), 'advances' => money($adv), 'deductions' => money($ded),
                    'bonus' => money($bon), 'paid' => money($paid),
                    'net' => money((float)$e['salary'] - $adv - $ded + $bon)],
                'from' => $from, 'to' => $to]);
        }

        case 'attendance_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('employee_id', 0);
            $day = (string)body('day', date('Y-m-d'));
            $in = (string)body('in', '');
            $out = (string)body('out', '');
            if (!$id) {
                fail('حدد الموظف');
            }
            $row = one("SELECT id FROM emp_attendance WHERE employee_id = ? AND day = ?", [$id, $day]);
            if ($row) {
                q("UPDATE emp_attendance SET in_at = ?, out_at = ?, note = ? WHERE id = ?",
                    [$in, $out, (string)body('note', ''), (int)$row['id']]);
            } else {
                q("INSERT INTO emp_attendance (employee_id, day, in_at, out_at, note) VALUES (?,?,?,?,?)",
                    [$id, $day, $in, $out, (string)body('note', '')]);
            }
            ok();
        }

        case 'report_payroll': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to = (string)body('to', date('Y-m-t') . ' 23:59:59');
            $rows = [];
            $tot = ['salary' => 0.0, 'advances' => 0.0, 'deductions' => 0.0, 'bonus' => 0.0, 'net' => 0.0];
            foreach (all("SELECT * FROM employees WHERE active = 1 ORDER BY name") as $e) {
                $adv = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind='advance' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $ded = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind='deduction' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $bon = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind='bonus' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $paid = (float)val("SELECT COALESCE(SUM(amount),0) FROM emp_moves WHERE employee_id = ? AND kind='salary' AND created_at BETWEEN ? AND ?", [(int)$e['id'], $from, $to], 0);
                $net = (float)$e['salary'] - $adv - $ded + $bon;
                $tot['paid'] = ($tot['paid'] ?? 0) + $paid;
                $tot['salary'] += (float)$e['salary'];
                $tot['advances'] += $adv;
                $tot['deductions'] += $ded;
                $tot['bonus'] += $bon;
                $tot['net'] += $net;
                $rows[] = ['name' => $e['name'], 'job' => (string)$e['job'], 'branch' => (string)$e['branch'],
                    'salary' => money($e['salary']), 'advances' => money($adv), 'deductions' => money($ded),
                    'bonus' => money($bon), 'paid' => money($paid), 'net' => money($net)];
            }
            ok(['rows' => $rows, 'totals' => [
                'salary' => money($tot['salary']), 'advances' => money($tot['advances']),
                'deductions' => money($tot['deductions']), 'bonus' => money($tot['bonus']),
                'net' => money($tot['net']), 'paid' => money($tot['paid'] ?? 0), 'count' => count($rows)]]);
        }

        // ---------------------------------------------------------- المحاسبة
        case 'acc_periods': {
            $u = auth();
            need_perm($u, 'reports');
            $months = [];
            foreach (all("SELECT substr(created_at,1,7) AS p, COUNT(*) c FROM invoices GROUP BY substr(created_at,1,7)") as $r) {
                $months[$r['p']] = (int)$r['c'];
            }
            foreach (all("SELECT period, status, closed_at, closed_by FROM acc_periods") as $r) {
                $months[$r['period']] = $months[$r['period']] ?? 0;
            }
            krsort($months);
            $out = [];
            foreach ($months as $per => $cnt) {
                $st = one("SELECT * FROM acc_periods WHERE period = ?", [$per]);
                $out[] = ['period' => $per, 'invoices' => $cnt,
                    'status' => $st ? $st['status'] : 'open',
                    'closed_at' => $st['closed_at'] ?? null];
            }
            ok(['periods' => $out, 'current' => date('Y-m')]);
        }

        case 'acc_trial': {
            $u = auth();
            need_perm($u, 'reports');
            $per = (string)body('period', date('Y-m'));
            if ((int)body('rebuild', 0) === 1 && !acc_is_closed($per)) {
                acc_build($per);
            }
            if ((int)val("SELECT COUNT(*) FROM acc_journal WHERE period = ?", [$per], 0) === 0 && !acc_is_closed($per)) {
                acc_build($per);
            }
            $rows = acc_trial_rows($per);
            $td = 0.0; $tc = 0.0;
            foreach ($rows as $r) { $td += $r['debit']; $tc += $r['credit']; }
            ok(['period' => $per, 'rows' => $rows,
                'total_debit' => money($td), 'total_credit' => money($tc),
                'balanced' => abs($td - $tc) < 0.01,
                'closed' => acc_is_closed($per)]);
        }

        case 'acc_ledger': {
            $u = auth();
            need_perm($u, 'reports');
            $per = (string)body('period', date('Y-m'));
            $code = (string)body('code', '');
            $coa = coa();
            if ($code === '' || !isset($coa[$code])) {
                ok(['accounts' => array_map(function ($k, $v) { return ['code' => $k, 'name' => $v[0]]; }, array_keys($coa), $coa)]);
            }
            if ((int)val("SELECT COUNT(*) FROM acc_journal WHERE period = ?", [$per], 0) === 0 && !acc_is_closed($per)) {
                acc_build($per);
            }
            $rows = [];
            $run = 0.0;
            foreach (all("SELECT * FROM acc_journal WHERE period = ? AND code = ? ORDER BY pdate, id", [$per, $code]) as $r) {
                $run += (float)$r['debit'] - (float)$r['credit'];
                $rows[] = ['pdate' => $r['pdate'], 'note' => (string)$r['note'],
                    'ref_type' => (string)$r['ref_type'], 'ref_id' => (int)$r['ref_id'],
                    'debit' => money($r['debit']), 'credit' => money($r['credit']), 'balance' => money($run)];
            }
            ok(['period' => $per, 'code' => $code, 'name' => $coa[$code][0],
                'entries' => $rows, 'closing' => money($run), 'closed' => acc_is_closed($per)]);
        }

        case 'acc_close': {
            $u = auth();
            need_owner_or_manager_close($u);
            $per = (string)body('period', '');
            if (!preg_match('/^\d{4}-\d{2}$/', $per)) {
                fail('اختار الفترة');
            }
            if (acc_is_closed($per)) {
                fail('الفترة مقفولة بالفعل');
            }
            acc_build($per);
            $rows = acc_trial_rows($per);
            $td = 0.0; $tc = 0.0;
            foreach ($rows as $r) { $td += $r['debit']; $tc += $r['credit']; }
            $snap = json_encode(['period' => $per, 'rows' => $rows, 'total_debit' => money($td),
                'total_credit' => money($tc), 'closed_at' => now_iso()], JSON_UNESCAPED_UNICODE);
            $exist = one("SELECT id FROM acc_periods WHERE period = ?", [$per]);
            if ($exist) {
                q("UPDATE acc_periods SET status = 'closed', closed_at = ?, closed_by = ?, snapshot = ? WHERE id = ?",
                    [now_iso(), (int)$u['user_id'], $snap, (int)$exist['id']]);
            } else {
                q("INSERT INTO acc_periods (period, status, closed_at, closed_by, snapshot, note) VALUES (?,?,?,?,?,?)",
                    [$per, 'closed', now_iso(), (int)$u['user_id'], $snap, '']);
            }
            audit_add($u, 'accounting', 'إقفال فترة محاسبية', 'period', null, 0, $per . ' — إجمالي مدين ' . money($td));
            ok(['period' => $per, 'total_debit' => money($td), 'total_credit' => money($tc)]);
        }

        case 'acc_reopen': {
            $u = auth();
            need_owner($u);
            $per = (string)body('period', '');
            if (trim((string)body('confirm', '')) !== 'فتح') {
                fail('لازم تكتب كلمة «فتح» للتأكيد');
            }
            q("UPDATE acc_periods SET status = 'open', closed_at = NULL, closed_by = NULL WHERE period = ?", [$per]);
            audit_add($u, 'accounting', 'إعادة فتح فترة محاسبية', 'period', null, 0, $per);
            ok(['period' => $per]);
        }

        case 'acc_journal_all': {
            $u = auth();
            need_perm($u, 'reports');
            $per = (string)body('period', date('Y-m'));
            if ((int)val("SELECT COUNT(*) FROM acc_journal WHERE period = ?", [$per], 0) === 0 && !acc_is_closed($per)) {
                acc_build($per);
            }
            $rows = [];
            foreach (all("SELECT * FROM acc_journal WHERE period = ? ORDER BY pdate, id", [$per]) as $r) {
                $rows[] = ['pdate' => $r['pdate'], 'code' => $r['code'], 'debit' => money($r['debit']),
                    'credit' => money($r['credit']), 'note' => (string)$r['note'], 'ref_type' => (string)$r['ref_type'],
                    'ref_id' => (int)$r['ref_id']];
            }
            ok(['period' => $per, 'entries' => $rows, 'closed' => acc_is_closed($per), 'accounts' => coa()]);
        }

        case 'users_list': {
            $u = auth();
            need_manager($u);
            $out = [];
            foreach (all("SELECT id, name, username, role, permissions, branch, active, COALESCE(discount_limit,0) AS discount_limit FROM users ORDER BY id") as $r) {
                $out[] = [
                    'id' => (int)$r['id'], 'name' => $r['name'], 'username' => $r['username'],
                    'role' => $r['role'], 'branch' => (string)($r['branch'] ?? ''),
                    'discount_limit' => (float)$r['discount_limit'],
                    'active' => (int)$r['active'] === 1,
                    'perms' => user_perms(['role' => $r['role'], 'permissions' => $r['permissions']]),
                    'perms_custom' => trim((string)($r['permissions'] ?? '')) !== '',
                ];
            }
            ok(['users' => $out, 'all_perms' => PERMS_ALL]);
        }

        case 'user_save': {
            $u = auth();
            need_owner($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            $username = trim((string)body('username', ''));
            $pin = trim((string)body('pin', ''));
            $role = (string)body('role', 'cashier');
            $branch = trim((string)body('branch', ''));
            $perms = array_values(array_filter(array_map('strval', (array)body('perms', []))));
            $discLimit = max(0, min(100, (float)body('discount_limit', 0)));
            if (mb_strlen($name) < 2) {
                fail('اكتب اسم الموظف');
            }
            if (!preg_match('/^[a-zA-Z0-9._-]{3,}$/', $username)) {
                fail('اسم الدخول لازم يكون حروف إنجليزية أو أرقام (٣ حروف على الأقل)');
            }
            if (!in_array($role, ['owner', 'manager', 'cashier', 'stock'], true)) {
                fail('الدور غير معروف');
            }
            $dupe = one("SELECT id FROM users WHERE username = ? AND id <> ?", [$username, $id]);
            if ($dupe) {
                fail('اسم الدخول ده مستخدم بالفعل');
            }
            $permsStr = implode(',', array_values(array_intersect($perms, PERMS_ALL)));
            if ($id) {
                $row = one("SELECT * FROM users WHERE id = ?", [$id]);
                if (!$row) {
                    fail('الموظف غير موجود', 404);
                }
                $lock = $branch !== '' ? 1 : 0;
                q("UPDATE users SET name = ?, username = ?, role = ?, branch = ?, branch_locked = ?, permissions = ?, discount_limit = ? WHERE id = ?",
                    [$name, $username, $role, $branch, $lock, $permsStr, $discLimit, $id]);
                if ($pin !== '') {
                    q("UPDATE users SET pin_hash = ? WHERE id = ?", [password_hash($pin, PASSWORD_DEFAULT), $id]);
                }
                audit_add($u, 'admin', 'تعديل مستخدم وصلاحياته', 'user', $id, 0,
                    $name . ' — ' . $username . ' (' . $role . ')' . ($permsStr !== '' ? ' · صلاحيات: ' . $permsStr : ''));
                ok(['id' => $id]);
            }
            if (strlen($pin) < 4) {
                fail('كود الدخول ٤ أرقام على الأقل');
            }
            q("INSERT INTO users (name, username, pin_hash, role, branch, branch_locked, permissions, discount_limit, active, created_at)
               VALUES (?,?,?,?,?,?,?,?,1,?)",
                [$name, $username, password_hash($pin, PASSWORD_DEFAULT), $role, $branch, ($branch !== '' ? 1 : 0), $permsStr, $discLimit, now_iso()]);
            $newId = (int)db()->lastInsertId();
            audit_add($u, 'admin', 'إضافة مستخدم', 'user', $newId, 0, $name . ' — ' . $username . ' (' . $role . ')');
            ok(['id' => $newId]);
        }

        case 'user_toggle': {
            $u = auth();
            need_owner($u);
            $id = (int)body('id', 0);
            if ($id === (int)$u['user_id']) {
                fail('مش ممكن توقف حسابك انت');
            }
            $row = one("SELECT active FROM users WHERE id = ?", [$id]);
            if (!$row) {
                fail('الموظف غير موجود', 404);
            }
            $new = (int)$row['active'] === 1 ? 0 : 1;
            q("UPDATE users SET active = ? WHERE id = ?", [$new, $id]);
            $uname = (string)val("SELECT name FROM users WHERE id = ?", [$id], '');
            audit_add($u, 'admin', $new === 1 ? 'تشغيل حساب مستخدم' : 'إيقاف حساب مستخدم', 'user', $id, 0, $uname);
            ok(['active' => $new === 1]);
        }

        case 'machines_list': {
            auth();
            ok(['machines' => machines_all(false)]);
        }

        case 'machine_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            $color = trim((string)body('color', ''));
            if ($name === '') {
                fail('اسم المكنة مطلوب');
            }
            if ($color !== '' && !preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
                fail('اللون لازم يكون بصيغة #RRGGBB');
            }
            $color = $color === '' ? null : strtolower($color);
            $sort = (int)body('sort', 0);
            if ($id > 0) {
                $openBal = body('opening', null);
                if ($openBal === null) {
                    q("UPDATE machines SET name = ?, color = ?, sort = ? WHERE id = ?",
                        [$name, $color, $sort, $id]);
                } else {
                    q("UPDATE machines SET name = ?, color = ?, sort = ?, opening = ? WHERE id = ?",
                        [$name, $color, $sort, money($openBal), $id]);
                }
                ok(['machines' => machines_all(false)]);
            }
            q("INSERT INTO machines (code, name, color, sort, active) VALUES (?,?,?,?,1)", ['tmp' . bin2hex(random_bytes(3)), $name, $color, $sort]);
            $nid = (int)db()->lastInsertId();
            q("UPDATE machines SET code = ?, opening = ? WHERE id = ?",
                ['mc' . $nid, money(body('opening', 0)), $nid]);
            ok(['machines' => machines_all(false)]);
        }

        case 'machine_delete': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $m = one("SELECT * FROM machines WHERE id = ?", [$id]);
            if (!$m) {
                fail('المكنة غير موجودة');
            }
            $used = (int)val("SELECT COUNT(*) FROM items WHERE machine = ? AND active = 1", [$m['code']], 0);
            if ($used > 0) {
                fail('فيه ' . $used . ' صنف/خدمة على المكنة دي — انقلهم الأول');
            }
            q("UPDATE machines SET active = 0 WHERE id = ?", [$id]);
            ok(['machines' => machines_all(false)]);
        }

        // -------------------------- حسابات خدمات المدفوعات: رصيد وتحميل وتقفيل
        case 'machines_accounts': {
            $u = auth();
            $day = date('Y-m-d');
            $from = $day . ' 00:00:00';
            $to   = $day . ' 23:59:59';
            $rows = [];
            foreach (machines_all(false) as $m) {
                $mid = (int)$m['id'];
                $agg = one("SELECT COALESCE(SUM(CASE WHEN dir = 'in' THEN amount ELSE 0 END),0) AS tin,
                                   COALESCE(SUM(CASE WHEN dir = 'out' THEN amount ELSE 0 END),0) AS tout
                            FROM machine_moves WHERE machine_id = ? AND ts BETWEEN ? AND ?", [$mid, $from, $to]);
                $pay = one("SELECT COUNT(*) AS cnt, COALESCE(SUM(collected),0) AS collected
                            FROM service_payments WHERE machine_id = ? AND created_at BETWEEN ? AND ?", [$mid, $from, $to]);
                $loads = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves
                                     WHERE machine_id = ? AND kind = 'load' AND dir = 'in' AND ts BETWEEN ? AND ?", [$mid, $from, $to], 0);
                $last = one("SELECT * FROM machine_closings WHERE machine_id = ? ORDER BY id DESC LIMIT 1", [$mid]);
                $rows[] = [
                    'id' => $mid, 'code' => $m['code'], 'name' => $m['name'], 'color' => $m['color'],
                    'opening' => money($m['opening']),
                    'balance' => machine_balance($mid),
                    'today_in' => money((float)$agg['tin']), 'today_out' => money((float)$agg['tout']),
                    'today_count' => (int)$pay['cnt'],
                    'today_collected' => money((float)$pay['collected']),
                    'today_loads' => money($loads),
                    'last_close' => $last ? [
                        'at' => (string)$last['closed_at'], 'expected' => money($last['expected']),
                        'counted' => money($last['counted']), 'diff' => money($last['diff']),
                        'user' => (string)($last['user_name'] ?? ''),
                    ] : null,
                ];
            }
            ok([
                'machines' => $rows,
                'accounts' => array_map(function ($a) {
                    return ['id' => (int)$a['id'], 'name' => $a['name'], 'balance' => cash_balance((int)$a['id'])];
                }, all("SELECT id, name FROM cash_accounts WHERE active = 1 ORDER BY sort, id")),
                'day' => $day,
            ]);
        }

        case 'machine_load': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('machine_id', 0);
            $m = machine_by_id($mid);
            if (!$m) {
                fail('خدمة الدفع غير موجودة');
            }
            $amount = money(body('amount', 0));
            if ($amount <= 0) {
                fail('اكتب مبلغ التحميل');
            }
            $src  = (string)body('source', 'drawer');
            $note = trim((string)body('note', ''));
            $shiftId = null;
            if ($src === 'treasury') {
                $accId = (int)body('account_id', 0);
                if (!$accId) {
                    fail('اختار الخزينة اللي هيتحمّل منها');
                }
                if (cash_balance($accId) + 0.009 < $amount) {
                    fail('رصيد الخزينة أقل من المبلغ المطلوب');
                }
                cash_add($accId, 'out', $amount, 'machine', $mid, 'تحميل رصيد ' . $m['name'], (int)$u['user_id']);
            } else {
                $sh = one("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);
                if (!$sh) {
                    fail('افتح وردية الأول عشان تحمّل من الدرج');
                }
                $shiftId = (int)$sh['id'];
            }
            machine_move($mid, 'load', 'in', $amount, $src === 'treasury' ? 'cash' : 'shift',
                $src === 'treasury' ? (int)body('account_id', 0) : $shiftId,
                $note !== '' ? $note : ('تحميل رصيد من ' . ($src === 'treasury' ? 'الخزينة' : 'الدرج')), $u, $shiftId);
            audit_add($u, 'machine', 'تحميل رصيد ' . $m['name'], 'machine', $mid, $amount, $note);
            ok(['balance' => machine_balance($mid)]);
        }

        case 'machine_withdraw': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('machine_id', 0);
            $m = machine_by_id($mid);
            if (!$m) {
                fail('خدمة الدفع غير موجودة');
            }
            $amount = money(body('amount', 0));
            $accId = (int)body('account_id', 0);
            if ($amount <= 0) {
                fail('اكتب المبلغ');
            }
            if (!$accId) {
                fail('اختار الخزينة');
            }
            if (machine_balance($mid) + 0.009 < $amount) {
                fail('رصيد خدمة الدفع أقل من المبلغ');
            }
            machine_move($mid, 'out', 'out', $amount, 'cash', $accId, trim((string)body('note', '')) ?: 'توريد من ' . $m['name'], $u);
            cash_add($accId, 'in', $amount, 'machine', $mid, 'توريد من ' . $m['name'], (int)$u['user_id']);
            audit_add($u, 'machine', 'توريد من ' . $m['name'], 'machine', $mid, $amount, '');
            ok(['balance' => machine_balance($mid)]);
        }

        case 'machine_close_preview': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('machine_id', 0);
            $m = machine_by_id($mid);
            if (!$m) {
                fail('خدمة الدفع غير موجودة');
            }
            ok(machine_close_calc($mid));
        }

        case 'machine_close': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('machine_id', 0);
            $m = machine_by_id($mid);
            if (!$m) {
                fail('خدمة الدفع غير موجودة');
            }
            $calc = machine_close_calc($mid);
            $counted = money(body('counted', 0));
            if ($counted < 0) {
                fail('المبلغ المعدود غلط');
            }
            $note = trim((string)body('note', ''));
            if (abs($counted - (float)$calc['expected']) > 0.009 && $note === '') {
                fail('فيه فرق بين المتوقع والمعدود — اكتب سبب الفرق في الملاحظة');
            }
            q("INSERT INTO machine_closings (machine_id, from_at, closed_at, opening, in_total, out_total, commission,
                                            expected, counted, diff, note, user_id, user_name, branch, last_move_id)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [$mid, $calc['from_at'], now_iso(), $calc['opening'], $calc['in'], $calc['out'], 0,
                 $calc['expected'], $counted, money($counted - (float)$calc['expected']), $note,
                 (int)$u['user_id'], (string)($u['name'] ?? ''), trim((string)($u['branch'] ?? '')), $calc['last_move_id']]);
            $cid = (int)db()->lastInsertId();
            audit_add($u, 'machine', 'تقفيل ' . $m['name'], 'machine', $mid, $counted,
                'متوقع ' . money($calc['expected']) . ' · معدود ' . $counted . ($note !== '' ? ' · ' . $note : ''));
            ok(['id' => $cid, 'expected' => $calc['expected'], 'counted' => $counted,
                'diff' => money($counted - (float)$calc['expected']), 'balance' => machine_balance($mid)]);
        }

        case 'machine_statement': {
            $u = auth();
            need_manager($u);
            $mid = (int)body('machine_id', 0);
            $m = machine_by_id($mid);
            if (!$m) {
                fail('خدمة الدفع غير موجودة');
            }
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $moves = [];
            foreach (all("SELECT * FROM machine_moves WHERE machine_id = ? AND ts BETWEEN ? AND ? ORDER BY id DESC LIMIT 400", [$mid, $from, $to]) as $r) {
                $moves[] = [
                    'id' => (int)$r['id'], 'ts' => (string)$r['ts'], 'kind' => (string)$r['kind'],
                    'dir' => (string)$r['dir'], 'amount' => money($r['amount']), 'note' => (string)($r['note'] ?? ''),
                    'user' => (string)($r['user_name'] ?? ''),
                ];
            }
            $closings = [];
            foreach (all("SELECT * FROM machine_closings WHERE machine_id = ? AND closed_at BETWEEN ? AND ? ORDER BY id DESC LIMIT 100", [$mid, $from, $to]) as $r) {
                $closings[] = [
                    'id' => (int)$r['id'], 'at' => (string)$r['closed_at'], 'opening' => money($r['opening']),
                    'in' => money($r['in_total']), 'out' => money($r['out_total']), 'expected' => money($r['expected']),
                    'counted' => money($r['counted']), 'diff' => money($r['diff']), 'note' => (string)($r['note'] ?? ''),
                    'user' => (string)($r['user_name'] ?? ''),
                ];
            }
            ok(['machine' => ['id' => $mid, 'name' => $m['name'], 'balance' => machine_balance($mid)],
                'moves' => $moves, 'closings' => $closings, 'from' => $from, 'to' => $to]);
        }

        case 'pay_method_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            if ($name === '') {
                fail('اسم طريقة الدفع مطلوب');
            }
            $sort = (int)body('sort', 0);
            if ($id > 0) {
                $cur = one("SELECT * FROM payment_methods WHERE id = ?", [$id]);
                if (!$cur) {
                    fail('طريقة الدفع غير موجودة');
                }
                q("UPDATE payment_methods SET name = ?, sort = ? WHERE id = ?", [$name, $sort, $id]);
                ok(['pay_methods' => pay_methods_all(false)]);
            }
            q("INSERT INTO payment_methods (code, name, is_cash, sort, active) VALUES (?,?,0,?,1)", ['pm' . bin2hex(random_bytes(3)), $name, $sort]);
            $nid = (int)db()->lastInsertId();
            q("UPDATE payment_methods SET code = ? WHERE id = ?", ['pm' . $nid, $nid]);
            ok(['pay_methods' => pay_methods_all(false)]);
        }

        case 'pay_method_delete': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $m = one("SELECT * FROM payment_methods WHERE id = ?", [$id]);
            if (!$m) {
                fail('طريقة الدفع غير موجودة');
            }
            if ((int)$m['is_cash'] === 1) {
                fail('طريقة الكاش أساسية ومينفعش تتشال — تقدر تغيّر اسمها بس');
            }
            q("UPDATE payment_methods SET active = 0 WHERE id = ?", [$id]);
            ok(['pay_methods' => pay_methods_all(false)]);
        }

        // ------------------------------------------------- المشتريات والموردين
        case 'suppliers': {
            $u = auth();
            need_manager($u);
            $rows = all("SELECT * FROM suppliers WHERE active = 1 ORDER BY name");
            $out = [];
            foreach ($rows as $r) {
                $out[] = [
                    'id' => (int)$r['id'],
                    'name' => $r['name'],
                    'phone' => $r['phone'],
                    'address' => $r['address'],
                    'opening_balance' => money($r['opening_balance']),
                    'balance' => supplier_balance((int)$r['id']),
                    'purchases' => money((float)val("SELECT COALESCE(SUM(total),0) FROM purchases WHERE supplier_id = ?", [$r['id']], 0)),
                    'last_purchase' => val("SELECT MAX(created_at) FROM purchases WHERE supplier_id = ?", [$r['id']], null),
                ];
            }
            ok(['suppliers' => $out]);
        }

        case 'supplier_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            if ($name === '') {
                fail('اسم المورد مطلوب');
            }
            $phone = trim((string)body('phone', ''));
            $addr  = trim((string)body('address', ''));
            $open  = money(body('opening_balance', 0));
            if ($id > 0) {
                q("UPDATE suppliers SET name = ?, phone = ?, address = ?, opening_balance = ? WHERE id = ?", [$name, $phone, $addr, $open, $id]);
                ok(['id' => $id]);
            }
            q("INSERT INTO suppliers (name, phone, address, opening_balance, active, created_at) VALUES (?,?,?,?,1,?)", [$name, $phone, $addr, $open, now_iso()]);
            ok(['id' => (int)db()->lastInsertId()]);
        }

        case 'supplier_delete': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $cnt = (int)val("SELECT COUNT(*) FROM purchases WHERE supplier_id = ?", [$id], 0);
            if ($cnt > 0) {
                fail('المورد عليه ' . $cnt . ' فاتورة شراء — مينفعش يتشال');
            }
            q("UPDATE suppliers SET active = 0 WHERE id = ?", [$id]);
            ok();
        }

        case 'supplier_statement': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $sup = one("SELECT * FROM suppliers WHERE id = ?", [$id]);
            if (!$sup) {
                fail('المورد غير موجود', 404);
            }
            $rows = all("SELECT * FROM supplier_ledger WHERE supplier_id = ? ORDER BY id DESC LIMIT 200", [$id]);
            $out = [];
            foreach ($rows as $r) {
                $out[] = [
                    'id' => (int)$r['id'],
                    'kind' => $r['kind'],
                    'amount' => money($r['amount']),
                    'ref_type' => $r['ref_type'],
                    'ref_id' => $r['ref_id'] === null ? null : (int)$r['ref_id'],
                    'note' => $r['note'],
                    'created_at' => $r['created_at'],
                ];
            }
            // تالف مسجل على المورد (مراجعة/مرتجع) — بيتعرض هنا ومش بيتخصم من رصيده تلقائياً
            $wo = [];
            foreach (all("SELECT w.*, COALESCE(i.name,'') AS item FROM writeoff_requests w
                          LEFT JOIN items i ON i.id = w.item_id
                          WHERE w.supplier_id = ? ORDER BY w.id DESC LIMIT 100", [$id]) as $r) {
                $wo[] = [
                    'id' => (int)$r['id'], 'item' => (string)$r['item'], 'qty' => qty3($r['qty']),
                    'value' => money($r['value']), 'expiry' => (string)($r['expiry_date'] ?? ''),
                    'status' => (string)$r['status'], 'requested_name' => (string)($r['requested_name'] ?? ''),
                    'requested_at' => (string)($r['requested_at'] ?? ''),
                    'decided_name' => (string)($r['decided_name'] ?? ''), 'decided_at' => (string)($r['decided_at'] ?? ''),
                    'decision_note' => (string)($r['decision_note'] ?? ''),
                ];
            }
            ok([
                'supplier' => ['id' => (int)$sup['id'], 'name' => $sup['name'], 'phone' => $sup['phone'], 'opening_balance' => money($sup['opening_balance'])],
                'balance' => supplier_balance($id),
                'ledger' => $out,
                'writeoffs' => $wo,
            ]);
        }

        case 'supplier_pay': {
            $u = auth();
            acc_assert_open(now_iso());
            need_manager($u);
            $id = (int)body('supplier_id', 0);
            $amount = money(body('amount', 0));
            $accountId = (int)body('account_id', 0);
            $note = trim((string)body('note', 'سداد للمورد'));
            if (!$id || $amount <= 0) {
                fail('حدد المورد والمبلغ');
            }
            if (!$accountId) {
                $accountId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 0);
            }
            if (!$accountId) {
                fail('مفيش خزينة مسجلة');
            }
            db()->beginTransaction();
            q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                [$id, 'payment', -1 * $amount, 'manual', null, $note, (int)$u['user_id'], now_iso()]);
            cash_add($accountId, 'out', $amount, 'supplier', $id, 'سداد مورد: ' . $note, (int)$u['user_id']);
            db()->commit();
            ok(['balance' => supplier_balance($id)]);
        }

        // ---------------------------------------------------- أقساط الموردين
        case 'instalments_list': {
            $u = auth();
            need_manager($u);
            $supId = (int)body('supplier_id', 0);
            $today = date('Y-m-d');
            $rows = [];
            $sql = "SELECT pi.*, s.name AS supplier, p.no AS purchase_no
                    FROM purchase_instalments pi
                    LEFT JOIN suppliers s ON s.id = pi.supplier_id
                    LEFT JOIN purchases p ON p.id = pi.purchase_id
                    WHERE pi.status <> 'canceled'";
            $args = [];
            if ($supId > 0) {
                $sql .= " AND pi.supplier_id = ?";
                $args[] = $supId;
            }
            $sql .= " ORDER BY pi.due_date, pi.seq, pi.id";
            $tot = 0.0; $paidTot = 0.0; $over = 0.0; $overN = 0;
            foreach (all($sql, $args) as $r) {
                $rem = money((float)$r['amount'] - (float)$r['paid']);
                $late = $rem > 0.005 && (string)$r['due_date'] !== '' && (string)$r['due_date'] < $today;
                $rows[] = [
                    'id' => (int)$r['id'], 'supplier_id' => (int)$r['supplier_id'], 'supplier' => (string)($r['supplier'] ?? ''),
                    'purchase_id' => $r['purchase_id'] === null ? null : (int)$r['purchase_id'],
                    'purchase_no' => $r['purchase_no'] === null ? null : (int)$r['purchase_no'],
                    'seq' => (int)$r['seq'], 'due_date' => (string)$r['due_date'],
                    'amount' => money((float)$r['amount']), 'paid' => money((float)$r['paid']), 'remaining' => $rem,
                    'status' => (string)$r['status'], 'note' => (string)($r['note'] ?? ''),
                    'overdue' => $late, 'days_left' => (int)round((strtotime((string)$r['due_date']) - strtotime($today)) / 86400),
                ];
                $tot += (float)$r['amount']; $paidTot += (float)$r['paid'];
                if ($late) { $over += $rem; $overN++; }
            }
            ok(['instalments' => $rows, 'total' => money($tot), 'paid' => money($paidTot),
                'remaining' => money($tot - $paidTot), 'overdue_amount' => money($over), 'overdue_count' => $overN]);
        }

        case 'instalment_plan': {
            $u = auth();
            need_manager($u);
            $supId = (int)body('supplier_id', 0);
            $pid   = (int)body('purchase_id', 0);
            $count = max(2, min(24, (int)body('count', 3)));
            $first = trim((string)body('first_date', date('Y-m-d', strtotime('+7 days'))));
            $every = max(1, min(365, (int)body('every_days', 30)));
            $note  = trim((string)body('note', ''));
            if (!$supId) { fail('اختار المورد'); }
            if (!preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/', $first)) { fail('تاريخ أول قسط مش صحيح'); }
            $total = 0.0;
            if ($pid > 0) {
                $pu = one("SELECT * FROM purchases WHERE id = ? AND supplier_id = ?", [$pid, $supId]);
                if (!$pu) { fail('الفاتورة مش موجودة على المورد ده', 404); }
                $total = money(max(0, (float)$pu['total'] - (float)$pu['paid']));
            } else {
                $total = money(max(0, supplier_balance($supId)));
            }
            if ($total <= 0.005) { fail('مفيش مبلغ مستحق يتقسّط'); }
            if ($pid > 0) {
                q("DELETE FROM purchase_instalments WHERE purchase_id = ? AND paid < amount - 0.005", [$pid]);
            } else {
                q("DELETE FROM purchase_instalments WHERE supplier_id = ? AND purchase_id IS NULL AND paid < amount - 0.005", [$supId]);
            }
            $each = floor(($total / $count) * 100) / 100;
            $left = $total;
            $made = 0;
            for ($i = 1; $i <= $count; $i++) {
                $amt = ($i === $count) ? money($left) : money($each);
                if ($amt <= 0) { continue; }
                $due = date('Y-m-d', strtotime($first . ' +' . ($every * ($i - 1)) . ' days'));
                q("INSERT INTO purchase_instalments (supplier_id, purchase_id, seq, due_date, amount, paid, status, note, user_id, created_at)
                   VALUES (?,?,?,?,?,0,'open',?,?,?)",
                    [$supId, $pid ?: null, $i, $due, $amt, $note, (int)$u['user_id'], now_iso()]);
                $left = money($left - $amt);
                $made++;
            }
            audit_add($u, 'admin', 'جدولة أقساط مورد', 'supplier', $supId, $total, $made . ' قسط — أول استحقاق ' . $first);
            ok(['count' => $made, 'total' => $total]);
        }

        case 'instalment_pay': {
            $u = auth();
            acc_assert_open(now_iso());
            need_manager($u);
            $id = (int)body('id', 0);
            $row = one("SELECT * FROM purchase_instalments WHERE id = ?", [$id]);
            if (!$row) { fail('القسط مش موجود', 404); }
            $rem = money((float)$row['amount'] - (float)$row['paid']);
            if ($rem <= 0.005) { fail('القسط ده متسدد بالفعل'); }
            $amount = money(body('amount', $rem));
            if ($amount <= 0) { fail('اكتب المبلغ'); }
            if ($amount > $rem + 0.005) { fail('المبلغ أكبر من الباقي على القسط (' . money($rem) . ')'); }
            $accountId = (int)body('account_id', 0);
            if (!$accountId) {
                $accountId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 0);
            }
            if (!$accountId) { fail('مفيش خزينة مسجلة'); }
            $pdo = db();
            $pdo->beginTransaction();
            q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                [(int)$row['supplier_id'], 'payment', -1 * $amount, 'instalment', $id,
                 'سداد قسط ' . (int)$row['seq'] . ' استحقاق ' . (string)$row['due_date'], (int)$u['user_id'], now_iso()]);
            cash_add($accountId, 'out', $amount, 'supplier', (int)$row['supplier_id'],
                'سداد قسط مورد ' . (int)$row['seq'], (int)$u['user_id']);
            $newPaid = money((float)$row['paid'] + $amount);
            $st = ($newPaid >= (float)$row['amount'] - 0.005) ? 'paid' : 'open';
            q("UPDATE purchase_instalments SET paid = ?, status = ? WHERE id = ?", [$newPaid, $st, $id]);
            $pdo->commit();
            audit_add($u, 'admin', 'سداد قسط مورد', 'supplier', (int)$row['supplier_id'], $amount,
                'قسط ' . (int)$row['seq'] . ' — ' . ($st === 'paid' ? 'اتقفل بالكامل' : 'سداد جزئي'));
            ok(['paid' => $newPaid, 'status' => $st, 'remaining' => money((float)$row['amount'] - $newPaid),
                'balance' => supplier_balance((int)$row['supplier_id'])]);
        }

        case 'instalment_delete': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $row = one("SELECT * FROM purchase_instalments WHERE id = ?", [$id]);
            if (!$row) { fail('القسط مش موجود', 404); }
            if ((float)$row['paid'] > 0.005) { fail('مينفعش تتحذف — اتدفع عليها مبلغ'); }
            q("DELETE FROM purchase_instalments WHERE id = ?", [$id]);
            ok(['deleted' => true]);
        }

        case 'dues_summary': {
            $u = auth();
            need_manager($u);
            $today = date('Y-m-d');
            $soon = date('Y-m-d', strtotime('+7 days'));
            $items = [];
            $overN = 0; $overAmt = 0.0; $soonN = 0; $soonAmt = 0.0;
            $rows = all("SELECT p.id, p.no, p.due_date, p.total, p.paid, s.name AS supplier
                         FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
                         WHERE COALESCE(p.due_date,'') <> '' AND p.total - p.paid > 0.005
                         ORDER BY p.due_date");
            foreach ($rows as $r) {
                $rem = money((float)$r['total'] - (float)$r['paid']);
                $due = substr((string)$r['due_date'], 0, 10);
                if ($due < $today) { $overN++; $overAmt += $rem; $kind = 'overdue'; }
                elseif ($due <= $soon) { $soonN++; $soonAmt += $rem; $kind = 'soon'; }
                else { continue; }
                $items[] = ['type' => 'invoice', 'kind' => $kind, 'supplier' => (string)($r['supplier'] ?? '—'),
                    'label' => 'فاتورة شراء رقم ' . (int)$r['no'], 'due_date' => $due, 'amount' => $rem];
            }
            $irows = all("SELECT pi.*, s.name AS supplier FROM purchase_instalments pi
                          LEFT JOIN suppliers s ON s.id = pi.supplier_id
                          WHERE pi.status = 'open' AND pi.amount - pi.paid > 0.005 ORDER BY pi.due_date");
            foreach ($irows as $r) {
                $rem = money((float)$r['amount'] - (float)$r['paid']);
                $due = substr((string)$r['due_date'], 0, 10);
                if ($due < $today) { $overN++; $overAmt += $rem; $kind = 'overdue'; }
                elseif ($due <= $soon) { $soonN++; $soonAmt += $rem; $kind = 'soon'; }
                else { continue; }
                $items[] = ['type' => 'instalment', 'kind' => $kind, 'supplier' => (string)($r['supplier'] ?? '—'),
                    'label' => 'قسط ' . (int)$r['seq'], 'due_date' => $due, 'amount' => $rem];
            }
            usort($items, function ($a, $b) { return strcmp($a['due_date'], $b['due_date']); });
            ok(['overdue_count' => $overN, 'overdue_amount' => money($overAmt),
                'soon_count' => $soonN, 'soon_amount' => money($soonAmt),
                'total_due' => money($overAmt + $soonAmt), 'items' => array_slice($items, 0, 12)]);
        }

        case 'purchases': {
            $u = auth();
            need_manager($u);
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $sup  = (int)body('supplier_id', 0);
            $sql = "SELECT p.*, s.name AS supplier, u.name AS cashier
                    FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
                    LEFT JOIN users u ON u.id = p.user_id
                    WHERE p.created_at BETWEEN ? AND ?";
            $args = [$from, $to];
            if ($sup > 0) {
                $sql .= " AND p.supplier_id = ?";
                $args[] = $sup;
            }
            $sql .= " ORDER BY p.id DESC LIMIT 200";
            $rows = all($sql, $args);
            $out = [];
            $tot = 0.0;
            $paidTot = 0.0;
            foreach ($rows as $r) {
                $out[] = [
                    'id' => (int)$r['id'],
                    'no' => (int)$r['no'],
                    'supplier_id' => $r['supplier_id'] === null ? null : (int)$r['supplier_id'],
                    'supplier' => $r['supplier'],
                    'invoice_no' => $r['invoice_no'],
                    'total' => money($r['total']),
                    'paid' => money($r['paid']),
                    'remaining' => money((float)$r['total'] - (float)$r['paid']),
                    'created_at' => $r['created_at'],
                    'user' => $r['cashier'],
                ];
                $tot += (float)$r['total'];
                $paidTot += (float)$r['paid'];
            }
            ok(['purchases' => $out, 'total' => money($tot), 'paid' => money($paidTot), 'remaining' => money($tot - $paidTot)]);
        }

        case 'purchase_get': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $p = one("SELECT p.*, s.name AS supplier FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?", [$id]);
            if (!$p) {
                fail('فاتورة الشراء غير موجودة', 404);
            }
            $lines = all("SELECT * FROM purchase_lines WHERE purchase_id = ? ORDER BY id", [$id]);
            ok(['purchase' => [
                'id' => (int)$p['id'], 'no' => (int)$p['no'], 'supplier' => $p['supplier'],
                'invoice_no' => $p['invoice_no'], 'total' => money($p['total']), 'paid' => money($p['paid']),
                'created_at' => $p['created_at'], 'note' => $p['note'],
                'lines' => array_map(function ($l) {
                    return ['name' => $l['name'], 'qty' => qty3($l['qty']), 'cost' => money($l['cost']), 'total' => money($l['total']),
                        'expiry_date' => (string)($l['expiry_date'] ?? '')];
                }, $lines),
            ]]);
        }

        case 'purchase_save': {
            $u = auth();
            acc_assert_open(now_iso());
            need_perm($u, 'purchases');
            $supplierId = (int)body('supplier_id', 0);
            $lines = array_values((array)body('lines', []));
            $paid = money(body('paid', 0));
            $accountId = (int)body('account_id', 0);
            $invNo = trim((string)body('invoice_no', ''));
            $note = trim((string)body('note', ''));
            if (!$supplierId) {
                fail('اختار المورد');
            }
            if (!$lines) {
                fail('أضف أصناف للفاتورة');
            }
            if ($paid > 0 && !$accountId) {
                $accountId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 0);
            }
            $prepared = [];
            $total = 0.0;
            foreach ($lines as $l) {
                $itemId = (int)($l['item_id'] ?? 0);
                $item = one("SELECT * FROM items WHERE id = ?", [$itemId]);
                if (!$item) {
                    fail('صنف غير موجود في فاتورة الشراء');
                }
                $qty = qty3($l['qty'] ?? 0);
                $cost = money($l['cost'] ?? 0);
                if ($qty <= 0) {
                    continue;
                }
                $unitRow = null;
                $unitId = (int)($l['unit_id'] ?? 0);
                if ($unitId) {
                    $unitRow = one("SELECT * FROM item_units WHERE id = ? AND item_id = ? AND active = 1", [$unitId, (int)$item['id']]);
                }
                $factor = $unitRow ? (float)$unitRow['factor'] : 1.0;
                $lineTotal = money($qty * $cost);
                $total += $lineTotal;
                $baseQty = qty3($qty * $factor);
                $baseCost = $baseQty > 0 ? money($lineTotal / $baseQty) : $cost;
                $exp = trim((string)($l['expiry'] ?? ''));
                if ($exp !== '' && !preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/', $exp)) { $exp = ''; }
                $prepared[] = ['item' => $item, 'qty' => $baseQty, 'cost' => $baseCost, 'total' => $lineTotal, 'expiry' => $exp,
                    'name' => $unitRow ? $item['name'] . ' (' . $unitRow['name'] . ')' : $item['name']];
            }
            if (!$prepared) {
                fail('الكميات لازم تكون أكبر من صفر');
            }
            $total = money($total);
            if ($paid > $total) {
                fail('المدفوع أكبر من إجمالي الفاتورة');
            }
            $pdo = db();
            $pdo->beginTransaction();
            $no = next_no('purchase_seq');
            q("INSERT INTO purchases (no, supplier_id, invoice_no, pdate, total, paid, note, user_id, created_at, due_date, branch) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                [$no, $supplierId, $invNo, now_iso(), $total, $paid, $note, (int)$u['user_id'], now_iso(), (string)body('due_date', ''), trim((string)($u['branch'] ?? ''))]);
            $pid = (int)$pdo->lastInsertId();
            foreach ($prepared as $p) {
                q("INSERT INTO purchase_lines (purchase_id, item_id, name, qty, cost, total, expiry_date) VALUES (?,?,?,?,?,?,?)",
                    [$pid, (int)$p['item']['id'], $p['name'] ?? $p['item']['name'], $p['qty'], $p['cost'], $p['total'], ($p['expiry'] ?? '') ?: null]);
                // الاستلام بيدخل دفعة بتاريخ صلاحيتها — دي اللي الكاشير بيبيع منها
                if (!empty($p['expiry'])) {
                    batch_add((int)$p['item']['id'], default_warehouse(), $p['qty'], $p['cost'], $p['expiry'], null);
                    $curExp = (string)val("SELECT COALESCE(expiry_date,'') FROM items WHERE id = ?", [(int)$p['item']['id']], '');
                    if ($curExp === '' || $curExp > $p['expiry']) {
                        q("UPDATE items SET expiry_date = ?, updated_at = ? WHERE id = ?", [$p['expiry'], now_iso(), (int)$p['item']['id']]);
                    }
                }
                $oldQty = stock_qty((int)$p['item']['id']);
                $oldCost = (float)$p['item']['cost'];
                stock_add((int)$p['item']['id'], $p['qty'], 'purchase', 'purchase', $pid, 'فاتورة شراء رقم ' . $no, (int)$u['user_id']);
                // متوسط التكلفة المرجّح
                $newQty = $oldQty + $p['qty'];
                if ($newQty > 0) {
                    $avg = (($oldQty > 0 ? $oldQty * $oldCost : 0) + $p['qty'] * $p['cost']) / $newQty;
                    q("UPDATE items SET cost = ?, updated_at = ? WHERE id = ?", [money($avg), now_iso(), (int)$p['item']['id']]);
                }
            }
            q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                [$supplierId, 'purchase', $total, 'purchase', $pid, 'فاتورة شراء رقم ' . $no, (int)$u['user_id'], now_iso()]);
            if ($paid > 0) {
                q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    [$supplierId, 'payment', -1 * $paid, 'purchase', $pid, 'دفعة مع فاتورة ' . $no, (int)$u['user_id'], now_iso()]);
                cash_add($accountId, 'out', $paid, 'purchase', $pid, 'دفعة لمورد مع فاتورة ' . $no, (int)$u['user_id']);
            }
            $pdo->commit();
            ok(['id' => $pid, 'no' => $no, 'total' => $total, 'balance' => supplier_balance($supplierId)]);
        }

        // ------------------------------------------------------- الخزينة والحسابات
        case 'cash_accounts': {
            $u = auth();
            need_manager($u);
            $rows = all("SELECT * FROM cash_accounts WHERE active = 1 ORDER BY sort, id");
            $out = [];
            $all = 0.0;
            foreach ($rows as $r) {
                $bal = cash_balance((int)$r['id']);
                $all += $bal;
                $out[] = ['id' => (int)$r['id'], 'name' => $r['name'], 'kind' => $r['kind'], 'opening' => money($r['opening']), 'balance' => $bal];
            }
            ok(['accounts' => $out, 'total' => money($all)]);
        }

        case 'cash_account_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            $kind = (string)body('kind', 'cash');
            $opening = money(body('opening', 0));
            if ($name === '') {
                fail('اسم الخزينة مطلوب');
            }
            if ($id > 0) {
                q("UPDATE cash_accounts SET name = ?, kind = ?, opening = ? WHERE id = ?", [$name, $kind, $opening, $id]);
                ok(['id' => $id]);
            }
            q("INSERT INTO cash_accounts (name, kind, opening, sort, active) VALUES (?,?,?,?,1)", [$name, $kind, $opening, 50]);
            ok(['id' => (int)db()->lastInsertId()]);
        }

        case 'cash_move': {
            $u = auth();
            acc_assert_open(now_iso());
            need_manager($u);
            $accountId = (int)body('account_id', 0);
            $dir = (string)body('dir', 'out') === 'in' ? 'in' : 'out';
            $amount = money(body('amount', 0));
            $note = trim((string)body('note', ''));
            if (!$accountId || $amount <= 0) {
                fail('حدد الخزينة والمبلغ');
            }
            if ($dir === 'out' && $amount > cash_balance($accountId) + 0.009) {
                fail('الرصيد في الخزينة أقل من المبلغ');
            }
            cash_add($accountId, $dir, $amount, 'manual', null, $note ?: ($dir === 'in' ? 'إيداع' : 'صرف'), (int)$u['user_id']);
            ok(['balance' => cash_balance($accountId)]);
        }

        case 'cash_moves': {
            $u = auth();
            need_manager($u);
            $accountId = (int)body('account_id', 0);
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $sql = "SELECT m.*, a.name AS account, u.name AS user_name FROM cash_moves m
                    LEFT JOIN cash_accounts a ON a.id = m.account_id
                    LEFT JOIN users u ON u.id = m.user_id
                    WHERE m.created_at BETWEEN ? AND ?";
            $args = [$from, $to];
            if ($accountId > 0) {
                $sql .= " AND m.account_id = ?";
                $args[] = $accountId;
            }
            $sql .= " ORDER BY m.id DESC LIMIT 200";
            $out = [];
            foreach (all($sql, $args) as $r) {
                $out[] = [
                    'id' => (int)$r['id'], 'account' => $r['account'], 'dir' => $r['dir'],
                    'amount' => money($r['amount']), 'ref_type' => $r['ref_type'], 'note' => $r['note'],
                    'user' => $r['user_name'], 'created_at' => $r['created_at'],
                ];
            }
            ok(['moves' => $out]);
        }

        case 'expense_save': {
            $u = auth();
            acc_assert_open(now_iso());
            need_manager($u);
            $accountId = (int)body('account_id', 0);
            $category = trim((string)body('category', 'مصروفات عامة'));
            $amount = money(body('amount', 0));
            $note = trim((string)body('note', ''));
            if ($amount <= 0) {
                fail('اكتب مبلغ المصروف');
            }
            if (!$accountId) {
                $accountId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 0);
            }
            if ($amount > cash_balance($accountId) + 0.009) {
                fail('الرصيد في الخزينة أقل من المصروف');
            }
            db()->beginTransaction();
            q("INSERT INTO expenses (account_id, category, amount, note, user_id, created_at, branch) VALUES (?,?,?,?,?,?,?)",
                [$accountId, $category, $amount, $note, (int)$u['user_id'], now_iso(), trim((string)($u['branch'] ?? ''))]);
            $eid = (int)db()->lastInsertId();
            cash_add($accountId, 'out', $amount, 'expense', $eid, 'مصروف: ' . $category . ($note ? ' — ' . $note : ''), (int)$u['user_id']);
            db()->commit();
            ok(['id' => $eid, 'balance' => cash_balance($accountId)]);
        }

        case 'expenses': {
            $u = auth();
            need_manager($u);
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $out = [];
            $tot = 0.0;
            foreach (all("SELECT e.*, a.name AS account, u.name AS user_name FROM expenses e
                          LEFT JOIN cash_accounts a ON a.id = e.account_id
                          LEFT JOIN users u ON u.id = e.user_id
                          WHERE e.created_at BETWEEN ? AND ? ORDER BY e.id DESC LIMIT 200", [$from, $to]) as $r) {
                $out[] = ['id' => (int)$r['id'], 'category' => $r['category'], 'amount' => money($r['amount']),
                    'note' => $r['note'], 'account' => $r['account'], 'user' => $r['user_name'], 'created_at' => $r['created_at']];
                $tot += (float)$r['amount'];
            }
            ok(['expenses' => $out, 'total' => money($tot)]);
        }

        case 'finance_summary': {
            $u = auth();
            need_manager($u);
            $dues = 0.0;
            foreach (all("SELECT id FROM suppliers WHERE active = 1") as $r) {
                $b = supplier_balance((int)$r['id']);
                if ($b > 0) {
                    $dues += $b;
                }
            }
            $cash = 0.0;
            foreach (all("SELECT id FROM cash_accounts WHERE active = 1") as $r) {
                $cash += cash_balance((int)$r['id']);
            }
            $todayFrom = date('Y-m-d') . ' 00:00:00';
            $todayTo   = date('Y-m-d') . ' 23:59:59';
            ok([
                'cash_total' => money($cash),
                'supplier_dues' => money($dues),
                'purchases_today' => money((float)val("SELECT COALESCE(SUM(total),0) FROM purchases WHERE created_at BETWEEN ? AND ?", [$todayFrom, $todayTo], 0)),
                'expenses_today' => money((float)val("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE created_at BETWEEN ? AND ?", [$todayFrom, $todayTo], 0)),
            ]);
        }

        // ----------------------------------------------------------------- الولاء
        case 'customer_lookup': {
            auth();
            $phone = trim((string)body('phone', ''));
            if ($phone === '') {
                ok(['customer' => null, 'points' => 0, 'value' => 0]);
            }
            $st = settings_map();
            $pointValue = (float)($st['point_value'] ?? 0.05);
            $c = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
            if (!$c) {
                ok(['customer' => null, 'points' => 0, 'value' => 0, 'min_redeem' => (float)($st['loyalty_min_redeem'] ?? 100)]);
            }
            ok([
                'customer' => ['id' => (int)$c['id'], 'phone' => $c['phone'], 'name' => $c['name'],
                    'points' => qty3($c['points']), 'visits' => (int)$c['visits'], 'total_spent' => money($c['total_spent'])],
                'points' => qty3($c['points']),
                'value' => money((float)$c['points'] * $pointValue),
                'point_value' => $pointValue,
                'min_redeem' => (float)($st['loyalty_min_redeem'] ?? 100),
            ]);
        }

        case 'customers': {
            $u = auth();
            need_perm($u, 'loyalty');
            $q = trim((string)body('q', ''));
            $sql = "SELECT * FROM customers";
            $args = [];
            if ($q !== '') {
                $sql .= " WHERE phone LIKE ? OR name LIKE ?";
                $args = ['%' . $q . '%', '%' . $q . '%'];
            }
            $sql .= " ORDER BY id DESC LIMIT 200";
            $st = settings_map();
            $pointValue = (float)($st['point_value'] ?? 0.05);
            $out = [];
            foreach (all($sql, $args) as $c) {
                $out[] = [
                    'id' => (int)$c['id'], 'phone' => $c['phone'], 'name' => $c['name'],
                    'points' => qty3($c['points']), 'value' => money((float)$c['points'] * $pointValue),
                    'visits' => (int)$c['visits'], 'total_spent' => money($c['total_spent']),
                    'last' => val("SELECT MAX(created_at) FROM points_log WHERE customer_id = ?", [$c['id']], null),
                ];
            }
            ok(['customers' => $out, 'point_value' => $pointValue]);
        }

        case 'customer_points_log': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $c = one("SELECT * FROM customers WHERE id = ?", [$id]);
            if (!$c) {
                fail('العميل غير موجود', 404);
            }
            $rows = [];
            foreach (all("SELECT * FROM points_log WHERE customer_id = ? ORDER BY id DESC LIMIT 100", [$id]) as $r) {
                $rows[] = ['kind' => $r['kind'], 'points' => qty3($r['points']), 'note' => $r['note'], 'created_at' => $r['created_at']];
            }
            ok(['customer' => ['id' => (int)$c['id'], 'phone' => $c['phone'], 'name' => $c['name'], 'points' => qty3($c['points']), 'visits' => (int)$c['visits'], 'total_spent' => money($c['total_spent'])], 'log' => $rows]);
        }

        // طلبات استرجاع كلمة السر: قائمة محتاجة إجراء للفرع
        case 'pass_requests_list': {
            $u = auth();
            need_perm($u, 'loyalty');
            $now = now_iso();
            $pending = [];
            foreach (all("SELECT r.*, COALESCE(c.name,'') AS cname, COALESCE(c.points,0) AS points
                          FROM pass_requests r LEFT JOIN customers c ON c.id = r.customer_id
                          WHERE r.status = 'new' AND r.expires_at >= ? ORDER BY r.id DESC LIMIT 60", [$now]) as $r) {
                $pending[] = ['id' => (int)$r['id'], 'phone' => (string)$r['phone'], 'name' => (string)$r['cname'],
                    'points' => qty3($r['points']), 'note' => (string)($r['note'] ?? ''),
                    'created_at' => (string)$r['created_at'], 'expires_at' => (string)$r['expires_at']];
            }
            $done = [];
            foreach (all("SELECT r.*, COALESCE(c.name,'') AS cname, COALESCE(u.name,'—') AS uname
                          FROM pass_requests r LEFT JOIN customers c ON c.id = r.customer_id
                          LEFT JOIN users u ON u.id = r.done_by
                          WHERE r.status <> 'new' ORDER BY r.id DESC LIMIT 20") as $r) {
                $done[] = ['id' => (int)$r['id'], 'phone' => (string)$r['phone'], 'name' => (string)$r['cname'],
                    'status' => (string)$r['status'], 'by' => (string)$r['uname'], 'done_at' => (string)($r['done_at'] ?? '')];
            }
            ok(['pending' => $pending, 'done' => $done, 'count' => count($pending)]);
        }

        // الفرع بيعمل كلمة سر جديدة ويبعتها للعميل بنفسه على واتساب
        case 'pass_request_done': {
            $u = auth();
            need_perm($u, 'loyalty');
            $id = (int)body('id', 0);
            $pass = trim((string)body('pass', ''));
            if (strlen($pass) < 4) {
                fail('كلمة السر ٤ حروف أو أرقام على الأقل');
            }
            $r = one("SELECT * FROM pass_requests WHERE id = ?", [$id]);
            if (!$r || (string)$r['status'] !== 'new') {
                fail('الطلب مش موجود أو اتنفذ', 404);
            }
            if ((string)$r['expires_at'] < now_iso()) {
                fail('الطلب انتهت صلاحيته — اطلب من العميل يبعته تاني');
            }
            $c = one("SELECT * FROM customers WHERE id = ?", [(int)$r['customer_id']]);
            if (!$c) {
                fail('العميل مش موجود', 404);
            }
            q("UPDATE customers SET pass_hash = ?, acc_at = ?, updated_at = ? WHERE id = ?",
                [password_hash($pass, PASSWORD_DEFAULT), now_iso(), now_iso(), (int)$c['id']]);
            // كلمة السر اتغيرت: كل الأجهزة اللي داخلة بالحساب تخرج وتدخل من جديد
            q("DELETE FROM customer_sessions WHERE customer_id = ?", [(int)$c['id']]);
            q("UPDATE pass_requests SET status = 'done', done_at = ?, done_by = ? WHERE id = ?", [now_iso(), (int)$u['user_id'], $id]);
            audit_add($u, 'admin', 'كلمة سر جديدة لعميل (استرجاع)', 'customer', (int)$c['id'], 0, (string)$r['phone']);
            ok(['phone' => (string)$r['phone']]);
        }

        case 'pass_request_cancel': {
            $u = auth();
            need_perm($u, 'loyalty');
            $id = (int)body('id', 0);
            q("UPDATE pass_requests SET status = 'canceled', done_at = ?, done_by = ? WHERE id = ? AND status = 'new'",
                [now_iso(), (int)$u['user_id'], $id]);
            ok();
        }

        // تفعيل حساب عميل عنده نقاط بالفعل: الفرع بيديله كلمة سر مرة واحدة
        case 'customer_set_pass': {
            $u = auth();
            need_perm($u, 'loyalty');
            $id = (int)body('id', 0);
            $pass = (string)body('pass', '');
            if (strlen($pass) < 4) {
                fail('كلمة السر ٤ حروف أو أرقام على الأقل');
            }
            $c = one("SELECT * FROM customers WHERE id = ?", [$id]);
            if (!$c) {
                fail('العميل مش موجود', 404);
            }
            q("UPDATE customers SET pass_hash = ?, acc_at = ?, updated_at = ? WHERE id = ?",
                [password_hash($pass, PASSWORD_DEFAULT), now_iso(), now_iso(), $id]);
            audit_add($u, 'admin', 'تفعيل حساب عميل في تطبيق الطلبات', 'customer', $id, 0, (string)$c['phone']);
            ok(['id' => $id]);
        }

        case 'loyalty_settings': {
            $u = auth();
            need_perm($u, 'loyalty');
            $st = settings_map();
            $pv = (float)($st['point_value'] ?? 0.05);
            ok([
                'enabled' => (string)($st['loyalty_enabled'] ?? '1') === '1',
                'points_per_egp' => (float)($st['points_per_egp'] ?? 0.1),
                'point_value' => $pv,
                'egp_points' => $pv > 0 ? round(1 / $pv, 4) : 0,
                'min_redeem' => (float)($st['loyalty_min_redeem'] ?? 100),
                'max_pct' => (float)($st['loyalty_max_pct'] ?? 100),
                'on_services' => (string)($st['loyalty_on_services'] ?? '0') === '1',
                'can_edit' => is_manager($u),
            ]);
        }

        // شاشة إعدادات النقاط: المالك بيحدد قيمة النقطة ومعدل الكسب والحد الأدنى ونسبة الفاتورة
        case 'loyalty_settings_save': {
            $u = auth();
            need_manager($u);
            need_perm($u, 'loyalty');
            $egpPoints = (float)body('egp_points', 0);
            $earnRate = (float)body('earn_rate', 0);
            $minRedeem = (float)body('min_redeem', 0);
            $maxPct = (float)body('max_pct', 100);
            if ($egpPoints <= 0 || $egpPoints > 100000) {
                fail('اكتب عدد النقاط اللي بتساوي ١ جنيه (رقم أكبر من صفر)');
            }
            if ($earnRate < 0 || $earnRate > 1000) {
                fail('معدل كسب النقاط لازم يكون بين صفر و١٠٠٠');
            }
            if ($minRedeem < 0) {
                $minRedeem = 0;
            }
            if ($maxPct <= 0) { $maxPct = 100; }
            if ($maxPct > 100) { $maxPct = 100; }
            $set = [
                'point_value' => (string)round(1 / $egpPoints, 6),
                'points_per_egp' => (string)$earnRate,
                'loyalty_min_redeem' => (string)$minRedeem,
                'loyalty_max_pct' => (string)$maxPct,
                'loyalty_enabled' => body('enabled', true) ? '1' : '0',
                'loyalty_on_services' => body('on_services', false) ? '1' : '0',
            ];
            $old = settings_map();
            foreach ($set as $k => $v) {
                $cur = val("SELECT v FROM settings WHERE k = ?", [$k], null);
                if ($cur === null) {
                    q("INSERT INTO settings (k, v) VALUES (?, ?)", [$k, $v]);
                } elseif ((string)$cur !== (string)$v) {
                    q("UPDATE settings SET v = ? WHERE k = ?", [$v, $k]);
                }
            }
            audit_add($u, 'admin', 'تعديل إعدادات النقاط', 'settings', null, 0,
                'كل ' . qty3($egpPoints) . ' نقطة = ١ ج.م · كسب ' . qty3($earnRate) . ' نقطة/ج.م · أقل استبدال ' . qty3($minRedeem) . ' نقطة · أقصى نسبة من الفاتورة ' . qty3($maxPct) . '٪');
            ok(['settings' => settings_map()]);
        }

        // سجل الاستبدال الكامل: الكاشير والوقت والفاتورة والنقاط وقيمتها
        case 'loyalty_redeem_log': {
            $u = auth();
            need_perm($u, 'loyalty');
            $from = trim((string)body('from', ''));
            $to = trim((string)body('to', ''));
            $w = '';
            $args = [];
            if ($from !== '' && $to !== '') {
                $w = ' AND p.created_at BETWEEN ? AND ?';
                $args = [$from, $to];
            }
            $pvNow = (float)(settings_map()['point_value'] ?? 0.05);
            $rows = [];
            foreach (all("SELECT p.created_at, p.points, p.note, COALESCE(p.value,0) AS value, COALESCE(p.source,'pos') AS source,
                                 COALESCE(p.user_name,'') AS user_name, COALESCE(i.no,0) AS invoice_no,
                                 COALESCE(c.phone,'') AS phone, COALESCE(c.name,'') AS customer
                          FROM points_log p
                          LEFT JOIN invoices i ON i.id = p.invoice_id
                          LEFT JOIN customers c ON c.id = p.customer_id
                          WHERE p.kind = 'redeem'" . $w . " ORDER BY p.id DESC LIMIT 300", $args) as $r) {
                $pts = qty3(-1 * (float)$r['points']);
                // الحركات القديمة قبل ما النظام يسجل القيمة: بنحسبها بسعر النقطة الحالي وبنعلّمها
                $est = (float)$r['value'] <= 0 && $pts > 0;
                $rows[] = [
                    'at' => (string)$r['created_at'], 'user' => (string)$r['user_name'],
                    'invoice_no' => (int)$r['invoice_no'], 'phone' => (string)$r['phone'],
                    'customer' => (string)$r['customer'], 'points' => $pts,
                    'value' => money($est ? $pts * $pvNow : $r['value']), 'estimated' => $est,
                    'source' => ((string)($r['source'] ?? 'pos') === 'online') ? 'online' : 'pos',
                    'note' => (string)($r['note'] ?? ''),
                ];
            }
            $tp = 0.0; $tv = 0.0;
            foreach ($rows as $r) { $tp += (float)$r['points']; $tv += (float)$r['value']; }
            ok(['rows' => $rows, 'total_points' => qty3($tp), 'total_value' => money($tv),
                'point_value' => (float)(settings_map()['point_value'] ?? 0.05)]);
        }

        // ------------------------------------------------- المصنع والكوفي كورنر
        case 'recipes_list': {
            $u = auth();
            need_manager($u);
            $wh = (int)body('warehouse_id', 0) ?: default_warehouse();
            $out = [];
            foreach (all("SELECT r.*, i.name, i.price, i.cost, COALESCE(s.name,'') AS section, COALESCE(s.id,0) AS section_id
                          FROM recipes r JOIN items i ON i.id = r.item_id
                          LEFT JOIN sections s ON s.id = i.section_id
                          WHERE r.active = 1 AND i.active = 1 ORDER BY i.name") as $r) {
                $lines = all("SELECT rl.qty, c.name, c.unit, c.id FROM recipe_lines rl JOIN items c ON c.id = rl.component_id WHERE rl.recipe_id = ?", [$r['id']]);
                $cost = 0.0;
                $comp = [];
                $maxMake = null;
                foreach ($lines as $l) {
                    $unitCost = (float)val("SELECT cost FROM items WHERE id = ?", [$l['id']], 0);
                    $cost += $unitCost * (float)$l['qty'];
                    $avail = stock_qty((int)$l['id'], $wh);
                    $availCash = stock_qty((int)$l['id'], default_warehouse());
                    $availMfg  = stock_qty((int)$l['id'], manufacturing_warehouse());
                    $canMake = (float)$l['qty'] > 0 ? floor($avail / (float)$l['qty']) : 0;
                    $maxMake = $maxMake === null ? $canMake : min($maxMake, $canMake);
                    $comp[] = ['name' => $l['name'], 'qty' => qty3($l['qty']), 'unit' => $l['unit'],
                        'available' => qty3($avail), 'avail_cashier' => qty3($availCash), 'avail_mfg' => qty3($availMfg)];
                }
                $qtyOut = (float)$r['qty_out'] ?: 1;
                $out[] = [
                    'id' => (int)$r['id'], 'item_id' => (int)$r['item_id'], 'name' => $r['name'],
                    'section' => $r['section'], 'section_id' => (int)$r['section_id'],
                    'price' => money($r['price']), 'qty_out' => qty3($qtyOut),
                    'cost' => money($cost / $qtyOut), 'total_cost' => money($cost),
                    'components' => $comp, 'can_make' => (int)($maxMake === null ? 0 : $maxMake),
                ];
            }
            ok(['recipes' => $out, 'warehouse_id' => $wh, 'warehouses' => warehouses_all()]);
        }

        case 'recipe_save': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $qtyOut = qty3(body('qty_out', 1));
            $lines = array_values((array)body('lines', []));
            $price = body('price', null);
            if (!$itemId) {
                fail('اختار الصنف الناتج');
            }
            if ($qtyOut <= 0) {
                $qtyOut = 1;
            }
            if (!$lines) {
                fail('أضف مكونات للوصفة');
            }
            $pdo = db();
            $pdo->beginTransaction();
            $rec = one("SELECT id FROM recipes WHERE item_id = ? AND active = 1", [$itemId]);
            if ($rec) {
                $recId = (int)$rec['id'];
                q("UPDATE recipes SET qty_out = ?, updated_at = ? WHERE id = ?", [$qtyOut, now_iso(), $recId]);
                q("DELETE FROM recipe_lines WHERE recipe_id = ?", [$recId]);
            } else {
                q("INSERT INTO recipes (item_id, qty_out, note, active, updated_at) VALUES (?,?,?,1,?)", [$itemId, $qtyOut, '', now_iso()]);
                $recId = (int)$pdo->lastInsertId();
            }
            foreach ($lines as $l) {
                $cid = (int)($l['component_id'] ?? 0);
                $q = qty3($l['qty'] ?? 0);
                if (!$cid || $q <= 0) {
                    continue;
                }
                q("INSERT INTO recipe_lines (recipe_id, component_id, qty) VALUES (?,?,?)", [$recId, $cid, $q]);
            }
            if ($price !== null && $price !== '') {
                $pv = money((float)$price);
                if ($pv > 0) {
                    q("UPDATE items SET price = ?, updated_at = ? WHERE id = ?", [$pv, now_iso(), $itemId]);
                }
            }
            $pdo->commit();
            ok(['id' => $recId]);
        }

        case 'production_run': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $qty = qty3(body('qty', 0));
            $srcWh = (int)body('warehouse_id', 0) ?: default_warehouse();
            if (!$itemId || $qty <= 0) {
                fail('حدد الصنف والكمية');
            }
            $rec = one("SELECT * FROM recipes WHERE item_id = ? AND active = 1", [$itemId]);
            if (!$rec) {
                fail('مفيش وصفة للصنف ده');
            }
            $lines = all("SELECT * FROM recipe_lines WHERE recipe_id = ?", [$rec['id']]);
            $qtyOut = (float)$rec['qty_out'] ?: 1;
            $batches = $qty / $qtyOut;
            $short = [];
            $cost = 0.0;
            foreach ($lines as $l) {
                $need = (float)$l['qty'] * $batches;
                $avail = stock_qty((int)$l['component_id'], $srcWh);
                if ($need > $avail + 0.0005) {
                    $nm = (string)val("SELECT name FROM items WHERE id = ?", [$l['component_id']], '');
                    $short[] = $nm . ' (المتاح ' . qty3($avail) . ')';
                }
                $unitCost = (float)val("SELECT cost FROM items WHERE id = ?", [$l['component_id']], 0);
                $cost += $unitCost * $need;
            }
            if ($short) {
                fail('مكونات ناقصة: ' . implode('، ', $short));
            }
            $pdo = db();
            $pdo->beginTransaction();
            $no = next_no('production_seq');
            $srcName = (string)val("SELECT name FROM warehouses WHERE id = ?", [$srcWh], '');
            $outWh = default_warehouse();
            $outName = (string)val("SELECT name FROM warehouses WHERE id = ?", [$outWh], '');
            foreach ($lines as $l) {
                stock_add((int)$l['component_id'], -1 * (float)$l['qty'] * $batches, 'production', 'production', null, 'تصنيع رقم ' . $no . ' — صرف من ' . $srcName, (int)$u['user_id'], $srcWh);
            }
            stock_add($itemId, $qty, 'production', 'production', null, 'ناتج تصنيع رقم ' . $no . ' — دخل ' . $outName, (int)$u['user_id'], $outWh);
            $unitCostOut = $qty > 0 ? $cost / $qty : 0;
            q("UPDATE items SET cost = ?, updated_at = ? WHERE id = ?", [money($unitCostOut), now_iso(), $itemId]);
            $exp = trim((string)body('expiry_date', ''));
            if ($exp !== '' && !preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/', $exp)) { $exp = ''; }
            if ($exp === '') {
                $shelf = (int)val("SELECT COALESCE(shelf_life_days,0) FROM items WHERE id = ?", [$itemId], 0);
                if ($shelf > 0) { $exp = date('Y-m-d', strtotime('+' . $shelf . ' days')); }
            }
            q("INSERT INTO productions (no, item_id, qty, cost, note, user_id, created_at, warehouse_id, expiry_date) VALUES (?,?,?,?,?,?,?,?,?)",
                [$no, $itemId, $qty, money($cost), '', (int)$u['user_id'], now_iso(), $srcWh, $exp !== '' ? $exp : null]);
            $prodId = (int)$pdo->lastInsertId();
            // كل تشغيلة = دفعة مستقلة بكميتها وتكلفتها وتاريخ صلاحيتها
            $batchId = batch_add($itemId, $outWh, $qty, $unitCostOut, $exp !== '' ? $exp : null, $prodId);
            if ($exp !== '') {
                q("UPDATE items SET expiry_date = ?, updated_at = ? WHERE id = ?", [$exp, now_iso(), $itemId]);
            }
            $pdo->commit();
            ok(['no' => $no, 'qty' => $qty, 'cost' => money($cost), 'unit_cost' => money($unitCostOut),
                'warehouse_id' => $srcWh, 'out_warehouse_id' => $outWh, 'expiry_date' => $exp, 'batch_id' => $batchId]);
        }

        // المنتجات المصنّعة: اللي ليها وصفة، بكمياتها وتواريخ صلاحيتها في مخزن البيع
        case 'factory_products': {
            $u = auth();
            need_manager($u);
            $sellWh = default_warehouse();
            $today = date('Y-m-d');
            $out = [];
            foreach (all("SELECT i.id, i.name, i.unit, i.price, i.cost, COALESCE(i.expiry_date,'') AS expiry_date,
                                 COALESCE(i.image,'') AS image, COALESCE(i.shelf_life_days,0) AS shelf_life_days,
                                 COALESCE(i.show_cashier,1) AS show_cashier,
                                 COALESCE(s.name,'') AS section, COALESCE(s.id,0) AS section_id, r.id AS recipe_id,
                                 r.qty_out
                          FROM recipes r JOIN items i ON i.id = r.item_id
                          LEFT JOIN sections s ON s.id = i.section_id
                          WHERE r.active = 1 AND i.active = 1 ORDER BY i.name") as $r) {
                $itemId = (int)$r['id'];
                $qty = (float)val("SELECT COALESCE(SUM(qty),0) FROM stock WHERE item_id = ? AND warehouse_id = ?", [$itemId, $sellWh], 0);
                $batches = all("SELECT b.id, b.qty_left, COALESCE(b.expiry_date,'') AS expiry_date
                                FROM batches b WHERE b.item_id = ? AND b.warehouse_id = ? AND b.qty_left > 0.0005
                                ORDER BY (CASE WHEN b.expiry_date IS NULL OR b.expiry_date = '' THEN 1 ELSE 0 END), b.expiry_date, b.id",
                    [$itemId, $sellWh]);
                $nextExp = '';
                $expired = 0.0;
                foreach ($batches as $b) {
                    $e = substr((string)$b['expiry_date'], 0, 10);
                    if ($e !== '' && $e < $today) { $expired += (float)$b['qty_left']; }
                    if ($nextExp === '' && $e !== '' && $e >= $today) { $nextExp = $e; }
                }
                $out[] = [
                    'id' => $itemId, 'name' => $r['name'], 'unit' => $r['unit'], 'section' => $r['section'],
                    'section_id' => (int)$r['section_id'], 'price' => money($r['price']), 'cost' => money($r['cost']),
                    'qty' => qty3($qty), 'batches' => count($batches), 'next_expiry' => $nextExp,
                    'expired_qty' => qty3($expired), 'expiry_date' => substr((string)$r['expiry_date'], 0, 10),
                    'image' => (string)$r['image'], 'show_cashier' => (int)$r['show_cashier'] === 1,
                    'shelf_life_days' => (int)$r['shelf_life_days'], 'recipe_id' => (int)$r['recipe_id'],
                ];
            }
            ok(['products' => $out, 'warehouse_id' => $sellWh]);
        }

        // تعديل تشغيلة: الكمية وتاريخ الصلاحية — بيتعدل المخزون والمكونات بنفس الفرق
        case 'production_update': {
            $u = auth();
            need_perm($u, 'stock');
            $id = (int)body('id', 0);
            $p = one("SELECT * FROM productions WHERE id = ?", [$id]);
            if (!$p) {
                fail('التشغيلة مش موجودة', 404);
            }
            $qty = qty3(body('qty', 0));
            if ($qty <= 0) {
                fail('حدد الكمية المطلوب تصنيعها');
            }
            $exp = trim((string)body('expiry_date', ''));
            if ($exp !== '' && !preg_match('/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/', $exp)) {
                fail('تاريخ الصلاحية غير صحيح');
            }
            $rec = one("SELECT * FROM recipes WHERE item_id = ? AND active = 1", [(int)$p['item_id']]);
            if (!$rec) {
                fail('مفيش وصفة للصنف ده');
            }
            $outWh = default_warehouse();
            $batch = one("SELECT * FROM batches WHERE production_id = ? ORDER BY id LIMIT 1", [$id]);
            if ($batch && (float)$batch['qty_left'] < (float)$batch['qty_in'] - 0.0005) {
                fail('الدفعة اتصرف منها — مش ممكن تعديل التشغيلة بعد البيع');
            }
            $lines = all("SELECT * FROM recipe_lines WHERE recipe_id = ?", [$rec['id']]);
            $qtyOut = (float)$rec['qty_out'] ?: 1;
            $oldQty = (float)$p['qty'];
            $srcWh = (int)($p['warehouse_id'] ?: default_warehouse());
            $short = [];
            $cost = 0.0;
            $delta = [];
            foreach ($lines as $l) {
                $d = (float)$l['qty'] * ($qty / $qtyOut) - (float)$l['qty'] * ($oldQty / $qtyOut);
                if ($d > 0.0005) {
                    $avail = stock_qty((int)$l['component_id'], $srcWh);
                    if ($d > $avail + 0.0005) {
                        $nm = (string)val("SELECT name FROM items WHERE id = ?", [(int)$l['component_id']], '');
                        $short[] = $nm . ' (المتاح ' . qty3($avail) . ')';
                    }
                }
                $unitCost = (float)val("SELECT cost FROM items WHERE id = ?", [(int)$l['component_id']], 0);
                $cost += $unitCost * (float)$l['qty'] * ($qty / $qtyOut);
                $delta[] = [(int)$l['component_id'], $d];
            }
            if ($short) {
                fail('مكونات ناقصة: ' . implode('، ', $short));
            }
            $unitCostOut = $qty > 0 ? $cost / $qty : 0;
            $pdo = db();
            $pdo->beginTransaction();
            foreach ($delta as $d) {
                if (abs((float)$d[1]) > 0.0005) {
                    stock_add((int)$d[0], -1 * (float)$d[1], 'production_edit', 'production', $id,
                        'تعديل تشغيلة رقم ' . $p['no'], (int)$u['user_id'], $srcWh);
                }
            }
            if (abs($qty - $oldQty) > 0.0005) {
                stock_add((int)$p['item_id'], $qty - $oldQty, 'production_edit', 'production', $id,
                    'تعديل تشغيلة رقم ' . $p['no'], (int)$u['user_id'], $outWh);
            }
            if ($batch) {
                q("UPDATE batches SET qty_in = ?, qty_left = ?, cost = ?, expiry_date = ? WHERE id = ?",
                    [$qty, $qty, money($unitCostOut), $exp !== '' ? $exp : null, (int)$batch['id']]);
            } else {
                batch_add((int)$p['item_id'], $outWh, $qty, $unitCostOut, $exp !== '' ? $exp : null, $id);
            }
            q("UPDATE productions SET qty = ?, cost = ?, expiry_date = ? WHERE id = ?",
                [$qty, money($cost), $exp !== '' ? $exp : null, $id]);
            q("UPDATE items SET cost = ?, updated_at = ? WHERE id = ?", [money($unitCostOut), now_iso(), (int)$p['item_id']]);
            if ($exp !== '') {
                q("UPDATE items SET expiry_date = ? WHERE id = ?", [$exp, (int)$p['item_id']]);
            }
            $pdo->commit();
            audit_add($u, 'stock', 'تعديل تشغيلة تصنيع', 'production', $id, money($cost),
                'تشغيلة رقم ' . $p['no'] . ' — الكمية ' . qty3($oldQty) . ' → ' . qty3($qty) . ($exp !== '' ? ' · صلاحية ' . $exp : ''));
            ok(['qty' => $qty, 'cost' => money($cost), 'expiry_date' => $exp]);
        }

        // حذف تشغيلة: بترجع المكونات للمخزن وتشيل الكمية الجاهزة — بشرط إن الدفعة ما اتصرفش منها
        case 'production_delete': {
            $u = auth();
            need_perm($u, 'stock');
            $id = (int)body('id', 0);
            $p = one("SELECT * FROM productions WHERE id = ?", [$id]);
            if (!$p) {
                fail('التشغيلة مش موجودة', 404);
            }
            $outWh = default_warehouse();
            $srcWh = (int)($p['warehouse_id'] ?: default_warehouse());
            $batch = one("SELECT * FROM batches WHERE production_id = ? ORDER BY id LIMIT 1", [$id]);
            if ($batch && (float)$batch['qty_left'] < (float)$batch['qty_in'] - 0.0005) {
                fail('الدفعة اتصرف منها — مش ممكن حذف التشغيلة بعد البيع');
            }
            $rec = one("SELECT * FROM recipes WHERE item_id = ? AND active = 1", [(int)$p['item_id']]);
            $lines = $rec ? all("SELECT * FROM recipe_lines WHERE recipe_id = ?", [$rec['id']]) : [];
            $qtyOut = $rec ? ((float)$rec['qty_out'] ?: 1) : 1;
            $qty = (float)$p['qty'];
            $pdo = db();
            $pdo->beginTransaction();
            foreach ($lines as $l) {
                $back = (float)$l['qty'] * ($qty / $qtyOut);
                if ($back > 0.0005) {
                    stock_add((int)$l['component_id'], $back, 'production_delete', 'production', $id,
                        'حذف تشغيلة رقم ' . $p['no'] . ' — رجوع المكونات', (int)$u['user_id'], $srcWh);
                }
            }
            stock_add((int)$p['item_id'], -1 * $qty, 'production_delete', 'production', $id,
                'حذف تشغيلة رقم ' . $p['no'], (int)$u['user_id'], $outWh);
            if ($batch) {
                q("DELETE FROM batches WHERE id = ?", [(int)$batch['id']]);
            }
            q("DELETE FROM productions WHERE id = ?", [$id]);
            $pdo->commit();
            $itemName = (string)val("SELECT name FROM items WHERE id = ?", [(int)$p['item_id']], '');
            audit_add($u, 'stock', 'حذف تشغيلة تصنيع', 'production', $id, (float)$p['cost'],
                'تشغيلة رقم ' . $p['no'] . ' — ' . $itemName . ' × ' . qty3($qty) . ' — رجعت المكونات للمخزن');
            ok(['deleted' => true]);
        }

        // ترحيل تالف من المصنع: بيدهب من دفعة التشغيلة نفسها وبيتسجل تالف
        case 'production_damage': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $p = one("SELECT * FROM productions WHERE id = ?", [$id]);
            if (!$p) {
                fail('التشغيلة مش موجودة', 404);
            }
            $batch = one("SELECT * FROM batches WHERE production_id = ? ORDER BY id LIMIT 1", [$id]);
            if (!$batch) {
                fail('مفيش دفعة للتشغيلة دي');
            }
            $avail = (float)$batch['qty_left'];
            if ($avail <= 0.0005) {
                fail('الدفعة دي خلصت — مفيش كمية تتحول تالف');
            }
            $qty = qty3(body('qty', 0));
            if ($qty <= 0) { $qty = $avail; }
            if ($qty > $avail + 0.0005) {
                fail('المتاح من الدفعة ' . qty3($avail));
            }
            $note = trim((string)body('note', ''));
            $outWh = (int)$batch['warehouse_id'];
            $item = one("SELECT name, price FROM items WHERE id = ?", [(int)$p['item_id']]);
            $pdo = db();
            $pdo->beginTransaction();
            stock_add((int)$p['item_id'], -1 * $qty, 'damage', 'production', $id,
                'تالف من المصنع — تشغيلة رقم ' . $p['no'] . ($note !== '' ? ' — ' . $note : ''), (int)$u['user_id'], $outWh);
            q("UPDATE batches SET qty_left = qty_left - ? WHERE id = ?", [qty3($qty), (int)$batch['id']]);
            q("INSERT INTO damage_returns (item_id, batch_id, warehouse_id, qty, price, note, manager_id, manager_name, status, created_at)
               VALUES (?,?,?,?,?,?,?,?, 'destroyed', ?)",
                [(int)$p['item_id'], (int)$batch['id'], $outWh, qty3($qty), money((float)$batch['cost']), $note,
                 (int)$u['user_id'], (string)($u['name'] ?? ''), now_iso()]);
            $pdo->commit();
            audit_add($u, 'stock', 'ترحيل تالف من المصنع', 'production', $id, money($qty * (float)$batch['cost']),
                ($item['name'] ?? '') . ' × ' . qty3($qty) . ' — تشغيلة رقم ' . $p['no'] . ($note !== '' ? ' — ' . $note : ''));
            ok(['qty' => qty3($qty), 'left' => qty3($avail - $qty)]);
        }

        // ترحيل تالف لمنتج مصنّع من مخزن البيع (من قائمة المنتجات المصنّعة)
        case 'factory_damage_item': {
            $u = auth();
            need_manager($u);
            $itemId = (int)body('item_id', 0);
            $qty = qty3(body('qty', 0));
            if (!$itemId || $qty <= 0) {
                fail('حدد المنتج والكمية');
            }
            $item = one("SELECT id, name, price FROM items WHERE id = ?", [$itemId]);
            if (!$item) {
                fail('المنتج مش موجود', 404);
            }
            $note = trim((string)body('note', ''));
            $wh = default_warehouse();
            $avail = (float)val("SELECT COALESCE(SUM(qty),0) FROM stock WHERE item_id = ? AND warehouse_id = ?", [$itemId, $wh], 0);
            if ($qty > $avail + 0.0005) {
                fail('المتاح في مخزن البيع ' . qty3($avail));
            }
            $batches = all("SELECT * FROM batches WHERE item_id = ? AND warehouse_id = ? AND qty_left > 0.0005
                            ORDER BY (CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END), expiry_date, id", [$itemId, $wh]);
            $left = $qty;
            $takes = [];
            $pdo = db();
            $pdo->beginTransaction();
            foreach ($batches as $b) {
                if ($left <= 0.0005) { break; }
                $take = min($left, (float)$b['qty_left']);
                if ($take <= 0.0005) { continue; }
                q("UPDATE batches SET qty_left = qty_left - ? WHERE id = ?", [qty3($take), (int)$b['id']]);
                $takes[] = ['batch' => $b, 'qty' => qty3($take)];
                $left = round($left - $take, 3);
            }
            stock_add($itemId, -1 * $qty, 'damage', 'item', $itemId,
                'ترحيل تالف من المصنع' . ($note !== '' ? ' — ' . $note : ''), (int)$u['user_id'], $wh);
            foreach ($takes as $t) {
                q("INSERT INTO damage_returns (item_id, batch_id, warehouse_id, qty, price, note, manager_id, manager_name, status, created_at)
                   VALUES (?,?,?,?,?,?,?,?, 'destroyed', ?)",
                    [$itemId, (int)$t['batch']['id'], $wh, $t['qty'], money((float)$t['batch']['cost']), $note,
                     (int)$u['user_id'], (string)($u['name'] ?? ''), now_iso()]);
            }
            $pdo->commit();
            audit_add($u, 'stock', 'ترحيل تالف من المصنع', 'item', $itemId, money($qty * (float)val("SELECT cost FROM items WHERE id = ?", [$itemId], 0)),
                (string)$item['name'] . ' × ' . qty3($qty) . ($note !== '' ? ' — ' . $note : ''));
            ok(['qty' => qty3($qty), 'left' => qty3($avail - $qty)]);
        }

        // طلب شطب دفعات منتهية من الكاشير — بيتسجل مستني موافقة المدير، والمخزون بيتخصم عند الموافقة بس
        case 'writeoff_request': {
            $u = auth();
            need_perm($u, 'sell');
            $itemId = (int)body('item_id', 0);
            $wh = default_warehouse();
            if (!$itemId) {
                fail('حدد الصنف');
            }
            $item = one("SELECT id, name, cost, COALESCE(section_id,0) AS section_id FROM items WHERE id = ?", [$itemId]);
            if (!$item) {
                fail('صنف غير موجود');
            }
            $today = date('Y-m-d');
            $wantQty = qty3(body('qty', 0));
            $wantBatch = (int)body('batch_id', 0);
            // الدفعات المنتهية الأول؛ ولو مفيش، قطعة واحدة من أقرب دفعة صالحة (الكاشير شايفها تالفة)
            $bWhere = "b.item_id = ? AND b.warehouse_id = ? AND b.qty_left > 0.0005
                       AND COALESCE(b.flag,'') <> 'damage_return' AND COALESCE(b.flag,'') <> 'expired_hold'
                       AND NOT EXISTS (SELECT 1 FROM writeoff_requests w WHERE w.batch_id = b.id AND w.status = 'pending')";
            $bArgs = [$itemId, $wh];
            if ($wantBatch) {
                $bWhere .= " AND b.id = ?";
                $bArgs[] = $wantBatch;
            }
            $bArgs[] = $today;
            $rows = all("SELECT b.id, b.qty_left, b.expiry_date FROM batches b
                         WHERE $bWhere
                         ORDER BY (CASE WHEN b.expiry_date IS NOT NULL AND b.expiry_date <> '' AND b.expiry_date < ? THEN 0 ELSE 1 END),
                                  b.expiry_date, b.id
                         LIMIT 1", $bArgs);
            if ($rows && $wantQty <= 0) {
                $exp = (string)($rows[0]['expiry_date'] ?? '');
                $isExpired = ($exp !== '' && $exp < $today);
                $wantQty = $isExpired ? (float)$rows[0]['qty_left'] : 1.0;
            }
            if ($rows && $wantQty > 0) {
                $rows[0]['qty_left'] = min((float)$rows[0]['qty_left'], $wantQty);
            }
            if (!$rows) {
                ok(['qty' => 0, 'value' => 0, 'requests' => 0, 'item' => (string)$item['name']]);
            }
            $mfg = item_is_manufactured($itemId);
            $sup = $mfg ? 0 : item_supplier_id($itemId);
            $origin = $mfg ? 'manufacturing' : 'supplier';
            $cost = (float)$item['cost'];
            $total = 0.0;
            $pdo = db();
            $pdo->beginTransaction();
            foreach ($rows as $b) {
                $q = (float)$b['qty_left'];
                if ($q <= 0.0005) { continue; }
                q("INSERT INTO writeoff_requests (item_id, batch_id, warehouse_id, qty, cost, value, expiry_date, reason,
                                                  origin, supplier_id, status, requested_by, requested_name, requested_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?, 'pending', ?,?,?)",
                    [$itemId, (int)$b['id'], $wh, qty3($q), money($cost), money($q * $cost),
                     substr((string)$b['expiry_date'], 0, 10), 'منتهي الصلاحية', $origin, $sup ?: null,
                     (int)$u['user_id'], (string)($u['name'] ?? ''), now_iso()]);
                $total += $q;
            }
            $pdo->commit();
            ok(['qty' => qty3($total), 'value' => money($total * $cost), 'requests' => count($rows),
                'item' => (string)$item['name'], 'origin' => $origin]);
        }

        // كاشير عنده صلاحية «خصم التالف»: بيخصم القطعة بنفسه من غير مراجعة المدير
        case 'damage_self': {
            $u = auth();
            need_perm($u, 'sell');
            if (!can($u, 'damage_discount')) {
                fail('خصم التالف محتاج صلاحية من صاحب النشاط', 403);
            }
            $itemId = (int)body('item_id', 0);
            $price = money(body('price', 0));
            $note = trim((string)body('note', ''));
            $wh = default_warehouse();
            $item = one("SELECT id, name, price FROM items WHERE id = ?", [$itemId]);
            if (!$item) {
                fail('صنف غير موجود');
            }
            if ($price <= 0 || $price > (float)$item['price'] + 0.009) {
                fail('اكتب سعر القطعة بعد الخصم (أقل من سعر بيعها)');
            }
            $b = one("SELECT id, qty_left, expiry_date FROM batches
                      WHERE item_id = ? AND warehouse_id = ? AND qty_left > 0.0005
                            AND NOT EXISTS (SELECT 1 FROM writeoff_requests w WHERE w.batch_id = batches.id AND w.status = 'pending')
                      ORDER BY (CASE WHEN expiry_date IS NOT NULL AND expiry_date <> '' AND expiry_date >= ? THEN 0 ELSE 1 END), expiry_date, id
                      LIMIT 1", [$itemId, $wh, date('Y-m-d')]);
            if (!$b) {
                fail('مفيش دفعة متاحة على الصنف ده');
            }
            $pdo = db();
            $pdo->beginTransaction();
            q("UPDATE batches SET qty_left = qty_left - 1, flag = 'damage_return', flag_note = ? WHERE id = ?",
                [trim('خصم تالف بواسطة ' . (string)($u['name'] ?? '') . ($note !== '' ? ' — ' . $note : '')), (int)$b['id']]);
            q("INSERT INTO damage_returns (item_id, batch_id, warehouse_id, qty, price, note, manager_id, manager_name, status, barcode, created_at)
               VALUES (?,?,?,1,?,?,?,?, 'available', ?, ?)",
                [$itemId, (int)$b['id'], $wh, money($price), $note, (int)$u['user_id'], (string)($u['name'] ?? ''), piece_barcode(), now_iso()]);
            $pdo->commit();
            audit_add($u, 'stock', 'خصم تالف من الكاشير', 'item', $itemId, (float)$price, (string)$item['name'] . ($note !== '' ? ' — ' . $note : ''));
            ok(['price' => money($price), 'barcode' => (string)val("SELECT barcode FROM damage_returns ORDER BY id DESC LIMIT 1", [], '')]);
        }

        // قائمة طلبات التالف للمدير
        case 'writeoff_list': {
            $u = auth();
            need_manager($u);
            $status = (string)body('status', 'pending');
            $where = $status === 'all' ? "1=1" : "w.status = ?";
            $args = $status === 'all' ? [] : [$status];
            $out = [];
            foreach (all("SELECT w.*, COALESCE(i.name,'') AS item, COALESCE(i.unit,'') AS unit,
                                 COALESCE(s.name,'') AS section, COALESCE(sp.name,'') AS supplier
                          FROM writeoff_requests w
                          LEFT JOIN items i ON i.id = w.item_id
                          LEFT JOIN sections s ON s.id = i.section_id
                          LEFT JOIN suppliers sp ON sp.id = w.supplier_id
                          WHERE $where
                          ORDER BY (CASE WHEN w.status = 'pending' THEN 0 ELSE 1 END), w.id DESC
                          LIMIT 200", $args) as $r) {
                $out[] = [
                    'id' => (int)$r['id'], 'item' => $r['item'], 'unit' => $r['unit'], 'section' => $r['section'],
                    'supplier' => $r['supplier'], 'origin' => $r['origin'] === 'manufacturing' ? 'التصنيع' : ('مورد' . ($r['supplier'] !== '' ? ': ' . $r['supplier'] : '')),
                    'qty' => qty3($r['qty']), 'value' => money($r['value']), 'expiry' => (string)($r['expiry_date'] ?? ''),
                    'reason' => (string)($r['reason'] ?? ''), 'status' => (string)$r['status'],
                    'requested_name' => (string)($r['requested_name'] ?? ''), 'requested_at' => (string)($r['requested_at'] ?? ''),
                    'decided_name' => (string)($r['decided_name'] ?? ''), 'decided_at' => (string)($r['decided_at'] ?? ''),
                    'decision_note' => (string)($r['decision_note'] ?? ''),
                ];
            }
            $pending = (int)val("SELECT COUNT(*) FROM writeoff_requests WHERE status = 'pending'", [], 0);
            $pieces = [];
            foreach (all("SELECT d.*, COALESCE(i.name,'') AS item FROM damage_returns d LEFT JOIN items i ON i.id = d.item_id
                          WHERE d.status = 'available' ORDER BY d.id DESC LIMIT 100") as $dr) {
                $pieces[] = ['id' => (int)$dr['id'], 'item' => $dr['item'], 'qty' => qty3($dr['qty']),
                    'price' => money($dr['price']), 'note' => (string)$dr['note'], 'manager_name' => (string)$dr['manager_name'],
                    'created_at' => (string)$dr['created_at']];
            }
            ok(['requests' => $out, 'pending' => $pending, 'pieces' => $pieces]);
        }

        case 'writeoff_count': {
            $u = auth();
            ok(['pending' => (int)val("SELECT COUNT(*) FROM writeoff_requests WHERE status = 'pending'", [], 0)]);
        }

        // موافقة أو رفض المدير على طلب التالف
        case 'writeoff_decide': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $action = (string)body('action', '');
            $note = trim((string)body('note', ''));
            if (!in_array($action, ['approve', 'reject'], true)) {
                fail('قرار غير معروف');
            }
            $r = one("SELECT * FROM writeoff_requests WHERE id = ?", [$id]);
            if (!$r) {
                fail('الطلب غير موجود', 404);
            }
            if ((string)$r['status'] !== 'pending') {
                fail('الطلب ده اتقرر فيه قبل كده');
            }
            $item = one("SELECT id, name, cost, price FROM items WHERE id = ?", [(int)$r['item_id']]);
            $batch = one("SELECT * FROM batches WHERE id = ?", [(int)$r['batch_id']]);
            if (!$batch) {
                fail('الدفعة مش موجودة');
            }
            $pdo = db();
            if ($action === 'approve') {
                $qty = min((float)$r['qty'], (float)$batch['qty_left']);
                if ($qty <= 0.0005) {
                    fail('الدفعة خلصت — مفيش كمية تتشطب');
                }
                $pdo->beginTransaction();
                batch_writeoff((int)$r['item_id'], $qty, (int)$r['warehouse_id'], (int)$r['batch_id']);
                stock_add((int)$r['item_id'], -1 * $qty, 'damage', 'writeoff', $id,
                    'تالف معتمد — دفعة صلاحية ' . substr((string)$batch['expiry_date'], 0, 10), (int)$u['user_id'], (int)$r['warehouse_id']);
                // مورد الصنف: بيتسجل عليه حالة المراجعة والمرتجع، ومفيش خصم تلقائي على حسابه
                q("UPDATE writeoff_requests SET status = 'approved', decided_by = ?, decided_name = ?, decided_at = ?, decision_note = ? WHERE id = ?",
                    [(int)$u['user_id'], (string)($u['name'] ?? ''), now_iso(), $note, $id]);
                $pdo->commit();
                audit_add($u, 'stock', 'اعتماد تالف', 'writeoff', $id, (float)$r['value'],
                    ($item['name'] ?? '') . ' — ' . qty3($qty) . ' وحدة');
                ok(['status' => 'approved', 'qty' => qty3($qty), 'value' => money($r['value'])]);
            }
            // رفض: المدير بيدخل سعر القطعة بعد الخصم وملاحظة. القطعة بترجع للبيع لو لسه صلاحيتها سارية
            $piecePrice = money(body('discount_price', 0));
            $note = trim((string)body('note', ''));
            $bexp = substr((string)($batch['expiry_date'] ?? ''), 0, 10);
            $stillValid = ($bexp === '' || $bexp >= date('Y-m-d'));
            if (!$stillValid) {
                // صلاحيتها عدّت — مش بترجع للبيع، بتفضل محجوزة لحد ما تتشطب
                q("UPDATE batches SET flag = 'expired_hold', flag_note = ? WHERE id = ?",
                    [trim('رفض ' . (string)($u['name'] ?? '') . ' ' . now_iso() . ($note !== '' ? ' — ' . $note : '')), (int)$r['batch_id']]);
                q("UPDATE writeoff_requests SET status = 'rejected', decided_by = ?, decided_name = ?, decided_at = ?, decision_note = ? WHERE id = ?",
                    [(int)$u['user_id'], (string)($u['name'] ?? ''), now_iso(),
                     trim('الصلاحية عدّت — مش هترجع للبيع. ' . $note), $id]);
                audit_add($u, 'stock', 'رفض تالف (صلاحية منتهية)', 'writeoff', $id, (float)$r['value'], ($item['name'] ?? ''));
                ok(['status' => 'rejected', 'returned' => false]);
            }
            $qty = min((float)$r['qty'], (float)$batch['qty_left']);
            if ($qty <= 0.0005) {
                fail('الدفعة خلصت — مفيش قطعة ترجع');
            }
            if ($piecePrice <= 0) {
                fail('اكتب سعر القطعة بعد الخصم (أو سعرها الأصلي لو مفيش خصم)');
            }
            if ($piecePrice > (float)($item['price'] ?? 0) + 0.009) {
                fail('سعر القطعة بعد الخصم أكبر من سعر بيعها');
            }
            $pdo->beginTransaction();
            // القطعة بتتخصم من الدفعة وتتحول لقطعة مرتجعة بسعرها الخاص
            q("UPDATE batches SET qty_left = qty_left - ?, flag = 'damage_return', flag_note = ? WHERE id = ?",
                [qty3($qty), trim('رفض ' . (string)($u['name'] ?? '') . ' ' . now_iso() . ($note !== '' ? ' — ' . $note : '')), (int)$r['batch_id']]);
            q("INSERT INTO damage_returns (item_id, batch_id, warehouse_id, qty, price, note, request_id, manager_id, manager_name, status, barcode, created_at)
               VALUES (?,?,?,?,?,?,?,?,?, 'available', ?, ?)",
                [(int)$r['item_id'], (int)$r['batch_id'], (int)$r['warehouse_id'], qty3($qty), money($piecePrice), $note, $id,
                 (int)$u['user_id'], (string)($u['name'] ?? ''), piece_barcode(), now_iso()]);
            q("UPDATE writeoff_requests SET status = 'rejected', decided_by = ?, decided_name = ?, decided_at = ?, decision_note = ? WHERE id = ?",
                [(int)$u['user_id'], (string)($u['name'] ?? ''), now_iso(), $note, $id]);
            $pdo->commit();
            audit_add($u, 'stock', 'رفض تالف وبيع بخصم', 'writeoff', $id, (float)$r['value'],
                ($item['name'] ?? '') . ' — ' . qty3($qty) . ' بسعر ' . money($piecePrice) . ($note !== '' ? ' — ' . $note : ''));
            ok(['status' => 'rejected', 'returned' => true, 'price' => money($piecePrice)]);
        }

        // أول مرة للكاشير: يختار فرعه بنفسه، والاختيار بيتحفظ على حسابه
        case 'branch_pick': {
            $u = auth();
            need_perm($u, 'sell');
            $branch = trim((string)body('branch', ''));
            if ($branch === '') {
                fail('اختار الفرع');
            }
            // الفرع اللي حدده صاحب النشاط مفيش اختيار فيه
            if ((int)($u['branch_locked'] ?? 0) === 1) {
                fail('فرعك محدد لك من صاحب النشاط، ومش من حقك تغيّره من الكاشير');
            }
            $openShift = one("SELECT id FROM shifts WHERE user_id = ? AND status = 'open'", [(int)$u['user_id']]);
            if ($openShift) {
                fail('مش هينفع تغيّر الفرع والوردية مفتوحة. اقفل الوردية الأول، وبعدها افتح وردية جديدة على الفرع الصح');
            }
            if (!branch_warehouse($branch)) {
                fail('الفرع ده مش مربوط بمخزن — كلّم صاحب النشاط');
            }
            q("UPDATE users SET branch = ?, branch_locked = 0 WHERE id = ?", [$branch, (int)$u['user_id']]);
            audit_add($u, 'admin', 'الكاشير اختار فرعه', 'user', (int)$u['user_id'], 0, $branch);
            ok(['branch' => $branch]);
        }

        // ------------------------------------------------------------ الدفعات
        case 'batches_list': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $wh = (int)body('warehouse_id', 0) ?: default_warehouse();
            $where = "b.qty_left > 0.0005";
            $args = [];
            if ($itemId) {
                $where .= " AND b.item_id = ?";
                $args[] = $itemId;
            }
            $rows = all("SELECT b.id, b.item_id, b.qty_in, b.qty_left, b.cost, b.expiry_date, b.created_at,
                                b.production_id, p.no AS prod_no, COALESCE(i.name,'') AS item, COALESCE(i.unit,'') AS unit,
                                COALESCE(i.price,0) AS price, COALESCE(s.name,'') AS section
                         FROM batches b
                         LEFT JOIN items i ON i.id = b.item_id
                         LEFT JOIN sections s ON s.id = i.section_id
                         LEFT JOIN productions p ON p.id = b.production_id
                         WHERE $where
                         ORDER BY (CASE WHEN b.expiry_date IS NULL OR b.expiry_date = '' THEN 1 ELSE 0 END), b.expiry_date, b.id
                         LIMIT 300", $args);
            $today = date('Y-m-d');
            $out = [];
            foreach ($rows as $r) {
                $e = (string)($r['expiry_date'] ?? '');
                $days = $e !== '' ? (int)floor((strtotime($e) - strtotime($today)) / 86400) : null;
                $out[] = [
                    'id' => (int)$r['id'], 'item_id' => (int)$r['item_id'], 'item' => $r['item'], 'unit' => $r['unit'],
                    'section' => $r['section'], 'qty_in' => qty3($r['qty_in']), 'qty_left' => qty3($r['qty_left']),
                    'cost' => money($r['cost']), 'value' => money((float)$r['qty_left'] * (float)$r['cost']),
                    'price' => money($r['price']), 'expiry_date' => $e ?: null, 'days_left' => $days,
                    'expired' => ($e !== '' && $e < $today), 'production_id' => (int)$r['production_id'],
                    'production_no' => (string)($r['prod_no'] ?? ''), 'created_at' => (string)$r['created_at'],
                ];
            }
            ok(['batches' => $out, 'count' => count($out), 'warehouse_id' => $wh]);
        }

        case 'productions_list': {
            $u = auth();
            need_manager($u);
            $out = [];
            foreach (all("SELECT p.*, i.name, u.name AS user_name, COALESCE(w.name,'') AS warehouse,
                                 (SELECT COALESCE(SUM(b.qty_left),0) FROM batches b WHERE b.production_id = p.id AND b.qty_left > 0.0005) AS batch_left,
                                 (SELECT b.qty_in FROM batches b WHERE b.production_id = p.id ORDER BY b.id LIMIT 1) AS batch_in
                          FROM productions p
                          LEFT JOIN items i ON i.id = p.item_id
                          LEFT JOIN users u ON u.id = p.user_id
                          LEFT JOIN warehouses w ON w.id = p.warehouse_id
                          ORDER BY p.id DESC LIMIT 100") as $r) {
                $out[] = ['id' => (int)$r['id'], 'no' => (int)$r['no'], 'name' => $r['name'],
                    'item_id' => (int)$r['item_id'],
                    'qty' => qty3($r['qty']), 'cost' => money($r['cost']), 'user' => $r['user_name'],
                    'warehouse' => $r['warehouse'], 'created_at' => $r['created_at'],
                    'left' => qty3($r['batch_left'] ?? 0),
                    'sold_out' => (float)($r['batch_in'] ?? 0) - (float)($r['batch_left'] ?? 0) > 0.0005,
                    'expiry_date' => (string)($r['expiry_date'] ?? '')];
            }
            ok(['productions' => $out]);
        }

        // ------------------------------------------------------------------ التقارير
        case 'report_overview': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $br = branch_scope($u);
            $iw = branch_where($br, 'branch');
            $iwp = array_merge([$from, $to], $iw[1]);
            $ipw = branch_where($br, 'i.branch');
            $ipp = array_merge([$from, $to], $ipw[1]);
            $sales = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c, COALESCE(SUM(discount),0) d
                          FROM invoices WHERE kind='sale' AND created_at BETWEEN ? AND ?" . $iw[0], $iwp);
            $returns = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c
                            FROM invoices WHERE kind='return' AND created_at BETWEEN ? AND ?" . $iw[0], $iwp);
            $profit = (float)val("SELECT COALESCE(SUM((l.price - l.cost) * l.qty - l.discount),0)
                                  FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                  WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service'
                                    AND i.created_at BETWEEN ? AND ?" . branch_where($br, 'i.branch')[0],
                array_merge([$from, $to], branch_where($br, 'i.branch')[1]), 0);
            $expenses = (float)val("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE created_at BETWEEN ? AND ?" . $iw[0], $iwp, 0);
            $purchases = (float)val("SELECT COALESCE(SUM(total),0) FROM purchases WHERE created_at BETWEEN ? AND ?" . $iw[0], $iwp, 0);
            $byBranch = [];
            if ($br === '') {
                foreach (all("SELECT COALESCE(NULLIF(branch,''),'بدون فرع') AS name, COUNT(*) AS invoices,
                                     COALESCE(SUM(CASE WHEN kind='sale' THEN total ELSE -total END),0) AS net
                              FROM invoices WHERE created_at BETWEEN ? AND ?
                              GROUP BY COALESCE(NULLIF(branch,''),'بدون فرع') ORDER BY net DESC", [$from, $to]) as $r) {
                    $byBranch[] = ['name' => $r['name'], 'invoices' => (int)$r['invoices'], 'net' => money($r['net'])];
                }
            }
            $byDay = [];
            foreach (all("SELECT substr(created_at,1,10) AS d,
                                 SUM(CASE WHEN kind='sale' THEN total ELSE -total END) AS net,
                                 SUM(CASE WHEN kind='sale' THEN 1 ELSE 0 END) AS cnt
                          FROM invoices WHERE created_at BETWEEN ? AND ?" . $iw[0] . "
                          GROUP BY substr(created_at,1,10) ORDER BY d", $iwp) as $r) {
                $byDay[] = ['d' => $r['d'], 'net' => money($r['net']), 'count' => (int)$r['cnt']];
            }
            $bySection = [];
            foreach (all("SELECT COALESCE(s.name,'بدون قسم') AS name, SUM(l.total) AS total
                          FROM invoice_lines l
                          JOIN invoices i ON i.id = l.invoice_id
                          LEFT JOIN items it ON it.id = l.item_id
                          LEFT JOIN sections s ON s.id = it.section_id
                          WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?" . $ipw[0] . "
                          GROUP BY COALESCE(s.name,'بدون قسم') ORDER BY total DESC LIMIT 10", $ipp) as $r) {
                $bySection[] = ['name' => $r['name'], 'total' => money($r['total'])];
            }
            $byPayment = [];
            foreach (all("SELECT pay_split, pay_cash, pay_visa FROM invoices WHERE kind='sale' AND created_at BETWEEN ? AND ?" . $iw[0], $iwp) as $r) {
                $dec = $r['pay_split'] ? json_decode((string)$r['pay_split'], true) : null;
                if (!is_array($dec)) {
                    $dec = [];
                    if ((float)$r['pay_cash'] > 0) { $dec['cash'] = (float)$r['pay_cash']; }
                    if ((float)$r['pay_visa'] > 0) { $dec['visa'] = (float)$r['pay_visa']; }
                }
                foreach ($dec as $k => $v) {
                    $byPayment[(string)$k] = ($byPayment[(string)$k] ?? 0) + (float)$v;
                }
            }
            $payOut = [];
            foreach ($byPayment as $code => $amt) {
                $payOut[] = ['code' => $code, 'name' => pay_method_name($code), 'amount' => money($amt)];
            }
            usort($payOut, function ($a, $b) {
                return $b['amount'] <=> $a['amount'];
            });
            $topItems = [];
            foreach (all("SELECT l.name, SUM(l.qty) qty, SUM(l.total) total
                          FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                          WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?" . $ipw[0] . "
                          GROUP BY l.name ORDER BY total DESC LIMIT 10", $ipp) as $r) {
                $topItems[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'total' => money($r['total'])];
            }
            $lowStock = [];
            foreach (all("SELECT i.name, i.unit, COALESCE(s.qty,0) qty, i.min_qty
                          FROM items i LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND COALESCE(s.qty,0) <= i.min_qty
                          ORDER BY (COALESCE(s.qty,0) - i.min_qty) LIMIT 8") as $r) {
                $lowStock[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'min' => qty3($r['min_qty'])];
            }
            $cashTotal = 0.0;
            foreach (all("SELECT id, COALESCE(branch,'') AS br FROM cash_accounts WHERE active = 1") as $r) {
                if ($br !== '' && $r['br'] !== $br) { continue; }
                $cashTotal += cash_balance((int)$r['id']);
            }
            $dues = 0.0;
            if ($br === '') {
                foreach (all("SELECT id FROM suppliers WHERE active = 1") as $r) {
                    $b = supplier_balance((int)$r['id']);
                    if ($b > 0) { $dues += $b; }
                }
            } else {
                $dues = (float)val("SELECT COALESCE(SUM(total - paid),0) FROM purchases WHERE COALESCE(branch,'') = ?", [$br], 0);
            }
            $salesTotal = money($sales['t']);
            $net = money($salesTotal - (float)$returns['t']);
            ok([
                'from' => $from, 'to' => $to,
                'kpi' => [
                    'sales' => $salesTotal,
                    'returns' => money($returns['t']),
                    'net' => $net,
                    'profit' => money($profit),
                    'invoices' => (int)$sales['c'],
                    'avg_basket' => $sales['c'] > 0 ? money($salesTotal / (int)$sales['c']) : 0,
                    'discounts' => money($sales['d']),
                    'expenses' => money($expenses),
                    'purchases' => money($purchases),
                    'cash' => money($cashTotal),
                    'supplier_dues' => money($dues),
                    'profit_after_expenses' => money($profit - $expenses),
                ],
                'by_day' => $byDay,
                'by_section' => $bySection,
                'by_payment' => $payOut,
                'top_items' => $topItems,
                'by_branch' => $byBranch, 'branch' => $br,
                'low_stock' => $lowStock,
            ]);
        }

        case 'report_items': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $rows = all("SELECT l.name, SUM(l.qty) qty, SUM(l.total) total,
                                SUM(l.cost * l.qty) cost, SUM(l.discount) disc,
                                COALESCE(s.name,'بدون قسم') AS section
                         FROM invoice_lines l
                         JOIN invoices i ON i.id = l.invoice_id
                         LEFT JOIN items it ON it.id = l.item_id
                         LEFT JOIN sections s ON s.id = it.section_id
                         WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?
                         GROUP BY l.name, COALESCE(s.name,'بدون قسم')
                         ORDER BY total DESC LIMIT 300", [$from, $to]);
            $out = [];
            foreach ($rows as $r) {
                $profit = money((float)$r['total'] - (float)$r['cost']);
                $out[] = [
                    'name' => $r['name'], 'section' => $r['section'],
                    'qty' => qty3($r['qty']), 'total' => money($r['total']),
                    'cost' => money($r['cost']), 'profit' => $profit,
                    'margin' => (float)$r['total'] > 0 ? round($profit / (float)$r['total'] * 100, 1) : 0,
                ];
            }
            // ربح كل قسم لوحده — إجمالي بيع وتكلفة وربح وهامش
            $secAgg = [];
            foreach ($out as $r) {
                $k = $r['section'];
                if (!isset($secAgg[$k])) {
                    $secAgg[$k] = ['name' => $k, 'total' => 0.0, 'cost' => 0.0, 'profit' => 0.0, 'qty' => 0.0, 'items' => 0];
                }
                $secAgg[$k]['total'] += (float)$r['total'];
                $secAgg[$k]['cost'] += (float)$r['cost'];
                $secAgg[$k]['profit'] += (float)$r['profit'];
                $secAgg[$k]['qty'] += (float)$r['qty'];
                $secAgg[$k]['items']++;
            }
            $secOut = [];
            foreach ($secAgg as $k => $r) {
                $r['total'] = money($r['total']);
                $r['cost'] = money($r['cost']);
                $r['profit'] = money($r['profit']);
                $r['qty'] = qty3($r['qty']);
                $r['margin'] = $r['total'] > 0 ? round($r['profit'] / $r['total'] * 100, 1) : 0;
                $secOut[] = $r;
            }
            // التالف: بيتحمّل على قسم الصنف — تالف المصنع بيتخصم من ربح التصنيع
            $dmgBySec = [];
            foreach (all("SELECT COALESCE(s.name,'بدون قسم') AS name, COALESCE(SUM(ABS(m.qty) * i.cost),0) AS val
                          FROM stock_moves m
                          JOIN items i ON i.id = m.item_id
                          LEFT JOIN sections s ON s.id = i.section_id
                          WHERE m.kind = 'damage' AND m.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(s.name,'بدون قسم')", [$from, $to]) as $dr) {
                $dmgBySec[(string)$dr['name']] = money((float)$dr['val']);
            }
            foreach ($secOut as $i => $r) {
                $dmg = money($dmgBySec[$r['name']] ?? 0);
                $secOut[$i]['damage'] = $dmg;
                $secOut[$i]['net_profit'] = money((float)$r['profit'] - $dmg);
                $secOut[$i]['net_margin'] = (float)$r['total'] > 0
                    ? round(((float)$r['profit'] - $dmg) / (float)$r['total'] * 100, 1) : 0;
            }
            usort($secOut, function ($a, $b) { return $b['net_profit'] <=> $a['net_profit']; });
            ok(['items' => $out, 'sections' => $secOut]);
        }

        // --------------------------------------------------- تقرير المصنع (بلوك لوحده)
        case 'report_factory': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            // أصناف المصنع: أي صنف له وصفة تصنيع، أو تابع لقسم التصنيع أو أقسامه الفرعية
            $rootId = (int)val("SELECT id FROM sections WHERE name LIKE '%التصنيع%' AND parent_id IS NULL ORDER BY id LIMIT 1", [], 0);
            $secIds = [];
            if ($rootId) {
                $secIds[] = $rootId;
                foreach (all("SELECT id FROM sections WHERE parent_id = ?", [$rootId]) as $sr) {
                    $secIds[] = (int)$sr['id'];
                }
            }
            $itemRows = [];
            $seen = [];
            if ($secIds) {
                $in = implode(',', array_map('intval', $secIds));
                foreach (all("SELECT id, name, unit, cost, price, COALESCE(section_id,0) AS section_id FROM items WHERE active = 1 AND section_id IN ($in)") as $ir) {
                    $itemRows[(int)$ir['id']] = $ir;
                    $seen[(int)$ir['id']] = true;
                }
            }
            foreach (all("SELECT DISTINCT i.id, i.name, i.unit, i.cost, i.price, COALESCE(i.section_id,0) AS section_id
                          FROM recipes r JOIN items i ON i.id = r.item_id WHERE r.active = 1") as $ir) {
                if (!isset($seen[(int)$ir['id']])) {
                    $itemRows[(int)$ir['id']] = $ir;
                    $seen[(int)$ir['id']] = true;
                }
            }
            if (!$itemRows) {
                ok(['from' => $from, 'to' => $to, 'totals' => ['revenue' => 0, 'cost' => 0, 'gross' => 0, 'damage' => 0, 'net' => 0, 'qty' => 0],
                    'products' => [], 'losers' => 0, 'batches' => ['count' => 0, 'value' => 0, 'expired' => 0, 'expired_value' => 0]]);
            }
            $ids = array_keys($itemRows);
            $in = implode(',', array_map('intval', $ids));
            $sold = [];
            foreach (all("SELECT l.item_id, SUM(l.qty) AS qty, SUM(l.total) AS total, SUM(l.cost * l.qty) AS cost
                          FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                          WHERE i.kind = 'sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?
                                AND l.item_id IN ($in)
                          GROUP BY l.item_id", [$from, $to]) as $sr) {
                $sold[(int)$sr['item_id']] = $sr;
            }
            $dmg = [];
            foreach (all("SELECT item_id, SUM(ABS(qty)) AS qty FROM stock_moves
                          WHERE kind = 'damage' AND created_at BETWEEN ? AND ? AND item_id IN ($in)
                          GROUP BY item_id", [$from, $to]) as $dr) {
                $dmg[(int)$dr['item_id']] = (float)$dr['qty'];
            }
            $today = date('Y-m-d');
            $prod = [];
            $tRev = 0.0; $tCost = 0.0; $tDmg = 0.0; $tQty = 0.0;
            $losers = 0;
            foreach ($itemRows as $id => $ir) {
                $qty = (float)($sold[$id]['qty'] ?? 0);
                $rev = (float)($sold[$id]['total'] ?? 0);
                $cost = (float)($sold[$id]['cost'] ?? 0);
                $dq = (float)($dmg[$id] ?? 0);
                $dval = money($dq * (float)$ir['cost']);
                if ($qty <= 0 && $dq <= 0) { continue; }
                $gross = money($rev - $cost);
                $net = money($gross - $dval);
                if ($net < 0) { $losers++; }
                $prod[] = [
                    'item_id' => $id, 'name' => $ir['name'], 'unit' => $ir['unit'],
                    'qty' => qty3($qty), 'revenue' => money($rev), 'cost' => money($cost),
                    'gross' => $gross, 'damage_qty' => qty3($dq), 'damage' => $dval, 'net' => $net,
                    'margin' => $rev > 0 ? round($gross / $rev * 100, 1) : 0,
                    'net_margin' => $rev > 0 ? round($net / $rev * 100, 1) : 0,
                    'price' => money($ir['price']), 'unit_cost' => money($ir['cost']),
                ];
                $tRev += $rev; $tCost += $cost; $tDmg += $dval; $tQty += $qty;
            }
            usort($prod, function ($a, $b) { return $b['net'] <=> $a['net']; });
            // دفعات المصنع الحالية: رصيد وقيمة والمنتهي منها
            $bCount = 0; $bValue = 0.0; $bExpired = 0; $bExpiredValue = 0.0;
            foreach (all("SELECT b.qty_left, b.cost, COALESCE(b.expiry_date,'') AS exp FROM batches b
                          WHERE b.qty_left > 0.0005 AND b.item_id IN ($in)") as $br) {
                $bCount++;
                $bValue += (float)$br['qty_left'] * (float)$br['cost'];
                $e = (string)$br['exp'];
                if ($e !== '' && $e < $today) {
                    $bExpired++;
                    $bExpiredValue += (float)$br['qty_left'] * (float)$br['cost'];
                }
            }
            ok([
                'from' => $from, 'to' => $to,
                'totals' => [
                    'revenue' => money($tRev), 'cost' => money($tCost), 'gross' => money($tRev - $tCost),
                    'damage' => money($tDmg), 'net' => money($tRev - $tCost - $tDmg), 'qty' => qty3($tQty),
                    'margin' => $tRev > 0 ? round(($tRev - $tCost) / $tRev * 100, 1) : 0,
                ],
                'products' => $prod,
                'losers' => $losers,
                'batches' => ['count' => $bCount, 'value' => money($bValue), 'expired' => $bExpired, 'expired_value' => money($bExpiredValue)],
            ]);
        }

        // تصدير Excel حقيقي (.xlsx) — بياخد الجداول زي ما هي على الشاشة
        case 'export_xlsx': {
            $u = auth();
            need_perm($u, 'reports');
            $title = trim((string)body('title', 'تقرير'));
            $sheetsIn = (array)body('sheets', []);
            if (!$sheetsIn) {
                fail('مفيش بيانات للتصدير');
            }
            $sheets = [];
            foreach ($sheetsIn as $sh) {
                $headers = array_values(array_map('strval', (array)($sh['headers'] ?? [])));
                $rows = [];
                foreach ((array)($sh['rows'] ?? []) as $r) {
                    if (!is_array($r)) {
                        continue;
                    }
                    $rows[] = array_map('strval', array_values($r));
                }
                $total = isset($sh['total']) && is_array($sh['total']) ? array_map('strval', array_values($sh['total'])) : null;
                if (!$headers && !$rows) {
                    continue;
                }
                $sheets[] = ['name' => (string)($sh['name'] ?? 'ورقة'), 'headers' => $headers, 'rows' => $rows, 'total' => $total];
                if (count($sheets) >= 12) {
                    break;
                }
            }
            if (!$sheets) {
                fail('مفيش بيانات للتصدير');
            }
            try {
                $bin = xlsx_make($sheets, $title);
            } catch (Throwable $e) {
                fail('تعذر تجهيز ملف Excel');
            }
            $fname = 'تقرير-' . date('Y-m-d') . '.xlsx';
            ok(['name' => $fname, 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'b64' => base64_encode($bin), 'sheets' => count($sheets)]);
        }

        case 'report_stock': {
            $u = auth();
            need_perm($u, 'reports');
            $agg = one("SELECT COUNT(*) c, COALESCE(SUM(s.qty),0) qty FROM items i
                        LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                        WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock'");
            $valueCost = (float)val("SELECT COALESCE(SUM(s.qty * i.cost),0) FROM items i
                        JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                        WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock'", [], 0);
            $valueRetail = (float)val("SELECT COALESCE(SUM(s.qty * i.price),0) FROM items i
                        JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                        WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock'", [], 0);
            $bySection = [];
            foreach (all("SELECT COALESCE(sec.name,'بدون قسم') AS name,
                                 COUNT(i.id) AS items,
                                 COALESCE(SUM(s.qty * i.cost),0) AS cost,
                                 COALESCE(SUM(s.qty * i.price),0) AS retail
                          FROM items i
                          LEFT JOIN sections sec ON sec.id = i.section_id
                          LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock'
                          GROUP BY COALESCE(sec.name,'بدون قسم') ORDER BY cost DESC") as $r) {
                $bySection[] = ['name' => $r['name'], 'items' => (int)$r['items'], 'cost' => money($r['cost']), 'retail' => money($r['retail'])];
            }
            $low = [];
            foreach (all("SELECT i.name, i.unit, COALESCE(s.qty,0) qty, i.min_qty
                          FROM items i LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND COALESCE(s.qty,0) <= i.min_qty
                          ORDER BY (COALESCE(s.qty,0) - i.min_qty) LIMIT 60") as $r) {
                $low[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'min' => qty3($r['min_qty']), 'unit' => $r['unit']];
            }
            $dead = [];
            $staleDays = (int)body('stale_days', 60);
            if ($staleDays < 7) { $staleDays = 7; }
            if ($staleDays > 365) { $staleDays = 365; }
            $cut = date('Y-m-d H:i:s', strtotime('-' . $staleDays . ' days'));
            foreach (all("SELECT i.name, COALESCE(s.qty,0) qty, i.cost FROM items i
                          LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND COALESCE(s.qty,0) > 0
                            AND i.id NOT IN (SELECT DISTINCT l.item_id FROM invoice_lines l JOIN invoices iv ON iv.id = l.invoice_id
                                             WHERE iv.kind='sale' AND iv.created_at >= ? AND l.item_id IS NOT NULL)
                          ORDER BY s.qty * i.cost DESC LIMIT 15", [$cut]) as $r) {
                $dead[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'value' => money((float)$r['qty'] * (float)$r['cost'])];
            }
            ok([
                'items_count' => (int)$agg['c'], 'qty' => qty3($agg['qty']),
                'value_cost' => money($valueCost), 'value_retail' => money($valueRetail),
                'by_section' => $bySection, 'low' => $low, 'dead' => $dead, 'stale_days' => $staleDays,
            ]);
        }

        case 'report_profit': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $sales = (float)val("SELECT COALESCE(SUM(total),0) FROM invoices WHERE kind='sale' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $returns = (float)val("SELECT COALESCE(SUM(total),0) FROM invoices WHERE kind='return' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $discounts = (float)val("SELECT COALESCE(SUM(discount),0) FROM invoices WHERE kind='sale' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $cost = (float)val("SELECT COALESCE(SUM(l.cost * l.qty),0)
                                FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service'
                                  AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
            $retCost = (float)val("SELECT COALESCE(SUM(l.cost * l.qty),0)
                                FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                WHERE i.kind='return' AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
            $exp = (float)val("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE created_at BETWEEN ? AND ?", [$from, $to], 0);
            $expRows = [];
            foreach (all("SELECT COALESCE(NULLIF(category,''),'مصروفات عامة') AS cat, SUM(amount) AS amount, COUNT(*) c
                          FROM expenses WHERE created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(NULLIF(category,''),'مصروفات عامة') ORDER BY amount DESC", [$from, $to]) as $r) {
                $expRows[] = ['category' => $r['cat'], 'amount' => money($r['amount']), 'count' => (int)$r['c']];
            }
            $netSales = money($sales - $returns);
            $gross = money($netSales - ($cost - $retCost));
            $net = money($gross - $exp);
            ok([
                'from' => $from, 'to' => $to,
                'kpi' => [
                    'sales' => money($sales), 'returns' => money($returns), 'net_sales' => $netSales,
                    'discounts' => money($discounts), 'cost' => money($cost - $retCost),
                    'gross' => $gross, 'expenses' => money($exp), 'net' => $net,
                    'margin' => $netSales > 0 ? round($gross / $netSales * 100, 1) : 0,
                ],
                'expenses' => $expRows,
            ]);
        }

        case 'report_items_extra': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $sold = [];
            foreach (all("SELECT l.item_id, SUM(l.qty) AS q, SUM(l.total) AS t
                          FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                          WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?
                          GROUP BY l.item_id", [$from, $to]) as $r) {
                $sold[(int)$r['item_id']] = ['qty' => qty3($r['qty'] ?? $r['q']), 'total' => money($r['t'])];
            }
            $items = all("SELECT i.id, i.name, i.cost, i.price, COALESCE(i.kind,'stock') AS kind,
                                 COALESCE(st.qty,0) AS qty
                          FROM items i
                          LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) st ON st.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') <> 'service' ORDER BY i.name");
            $lowest = [];
            $stagnant = [];
            $top = [];
            foreach ($items as $it) {
                $sid = (int)$it['id'];
                $q = $sold[$sid]['qty'] ?? 0;
                $t = $sold[$sid]['total'] ?? 0;
                $row = ['name' => $it['name'], 'qty' => qty3($q), 'total' => money($t),
                    'stock' => qty3($it['qty']), 'value' => money((float)$it['qty'] * (float)$it['cost'])];
                if ($q <= 0) { $stagnant[] = $row; } else { $lowest[] = $row; $top[] = $row; }
            }
            usort($lowest, function ($a, $b) { return $a['qty'] <=> $b['qty']; });
            usort($top, function ($a, $b) { return $b['total'] <=> $a['total']; });
            usort($stagnant, function ($a, $b) { return $b['value'] <=> $a['value']; });
            ok(['lowest' => array_slice($lowest, 0, 40), 'stagnant' => array_slice($stagnant, 0, 60),
                'top' => array_slice($top, 0, 40), 'stagnant_value' => money(array_sum(array_column($stagnant, 'value')))]);
        }

        case 'report_supplier_prices': {
            $u = auth();
            need_perm($u, 'reports');
            $itemId = (int)body('item_id', 0);
            if (!$itemId) {
                ok(['items' => all("SELECT DISTINCT i.id, i.name FROM purchase_lines pl JOIN items i ON i.id = pl.item_id ORDER BY i.name")]);
            }
            $rows = [];
            foreach (all("SELECT COALESCE(s.name,'—') AS supplier, pl.cost, pl.qty, p.created_at, p.no
                          FROM purchase_lines pl
                          JOIN purchases p ON p.id = pl.purchase_id
                          LEFT JOIN suppliers s ON s.id = p.supplier_id
                          WHERE pl.item_id = ? ORDER BY p.created_at DESC", [$itemId]) as $r) {
                $key = $r['supplier'];
                if (isset($rows[$key])) { continue; }
                $rows[$key] = ['supplier' => $r['supplier'], 'cost' => money($r['cost']),
                    'qty' => qty3($r['qty']), 'date' => substr((string)$r['created_at'], 0, 10), 'no' => (int)$r['no']];
            }
            $out = array_values($rows);
            usort($out, function ($a, $b) { return $a['cost'] <=> $b['cost']; });
            ok(['prices' => $out, 'item_id' => $itemId]);
        }

        case 'report_loyalty': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $cust = one("SELECT COUNT(*) c, COALESCE(SUM(points),0) p, COALESCE(SUM(total_spent),0) t FROM customers");
            $earned = (float)val("SELECT COALESCE(SUM(points),0) FROM points_log WHERE kind='earn' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $used = (float)val("SELECT COALESCE(SUM(-points),0) FROM points_log WHERE kind='redeem' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $top = [];
            foreach (all("SELECT name, phone, points, total_spent, visits FROM customers ORDER BY points DESC LIMIT 20") as $r) {
                $top[] = ['name' => (string)$r['name'], 'phone' => $r['phone'], 'points' => qty3($r['points']),
                    'spent' => money($r['total_spent']), 'visits' => (int)$r['visits']];
            }
            $st = settings_map();
            // سجل الاستبدال في الفترة: الكاشير والوقت والفاتورة والنقاط وقيمتها
            $redemptions = [];
            foreach (all("SELECT p.created_at, p.points, COALESCE(p.value,0) AS value, COALESCE(p.user_name,'') AS user_name,
                                 COALESCE(p.source,'pos') AS source,
                                 COALESCE(i.no,0) AS invoice_no, COALESCE(c.phone,'') AS phone, COALESCE(c.name,'') AS customer
                          FROM points_log p
                          LEFT JOIN invoices i ON i.id = p.invoice_id
                          LEFT JOIN customers c ON c.id = p.customer_id
                          WHERE p.kind = 'redeem' AND p.created_at BETWEEN ? AND ?
                          ORDER BY p.id DESC LIMIT 200", [$from, $to]) as $r) {
                $ptsR = qty3(-1 * (float)$r['points']);
                $estR = (float)$r['value'] <= 0 && $ptsR > 0;
                $redemptions[] = ['at' => (string)$r['created_at'], 'user' => (string)$r['user_name'],
                    'invoice_no' => (int)$r['invoice_no'], 'phone' => (string)$r['phone'],
                    'customer' => (string)$r['customer'], 'points' => $ptsR,
                    'value' => money($estR ? $ptsR * (float)($st['point_value'] ?? 0.05) : $r['value']),
                    'estimated' => $estR,
                    'source' => ((string)($r['source'] ?? 'pos') === 'online') ? 'online' : 'pos'];
            }
            $redeemValue = 0.0;
            foreach ($redemptions as $rr) { $redeemValue += (float)$rr['value']; }
            ok(['kpi' => ['customers' => (int)$cust['c'], 'balance' => qty3($cust['p']),
                    'earned' => qty3($earned), 'used' => qty3($used), 'spent' => money($cust['t']),
                    'point_value' => (float)($st['point_value'] ?? 0.05),
                    'redeem_value' => money($redeemValue),
                    'balance_value' => money((float)$cust['p'] * (float)($st['point_value'] ?? 0.05))],
                'top' => $top, 'redemptions' => $redemptions]);
        }

        case 'backup_export': {
            $u = auth();
            need_owner($u);
            $tables = ['users', 'sections', 'items', 'warehouses', 'stock', 'stock_moves', 'invoices', 'invoice_lines',
                'shifts', 'machines', 'payment_methods', 'suppliers', 'purchases', 'purchase_lines', 'supplier_ledger',
                'cash_accounts', 'cash_moves', 'expenses', 'customers', 'points_log', 'recipes', 'recipe_lines',
                'productions', 'orders', 'employees', 'emp_moves', 'emp_attendance', 'acc_journal', 'acc_periods', 'settings'];
            $dump = ['generated_at' => now_iso(), 'store' => (settings_map()['store_name'] ?? ''), 'tables' => []];
            foreach ($tables as $t) {
                $dump['tables'][$t] = all("SELECT * FROM " . $t);
            }
            ok(['dump' => $dump]);
        }

        case 'report_purchases': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $agg = one("SELECT COALESCE(SUM(total),0) t, COALESCE(SUM(paid),0) p, COUNT(*) c
                        FROM purchases WHERE created_at BETWEEN ? AND ?", [$from, $to]);
            $list = [];
            foreach (all("SELECT p.id, p.no, p.invoice_no, p.pdate, p.total, p.paid, s.name AS supplier
                          FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
                          WHERE p.created_at BETWEEN ? AND ? ORDER BY p.id DESC LIMIT 60", [$from, $to]) as $r) {
                $list[] = ['no' => (int)$r['no'], 'invoice_no' => $r['invoice_no'], 'supplier' => $r['supplier'],
                    'pdate' => (string)$r['pdate'], 'total' => money($r['total']), 'paid' => money($r['paid']),
                    'due' => money((float)$r['total'] - (float)$r['paid'])];
            }
            $sup = [];
            $totalDue = 0.0;
            foreach (all("SELECT id, name, phone FROM suppliers WHERE active = 1 ORDER BY name") as $r) {
                $bal = supplier_balance((int)$r['id']);
                $totalDue += $bal;
                $purch = (float)val("SELECT COALESCE(SUM(total),0) FROM purchases WHERE supplier_id = ? AND created_at BETWEEN ? AND ?",
                    [(int)$r['id'], $from, $to], 0);
                $sup[] = ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => $r['phone'],
                    'purchases' => money($purch), 'balance' => money($bal)];
            }
            usort($sup, function ($a, $b) { return $b['balance'] <=> $a['balance']; });
            $reorder = [];
            foreach (all("SELECT i.name, i.unit, i.min_qty, i.cost, COALESCE(st.qty,0) AS qty
                          FROM items i
                          LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) st ON st.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') <> 'service' AND i.min_qty > 0
                            AND COALESCE(st.qty,0) <= i.min_qty
                          ORDER BY (COALESCE(st.qty,0) - i.min_qty) ASC LIMIT 80") as $r) {
                $need = max(0, (float)$r['min_qty'] * 2 - (float)$r['qty']);
                $reorder[] = ['name' => $r['name'], 'unit' => $r['unit'], 'qty' => qty3($r['qty']),
                    'min_qty' => qty3($r['min_qty']), 'suggest' => qty3($need),
                    'cost' => money($need * (float)$r['cost'])];
            }
            $byDay = [];
            foreach (all("SELECT substr(created_at,1,10) AS d, SUM(total) AS t
                          FROM purchases WHERE created_at BETWEEN ? AND ?
                          GROUP BY substr(created_at,1,10) ORDER BY d", [$from, $to]) as $r) {
                $byDay[] = ['d' => $r['d'], 'net' => money($r['t'])];
            }
            ok([
                'kpi' => [
                    'purchases' => money($agg['t']), 'paid' => money($agg['p']),
                    'due' => money((float)$agg['t'] - (float)$agg['p']),
                    'count' => (int)$agg['c'], 'suppliers' => count($sup),
                    'total_due' => money($totalDue),
                ],
                'purchases' => $list, 'suppliers' => $sup,
                'owed' => array_values(array_filter($sup, function ($x) { return $x['balance'] > 0.009; })),
                'settled' => array_values(array_filter($sup, function ($x) { return $x['balance'] <= 0.009; })),
                'reorder' => $reorder,
                'by_day' => $byDay,
            ]);
        }

        case 'report_cashiers': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $out = [];
            foreach (all("SELECT COALESCE(u.name,'—') AS name, COUNT(*) cnt, COALESCE(SUM(i.total),0) total
                          FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                          WHERE i.kind='sale' AND i.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(u.name,'—') ORDER BY total DESC", [$from, $to]) as $r) {
                $uid = (int)val("SELECT id FROM users WHERE name = ?", [$r['name']], 0);
                $sh = one("SELECT COUNT(*) c, COALESCE(SUM(diff),0) d,
                                  SUM(CASE WHEN diff < -0.009 THEN 1 ELSE 0 END) short_n,
                                  SUM(CASE WHEN diff > 0.009 THEN 1 ELSE 0 END) over_n
                           FROM shifts WHERE status = 'closed' AND user_id = ? AND closed_at BETWEEN ? AND ?",
                    [$uid, $from, $to]);
                $out[] = ['name' => $r['name'], 'count' => (int)$r['cnt'], 'total' => money($r['total']),
                    'shifts' => (int)($sh['c'] ?? 0), 'diff' => money($sh['d'] ?? 0),
                    'short_shifts' => (int)($sh['short_n'] ?? 0), 'over_shifts' => (int)($sh['over_n'] ?? 0)];
            }
            $shiftRows = [];
            foreach (all("SELECT s.id, s.closed_at, s.opened_at, s.counted_cash, s.expected_cash, s.diff,
                                 s.sales_total, s.invoices_count, COALESCE(u.name,'—') AS user_name, COALESCE(s.device,'') AS device
                          FROM shifts s LEFT JOIN users u ON u.id = s.user_id
                          WHERE s.status = 'closed' AND s.closed_at BETWEEN ? AND ?
                          ORDER BY s.id DESC LIMIT 60", [$from, $to]) as $r) {
                $shiftRows[] = ['user' => $r['user_name'], 'device' => $r['device'],
                    'closed_at' => $r['closed_at'], 'expected' => money($r['expected_cash']),
                    'counted' => money($r['counted_cash']), 'diff' => money($r['diff']),
                    'sales' => money($r['sales_total']), 'invoices' => (int)$r['invoices_count']];
            }
            $netDiff = 0.0;
            foreach ($shiftRows as $sr) { $netDiff += $sr['diff']; }
            ok(['cashiers' => $out, 'shifts' => $shiftRows, 'net_diff' => money($netDiff)]);
        }

        // ------------------------------------------------------ استيراد الأصناف
        case 'import_parse': {
            $u = auth();
            need_manager($u);
            $name = (string)body('file_name', '');
            $b64  = (string)body('file_b64', '');
            if ($b64 === '') {
                fail('ارفع ملف الأول');
            }
            if (strpos($b64, 'base64,') !== false) {
                $b64 = substr($b64, strpos($b64, 'base64,') + 7);
            }
            $bytes = base64_decode($b64, true);
            if ($bytes === false || $bytes === '') {
                fail('تعذّر قراءة الملف');
            }
            if (strlen($bytes) > 12 * 1024 * 1024) {
                fail('الملف أكبر من ١٢ ميجا');
            }
            try {
                $rows = import_rows_from_file($name, $bytes);
            } catch (Throwable $e) {
                fail($e->getMessage());
            }
            if (count($rows) < 1) {
                fail('الملف فاضي أو مش مقروء');
            }
            $header = array_map(function ($v) { return trim((string)$v); }, $rows[0]);
            $body = array_slice($rows, 1);
            $map = guess_mapping($header);
            $clean = [];
            foreach ($body as $i => $r) {
                $r = array_map(function ($v) { return trim((string)$v); }, $r);
                $get = function ($key) use ($map, $r) {
                    $idx = $map[$key];
                    return ($idx >= 0 && isset($r[$idx])) ? $r[$idx] : '';
                };
                $name2 = $get('name');
                if ($name2 === '' && implode('', $r) === '') {
                    continue;
                }
                $retail = import_num($get('retail'));
                $issues = [];
                if ($name2 === '') {
                    $issues[] = 'اسم الصنف ناقص';
                }
                if ($retail <= 0) {
                    $issues[] = 'سعر القطاعي ناقص';
                }
                $barcode = $get('barcode');
                if ($barcode !== '') {
                    $dup = one("SELECT id, name FROM items WHERE barcode = ? AND active = 1", [$barcode]);
                    if ($dup) {
                        $issues[] = 'الباركود مستخدم في: ' . $dup['name'];
                    }
                }
                if ($name2 !== '' && one("SELECT id FROM items WHERE name = ? AND active = 1", [$name2])) {
                    $issues[] = 'الاسم موجود بالفعل';
                }
                $clean[] = [
                    'line' => $i + 2,
                    'name' => $name2,
                    'section' => $get('section'),
                    'unit' => $get('unit') ?: 'قطعة',
                    'wholesale' => import_num($get('wholesale')),
                    'half' => import_num($get('half')),
                    'retail' => $retail,
                    'qty' => import_num($get('qty')),
                    'barcode' => $barcode,
                    'code' => trim((string)$get('code')),
                    'cost' => import_num($get('cost')),
                    'weighed' => in_array(mb_strtolower(trim((string)$get('weighed'))), ['1', 'نعم', 'yes', 'y', 'true', 'كيلو', 'بالكيلو', 'بالوزن'], true),
                    'issues' => $issues,
                ];
            }
            ok(['header' => $header, 'mapping' => $map, 'rows' => $clean, 'raw' => array_slice($body, 0, 20000), 'raw_total' => count($body), 'truncated' => count($body) > 20000, 'total_rows' => count($clean)]);
        }

        case 'import_commit': {
            $u = auth();
            need_manager($u);
            $rows = array_values((array)body('rows', []));
            if (!$rows) {
                fail('مفيش سطور للحفظ');
            }
            $sections = [];
            foreach (all("SELECT id, name FROM sections WHERE active = 1") as $sc) {
                $sections[trim((string)$sc['name'])] = (int)$sc['id'];
            }
            $created = 0;
            $skipped = 0;
            $dupCodes = 0;
            $newSections = 0;
            $pdo = db();
            $pdo->beginTransaction();
            foreach ($rows as $r) {
                $nm = trim((string)($r['name'] ?? ''));
                $retail = money($r['retail'] ?? 0);
                if ($nm === '' || $retail <= 0) {
                    $skipped++;
                    continue;
                }
                if (one("SELECT id FROM items WHERE name = ? AND active = 1", [$nm])) {
                    $skipped++;
                    continue;
                }
                $code = trim((string)($r['code'] ?? ''));
                if ($code !== '' && one("SELECT id FROM items WHERE code = ? AND active = 1", [$code])) {
                    $code = '';
                    $dupCodes++;
                }
                $secName = trim((string)($r['section'] ?? ''));
                $secId = null;
                if ($secName !== '') {
                    if (!isset($sections[$secName])) {
                        q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?, NULL, 99, 1)", [$secName]);
                        $sections[$secName] = (int)$pdo->lastInsertId();
                        $newSections++;
                    }
                    $secId = $sections[$secName];
                }
                $barcode = trim((string)($r['barcode'] ?? ''));
                if ($barcode !== '' && one("SELECT id FROM items WHERE barcode = ? AND active = 1", [$barcode])) {
                    $barcode = '';
                }
                $unit = trim((string)($r['unit'] ?? '')) ?: 'قطعة';
                $weighed = !empty($r['weighed']) ? 1 : 0;
                if ($weighed) {
                    $unit = 'كيلو';
                }
                q("INSERT INTO items (name, code, barcode, section_id, unit, is_weighed, cost, price, price_wholesale, price_half, min_qty, kind, active, created_at, updated_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,0,'stock',1,?,?)",
                    [$nm, $code !== '' ? $code : null, $barcode ?: null, $secId, $unit, $weighed, money($r['cost'] ?? 0), $retail,
                     money($r['wholesale'] ?? 0), money($r['half'] ?? 0), now_iso(), now_iso()]);
                $itemId = (int)$pdo->lastInsertId();
                $qty = qty3($r['qty'] ?? 0);
                if ($qty > 0) {
                    stock_add($itemId, $qty, 'import', 'import', null, 'رصيد افتتاحي من استيراد', (int)$u['user_id']);
                }
                $created++;
            }
            $pdo->commit();
            ok(['created' => $created, 'skipped' => $skipped, 'dup_codes' => $dupCodes, 'sections' => $newSections]);
        }

        case 'botnav_save': {
            $u = auth();
            $views = (array)body('views', []);
            $allowed = ['home', 'pos', 'items', 'sections', 'stock', 'invoices', 'returns', 'settings', 'services', 'purchases', 'suppliers', 'treasury', 'import', 'reports', 'factory', 'loyalty'];
            $clean = [];
            foreach ($views as $v) {
                $v = (string)$v;
                if (in_array($v, $allowed, true) && !in_array($v, $clean, true)) {
                    $clean[] = $v;
                }
            }
            if (count($clean) < 2 || count($clean) > 4) {
                fail('اختار من ٢ لـ ٤ أيقونات للشريط السفلي');
            }
            q("UPDATE users SET botnav = ? WHERE id = ?", [json_encode($clean, JSON_UNESCAPED_UNICODE), $u['user_id']]);
            ok(['views' => $clean]);
        }

        case 'ping': {
            auth();
            ok(['server_time' => now_iso()]);
        }

        // -------------------------------------------------------------- الكتالوج
        case 'catalog': {
            $u = auth();
            $sections = all("SELECT id, name, parent_id, sort, active, color, image FROM sections WHERE active = 1 ORDER BY sort, id");
            $rows = all("SELECT i.id, i.name, i.code, i.barcode, i.section_id, i.unit, i.is_weighed,
                                i.cost, i.price, i.min_qty, i.updated_at,
                                i.expiry_date, i.image, COALESCE(i.offer_price, 0) AS offer_price,
                                COALESCE(i.kind, 'stock') AS kind, i.machine, COALESCE(i.ask_amount, 0) AS ask_amount, i.roles, COALESCE(i.show_cashier, 1) AS show_cashier,
                                COALESCE(s.qty, 0) AS qty
                         FROM items i
                         LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                         WHERE i.active = 1
                         ORDER BY i.name");
            $whMap = [];
            foreach (all("SELECT item_id, warehouse_id, qty FROM stock") as $sr) {
                $whMap[(int)$sr['item_id']][(string)(int)$sr['warehouse_id']] = qty3($sr['qty']);
            }
            $cashWh = branch_warehouse((string)($u['branch'] ?? '')) ?: default_warehouse();
            $mfgWh  = manufacturing_warehouse();
            // دفعات كل صنف: الرصيد الصالح للبيع (غير منتهي) والرصيد المنتهي منفصلين
            $bExp = [];
            $bQty = [];
            $bValid = [];
            $bExpired = [];
            $btoday = date('Y-m-d');
            foreach (all("SELECT item_id, COUNT(*) AS cnt, SUM(qty_left) AS qty,
                                 SUM(CASE WHEN expiry_date IS NOT NULL AND expiry_date <> '' AND expiry_date < ?
                                               AND COALESCE(flag,'') <> 'damage_return'
                                          THEN qty_left ELSE 0 END) AS exp_qty,
                                 SUM(CASE WHEN expiry_date IS NULL OR expiry_date = '' OR expiry_date >= ?
                                          THEN qty_left ELSE 0 END) AS valid_qty,
                                 MIN(CASE WHEN expiry_date IS NOT NULL AND expiry_date <> '' AND expiry_date >= ?
                                          THEN expiry_date ELSE NULL END) AS exp
                          FROM batches WHERE warehouse_id = ? AND qty_left > 0.0005
                          GROUP BY item_id", [$btoday, $btoday, $btoday, $cashWh]) as $br) {
                $bExp[(int)$br['item_id']] = ['exp' => (string)($br['exp'] ?? ''), 'cnt' => (int)$br['cnt']];
                $bQty[(int)$br['item_id']] = qty3($br['qty']);
                $bValid[(int)$br['item_id']] = qty3($br['valid_qty']);
                $bExpired[(int)$br['item_id']] = qty3($br['exp_qty']);
            }
            // طلبات تالف مستنية موافقة + دفعات مرتجعة من التالف
            $woPend = [];
            foreach (all("SELECT item_id, COUNT(*) AS c FROM writeoff_requests WHERE status = 'pending' GROUP BY item_id") as $wr) {
                $woPend[(int)$wr['item_id']] = (int)$wr['c'];
            }
            $woFlag = [];
            foreach (all("SELECT DISTINCT item_id FROM batches WHERE COALESCE(flag,'') = 'damage_return' AND qty_left > 0.0005") as $wr) {
                $woFlag[(int)$wr['item_id']] = true;
            }
            // قطع مرتجعة من التالف بخصم المدير — سعرها بيتطبق على القطعة دي بس
            $pieces = [];
            foreach (all("SELECT id, item_id, price, note, COALESCE(barcode,'') AS barcode FROM damage_returns WHERE status = 'available' ORDER BY id") as $pr) {
                $pieces[(int)$pr['item_id']][] = ['id' => (int)$pr['id'], 'price' => money($pr['price']),
                    'note' => (string)($pr['note'] ?? ''), 'barcode' => (string)($pr['barcode'] ?? '')];
            }
            $items = [];
            foreach ($rows as $r) {
                if (!is_manager($u) && (int)$r['show_cashier'] !== 1) {
                    continue;
                }
                $roles = trim((string)($r['roles'] ?? ''));
                if ($roles !== '' && !is_manager($u)) {
                    $allowed = array_map('trim', explode(',', $roles));
                    if (!in_array($u['role'], $allowed, true)) {
                        continue;
                    }
                }
                $items[] = [
                    'id'         => (int)$r['id'],
                    'name'       => $r['name'],
                    'code'       => $r['code'],
                    'barcode'    => $r['barcode'],
                    'section_id' => (int)$r['section_id'],
                    'unit'       => $r['unit'],
                    'weighed'    => (int)$r['is_weighed'] === 1,
                    'price'      => money($r['price']),
                    'cost'       => is_manager($u) ? money($r['cost']) : null,
                    'min_qty'    => qty3($r['min_qty']),
                    'qty'        => qty3($whMap[(int)$r['id']][(string)$cashWh] ?? 0),
                    'qty_mfg'    => qty3($whMap[(int)$r['id']][(string)$mfgWh] ?? 0),
                    'qty_all'    => $whMap[(int)$r['id']] ?? [],
                    'kind'       => $r['kind'] === 'service' ? 'service' : 'stock',
                    'machine'    => $r['machine'] ?: null,
                    'ask_amount' => (int)$r['ask_amount'] === 1,
                    'roles'      => $r['roles'] ?: '',
                    'show_cashier' => (int)$r['show_cashier'] === 1,
                    'updated_at' => $r['updated_at'],
                    'expiry_date' => ($r['expiry_date'] ?? '') ?: null,
                    'batch_expiry' => ($bExp[(int)$r['id']]['exp'] ?? '') ?: null,
                    'batch_count' => $bExp[(int)$r['id']]['cnt'] ?? 0,
                    'batch_qty' => $bQty[(int)$r['id']] ?? 0,
                    'batch_valid_qty' => $bValid[(int)$r['id']] ?? 0,
                    'batch_expired_qty' => $bExpired[(int)$r['id']] ?? 0,
                    'wo_pending' => $woPend[(int)$r['id']] ?? 0,
                    'wo_flag' => !empty($woFlag[(int)$r['id']]),
                    'pieces' => $pieces[(int)$r['id']] ?? [],
                    'piece_count' => count($pieces[(int)$r['id']] ?? []),
                    'image'      => ($r['image'] ?? '') ?: null,
                    'offer_price' => money($r['offer_price'] ?? 0),
                ];
            }
            ok([
                'sections'    => array_map(function ($s) {
                    return [
                        'id' => (int)$s['id'], 'name' => $s['name'],
                        'parent_id' => $s['parent_id'] === null ? null : (int)$s['parent_id'],
                        'sort' => (int)$s['sort'],
                        'color' => $s['color'] ?: null,
                        'image' => ($s['image'] ?? '') ?: null,
                    ];
                }, $sections),
                'items'       => $items,
                'warehouses'  => warehouses_all(),
                'units'       => all("SELECT id, item_id, name, factor, price, barcode FROM item_units WHERE active = 1 ORDER BY item_id, factor"),
                'branches'    => array_values(array_unique(array_filter(array_map(function ($w) {
                    return (string)($w['branch'] ?? '');
                }, warehouses_all())))),
                'machines'    => machines_all(),
                'pay_methods' => pay_methods_all(),
                'server_time' => now_iso(),
            ]);
        }

        // ----------------------------------------------------------------- البيع
        case 'sale': {
            $u    = auth();
            need_perm($u, 'sell');
            $uuid = trim((string)body('uuid', ''));
            if ($uuid === '') {
                fail('معرّف العملية مطلوب');
            }
            $dup = one("SELECT id FROM invoices WHERE uuid = ?", [$uuid]);
            if ($dup) {
                ok(['invoice' => invoice_full((int)$dup['id']), 'duplicate' => true]);
            }
            $heldDup = one("SELECT * FROM held_invoices WHERE uuid = ?", [$uuid]);
            if ($heldDup) {
                ok(['held' => true, 'held_id' => (int)$heldDup['id'], 'duplicate' => true,
                    'reason' => (string)$heldDup['reason'], 'status' => (string)$heldDup['status']]);
            }
            // فاتورة جاية من جهاز أوفلاين: لو سعر أي صنف اتغير، بتتحجز للمراجعة ومش بتلمس المخزون ولا التقارير
            $linesIn0 = (array)body('lines', []);
            $priceNotes = [];
            foreach ($linesIn0 as $l) {
                $cp = (float)($l['client_price'] ?? 0);
                if ($cp <= 0) { continue; }
                $itemRow = one("SELECT id, name, price, COALESCE(kind,'stock') AS kind FROM items WHERE id = ?", [(int)($l['item_id'] ?? 0)]);
                if (!$itemRow) { continue; }
                // خدمات المدفوعات: الكاشير بيكتب المبلغ بنفسه، فمفيش سعر ثابت يتقارن بيه
                if ((string)$itemRow['kind'] === 'service') { continue; }
                $unitId = (int)($l['unit_id'] ?? 0);
                $nowPrice = (float)$itemRow['price'];
                if ($unitId) {
                    $uRow = one("SELECT price, factor FROM item_units WHERE id = ? AND item_id = ?", [$unitId, (int)$itemRow['id']]);
                    if ($uRow) { $nowPrice = (float)$uRow['price'] > 0 ? (float)$uRow['price'] : (float)$itemRow['price'] * (float)$uRow['factor']; }
                }
                if (abs($cp - $nowPrice) > 0.009) {
                    $priceNotes[] = $itemRow['name'] . ': ' . money($cp) . ' → ' . money($nowPrice);
                }
            }
            if ($priceNotes) {
                $holdPayload = [
                    'lines' => $linesIn0, 'discount' => (float)body('discount', 0),
                    'payments' => (array)body('payments', []), 'phone' => (string)body('phone', ''),
                    'points_used' => (float)body('points_used', 0), 'device' => (string)body('device', ''),
                    'note' => (string)body('note', ''), 'uuid' => $uuid, 'kind' => 'sale',
                    'force' => (bool)body('force', false),
                ];
                q("INSERT INTO held_invoices (uuid, device, user_id, phone, total, reason, payload, status, created_at)
                   VALUES (?,?,?,?,?,?,?, 'pending', ?)",
                    [$uuid, (string)body('device', ''), (int)$u['user_id'], (string)body('phone', ''),
                     money(body('total', 0)), 'السعر اتغير بعد ما الفاتورة اتسجلت: ' . implode(' · ', array_slice($priceNotes, 0, 6)),
                     json_encode($holdPayload, JSON_UNESCAPED_UNICODE), now_iso()]);
                $heldId = (int)db()->lastInsertId();
                audit_add($u, 'admin', 'فاتورة محجوزة للمراجعة', 'held_invoice', $heldId, money(body('total', 0)),
                    'سعر متغير — ' . implode(' · ', array_slice($priceNotes, 0, 3)));
                ok(['held' => true, 'held_id' => $heldId, 'reason' => 'السعر اتغير بعد ما الفاتورة اتسجلت',
                    'detail' => $priceNotes]);
            }

            $res = create_sale($u, [
                'lines'      => (array)body('lines', []),
                'offline_at' => (string)body('offline_at', ''),
                'discount'   => (float)body('discount', 0),
                'payments'   => (array)body('payments', []),
                'phone'      => (string)body('phone', ''),
                'points_used' => (float)body('points_used', 0),
                'device'     => (string)body('device', ''),
                'note'       => (string)body('note', ''),
                'uuid'       => $uuid,
                'force'      => (bool)body('force', false),
                'kind'       => 'sale',
            ]);
            ok($res);
        }

        // --------------------------------------- مراجعة المدير (فواتير محجوزة)
        case 'review_list': {
            $u = auth();
            need_manager($u);
            $rows = all("SELECT h.id, h.uuid, h.device, h.phone, h.total, h.reason, h.status, h.created_at, h.note,
                                u.name AS cashier
                         FROM held_invoices h LEFT JOIN users u ON u.id = h.user_id
                         WHERE h.status = 'pending' ORDER BY h.id DESC LIMIT 200");
            foreach ($rows as $i => $r) {
                $rows[$i]['lines'] = json_decode((string)val("SELECT payload FROM held_invoices WHERE id = ?", [(int)$r['id']], '{}'), true)['lines'] ?? [];
            }
            ok(['invoices' => $rows, 'count' => count($rows)]);
        }

        case 'review_count': {
            $u = auth();
            need_manager($u);
            ok(['count' => (int)val("SELECT COUNT(*) FROM held_invoices WHERE status = 'pending'", [], 0)]);
        }

        case 'review_decide': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $action = (string)body('action', '');
            $note = trim((string)body('note', ''));
            if (!in_array($action, ['approve', 'reject'], true)) { fail('قرار غير معروف'); }
            $h = one("SELECT * FROM held_invoices WHERE id = ?", [$id]);
            if (!$h) { fail('الفاتورة المحجوزة غير موجودة', 404); }
            if ((string)$h['status'] !== 'pending') { fail('الفاتورة دي اتحسمت خلاص'); }
            if ($action === 'reject') {
                q("UPDATE held_invoices SET status = 'rejected', note = ?, decided_at = ?, decided_by = ? WHERE id = ?",
                    [$note, now_iso(), (int)$u['user_id'], $id]);
                audit_add($u, 'admin', 'رفض فاتورة محجوزة', 'held_invoice', $id, (float)$h['total'],
                    'فاتورة الجهاز ' . (string)$h['device'] . ($note !== '' ? ' — السبب: ' . $note : ''));
                ok(['status' => 'rejected']);
            }
            $payload = json_decode((string)$h['payload'], true) ?: [];
            // تعديل المدير للفاتورة قبل الاعتماد (كميات/أسعار/خصم)
            $edits = (array)body('lines', []);
            if ($edits) {
                foreach ($payload['lines'] as $i => $l) {
                    foreach ($edits as $e) {
                        if ((int)($e['item_id'] ?? 0) === (int)$l['item_id']) {
                            if (isset($e['qty'])) { $payload['lines'][$i]['qty'] = (float)$e['qty']; }
                            if (isset($e['price'])) { $payload['lines'][$i]['price'] = (float)$e['price']; }
                            unset($payload['lines'][$i]['client_price']);
                        }
                    }
                }
                if (isset($payload['discount']) && body('discount') !== null) { $payload['discount'] = (float)body('discount', 0); }
            }
            foreach ($payload['lines'] as $i => $l) { unset($payload['lines'][$i]['client_price']); }
            $payload['force'] = true;
            $res = create_sale($u, $payload);
            q("UPDATE held_invoices SET status = 'approved', note = ?, decided_at = ?, decided_by = ?, invoice_id = ? WHERE id = ?",
                [$note, now_iso(), (int)$u['user_id'], (int)$res['invoice']['id'], $id]);
            q("UPDATE invoices SET review_state = 'approved', flag_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                [(string)$h['reason'], (int)$u['user_id'], now_iso(), (int)$res['invoice']['id']]);
            audit_add($u, 'admin', 'اعتماد فاتورة محجوزة', 'held_invoice', $id, (float)$res['invoice']['total'],
                'فاتورة رقم ' . (int)$res['invoice']['no'] . ' — ' . (string)$h['reason'] . ($note !== '' ? ' — ملاحظة: ' . $note : ''));
            ok(['status' => 'approved', 'invoice' => $res['invoice']]);
        }

        // -------------------------------------------------------------- المرتجع
        case 'return_invoice': {
            $u     = auth();
            acc_assert_open(now_iso());
            need_perm($u, 'return');
            $invId = (int)body('invoice_id', 0);
            $lines = (array)body('lines', []);          // [{line_id, qty}]
            $newLines = (array)body('new_lines', []);   // استبدال: أصناف جديدة
            if (!$invId || !$lines) {
                fail('اختر الأصناف المرتجعة');
            }
            ok(do_return($u, $invId, $lines, $newLines, (string)body('reason', '')));
        }

        // -------------------------------------------------------------- الفواتير
        case 'invoices': {
            $u     = auth();
            $from  = (string)body('from', date('Y-m-d') . ' 00:00:00');
            $to    = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $q     = trim((string)body('q', ''));
            $limit = min(200, max(10, (int)body('limit', 60)));
            $br = branch_scope($u);
            $sql = "SELECT i.id, i.no, i.kind, i.device, i.total, i.discount, i.created_at, COALESCE(i.branch,'') AS branch,
                           i.pay_cash, i.pay_visa, i.pay_fawry, i.pay_makseb, i.customer_phone,
                           u.name AS cashier,
                           (SELECT COUNT(*) FROM invoice_lines l WHERE l.invoice_id = i.id) AS lines_count,
                           (SELECT COALESCE(SUM(l.qty),0) FROM invoice_lines l WHERE l.invoice_id = i.id) AS qty_sum
                    FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                    WHERE i.created_at >= ? AND i.created_at <= ?";
            $params = [$from, $to];
            $bw = branch_where($br, 'i.branch');
            if ($bw[0] !== '') {
                $sql .= $bw[0];
                $params = array_merge($params, $bw[1]);
            }
            if ($q !== '') {
                $sql .= " AND (i.no = ? OR i.customer_phone LIKE ?)";
                $params[] = (int)$q;
                $params[] = '%' . $q . '%';
            }
            $sql .= " ORDER BY i.id DESC LIMIT $limit";
            $rows = all($sql, $params);
            $tot = 0.0;
            foreach ($rows as &$r) {
                $r['id']        = (int)$r['id'];
                $r['no']        = (int)$r['no'];
                $r['total']     = money($r['total']);
                $r['discount']  = money($r['discount']);
                $r['qty_sum']   = qty3($r['qty_sum']);
                if ($r['kind'] === 'sale') {
                    $tot += $r['total'];
                } else {
                    $tot -= $r['total'];
                }
            }
            unset($r);
            ok(['invoices' => $rows, 'net_total' => money($tot)]);
        }

        case 'invoice': {
            auth();
            $id = (int)body('id', 0);
            $inv = invoice_full($id);
            if (!$inv) {
                fail('الفاتورة غير موجودة', 404);
            }
            ok(['invoice' => $inv]);
        }

        // ---------------------------------------------------------------- الأصناف
        case 'item_save': {
            $u = auth();
            need_perm($u, 'items');
            $id    = (int)body('id', 0);
            $name  = trim((string)body('name', ''));
            if ($name === '') {
                fail('اسم الصنف مطلوب');
            }
            $barcode = trim((string)body('barcode', ''));
            if ($barcode !== '') {
                $dupItem = one("SELECT id, name FROM items WHERE barcode = ? AND id <> ? AND active = 1", [$barcode, $id]);
                if ($dupItem) {
                    fail('الباركود ده مسجل بالفعل على الصنف: ' . $dupItem['name']);
                }
            }
            $data = [
                'name'       => $name,
                'code'       => trim((string)body('code', '')) ?: null,
                'barcode'    => $barcode ?: null,
                'section_id' => (int)body('section_id', 0) ?: null,
                'unit'       => (string)body('unit', 'قطعة'),
                'is_weighed' => body('weighed', false) ? 1 : 0,
                'cost'       => money(body('cost', 0)),
                'price'      => money(body('price', 0)),
                'min_qty'    => qty3(body('min_qty', 0)),
                'kind'       => in_array(body('kind', 'stock'), ['service', 'raw'], true) ? body('kind') : 'stock',
                'roles'      => (string)body('roles', ''),
                'show_cashier' => body('show_cashier', true) ? 1 : 0,
                'machine'    => body('machine', '') ?: null,
                'ask_amount' => body('ask_amount', false) ? 1 : 0,
                'expiry_date' => (string)body('expiry_date', '') ?: null,
                'image'      => (string)body('image', '') ?: null,
                'offer_price' => money(body('offer_price', 0)),
                'active'     => 1,
                'updated_at' => now_iso(),
            ];
            if ($data['is_weighed']) {
                $data['unit'] = 'كيلو';
            }
            $before = $id > 0 ? one("SELECT name, cost, price, min_qty, active FROM items WHERE id = ?", [$id]) : null;
            if ($id > 0) {
                q("UPDATE items SET name=?, code=?, barcode=?, section_id=?, unit=?, is_weighed=?, cost=?, price=?, min_qty=?, kind=?, machine=?, ask_amount=?, roles=?, show_cashier=?, expiry_date=?, image=?, offer_price=?, updated_at=? WHERE id=?",
                    [$data['name'], $data['code'], $data['barcode'], $data['section_id'], $data['unit'], $data['is_weighed'],
                     $data['cost'], $data['price'], $data['min_qty'], $data['kind'], $data['machine'], $data['ask_amount'], $data['roles'], $data['show_cashier'], $data['expiry_date'], $data['image'], $data['offer_price'], $data['updated_at'], $id]);
                $newId = $id;
            } else {
                $data['created_at'] = now_iso();
                q("INSERT INTO items (name, code, barcode, section_id, unit, is_weighed, cost, price, min_qty, kind, machine, ask_amount, roles, show_cashier, expiry_date, image, offer_price, active, created_at, updated_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    [$data['name'], $data['code'], $data['barcode'], $data['section_id'], $data['unit'], $data['is_weighed'],
                     $data['cost'], $data['price'], $data['min_qty'], $data['kind'], $data['machine'], $data['ask_amount'], $data['roles'], $data['show_cashier'], $data['expiry_date'], $data['image'], $data['offer_price'], 1, $data['created_at'], $data['updated_at']]);
                $newId = (int)db()->lastInsertId();
                $open = body('opening_qty', null);
                if ($open !== null && (float)$open != 0.0) {
                    stock_add($newId, qty3($open), 'opening', 'item', $newId, 'رصيد افتتاحي', (int)$u['user_id']);
                }
            }
            // سجل المراجعة: مين أضاف الصنف أو غيّر سعره
            if ($before) {
                $diffs = [];
                if (abs((float)$before['price'] - (float)$data['price']) > 0.001) {
                    $diffs[] = 'سعر البيع: ' . money((float)$before['price']) . ' → ' . money((float)$data['price']);
                }
                if (abs((float)$before['cost'] - (float)$data['cost']) > 0.001) {
                    $diffs[] = 'سعر التكلفة: ' . money((float)$before['cost']) . ' → ' . money((float)$data['cost']);
                }
                if (abs((float)$before['min_qty'] - (float)$data['min_qty']) > 0.001) {
                    $diffs[] = 'حد الطلب: ' . qty3($before['min_qty']) . ' → ' . qty3($data['min_qty']);
                }
                if ((string)$before['name'] !== (string)$data['name']) {
                    $diffs[] = 'الاسم: ' . $before['name'] . ' → ' . $data['name'];
                }
                audit_add($u, 'admin', 'تعديل صنف', 'item', $newId, (float)$data['price'],
                    $data['name'] . ($diffs ? ' — ' . implode(' · ', $diffs) : ''));
            } else {
                audit_add($u, 'admin', 'إضافة صنف', 'item', $newId, (float)$data['price'],
                    $data['name'] . ' — سعر البيع ' . money((float)$data['price']) . ' · التكلفة ' . money((float)$data['cost']));
            }
            ok(['id' => $newId]);
        }

        case 'item_delete': {
            $u = auth();
            need_perm($u, 'items');
            $id = (int)body('id', 0);
            q("UPDATE items SET active = 0, updated_at = ? WHERE id = ?", [now_iso(), $id]);
            ok();
        }

        // ---------------------------------------------------------------- الأقسام
        case 'section_save': {
            $u = auth();
            need_perm($u, 'items');
            $id   = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            if ($name === '') {
                fail('اسم القسم مطلوب');
            }
            $parent = (int)body('parent_id', 0) ?: null;
            $sort   = (int)body('sort', 0);
            $color  = trim((string)body('color', ''));
            if ($color !== '' && !preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
                fail('اللون لازم يكون بصيغة #RRGGBB');
            }
            $color = $color === '' ? null : strtolower($color);
            if ($id > 0) {
                q("UPDATE sections SET name = ?, parent_id = ?, sort = ?, color = ? WHERE id = ?", [$name, $parent, $sort, $color, $id]);
                ok(['id' => $id, 'color' => $color]);
            }
            q("INSERT INTO sections (name, parent_id, sort, active, color) VALUES (?,?,?,1,?)", [$name, $parent, $sort, $color]);
            ok(['id' => (int)db()->lastInsertId()]);
        }

        case 'section_delete': {
            $u = auth();
            need_perm($u, 'items');
            $id = (int)body('id', 0);
            $cnt = (int)val("SELECT COUNT(*) FROM items WHERE section_id = ? AND active = 1", [$id], 0);
            $sub = (int)val("SELECT COUNT(*) FROM sections WHERE parent_id = ? AND active = 1", [$id], 0);
            if ($cnt > 0 || $sub > 0) {
                fail('القسم فيه أصناف أو أقسام فرعية — انقلهم الأول');
            }
            q("UPDATE sections SET active = 0 WHERE id = ?", [$id]);
            ok();
        }

        // ---------------------------------------------------------------- المخزون
        case 'stock_receive': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $qty    = qty3(body('qty', 0));
            $cost   = money(body('cost', 0));
            if (!$itemId || $qty <= 0) {
                fail('اختر الصنف والكمية');
            }
            $item = one("SELECT * FROM items WHERE id = ?", [$itemId]);
            if (!$item) {
                fail('الصنف غير موجود', 404);
            }
            $wh = (int)body('warehouse_id', 0) ?: default_warehouse();
            db()->beginTransaction();
            stock_add($itemId, $qty, 'receive', 'manual', null, (string)body('note', 'استلام بضاعة'), (int)$u['user_id'], $wh);
            if ($cost > 0) {
                q("UPDATE items SET cost = ?, updated_at = ? WHERE id = ?", [$cost, now_iso(), $itemId]);
            }
            db()->commit();
            ok(['qty' => stock_qty($itemId, $wh), 'warehouse_id' => $wh]);
        }

        case 'stock_damage': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $qty = qty3(body('qty', 0));
            $reason = trim((string)body('reason', 'تالف'));
            $wh = (int)body('warehouse_id', 0) ?: default_warehouse();
            $batchId = (int)body('batch_id', 0);
            if (!$itemId || $qty <= 0) {
                fail('حدد الصنف والكمية التالفة');
            }
            $avail = stock_qty($itemId, $wh);
            if ($qty > $avail + 0.0005) {
                fail('الرصيد المتاح ' . qty3($avail) . ' بس');
            }
            db()->beginTransaction();
            // التالف بيخرج من الدفعة (الأقرب انتهاءً أو اللي المستخدم اختارها) — الخسارة على قسم الصنف
            $batchNote = '';
            $usedFromBatch = batch_writeoff($itemId, $qty, $wh, $batchId ?: null);
            if ($usedFromBatch > 0) {
                $bRow = $batchId ? one("SELECT expiry_date FROM batches WHERE id = ?", [$batchId])
                                 : (($tmp = batch_rows($itemId, $wh)) ? $tmp[0] : null);
                $bExp = (string)($bRow['expiry_date'] ?? '');
                $batchNote = ' — دفعة' . ($bExp !== '' ? ' صلاحية ' . $bExp : '');
            }
            stock_add($itemId, -1 * $qty, 'damage', 'manual', null, 'تالف: ' . ($reason ?: 'بدون سبب') . $batchNote, (int)$u['user_id'], $wh);
            db()->commit();
            ok(['qty' => stock_qty($itemId, $wh), 'batch_qty' => $usedFromBatch]);
        }

        case 'expiry_report': {
            $u = auth();
            need_perm($u, 'reports');
            $days = (int)body('days', 30);
            $today = date('Y-m-d');
            $expired = [];
            $expiring = [];
            // الأساس دفعات الإنتاج (كل دفعة بتاريخها) — والباقي أصناف بتاريخ صلاحية بدون دفعات
            $seenItems = [];
            foreach (all("SELECT b.item_id, b.qty_left, b.cost AS bcost, COALESCE(b.expiry_date,'') AS exp,
                                 COALESCE(i.name,'') AS name, COALESCE(i.cost,0) AS icost,
                                 COALESCE(p.no,'') AS prod_no
                          FROM batches b
                          JOIN items i ON i.id = b.item_id
                          LEFT JOIN productions p ON p.id = b.production_id
                          WHERE b.qty_left > 0.0005 AND b.expiry_date IS NOT NULL AND b.expiry_date <> ''
                          ORDER BY b.expiry_date") as $r) {
                $seenItems[(int)$r['item_id']] = true;
                $d = substr((string)$r['exp'], 0, 10);
                $left = (int)floor((strtotime($d) - strtotime($today)) / 86400);
                $cost = (float)$r['bcost'] > 0 ? (float)$r['bcost'] : (float)$r['icost'];
                $row = ['name' => $r['name'], 'expiry' => $d, 'days_left' => $left,
                    'qty' => qty3($r['qty_left']), 'value' => money((float)$r['qty_left'] * $cost),
                    'batch' => true, 'production_no' => (string)$r['prod_no']];
                if ($left < 0) { $expired[] = $row; }
                elseif ($left <= $days) { $expiring[] = $row; }
            }
            foreach (all("SELECT i.id, i.name, i.expiry_date, i.cost, COALESCE(st.qty,0) AS qty
                          FROM items i
                          LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) st ON st.item_id = i.id
                          WHERE i.active = 1 AND i.expiry_date IS NOT NULL AND i.expiry_date <> '' AND COALESCE(st.qty,0) > 0
                          ORDER BY i.expiry_date") as $r) {
                if (isset($seenItems[(int)$r['id']])) { continue; }
                $d = substr((string)$r['expiry_date'], 0, 10);
                $left = (int)floor((strtotime($d) - strtotime($today)) / 86400);
                $row = ['name' => $r['name'], 'expiry' => $d, 'days_left' => $left,
                    'qty' => qty3($r['qty']), 'value' => money((float)$r['qty'] * (float)$r['cost']),
                    'batch' => false, 'production_no' => ''];
                if ($left < 0) { $expired[] = $row; }
                elseif ($left <= $days) { $expiring[] = $row; }
            }
            $damaged = [];
            foreach (all("SELECT m.created_at, m.qty, m.note, COALESCE(i.name,'') AS item, COALESCE(i.cost,0) AS cost,
                                 COALESCE(s.name,'') AS sec, COALESCE(u.name,'') AS user_name,
                                 COALESCE(w.origin,'') AS origin, COALESCE(sp.name,'') AS supplier
                          FROM stock_moves m LEFT JOIN items i ON i.id = m.item_id
                          LEFT JOIN sections s ON s.id = i.section_id
                          LEFT JOIN users u ON u.id = m.user_id
                          LEFT JOIN writeoff_requests w ON w.id = m.ref_id AND m.ref_type = 'writeoff'
                          LEFT JOIN suppliers sp ON sp.id = w.supplier_id
                          WHERE m.kind = 'damage' ORDER BY m.id DESC LIMIT 100") as $r) {
                $damaged[] = ['item' => $r['item'], 'qty' => qty3(abs((float)$r['qty'])), 'note' => (string)$r['note'],
                    'section' => (string)$r['sec'],
                    'party' => ($r['origin'] === 'supplier') ? ('مورد: ' . ($r['supplier'] !== '' ? $r['supplier'] : '—')) : 'التصنيع',
                    'value' => money(abs((float)$r['qty']) * (float)$r['cost']),
                    'at' => $r['created_at'], 'user' => $r['user_name']];
            }
            ok(['expired' => $expired, 'expiring' => $expiring, 'damaged' => $damaged, 'days' => $days]);
        }

        case 'purchase_get_full': {
            $u = auth();
            need_perm($u, 'purchases');
            $id = (int)body('id', 0);
            $p = one("SELECT p.*, COALESCE(s.name,'') AS supplier FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?", [$id]);
            if (!$p) {
                fail('الفاتورة غير موجودة', 404);
            }
            $lines = [];
            foreach (all("SELECT * FROM purchase_lines WHERE purchase_id = ?", [$id]) as $l) {
                $lines[] = ['id' => (int)$l['id'], 'name' => $l['name'], 'qty' => qty3($l['qty']),
                    'returned' => qty3($l['returned'] ?? 0), 'cost' => money($l['cost']), 'total' => money($l['total'])];
            }
            ok(['purchase' => ['id' => (int)$p['id'], 'no' => (int)$p['no'], 'supplier' => $p['supplier'],
                'total' => money($p['total']), 'paid' => money($p['paid']), 'pdate' => $p['pdate'],
                'due_date' => (string)($p['due_date'] ?? '')], 'lines' => $lines]);
        }

        case 'purchase_return': {
            $u = auth();
            need_perm($u, 'purchases');
            acc_assert_open(now_iso());
            $id = (int)body('purchase_id', 0);
            $lines = array_values((array)body('lines', []));
            $reason = trim((string)body('reason', 'مرتجع مشتريات'));
            $p = one("SELECT * FROM purchases WHERE id = ?", [$id]);
            if (!$p) {
                fail('فاتورة الشراء غير موجودة', 404);
            }
            $pdo = db();
            $pdo->beginTransaction();
            $total = 0.0;
            foreach ($lines as $l) {
                $lid = (int)($l['line_id'] ?? 0);
                $qty = qty3($l['qty'] ?? 0);
                if (!$lid || $qty <= 0) {
                    continue;
                }
                $pl = one("SELECT * FROM purchase_lines WHERE id = ? AND purchase_id = ?", [$lid, $id]);
                if (!$pl) {
                    continue;
                }
                $remain = (float)$pl['qty'] - (float)($pl['returned'] ?? 0);
                if ($qty > $remain + 0.0005) {
                    fail('الكمية المرتجعة أكبر من المتبقي في ' . $pl['name']);
                }
                $val = money($qty * (float)$pl['cost']);
                $total += $val;
                q("UPDATE purchase_lines SET returned = returned + ? WHERE id = ?", [$qty, $lid]);
                if ((int)$pl['item_id']) {
                    stock_add((int)$pl['item_id'], -1 * $qty, 'purchase_return', 'purchase', $id,
                        'مرتجع مشتريات رقم ' . $p['no'], (int)$u['user_id']);
                }
            }
            if ($total <= 0) {
                $pdo->rollBack();
                fail('مفيش كميات مرتجعة');
            }
            q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at)
               VALUES (?,?,?,?,?,?,?,?)",
                [(int)$p['supplier_id'], 'return', -1 * $total, 'purchase', $id, 'مرتجع مشتريات رقم ' . $p['no'] . ' — ' . $reason, (int)$u['user_id'], now_iso()]);
            $pdo->commit();
            ok(['total' => money($total)]);
        }

        case 'stock_adjust': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $target = qty3(body('qty', 0));
            $reason = (string)body('reason', 'جرد');
            if (!$itemId) {
                fail('اختر الصنف');
            }
            $wh   = (int)body('warehouse_id', 0) ?: default_warehouse();
            $cur  = stock_qty($itemId, $wh);
            $diff = qty3($target - $cur);
            if (abs($diff) < 0.0005) {
                ok(['qty' => $cur, 'diff' => 0]);
            }
            db()->beginTransaction();
            stock_add($itemId, $diff, 'adjust', 'manual', null, $reason, (int)$u['user_id'], $wh);
            db()->commit();
            ok(['qty' => stock_qty($itemId, $wh), 'diff' => $diff]);
        }

        case 'stock_transfer': {
            $u = auth();
            need_perm($u, 'stock');
            $itemId = (int)body('item_id', 0);
            $qty    = qty3(body('qty', 0));
            $from   = (int)body('from_wh', 0) ?: default_warehouse();
            $to     = (int)body('to_wh', 0) ?: manufacturing_warehouse();
            if (!$itemId || $qty <= 0) {
                fail('اختر الصنف والكمية');
            }
            if ($from === $to) {
                fail('اختار مخزنين مختلفين');
            }
            $avail = stock_qty($itemId, $from);
            if ($qty > $avail + 0.0005) {
                fail('الرصيد في المخزن المصروف منه ' . qty3($avail) . ' بس');
            }
            $fromName = (string)val("SELECT name FROM warehouses WHERE id = ?", [$from], '');
            $toName   = (string)val("SELECT name FROM warehouses WHERE id = ?", [$to], '');
            $pdo = db();
            $pdo->beginTransaction();
            stock_add($itemId, -1 * $qty, 'transfer', 'manual', null, 'تحويل إلى ' . $toName, (int)$u['user_id'], $from);
            stock_add($itemId, $qty, 'transfer', 'manual', null, 'تحويل من ' . $fromName, (int)$u['user_id'], $to);
            $pdo->commit();
            ok(['from_qty' => stock_qty($itemId, $from), 'to_qty' => stock_qty($itemId, $to)]);
        }

        // ------------------------------------------------------------------ الجرد
        case 'stocktake_list': {
            $u = auth();
            need_perm($u, 'stock');
            $rows = all("SELECT s.id, s.no, s.warehouse_id, s.note, s.status, s.created_at, s.closed_at,
                                COALESCE(w.name,'') AS warehouse, COALESCE(us.name,'') AS user_name,
                                (SELECT COUNT(*) FROM stocktake_lines l WHERE l.session_id = s.id) AS lines_count,
                                (SELECT COUNT(*) FROM stocktake_lines l WHERE l.session_id = s.id AND ABS(l.counted_qty - l.system_qty) > 0.0005) AS diff_count,
                                (SELECT COALESCE(SUM((l.counted_qty - l.system_qty) * COALESCE(i.cost,0)),0)
                                   FROM stocktake_lines l LEFT JOIN items i ON i.id = l.item_id
                                  WHERE l.session_id = s.id) AS diff_value
                         FROM stocktake_sessions s
                         LEFT JOIN warehouses w ON w.id = s.warehouse_id
                         LEFT JOIN users us ON us.id = s.user_id
                         WHERE (? = '' OR COALESCE(w.branch,'') = ?)
                         ORDER BY s.id DESC LIMIT 100", [branch_scope($u), branch_scope($u)]);
            ok(['sessions' => $rows]);
        }

        case 'stocktake_new': {
            $u = auth();
            need_perm($u, 'stock');
            $wh   = (int)body('warehouse_id', 0) ?: default_warehouse();
            $note = trim((string)body('note', ''));
            $no = next_no_from('stocktake_seq', 3000);
            q("INSERT INTO stocktake_sessions (no, warehouse_id, note, status, user_id, created_at) VALUES (?,?,?,'open',?,?)",
                [$no, $wh, $note, (int)$u['user_id'], now_iso()]);
            ok(['id' => (int)db()->lastInsertId(), 'no' => $no]);
        }

        case 'stocktake_get': {
            $u = auth();
            need_perm($u, 'stock');
            $id = (int)body('id', 0);
            $s = one("SELECT s.*, COALESCE(w.name,'') AS warehouse, COALESCE(us.name,'') AS user_name,
                             COALESCE(cb.name,'') AS closed_by_name
                      FROM stocktake_sessions s
                      LEFT JOIN warehouses w ON w.id = s.warehouse_id
                      LEFT JOIN users us ON us.id = s.user_id
                      LEFT JOIN users cb ON cb.id = s.closed_by
                      WHERE s.id = ?", [$id]);
            if (!$s) {
                fail('جلسة الجرد مش موجودة');
            }
            $lines = all("SELECT l.id, l.item_id, l.system_qty, l.counted_qty, l.note, l.counted_at, l.applied,
                                 i.name, i.barcode, i.unit, i.is_weighed AS weighed, COALESCE(i.cost,0) AS cost
                          FROM stocktake_lines l LEFT JOIN items i ON i.id = l.item_id
                          WHERE l.session_id = ? ORDER BY l.id", [$id]);
            ok(['session' => $s, 'lines' => $lines]);
        }

        case 'stocktake_count': {
            $u = auth();
            need_perm($u, 'stock');
            $sid = (int)body('session_id', 0);
            $s = one("SELECT * FROM stocktake_sessions WHERE id = ?", [$sid]);
            if (!$s) {
                fail('جلسة الجرد مش موجودة');
            }
            if ((string)$s['status'] !== 'open') {
                fail('الجلسة دي معتمدة ومقفولة');
            }
            $barcode = trim((string)body('barcode', ''));
            $itemId  = (int)body('item_id', 0);
            $it = null;
            if ($barcode !== '') {
                $it = one("SELECT * FROM items WHERE barcode = ?", [$barcode]);
            } elseif ($itemId) {
                $it = one("SELECT * FROM items WHERE id = ?", [$itemId]);
            }
            if (!$it) {
                fail('الصنف مش موجود — راجع الباركود');
            }
            if ((string)($it['kind'] ?? 'stock') === 'service') {
                fail('ده صنف خدمة، ملهوش مخزون');
            }
            $qtyRaw = body('qty', null);
            $add    = ((int)body('add', 0)) === 1;
            $wh     = (int)$s['warehouse_id'];
            $line = one("SELECT * FROM stocktake_lines WHERE session_id = ? AND item_id = ?", [$sid, (int)$it['id']]);
            if (!$line) {
                $sys = stock_qty((int)$it['id'], $wh);
                $cnt = ($qtyRaw === null || $qtyRaw === '') ? 1.0 : qty3($qtyRaw);
                q("INSERT INTO stocktake_lines (session_id, item_id, system_qty, counted_qty, counted_at, counted_by) VALUES (?,?,?,?,?,?)",
                    [$sid, (int)$it['id'], $sys, $cnt, now_iso(), (int)$u['user_id']]);
                $line = one("SELECT * FROM stocktake_lines WHERE session_id = ? AND item_id = ?", [$sid, (int)$it['id']]);
            } else {
                if ($qtyRaw === null || $qtyRaw === '') {
                    $new = qty3((float)$line['counted_qty'] + 1);
                } elseif ($add) {
                    $new = qty3((float)$line['counted_qty'] + qty3($qtyRaw));
                } else {
                    $new = qty3($qtyRaw);
                }
                q("UPDATE stocktake_lines SET counted_qty = ?, counted_at = ?, counted_by = ? WHERE id = ?",
                    [$new, now_iso(), (int)$u['user_id'], (int)$line['id']]);
            }
            ok(['line_id' => (int)$line['id'], 'item' => ['id' => (int)$it['id'], 'name' => $it['name'], 'barcode' => $it['barcode']]]);
        }

        case 'stocktake_set': {
            $u = auth();
            need_perm($u, 'stock');
            $lineId = (int)body('line_id', 0);
            $line = one("SELECT * FROM stocktake_lines WHERE id = ?", [$lineId]);
            if (!$line) {
                fail('السطر مش موجود');
            }
            $st = one("SELECT status FROM stocktake_sessions WHERE id = ?", [(int)$line['session_id']]);
            if ((string)($st['status'] ?? '') !== 'open') {
                fail('الجلسة دي معتمدة ومقفولة');
            }
            $q = qty3(body('qty', 0));
            if ($q < 0) {
                fail('الكمية لازم تكون صفر أو أكتر');
            }
            q("UPDATE stocktake_lines SET counted_qty = ?, counted_at = ?, counted_by = ? WHERE id = ?",
                [$q, now_iso(), (int)$u['user_id'], $lineId]);
            ok(['counted_qty' => $q]);
        }

        case 'stocktake_line_del': {
            $u = auth();
            need_perm($u, 'stock');
            $lineId = (int)body('line_id', 0);
            $line = one("SELECT * FROM stocktake_lines WHERE id = ?", [$lineId]);
            if (!$line) {
                fail('السطر مش موجود');
            }
            $st = one("SELECT status FROM stocktake_sessions WHERE id = ?", [(int)$line['session_id']]);
            if ((string)($st['status'] ?? '') !== 'open') {
                fail('الجلسة دي معتمدة ومقفولة');
            }
            q("DELETE FROM stocktake_lines WHERE id = ?", [$lineId]);
            ok(['deleted' => true]);
        }

        case 'stocktake_apply': {
            $u = auth();
            need_perm($u, 'stock');
            $sid = (int)body('id', 0);
            $s = one("SELECT * FROM stocktake_sessions WHERE id = ?", [$sid]);
            if (!$s) {
                fail('جلسة الجرد مش موجودة');
            }
            if ((string)$s['status'] !== 'open') {
                fail('الجلسة دي معتمدة بالفعل');
            }
            $lines = all("SELECT * FROM stocktake_lines WHERE session_id = ? AND applied = 0", [$sid]);
            if (!$lines) {
                fail('مفيش أصناف متسجلة في الجلسة دي');
            }
            $wh = (int)$s['warehouse_id'];
            $pdo = db();
            $pdo->beginTransaction();
            $n = 0;
            $val = 0.0;
            foreach ($lines as $l) {
                $cur  = stock_qty((int)$l['item_id'], $wh);
                $diff = qty3((float)$l['counted_qty'] - $cur);
                if (abs($diff) < 0.0005) {
                    q("UPDATE stocktake_lines SET applied = 1, system_qty = ? WHERE id = ?", [$cur, (int)$l['id']]);
                    continue;
                }
                stock_add((int)$l['item_id'], $diff, 'stocktake', 'stocktake', $sid, 'جرد رقم ' . $s['no'], (int)$u['user_id'], $wh);
                $cost = (float)val("SELECT COALESCE(cost,0) FROM items WHERE id = ?", [(int)$l['item_id']], 0);
                $val += $diff * $cost;
                $n++;
                q("UPDATE stocktake_lines SET applied = 1, system_qty = ? WHERE id = ?", [$cur, (int)$l['id']]);
            }
            q("UPDATE stocktake_sessions SET status = 'closed', closed_at = ?, closed_by = ? WHERE id = ?",
                [now_iso(), (int)$u['user_id'], $sid]);
            $pdo->commit();
            ok(['adjusted' => $n, 'value' => money($val)]);
        }

        case 'stocktake_delete': {
            $u = auth();
            need_perm($u, 'stock');
            $sid = (int)body('id', 0);
            $s = one("SELECT * FROM stocktake_sessions WHERE id = ?", [$sid]);
            if (!$s) {
                fail('جلسة الجرد مش موجودة');
            }
            if ((string)$s['status'] !== 'open') {
                fail('مينفعش تحذف جلسة معتمدة — الفروق اترحّلت للمخزون');
            }
            q("DELETE FROM stocktake_lines WHERE session_id = ?", [$sid]);
            q("DELETE FROM stocktake_sessions WHERE id = ?", [$sid]);
            ok(['deleted' => true]);
        }

        // ------------------------------------------------------- سجل المراجعة الموحد
        case 'audit_feed': {
            $u = auth();
            need_manager($u);
            $from = trim((string)body('from', date('Y-m-d', strtotime('-7 days'))));
            $to   = trim((string)body('to', date('Y-m-d')));
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) { $from = date('Y-m-d', strtotime('-7 days')); }
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) { $to = date('Y-m-d'); }
            $a = $from . ' 00:00:00';
            $b = $to . ' 23:59:59';
            $kinds = array_values(array_filter(array_map('strval', (array)body('kinds', []))));
            $uid   = (int)body('user_id', 0);
            $txt   = trim((string)body('q', ''));
            $limit = min(600, max(50, (int)body('limit', 300)));

            $parts = [];
            $params = [];
            $add = function (string $sql, array $p) use (&$parts, &$params) {
                $parts[] = $sql;
                foreach ($p as $x) { $params[] = $x; }
            };

            // فواتير البيع والمرتجعات
            $add("SELECT i.created_at AS ts, COALESCE(i.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'invoice' AS kind, i.kind AS sub, COALESCE(i.customer_phone,'') AS who,
                         COALESCE(i.note,'') AS note, COALESCE(i.total,0) AS amount, 0 AS qty, COALESCE(i.no,0) AS ref_no
                  FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                  WHERE i.created_at >= ? AND i.created_at <= ?", [$a, $b]);

            // الموردون: فواتير شراء / سداد / مرتجعات
            $add("SELECT l.created_at AS ts, COALESCE(l.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'supplier' AS kind, l.kind AS sub, COALESCE(sp.name,'') AS who,
                         COALESCE(l.note,'') AS note, COALESCE(l.amount,0) AS amount, 0 AS qty, COALESCE(l.ref_id,0) AS ref_no
                  FROM supplier_ledger l
                  LEFT JOIN users u ON u.id = l.user_id
                  LEFT JOIN suppliers sp ON sp.id = l.supplier_id
                  WHERE l.created_at >= ? AND l.created_at <= ?", [$a, $b]);

            // حركات المخزون
            $add("SELECT m.created_at AS ts, COALESCE(m.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'stock' AS kind, m.kind AS sub, COALESCE(i.name,'') AS who,
                         COALESCE(m.note,'') AS note, 0 AS amount, COALESCE(m.qty,0) AS qty, COALESCE(m.ref_id,0) AS ref_no
                  FROM stock_moves m
                  LEFT JOIN users u ON u.id = m.user_id
                  LEFT JOIN items i ON i.id = m.item_id
                  WHERE m.created_at >= ? AND m.created_at <= ?", [$a, $b]);

            // المصروفات
            $add("SELECT e.created_at AS ts, COALESCE(e.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'expense' AS kind, COALESCE(e.category,'') AS sub, COALESCE(ca.name,'') AS who,
                         COALESCE(e.note,'') AS note, COALESCE(e.amount,0) AS amount, 0 AS qty, 0 AS ref_no
                  FROM expenses e
                  LEFT JOIN users u ON u.id = e.user_id
                  LEFT JOIN cash_accounts ca ON ca.id = e.account_id
                  WHERE e.created_at >= ? AND e.created_at <= ?", [$a, $b]);

            // حركة الخزينة
            $add("SELECT cm.created_at AS ts, COALESCE(cm.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'cash' AS kind, cm.dir AS sub, COALESCE(ca.name,'') AS who,
                         COALESCE(cm.note,'') AS note, COALESCE(cm.amount,0) AS amount, 0 AS qty, 0 AS ref_no
                  FROM cash_moves cm
                  LEFT JOIN users u ON u.id = cm.user_id
                  LEFT JOIN cash_accounts ca ON ca.id = cm.account_id
                  WHERE cm.created_at >= ? AND cm.created_at <= ?", [$a, $b]);

            // الموظفين: سلف / رواتب / مكافآت
            $add("SELECT em.created_at AS ts, COALESCE(em.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'staff' AS kind, em.kind AS sub, COALESCE(e.name,'') AS who,
                         COALESCE(em.note,'') AS note, COALESCE(em.amount,0) AS amount, 0 AS qty, 0 AS ref_no
                  FROM emp_moves em
                  LEFT JOIN users u ON u.id = em.user_id
                  LEFT JOIN employees e ON e.id = em.employee_id
                  WHERE em.created_at >= ? AND em.created_at <= ?", [$a, $b]);

            // نقاط الولاء
            $add("SELECT p.created_at AS ts, 0 AS user_id, '' AS user_name,
                         'loyalty' AS kind, p.kind AS sub, COALESCE(c.phone,'') AS who,
                         COALESCE(p.note,'') AS note, 0 AS amount, COALESCE(p.points,0) AS qty, COALESCE(p.invoice_id,0) AS ref_no
                  FROM points_log p LEFT JOIN customers c ON c.id = p.customer_id
                  WHERE p.created_at >= ? AND p.created_at <= ?", [$a, $b]);

            // تسجيل الدخول
            $add("SELECT s.created_at AS ts, COALESCE(s.user_id,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'login' AS kind, 'login' AS sub, COALESCE(s.device,'') AS who,
                         '' AS note, 0 AS amount, 0 AS qty, 0 AS ref_no
                  FROM sessions s LEFT JOIN users u ON u.id = s.user_id
                  WHERE s.created_at >= ? AND s.created_at <= ?", [$a, $b]);

            // إقفال الفترات المحاسبية
            $add("SELECT p.closed_at AS ts, COALESCE(p.closed_by,0) AS user_id, COALESCE(u.name,'') AS user_name,
                         'accounting' AS kind, p.status AS sub, p.period AS who,
                         COALESCE(p.note,'') AS note, 0 AS amount, 0 AS qty, 0 AS ref_no
                  FROM acc_periods p LEFT JOIN users u ON u.id = p.closed_by
                  WHERE p.closed_at IS NOT NULL AND p.closed_at >= ? AND p.closed_at <= ?", [$a, $b]);

            // العمليات الإدارية المسجلة
            $add("SELECT al.ts AS ts, COALESCE(al.user_id,0) AS user_id, COALESCE(al.user_name,'') AS user_name,
                         'admin' AS kind, al.action AS sub, COALESCE(al.entity,'') AS who,
                         COALESCE(al.detail,'') AS note, COALESCE(al.amount,0) AS amount, 0 AS qty, COALESCE(al.entity_id,0) AS ref_no
                  FROM audit_log al
                  WHERE al.ts >= ? AND al.ts <= ? AND (? = '' OR COALESCE(al.branch,'') = ?)", [$a, $b, branch_scope($u), branch_scope($u)]);

            $union = "(" . implode(" UNION ALL ", $parts) . ")";
            $whereStr = " WHERE 1=1";
            $w = [];
            if ($kinds) {
                $ph = implode(',', array_fill(0, count($kinds), '?'));
                $whereStr .= " AND t.kind IN ($ph)";
                foreach ($kinds as $k) { $w[] = $k; }
            }
            if ($uid) {
                $whereStr .= " AND t.user_id = ?";
                $w[] = $uid;
            }
            if ($txt !== '') {
                $whereStr .= " AND (t.note LIKE ? OR t.who LIKE ? OR t.sub LIKE ?)";
                $like = '%' . $txt . '%';
                $w[] = $like; $w[] = $like; $w[] = $like;
            }
            $all = array_merge($params, $w);
            $rows = all("SELECT * FROM $union t" . $whereStr . " ORDER BY t.ts DESC LIMIT $limit", $all);
            $summary = all("SELECT t.kind AS kind, COUNT(*) AS n, COALESCE(SUM(t.amount),0) AS amount
                            FROM $union t" . $whereStr . " GROUP BY t.kind", $all);
            ok(['rows' => $rows, 'summary' => $summary, 'from' => $from, 'to' => $to]);
        }

        case 'audit_users': {
            $u = auth();
            need_manager($u);
            ok(['users' => all("SELECT id, name, role FROM users ORDER BY name")]);
        }

        // ------------------------------------------------------ النسخ الاحتياطي
        case 'backup_settings_get': {
            $u = auth();
            need_manager($u);
            $st = settings_map();
            if (empty($st['backup_token'])) {
                $tok = bin2hex(random_bytes(16));
                q("INSERT INTO settings (k, v) VALUES (?, ?)", ['backup_token', $tok]);
                $st['backup_token'] = $tok;
            }
            $files = [];
            $dir = backup_dir();
            foreach (glob($dir . '/backup-*.sql*') ?: [] as $f) {
                $files[] = ['at' => date('Y-m-d H:i:s', filemtime($f)), 'auto' => strpos(basename($f), '-auto') !== false];
            }
            usort($files, function ($a, $b) { return strcmp($b['at'], $a['at']); });
            $out = [];
            foreach ($files as $i => $f) {
                $out[] = ['i' => $i, 'at' => $f['at'], 'auto' => $f['auto']];
            }
            ok([
                'enabled'   => (string)($st['backup_enabled'] ?? '1') === '1',
                'freq'      => (string)($st['backup_freq'] ?? 'daily'),
                'hour'      => (string)($st['backup_hour'] ?? '03'),
                'keep'      => (int)($st['backup_keep'] ?? 14),
                'last'      => (string)($st['backup_last'] ?? ''),
                'count'     => count($out),
                'files'     => $out,
            ]);
        }

        case 'backup_settings_save': {
            $u = auth();
            need_manager($u);
            $set = function (string $k, string $v) {
                if (!one("SELECT k FROM settings WHERE k = ?", [$k])) {
                    q("INSERT INTO settings (k, v) VALUES (?, ?)", [$k, $v]);
                } else {
                    q("UPDATE settings SET v = ? WHERE k = ?", [$v, $k]);
                }
            };
            $set('backup_enabled', ((int)body('enabled', 0)) === 1 ? '1' : '0');
            $set('backup_freq', (string)body('freq', 'daily') === 'weekly' ? 'weekly' : 'daily');
            $set('backup_hour', str_pad((string)max(0, min(23, (int)body('hour', 3))), 2, '0', STR_PAD_LEFT));
            $set('backup_keep', (string)max(3, min(60, (int)body('keep', 14))));
            if ((int)body('rotate', 0) === 1) {
                $set('backup_token', bin2hex(random_bytes(16)));
            }
            audit_add($u, 'admin', 'تعديل إعدادات النسخ الاحتياطي', 'settings', null, 0,
                'الجدولة: ' . ((int)body('enabled', 0) === 1 ? 'مفعّلة' : 'موقوفة'));
            ok(['saved' => true]);
        }

        case 'backup_run': {
            $u = auth();
            need_manager($u);
            $r = backup_run('manual');
            audit_add($u, 'admin', 'نسخة احتياطية يدوية', 'system', null, 0, $r['file']);
            ok($r);
        }

        case 'backup_delete': {
            $u = auth();
            need_manager($u);
            $dir = backup_dir();
            $list = glob($dir . '/backup-*.sql*') ?: [];
            usort($list, function ($a, $b) { return filemtime($b) <=> filemtime($a); });
            $idx = (int)body('i', -1);
            if ($idx < 0 || !isset($list[$idx])) {
                fail('النسخة دي مش موجودة');
            }
            @unlink($list[$idx]);
            audit_add($u, 'admin', 'حذف نسخة احتياطية', 'system', null, 0, 'نسخة بتاريخ ' . date('Y-m-d', filemtime($list[$idx])));
            ok(['deleted' => true]);
        }

        case 'backup_download': {
            $u = auth();
            need_owner($u);
            $dir = backup_dir();
            $list = glob($dir . '/backup-*.sql*') ?: [];
            usort($list, function ($a, $b) { return filemtime($b) <=> filemtime($a); });
            $idx = (int)($_GET['i'] ?? body('i', -1));
            if ($idx < 0 || !isset($list[$idx])) {
                fail('النسخة دي مش موجودة');
            }
            $path = $list[$idx];
            $name = 'نسخة-احتياطية-' . date('Y-m-d', filemtime($path)) . '.zip';
            if (!file_exists($path)) {
                fail('النسخة دي مش موجودة');
            }
            while (ob_get_level()) { ob_end_clean(); }
            header('Content-Type: application/octet-stream');
            header('Content-Disposition: attachment; filename="' . $name . '"');
            header('Content-Length: ' . filesize($path));
            readfile($path);
            exit;
        }

        case 'backup_cron': {
            // بيتنده من الكرون على الاستضافة — مش محتاج تسجيل دخول، بس توكن سري
            $st = settings_map();
            $tok = (string)($_GET['token'] ?? body('token', ''));
            $real = (string)($st['backup_token'] ?? '');
            if ($real === '' || !hash_equals($real, $tok)) {
                http_response_code(403);
                echo 'forbidden';
                exit;
            }
            if ((string)($st['backup_enabled'] ?? '0') !== '1') {
                echo 'disabled';
                exit;
            }
            $r = backup_run('auto');
            echo 'OK ' . $r['file'] . ' ' . $r['size'] . ' bytes';
            exit;
        }

        // ------------------------------------------------- عروض ومضاعفة نقاط الولاء
        case 'loyalty_offers_list': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            $rows = all("SELECT o.*,
                                (SELECT name FROM items WHERE id = o.target_id) AS item_name,
                                (SELECT name FROM sections WHERE id = o.target_id) AS section_name
                         FROM loyalty_offers o ORDER BY o.active DESC, o.id DESC");
            ok(['offers' => $rows, 'today' => date('Y-m-d'), 'dow' => (int)date('w')]);
        }

        case 'loyalty_offer_save': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            $kind = (string)body('kind', 'multiplier');
            $scope = (string)body('scope', 'all');
            $target = (int)body('target_id', 0);
            $value = qty3(body('value', 2));
            $minTotal = money(body('min_total', 0));
            $days = trim((string)body('days', ''));
            $from = trim((string)body('from_date', ''));
            $to = trim((string)body('to_date', ''));
            if (mb_strlen($name) < 2) {
                fail('اكتب اسم العرض');
            }
            if (!in_array($kind, ['multiplier', 'bonus'], true)) {
                fail('نوع العرض غير معروف');
            }
            if (!in_array($scope, ['all', 'section', 'item'], true)) {
                fail('نطاق العرض غير معروف');
            }
            if ($kind === 'multiplier' && ($value < 1 || $value > 20)) {
                fail('مضاعف النقاط لازم يكون بين 1 و 20');
            }
            if ($kind === 'bonus' && $value <= 0) {
                fail('اكتب عدد النقاط الإضافية');
            }
            if ($scope !== 'all' && !$target) {
                fail('اختار القسم أو الصنف');
            }
            foreach (['from' => $from, 'to' => $to] as $k => $v) {
                if ($v !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
                    fail('التاريخ غير صحيح');
                }
            }
            if ($from !== '' && $to !== '' && $from > $to) {
                fail('تاريخ البداية بعد النهاية');
            }
            $args = [$name, $kind, $scope, $scope === 'all' ? null : $target, $value, $minTotal, $days,
                $from === '' ? null : $from, $to === '' ? null : $to];
            if ($id) {
                q("UPDATE loyalty_offers SET name = ?, kind = ?, scope = ?, target_id = ?, value = ?, min_total = ?,
                       days = ?, from_date = ?, to_date = ? WHERE id = ?", array_merge($args, [$id]));
            } else {
                q("INSERT INTO loyalty_offers (name, kind, scope, target_id, value, min_total, days, from_date, to_date, active, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,1,?)", array_merge($args, [now_iso()]));
                $id = (int)db()->lastInsertId();
            }
            audit_add($u, 'admin', 'حفظ عرض ولاء', 'offer', $id, 0, $name);
            ok(['id' => $id]);
        }

        case 'loyalty_offer_toggle': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            $id = (int)body('id', 0);
            $row = one("SELECT * FROM loyalty_offers WHERE id = ?", [$id]);
            if (!$row) {
                fail('العرض مش موجود');
            }
            $new = (int)$row['active'] === 1 ? 0 : 1;
            q("UPDATE loyalty_offers SET active = ? WHERE id = ?", [$new, $id]);
            ok(['active' => $new === 1]);
        }

        case 'loyalty_offer_delete': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            $id = (int)body('id', 0);
            q("DELETE FROM loyalty_offers WHERE id = ?", [$id]);
            ok(['deleted' => true]);
        }

        // ------------------------------------------- تقرير العجز والزيادة (مستقل)
        // -------------------------------------- تحصيل خدمات المدفوعات (فوري/مكسب)
        case 'report_pay_services': {
            // كشف حسابات خدمات المدفوعات: رصيد كل مكنة، اللي دخل، اللي اتصرف، والتقفيلات
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $out = [];
            $sumCollected = 0.0; $sumIn = 0.0; $sumOut = 0.0;
            $sumCounted = 0.0; $sumExpected = 0.0;
            foreach (machines_all(false) as $m) {
                $mid = (int)$m['id'];
                $pay = one("SELECT COUNT(*) AS cnt, COALESCE(SUM(collected),0) AS collected
                            FROM service_payments WHERE machine_id = ? AND created_at BETWEEN ? AND ?", [$mid, $from, $to]);
                $mv = one("SELECT COALESCE(SUM(CASE WHEN dir = 'in' THEN amount ELSE 0 END),0) AS tin,
                                  COALESCE(SUM(CASE WHEN dir = 'out' THEN amount ELSE 0 END),0) AS tout
                           FROM machine_moves WHERE machine_id = ? AND ts BETWEEN ? AND ?", [$mid, $from, $to]);
                $cl = one("SELECT COUNT(*) AS cnt, COALESCE(SUM(opening),0) AS opening,
                                  COALESCE(SUM(expected),0) AS expected, COALESCE(SUM(counted),0) AS counted,
                                  COALESCE(SUM(diff),0) AS diff
                           FROM machine_closings WHERE machine_id = ? AND closed_at BETWEEN ? AND ?", [$mid, $from, $to]);
                $out[] = [
                    'id' => $mid, 'code' => $m['code'], 'name' => $m['name'], 'color' => $m['color'],
                    'balance' => machine_balance($mid),
                    'count' => (int)$pay['cnt'],
                    'collected' => money((float)$pay['collected']),
                    'in' => money((float)$mv['tin']), 'out' => money((float)$mv['tout']),
                    'closings' => (int)$cl['cnt'],
                    'closing_expected' => money((float)$cl['expected']),
                    'closing_counted' => money((float)$cl['counted']),
                    'closing_diff' => money((float)$cl['diff']),
                ];
                $sumCollected += (float)$pay['collected'];
                $sumIn += (float)$mv['tin'];
                $sumOut += (float)$mv['tout'];
                $sumCounted += (float)$cl['counted'];
                $sumExpected += (float)$cl['expected'];
            }
            $closings = [];
            foreach (all("SELECT c.*, m.name AS machine_name, m.color AS machine_color
                          FROM machine_closings c JOIN machines m ON m.id = c.machine_id
                          WHERE c.closed_at BETWEEN ? AND ? ORDER BY c.id DESC LIMIT 200", [$from, $to]) as $r) {
                $closings[] = [
                    'id' => (int)$r['id'], 'machine' => $r['machine_name'], 'color' => $r['machine_color'] ?: null,
                    'from_at' => (string)($r['from_at'] ?? ''), 'at' => (string)$r['closed_at'],
                    'opening' => money($r['opening']), 'in' => money($r['in_total']), 'out' => money($r['out_total']),
                    'expected' => money($r['expected']), 'counted' => money($r['counted']), 'diff' => money($r['diff']),
                    'note' => (string)($r['note'] ?? ''), 'user' => (string)($r['user_name'] ?? ''),
                ];
            }
            $payments = [];
            foreach (all("SELECT s.*, m.name AS machine_name FROM service_payments s JOIN machines m ON m.id = s.machine_id
                          WHERE s.created_at BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 100", [$from, $to]) as $r) {
                $payments[] = [
                    'id' => (int)$r['id'], 'at' => (string)$r['created_at'], 'machine' => $r['machine_name'],
                    'name' => (string)$r['name'], 'collected' => money($r['collected']),
                    'user' => (string)($r['user_name'] ?? ''),
                ];
            }
            ok([
                'from' => $from, 'to' => $to,
                'machines' => $out,
                'kpi' => [
                    'count' => array_sum(array_column($out, 'count')),
                    'collected' => money($sumCollected),
                    'in' => money($sumIn), 'out' => money($sumOut),
                    'closing_expected' => money($sumExpected), 'closing_counted' => money($sumCounted),
                    'closing_diff' => money($sumCounted - $sumExpected),
                ],
                'closings' => $closings, 'payments' => $payments,
            ]);
        }

        // ---------------------------------------- فروق الكاش: الدرج والمكن
        case 'report_cash_diffs': {
            $u = auth();
            need_manager($u);
            $from = (string)body('from', date('Y-m-d', strtotime('-29 days')) . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $drawers = [];
            $dOver = 0.0; $dShort = 0.0;
            foreach (all("SELECT s.*, COALESCE(u.name,'—') AS user_name FROM shifts s LEFT JOIN users u ON u.id = s.user_id
                          WHERE s.status = 'closed' AND s.closed_at BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 300", [$from, $to]) as $r) {
                $drawers[] = [
                    'id' => (int)$r['id'], 'user' => (string)$r['user_name'], 'device' => (string)($r['device'] ?? ''),
                    'at' => (string)($r['closed_at'] ?? ''),
                    'opening' => money($r['opening_cash']), 'expected' => money($r['expected_cash']),
                    'counted' => money($r['counted_cash']), 'diff' => money($r['diff']),
                    'sales' => money($r['sales_total']),
                ];
                if ((float)$r['diff'] > 0) { $dOver += (float)$r['diff']; }
                if ((float)$r['diff'] < 0) { $dShort += (float)$r['diff']; }
            }
            $machines = [];
            $mOver = 0.0; $mShort = 0.0;
            foreach (all("SELECT c.*, m.name AS machine_name, m.color FROM machine_closings c JOIN machines m ON m.id = c.machine_id
                          WHERE c.closed_at BETWEEN ? AND ? ORDER BY c.id DESC LIMIT 300", [$from, $to]) as $r) {
                $machines[] = [
                    'id' => (int)$r['id'], 'machine' => (string)$r['machine_name'], 'color' => $r['color'] ?: null,
                    'at' => (string)$r['closed_at'], 'opening' => money($r['opening']),
                    'in' => money($r['in_total']), 'out' => money($r['out_total']),
                    'expected' => money($r['expected']), 'counted' => money($r['counted']),
                    'diff' => money($r['diff']), 'note' => (string)($r['note'] ?? ''),
                    'user' => (string)($r['user_name'] ?? ''),
                ];
                if ((float)$r['diff'] > 0) { $mOver += (float)$r['diff']; }
                if ((float)$r['diff'] < 0) { $mShort += (float)$r['diff']; }
            }
            ok([
                'from' => $from, 'to' => $to,
                'kpi' => [
                    'drawer_over' => money($dOver), 'drawer_short' => money($dShort), 'drawer_net' => money($dOver + $dShort),
                    'machine_over' => money($mOver), 'machine_short' => money($mShort), 'machine_net' => money($mOver + $mShort),
                    'total_net' => money($dOver + $dShort + $mOver + $mShort),
                ],
                'drawers' => $drawers, 'machines' => $machines,
            ]);
        }

        case 'report_shortage': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-d', strtotime('-29 days')) . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $days = max(1, (int)round((strtotime($to) - strtotime($from)) / 86400) + 1);
            $rows = [];
            $sql = "SELECT i.id, i.name, i.unit, i.min_qty, i.cost, COALESCE(i.kind,'stock') AS kind,
                           COALESCE(s.qty,0) AS qty,
                           COALESCE((SELECT SUM(l.qty) FROM invoice_lines l JOIN invoices iv ON iv.id = l.invoice_id
                                      WHERE l.item_id = i.id AND iv.kind = 'sale' AND iv.created_at BETWEEN ? AND ?),0) AS sold
                    FROM items i
                    LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                    WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock'
                    ORDER BY i.name";
            $short = 0; $over = 0; $shortVal = 0.0; $overVal = 0.0;
            foreach (all($sql, [$from, $to]) as $r) {
                $qty = (float)$r['qty'];
                $sold = (float)$r['sold'];
                $perDay = $sold / $days;
                $cover = $perDay > 0 ? $qty / $perDay : ($qty > 0 ? 999 : 0);
                $min = (float)$r['min_qty'];
                $status = 'طبيعي';
                if ($qty <= 0) { $status = 'خلصان'; }
                elseif ($qty <= $min || ($perDay > 0 && $cover < 7)) { $status = 'عجز'; }
                elseif ($perDay <= 0 && $qty > 0) { $status = 'راكد'; }
                elseif ($cover > 60) { $status = 'زيادة'; }
                $need = max(0, $min - $qty);
                if ($perDay > 0) {
                    $need = max($need, ceil($perDay * 14 - $qty));
                }
                if (in_array($status, ['عجز', 'خلصان'], true)) { $short++; $shortVal += $need * (float)$r['cost']; }
                if ($status === 'زيادة' || $status === 'راكد') { $over++; $overVal += $qty * (float)$r['cost']; }
                if (in_array($status, ['طبيعي'], true)) { continue; }
                $rows[] = [
                    'id' => (int)$r['id'], 'name' => $r['name'], 'unit' => $r['unit'], 'status' => $status,
                    'qty' => qty3($qty), 'min' => qty3($min), 'sold' => qty3($sold),
                    'per_day' => round($perDay, 2), 'cover' => $cover >= 999 ? null : round($cover, 1),
                    'need' => qty3($need), 'value' => money($qty * (float)$r['cost']),
                ];
            }
            usort($rows, function ($a, $b) {
                $ra = $a['cover'] === null ? 999 : $a['cover'];
                $rb = $b['cover'] === null ? 999 : $b['cover'];
                return $ra <=> $rb;
            });
            ok([
                'from' => $from, 'to' => $to, 'days' => $days,
                'kpi' => ['short' => $short, 'over' => $over, 'short_value' => money($shortVal), 'over_value' => money($overVal)],
                'rows' => array_slice($rows, 0, 200),
            ]);
        }

        // ------------------------------------- تقرير الخصومات والمرتجعات (مستقل)
        case 'report_discounts': {
            $u = auth();
            need_perm($u, 'reports');
            $from = (string)body('from', date('Y-m-01') . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $st = settings_map();
            $pointValue = (float)($st['point_value'] ?? 0.05);

            $invDisc = (float)val("SELECT COALESCE(SUM(discount),0) FROM invoices WHERE kind = 'sale' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $invDiscCnt = (int)val("SELECT COUNT(*) FROM invoices WHERE kind = 'sale' AND discount > 0 AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $lineDisc = (float)val("SELECT COALESCE(SUM(l.discount),0) FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                    WHERE i.kind = 'sale' AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
            $pointsUsed = (float)val("SELECT COALESCE(SUM(points_used),0) FROM invoices WHERE created_at BETWEEN ? AND ?", [$from, $to], 0);
            $returnsTotal = (float)val("SELECT COALESCE(SUM(ABS(total)),0) FROM invoices WHERE kind = 'return' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $returnsCnt = (int)val("SELECT COUNT(*) FROM invoices WHERE kind = 'return' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $salesTotal = (float)val("SELECT COALESCE(SUM(total),0) FROM invoices WHERE kind = 'sale' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $purchReturns = (float)val("SELECT COALESCE(SUM(ABS(amount)),0) FROM supplier_ledger WHERE kind = 'return' AND created_at BETWEEN ? AND ?", [$from, $to], 0);
            $purchReturnsCnt = (int)val("SELECT COUNT(*) FROM supplier_ledger WHERE kind = 'return' AND created_at BETWEEN ? AND ?", [$from, $to], 0);

            $byUser = [];
            foreach (all("SELECT COALESCE(u.name,'—') AS name,
                                 COUNT(i.id) AS invoices,
                                 COALESCE(SUM(i.discount),0) AS inv_disc,
                                 COALESCE(SUM(i.total),0) AS total
                          FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                          WHERE i.kind = 'sale' AND i.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(u.name,'—') ORDER BY inv_disc DESC", [$from, $to]) as $r) {
                $ld = (float)val("SELECT COALESCE(SUM(l.discount),0) FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                  LEFT JOIN users u ON u.id = i.user_id
                                  WHERE i.kind='sale' AND i.created_at BETWEEN ? AND ? AND COALESCE(u.name,'—') = ?", [$from, $to, $r['name']], 0);
                $byUser[] = ['name' => $r['name'], 'invoices' => (int)$r['invoices'],
                    'discount' => money((float)$r['inv_disc'] + $ld), 'total' => money($r['total'])];
            }

            $topItems = [];
            foreach (all("SELECT COALESCE(l.name, i2.name, '—') AS name, SUM(l.qty) AS qty, SUM(ABS(l.total)) AS total
                          FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                          LEFT JOIN items i2 ON i2.id = l.item_id
                          WHERE i.kind = 'return' AND i.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(l.name, i2.name, '—') ORDER BY total DESC LIMIT 15", [$from, $to]) as $r) {
                $topItems[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'total' => money($r['total'])];
            }

            $returnsList = [];
            foreach (all("SELECT i.no, i.total, i.created_at, COALESCE(u.name,'—') AS user_name, COALESCE(i.note,'') AS note
                          FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                          WHERE i.kind = 'return' AND i.created_at BETWEEN ? AND ?
                          ORDER BY i.id DESC LIMIT 40", [$from, $to]) as $r) {
                $returnsList[] = ['no' => (int)$r['no'], 'total' => money(abs((float)$r['total'])),
                    'at' => (string)$r['created_at'], 'user' => $r['user_name'], 'note' => $r['note']];
            }

            ok([
                'from' => $from, 'to' => $to,
                'kpi' => [
                    'sales' => money($salesTotal),
                    'invoice_discount' => money($invDisc), 'invoice_discount_count' => $invDiscCnt,
                    'line_discount' => money($lineDisc),
                    'points_used' => qty3($pointsUsed), 'points_value' => money($pointsUsed * $pointValue),
                    'returns_total' => money($returnsTotal), 'returns_count' => $returnsCnt,
                    'purchase_returns' => money($purchReturns), 'purchase_returns_count' => $purchReturnsCnt,
                    'discount_pct' => $salesTotal > 0 ? round(($invDisc + $lineDisc) / $salesTotal * 100, 2) : 0,
                ],
                'by_user' => $byUser, 'top_returned' => $topItems, 'returns' => $returnsList,
            ]);
        }

        // ------------------------------------------ الأدراج وفرق الخزينة (24 + 30)
        case 'tills_report': {
            $u = auth();
            need_manager($u);
            $from = (string)body('from', date('Y-m-d', strtotime('-29 days')) . ' 00:00:00');
            $to   = (string)body('to', date('Y-m-d') . ' 23:59:59');
            $shifts = [];
            foreach (all("SELECT s.id, s.device, s.opened_at, s.closed_at, s.opening_cash, s.expected_cash,
                                 s.counted_cash, s.diff, s.sales_total, s.invoices_count, s.status, s.note,
                                 COALESCE(u.name,'—') AS user_name
                          FROM shifts s LEFT JOIN users u ON u.id = s.user_id
                          WHERE s.opened_at BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 200", [$from, $to]) as $r) {
                $shifts[] = [
                    'id' => (int)$r['id'], 'user' => $r['user_name'], 'device' => (string)($r['device'] ?? ''),
                    'opened_at' => (string)$r['opened_at'], 'closed_at' => (string)($r['closed_at'] ?? ''),
                    'status' => (string)$r['status'],
                    'opening' => money($r['opening_cash']), 'expected' => money($r['expected_cash']),
                    'counted' => money($r['counted_cash']), 'diff' => money($r['diff']),
                    'sales' => money($r['sales_total']), 'invoices' => (int)$r['invoices_count'],
                    'note' => (string)($r['note'] ?? ''),
                ];
            }
            $over = 0.0; $short = 0.0; $closed = 0;
            $byUser = [];
            foreach ($shifts as $r) {
                if ($r['status'] !== 'closed') { continue; }
                $closed++;
                if ($r['diff'] > 0) { $over += $r['diff']; }
                if ($r['diff'] < 0) { $short += $r['diff']; }
                if (!isset($byUser[$r['user']])) { $byUser[$r['user']] = ['user' => $r['user'], 'shifts' => 0, 'over' => 0.0, 'short' => 0.0, 'net' => 0.0, 'sales' => 0.0]; }
                $byUser[$r['user']]['shifts']++;
                $byUser[$r['user']]['sales'] += $r['sales'];
                $byUser[$r['user']]['net'] += $r['diff'];
                if ($r['diff'] > 0) { $byUser[$r['user']]['over'] += $r['diff']; }
                if ($r['diff'] < 0) { $byUser[$r['user']]['short'] += $r['diff']; }
            }
            $users = array_values($byUser);
            usort($users, function ($a, $b) { return $a['net'] <=> $b['net']; });

            $accounts = [];
            foreach (all("SELECT id, name, kind, opening FROM cash_accounts WHERE active = 1 ORDER BY sort, id") as $a) {
                $in = (float)val("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE account_id = ? AND dir = 'in' AND created_at BETWEEN ? AND ?", [(int)$a['id'], $from, $to], 0);
                $out = (float)val("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE account_id = ? AND dir = 'out' AND created_at BETWEEN ? AND ?", [(int)$a['id'], $from, $to], 0);
                $exp = (float)val("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE account_id = ? AND created_at BETWEEN ? AND ?", [(int)$a['id'], $from, $to], 0);
                $accounts[] = [
                    'id' => (int)$a['id'], 'name' => $a['name'], 'kind' => (string)$a['kind'],
                    'opening' => money($a['opening']), 'in' => money($in), 'out' => money($out),
                    'expenses' => money($exp),
                    'balance' => money((float)$a['opening'] + $in - $out),
                ];
            }
            ok([
                'from' => $from, 'to' => $to,
                'kpi' => ['shifts' => count($shifts), 'closed' => $closed,
                    'over' => money($over), 'short' => money($short), 'net' => money($over + $short)],
                'shifts' => $shifts, 'by_user' => $users, 'accounts' => $accounts,
            ]);
        }

        // --------------------------------------------- وحدات الصنف (بيع وشراء)
        case 'units_list': {
            $u = auth();
            $itemId = (int)body('item_id', 0);
            ok(['units' => all("SELECT id, item_id, name, factor, price, barcode, active FROM item_units
                                WHERE item_id = ? ORDER BY factor", [$itemId])]);
        }

        case 'unit_save': {
            $u = auth();
            need_perm($u, 'items');
            $id = (int)body('id', 0);
            $itemId = (int)body('item_id', 0);
            $name = trim((string)body('name', ''));
            $factor = qty3(body('factor', 1));
            $price = money(body('price', 0));
            $barcode = trim((string)body('barcode', ''));
            if (!$itemId || !one("SELECT id FROM items WHERE id = ?", [$itemId])) {
                fail('اختار الصنف');
            }
            if (mb_strlen($name) < 1) {
                fail('اكتب اسم الوحدة');
            }
            if ($factor <= 0) {
                fail('عدد الوحدات الأساسية لازم يكون أكبر من صفر');
            }
            if ($id) {
                q("UPDATE item_units SET name = ?, factor = ?, price = ?, barcode = ? WHERE id = ?",
                    [$name, $factor, $price, $barcode, $id]);
            } else {
                q("INSERT INTO item_units (item_id, name, factor, price, barcode, active) VALUES (?,?,?,?,?,1)",
                    [$itemId, $name, $factor, $price, $barcode]);
                $id = (int)db()->lastInsertId();
            }
            ok(['id' => $id]);
        }

        case 'unit_delete': {
            $u = auth();
            need_perm($u, 'items');
            q("DELETE FROM item_units WHERE id = ?", [(int)body('id', 0)]);
            ok(['deleted' => true]);
        }

        // -------------------------------------- استبدال النقاط بمنتجات (مكافآت)
        case 'rewards_list': {
            $u = auth();
            need_perm($u, 'loyalty');
            ok(['rewards' => all("SELECT r.id, r.item_id, r.points, r.active, i.name AS item_name,
                                         i.price AS item_price, i.unit
                                  FROM loyalty_rewards r LEFT JOIN items i ON i.id = r.item_id
                                  ORDER BY r.points")]);
        }

        case 'reward_save': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            $id = (int)body('id', 0);
            $itemId = (int)body('item_id', 0);
            $points = qty3(body('points', 0));
            if (!$itemId || !one("SELECT id FROM items WHERE id = ?", [$itemId])) {
                fail('اختار الصنف');
            }
            if ($points <= 0) {
                fail('اكتب عدد النقاط المطلوب');
            }
            if ($id) {
                q("UPDATE loyalty_rewards SET item_id = ?, points = ? WHERE id = ?", [$itemId, $points, $id]);
            } else {
                q("INSERT INTO loyalty_rewards (item_id, points, active) VALUES (?,?,1)", [$itemId, $points]);
                $id = (int)db()->lastInsertId();
            }
            ok(['id' => $id]);
        }

        case 'reward_delete': {
            $u = auth();
            need_perm($u, 'loyalty_offers');
            q("DELETE FROM loyalty_rewards WHERE id = ?", [(int)body('id', 0)]);
            ok(['deleted' => true]);
        }

        case 'branches': {
            $u = auth();
            need_manager($u);
            $list = [];
            foreach (all("SELECT name FROM branches WHERE active = 1 ORDER BY sort, id") as $r) {
                $list[] = (string)$r['name'];
            }
            foreach (all("SELECT DISTINCT branch FROM users WHERE COALESCE(branch,'') <> '' ORDER BY branch") as $r) {
                if (!in_array($r['branch'], $list, true)) { $list[] = $r['branch']; }
            }
            ok(['branches' => $list, 'current' => trim((string)($u['branch'] ?? '')), 'is_owner' => ($u['role'] ?? '') === 'owner']);
        }

        // ------------------------------------------------------------- الفروع
        case 'branch_list': {
            $u = auth();
            need_manager($u);
            $rows = all("SELECT * FROM branches ORDER BY sort, id");
            $whs  = all("SELECT id, name, COALESCE(branch_id,0) AS branch_id FROM warehouses ORDER BY id");
            $stf  = all("SELECT id, name, username, role, COALESCE(branch_id,0) AS branch_id, active FROM users ORDER BY name");
            $emps = all("SELECT id, name, COALESCE(branch_id,0) AS branch_id FROM employees WHERE active = 1 ORDER BY name");
            $out = [];
            foreach ($rows as $b) {
                $bid = (int)$b['id'];
                $out[] = [
                    'id'      => $bid,
                    'name'    => (string)$b['name'],
                    'phone'   => (string)($b['phone'] ?? ''),
                    'address' => (string)($b['address'] ?? ''),
                    'active'  => (int)$b['active'] === 1,
                    'warehouses' => array_values(array_map(function ($w) { return ['id' => (int)$w['id'], 'name' => $w['name']]; },
                        array_filter($whs, function ($w) use ($bid) { return (int)$w['branch_id'] === $bid; }))),
                    'staff' => array_values(array_map(function ($x) { return ['id' => (int)$x['id'], 'name' => $x['name'], 'role' => (string)$x['role'], 'active' => (int)$x['active'] === 1]; },
                        array_filter($stf, function ($x) use ($bid) { return (int)$x['branch_id'] === $bid; }))),
                    'employees' => array_values(array_map(function ($e) { return ['id' => (int)$e['id'], 'name' => $e['name']]; },
                        array_filter($emps, function ($e) use ($bid) { return (int)$e['branch_id'] === $bid; }))),
                ];
            }
            ok([
                'branches'   => $out,
                'warehouses' => array_map(function ($w) { return ['id' => (int)$w['id'], 'name' => $w['name'], 'branch_id' => (int)$w['branch_id']]; }, $whs),
                'staff'      => array_map(function ($x) { return ['id' => (int)$x['id'], 'name' => $x['name'], 'username' => (string)($x['username'] ?? ''), 'role' => (string)$x['role'], 'branch_id' => (int)$x['branch_id'], 'active' => (int)$x['active'] === 1]; }, $stf),
            ]);
        }

        case 'branch_save': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $name = trim((string)body('name', ''));
            if ($name === '') {
                fail('اكتب اسم الفرع');
            }
            if (one("SELECT id FROM branches WHERE name = ? AND id <> ?", [$name, $id])) {
                fail('في فرع بنفس الاسم بالفعل');
            }
            $phone = trim((string)body('phone', ''));
            $addr  = trim((string)body('address', ''));
            $active = body('active', null) === null ? 1 : (body('active', true) ? 1 : 0);
            if ($id > 0) {
                $old = one("SELECT * FROM branches WHERE id = ?", [$id]);
                if (!$old) {
                    fail('الفرع مش موجود', 404);
                }
                $oldName = (string)$old['name'];
                q("UPDATE branches SET name = ?, phone = ?, address = ?, active = ? WHERE id = ?", [$name, $phone, $addr, $active, $id]);
                if ($oldName !== $name) {
                    foreach (['users', 'warehouses', 'employees'] as $tbl) {
                        q("UPDATE $tbl SET branch = ? WHERE branch_id = ? OR branch = ?", [$name, $id, $oldName]);
                    }
                    foreach (['invoices', 'purchases', 'expenses', 'stock_moves', 'shifts', 'cash_accounts', 'audit_log'] as $tbl) {
                        q("UPDATE $tbl SET branch = ? WHERE branch = ?", [$name, $oldName]);
                    }
                    audit_add($u, 'admin', 'تغيير اسم فرع', 'branch', $id, 0, $oldName . ' → ' . $name);
                }
            } else {
                q("INSERT INTO branches (name, phone, address, sort, active, created_at) VALUES (?,?,?,?,?,?)",
                    [$name, $phone, $addr, 99, $active, now_iso()]);
                $id = (int)db()->lastInsertId();
                audit_add($u, 'admin', 'إضافة فرع', 'branch', $id, 0, $name);
            }
            ok(['id' => $id, 'name' => $name]);
        }

        case 'branch_link': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $b = one("SELECT * FROM branches WHERE id = ?", [$id]);
            if (!$b) {
                fail('الفرع مش موجود', 404);
            }
            $name = (string)$b['name'];
            $whIds = array_map('intval', (array)body('warehouses', []));
            $usIds = array_map('intval', (array)body('users', []));
            q("UPDATE warehouses SET branch_id = NULL, branch = '' WHERE branch_id = ?", [$id]);
            foreach ($whIds as $wid) {
                q("UPDATE warehouses SET branch_id = ?, branch = ? WHERE id = ?", [$id, $name, $wid]);
            }
            q("UPDATE users SET branch_id = NULL, branch = '' WHERE branch_id = ?", [$id]);
            foreach ($usIds as $uid) {
                q("UPDATE users SET branch_id = ?, branch = ? WHERE id = ?", [$id, $name, $uid]);
                q("UPDATE employees SET branch_id = ?, branch = ? WHERE user_id = ?", [$id, $name, $uid]);
            }
            audit_add($u, 'admin', 'ربط مخازن وموظفين بفرع', 'branch', $id, 0,
                $name . ' — مخازن: ' . count($whIds) . ' / موظفين: ' . count($usIds));
            ok(['id' => $id, 'warehouses' => count($whIds), 'users' => count($usIds)]);
        }
        case 'moves': {
            $u = auth();
            $itemId = (int)body('item_id', 0);
            $limit  = min(200, max(10, (int)body('limit', 50)));
            $whId   = (int)body('warehouse_id', 0);
            $sql = "SELECT m.id, m.qty, m.kind, m.note, m.created_at, m.warehouse_id, i.name AS item, u.name AS user_name,
                           COALESCE(w.name,'') AS warehouse
                    FROM stock_moves m
                    LEFT JOIN items i ON i.id = m.item_id
                    LEFT JOIN users u ON u.id = m.user_id
                    LEFT JOIN warehouses w ON w.id = m.warehouse_id";
            $params = [];
            $where = [];
            if ($itemId) {
                $where[] = "m.item_id = ?";
                $params[] = $itemId;
            }
            if ($whId) {
                $where[] = "m.warehouse_id = ?";
                $params[] = $whId;
            }
            if ($where) {
                $sql .= " WHERE " . implode(' AND ', $where);
            }
            $sql .= " ORDER BY m.id DESC LIMIT $limit";
            ok(['moves' => all($sql, $params)]);
        }

        // ----------------------------------------------------------------- الوردية
        case 'shift_current': {
            $u = auth();
            $sh = one("SELECT * FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);
            ok(['shift' => $sh ? shift_out($sh) : null]);
        }

        case 'shift_open': {
            $u = auth();
            $ex = one("SELECT id FROM shifts WHERE user_id = ? AND status = 'open'", [(int)$u['user_id']]);
            if ($ex) {
                fail('فيه وردية مفتوحة بالفعل');
            }
            q("INSERT INTO shifts (user_id, device, opened_at, opening_cash, status, branch) VALUES (?,?,?,?,'open',?)",
                [(int)$u['user_id'], (string)body('device', ''), now_iso(), money(body('opening_cash', 0)), trim((string)($u['branch'] ?? ''))]);
            ok(['id' => (int)db()->lastInsertId()]);
        }

        case 'shift_summary': {
            $u = auth();
            $sh = one("SELECT * FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);
            if (!$sh) {
                ok(['shift' => null, 'machines' => [], 'payments' => []]);
            }
            ok(['shift' => shift_out($sh), 'machines' => shift_machines((int)$sh['id']), 'payments' => shift_payments((int)$sh['id'])]);
        }

        // ------------- تقفيل الوردية: درج لكل كاشير + درج مستقل لخدمات المدفوعات
        case 'shift_close_board': {
            $u = auth();
            need_manager($u);
            $drawers = [];
            foreach (all("SELECT s.*, COALESCE(us.name,'—') AS user_name FROM shifts s LEFT JOIN users us ON us.id = s.user_id
                          WHERE s.status = 'open' ORDER BY s.id") as $sh) {
                $sales = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c, COALESCE(SUM(pay_cash - change_due),0) cash
                              FROM invoices WHERE shift_id = ? AND kind = 'sale'", [(int)$sh['id']]);
                $ret = (float)val("SELECT COALESCE(SUM(total),0) FROM invoices WHERE shift_id = ? AND kind = 'return'", [(int)$sh['id']], 0);
                $loaded = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE shift_id = ? AND kind = 'load' AND dir = 'in'", [(int)$sh['id']], 0);
                $expected = money((float)$sh['opening_cash'] + (float)$sales['cash'] - $ret - $loaded);
                $drawers[] = [
                    'id' => (int)$sh['id'], 'user' => (string)$sh['user_name'], 'device' => (string)($sh['device'] ?? ''),
                    'opened_at' => (string)$sh['opened_at'], 'opening' => money($sh['opening_cash']),
                    'sales' => money((float)$sales['t'] - $ret), 'invoices' => (int)$sales['c'],
                    'loaded' => money($loaded), 'expected' => $expected,
                ];
            }
            $machines = [];
            foreach (machines_all(false) as $m) {
                $paid = one("SELECT COUNT(*) c, COALESCE(SUM(collected),0) s FROM service_payments WHERE machine_id = ?", [(int)$m['id']]);
                $machines[] = [
                    'id' => (int)$m['id'], 'name' => $m['name'], 'color' => $m['color'],
                    'balance' => machine_balance((int)$m['id']),
                    'count' => (int)$paid['c'], 'collected' => money((float)$paid['s']),
                ];
            }
            ok(['drawers' => $drawers, 'machines' => $machines, 'open_count' => count($drawers)]);
        }

        case 'shift_close_all': {
            $u = auth();
            need_manager($u);
            $drawers = (array)body('drawers', []);
            $machinesIn = (array)body('machines', []);
            $outD = [];
            $pdo = db();
            foreach ($drawers as $d) {
                $sid = (int)($d['shift_id'] ?? 0);
                $sh = one("SELECT * FROM shifts WHERE id = ? AND status = 'open'", [$sid]);
                if (!$sh) { continue; }
                if ((int)$sh['user_id'] === (int)$u['user_id'] && count($drawers) === 1) {
                    // نفس الكاشير بيقفل درجه بنفسه — مسموح
                }
                $sales = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c, COALESCE(SUM(pay_cash - change_due),0) cash
                              FROM invoices WHERE shift_id = ? AND kind = 'sale'", [$sid]);
                $ret = (float)val("SELECT COALESCE(SUM(total),0) FROM invoices WHERE shift_id = ? AND kind = 'return'", [$sid], 0);
                $loaded = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE shift_id = ? AND kind = 'load' AND dir = 'in'", [$sid], 0);
                $expected = money((float)$sh['opening_cash'] + (float)$sales['cash'] - $ret - $loaded);
                $counted = money($d['counted'] ?? 0);
                q("UPDATE shifts SET closed_at=?, expected_cash=?, counted_cash=?, diff=?, sales_total=?, invoices_count=?, status='closed' WHERE id=?",
                    [now_iso(), $expected, $counted, money($counted - $expected), money((float)$sales['t'] - $ret), (int)$sales['c'], $sid]);
                $accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);
                if ($accId && $counted > 0) {
                    cash_add($accId, 'in', $counted, 'shift', $sid, 'توريد درج مقفول', (int)$u['user_id']);
                }
                audit_add($u, 'admin', 'تقفيل درج ' . (string)val("SELECT name FROM users WHERE id = ?", [(int)$sh['user_id']], ''),
                    'shift', $sid, $counted, 'متوقع ' . $expected . ' · فرق ' . money($counted - $expected));
                $outD[] = ['shift_id' => $sid, 'expected' => $expected, 'counted' => $counted, 'diff' => money($counted - $expected)];
            }
            $outM = [];
            foreach ($machinesIn as $mi) {
                $mid = (int)($mi['machine_id'] ?? 0);
                $m = machine_by_id($mid);
                if (!$m) { continue; }
                $calc = machine_close_calc($mid);
                $counted = money($mi['counted'] ?? 0);
                $note = trim((string)($mi['note'] ?? ''));
                if (abs($counted - (float)$calc['expected']) > 0.009 && $note === '') {
                    $note = 'فرق في عد خزنة ' . $m['name'];
                }
                q("INSERT INTO machine_closings (machine_id, from_at, closed_at, opening, in_total, out_total, commission,
                                                expected, counted, diff, note, user_id, user_name, branch, last_move_id)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    [$mid, $calc['from_at'], now_iso(), $calc['opening'], $calc['in'], $calc['out'], 0,
                     $calc['expected'], $counted, money($counted - (float)$calc['expected']), $note,
                     (int)$u['user_id'], (string)($u['name'] ?? ''), trim((string)($u['branch'] ?? '')), $calc['last_move_id']]);
                audit_add($u, 'machine', 'تقفيل خزنة ' . $m['name'], 'machine', $mid, $counted,
                    'متوقع ' . $calc['expected'] . ' · فرق ' . money($counted - (float)$calc['expected']));
                $outM[] = ['machine_id' => $mid, 'expected' => $calc['expected'], 'counted' => $counted,
                    'diff' => money($counted - (float)$calc['expected'])];
            }
            ok(['drawers' => $outD, 'machines' => $outM]);
        }

        case 'shift_close': {
            $u = auth();
            $sh = one("SELECT * FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);
            if (!$sh) {
                fail('مفيش وردية مفتوحة');
            }
            $sales = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c, COALESCE(SUM(pay_cash - change_due),0) cash
                          FROM invoices WHERE shift_id = ? AND kind = 'sale'", [$sh['id']]);
            $returns = one("SELECT COALESCE(SUM(total),0) t FROM invoices WHERE shift_id = ? AND kind = 'return'", [$sh['id']]);
            // التحميل من الدرج على حسابات خدمات المدفوعات بينقص النقدية المتوقعة في الدرج
            $loaded = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE shift_id = ? AND kind = 'load' AND dir = 'in'", [$sh['id']], 0);
            $expected = money((float)$sh['opening_cash'] + (float)$sales['cash'] - (float)$returns['t'] - $loaded);
            $counted  = money(body('counted_cash', 0));
            $shiftNote = trim((string)body('note', ''));
            $machines = shift_machines((int)$sh['id']);
            $payMethods = shift_payments((int)$sh['id']);
            q("UPDATE shifts SET closed_at=?, expected_cash=?, counted_cash=?, diff=?, sales_total=?, invoices_count=?, status='closed', note=? WHERE id=?",
                [now_iso(), $expected, $counted, money($counted - $expected), money((float)$sales['t'] - (float)$returns['t']), (int)$sales['c'], $shiftNote, $sh['id']]);
            if ($shiftNote !== '') {
                audit_add($u, 'shift', 'ملاحظة على تقفيل الوردية', 'shift', (int)$sh['id'], 0, $shiftNote);
            }
            // توريد نقدية الوردية للخزينة — العجز بيبان كفرق بين المعدود والمتوقع
            $accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);
            if ($accId && $counted > 0) {
                cash_add($accId, 'in', $counted, 'shift', (int)$sh['id'], 'توريد وردية مقفولة', (int)$u['user_id']);
            }
            ok(['expected' => $expected, 'counted' => $counted, 'diff' => money($counted - $expected), 'machines' => $machines, 'payments' => $payMethods]);
        }

        // ------------------------------------------------------------------ تقارير
        case 'stats': {
            $u = auth();
            $day = (string)body('day', date('Y-m-d'));
            $from = $day . ' 00:00:00';
            $to   = $day . ' 23:59:59';
            $sale = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c, COALESCE(SUM(discount),0) d
                         FROM invoices WHERE kind='sale' AND created_at BETWEEN ? AND ?", [$from, $to]);
            $ret  = one("SELECT COALESCE(SUM(total),0) t, COUNT(*) c FROM invoices WHERE kind='return' AND created_at BETWEEN ? AND ?", [$from, $to]);
            $profit = (float)val("SELECT COALESCE(SUM((l.price - l.cost) * l.qty - l.discount),0)
                                  FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                                  WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service'
                                    AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
            $low = all("SELECT i.id, i.name, i.unit, COALESCE(s.qty,0) qty, i.min_qty
                        FROM items i LEFT JOIN (SELECT item_id, SUM(qty) AS qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                        WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND i.min_qty > 0
                          AND COALESCE(s.qty,0) <= i.min_qty
                        ORDER BY (COALESCE(s.qty,0) - i.min_qty) LIMIT 12");
            $top = all("SELECT l.name, SUM(l.qty) qty, SUM(l.total) total
                        FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                        WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?
                        GROUP BY l.name ORDER BY total DESC LIMIT 8", [$from, $to]);
            $recent = all("SELECT i.id, i.no, i.total, i.created_at, u.name AS cashier, i.kind
                           FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                           WHERE i.created_at BETWEEN ? AND ? ORDER BY i.id DESC LIMIT 8", [$from, $to]);
            // خدمات المدفوعات: بتتحصّل على حساب المكنة، مش مبيعات
            $machines = [];
            foreach (all("SELECT m.id, m.name, m.color, COUNT(s.id) AS cnt,
                                 COALESCE(SUM(s.collected),0) AS collected
                          FROM machines m
                          LEFT JOIN service_payments s ON s.machine_id = m.id AND s.created_at BETWEEN ? AND ?
                          WHERE m.active = 1 GROUP BY m.id, m.name, m.color ORDER BY m.sort, m.id", [$from, $to]) as $r) {
                $machines[] = [
                    'machine' => (int)$r['id'],
                    'name'    => $r['name'],
                    'color'   => $r['color'] ?: null,
                    'collected' => money($r['collected']),
                    'net'     => money($r['collected']),
                    'count'   => (int)$r['cnt'],
                ];
            }
            // ------- لوحة الإدارة: خزنة، أجل الموردين، حركة المخزون، أقسام وكاشيرية، مصروفات، راكد
            $treasury = 0.0;
            $cashRows = [];
            foreach (all("SELECT id, name, kind, opening FROM cash_accounts WHERE active = 1 ORDER BY sort, id") as $a) {
                $bal = cash_balance((int)$a['id']);
                $treasury += $bal;
                $cashRows[] = ['id' => (int)$a['id'], 'name' => $a['name'], 'balance' => money($bal)];
            }
            $machTotal = 0.0;
            foreach (machines_all(false) as $m) { $machTotal += machine_balance((int)$m['id']); }
            $dues = 0.0;
            $dueCount = 0;
            foreach (all("SELECT id FROM suppliers") as $sp) {
                $b = supplier_balance((int)$sp['id']);
                if ($b > 0.009) { $dues += $b; $dueCount++; }
            }
            $mvIn = one("SELECT COUNT(*) c, COALESCE(SUM(qty),0) q FROM stock_moves WHERE qty > 0 AND created_at BETWEEN ? AND ?", [$from, $to]);
            $mvOut = one("SELECT COUNT(*) c, COALESCE(SUM(-qty),0) q FROM stock_moves WHERE qty < 0 AND created_at BETWEEN ? AND ?", [$from, $to]);
            $bySection = [];
            foreach (all("SELECT COALESCE(sc.name,'بدون قسم') AS name, SUM(l.total) AS total, SUM(l.qty) AS qty
                          FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                          LEFT JOIN items it ON it.id = l.item_id
                          LEFT JOIN sections sc ON sc.id = it.section_id
                          WHERE i.kind = 'sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(sc.name,'بدون قسم') ORDER BY total DESC LIMIT 8", [$from, $to]) as $r) {
                $bySection[] = ['name' => $r['name'], 'total' => money($r['total']), 'qty' => qty3($r['qty'])];
            }
            $byCashier = [];
            foreach (all("SELECT COALESCE(u.name,'—') AS name, COUNT(i.id) AS cnt, COALESCE(SUM(i.total),0) AS total
                          FROM invoices i LEFT JOIN users u ON u.id = i.user_id
                          WHERE i.kind = 'sale' AND i.created_at BETWEEN ? AND ?
                          GROUP BY COALESCE(u.name,'—') ORDER BY total DESC LIMIT 8", [$from, $to]) as $r) {
                $byCashier[] = ['name' => $r['name'], 'count' => (int)$r['cnt'], 'total' => money($r['total'])];
            }
            $exp = one("SELECT COALESCE(SUM(amount),0) t, COUNT(*) c FROM expenses WHERE created_at BETWEEN ? AND ?", [$from, $to]);
            $expTop = [];
            foreach (all("SELECT COALESCE(NULLIF(category,''),'مصروفات عامة') AS cat, SUM(amount) AS amount
                          FROM expenses WHERE created_at BETWEEN ? AND ? GROUP BY COALESCE(NULLIF(category,''),'مصروفات عامة')
                          ORDER BY amount DESC LIMIT 4", [$from, $to]) as $r) {
                $expTop[] = ['name' => $r['cat'], 'amount' => money($r['amount'])];
            }
            $cut = date('Y-m-d H:i:s', strtotime('-60 days'));
            $stale = [];
            foreach (all("SELECT i.id, i.name, COALESCE(s.qty,0) qty, i.cost FROM items i
                          LEFT JOIN (SELECT item_id, SUM(qty) qty FROM stock GROUP BY item_id) s ON s.item_id = i.id
                          WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND COALESCE(s.qty,0) > 0
                            AND i.id NOT IN (SELECT DISTINCT l.item_id FROM invoice_lines l JOIN invoices iv ON iv.id = l.invoice_id
                                             WHERE iv.kind='sale' AND iv.created_at >= ? AND l.item_id IS NOT NULL)
                          ORDER BY s.qty * i.cost DESC LIMIT 6", [$cut]) as $r) {
                $stale[] = ['name' => $r['name'], 'qty' => qty3($r['qty']), 'value' => money((float)$r['qty'] * (float)$r['cost'])];
            }
            ok([
                'machines' => $machines,
                'treasury' => ['total' => money($treasury), 'accounts' => $cashRows, 'machines' => money($machTotal)],
                'supplier_dues' => ['total' => money($dues), 'count' => $dueCount],
                'stock_move' => ['in_count' => (int)$mvIn['c'], 'in_qty' => qty3($mvIn['q']),
                                 'out_count' => (int)$mvOut['c'], 'out_qty' => qty3($mvOut['q'])],
                'by_section' => $bySection,
                'by_cashier' => $byCashier,
                'expenses' => ['total' => money($exp['t']), 'count' => (int)$exp['c'], 'top' => $expTop],
                'stale' => $stale,
                'day'      => $day,
                'sales'    => ['total' => money($sale['t']), 'count' => (int)$sale['c'], 'discount' => money($sale['d'])],
                'returns'  => ['total' => money($ret['t']), 'count' => (int)$ret['c']],
                'profit'   => money($profit),
                'low'      => array_map(function ($r) {
                    return ['id' => (int)$r['id'], 'name' => $r['name'], 'unit' => $r['unit'], 'qty' => qty3($r['qty']), 'min_qty' => qty3($r['min_qty'])];
                }, $low),
                'top'      => array_map(function ($r) {
                    return ['name' => $r['name'], 'qty' => qty3($r['qty']), 'total' => money($r['total'])];
                }, $top),
                'recent'   => $recent,
                'pass_req' => can($u, 'loyalty')
                    ? (int)val("SELECT COUNT(*) FROM pass_requests WHERE status = 'new' AND expires_at >= ?", [now_iso()], 0)
                    : 0,
            ]);
        }

        // ------------------------------------------------------ طلبات أونلاين
        // ------------------------------------------------- تطبيق العملاء (بدون دخول)
        case 'order_home': {
            // الصفحة الرئيسية لتطبيق العملاء: المتجر + الأقسام + العروض الحقيقية + الأكثر طلبًا
            $st = settings_map();
            $cash = default_warehouse();
            $sections = all("SELECT id, name, parent_id, sort, color, image FROM sections WHERE active = 1 ORDER BY sort, id");
            $rows = all("SELECT i.id, i.name, i.section_id, i.unit, i.is_weighed, i.price, i.created_at,
                                i.image, COALESCE(i.offer_price,0) AS offer_price,
                                COALESCE(i.show_cashier,1) AS show_cashier, COALESCE(i.kind,'stock') AS kind,
                                COALESCE(st.qty,0) AS qty
                         FROM items i
                         LEFT JOIN stock st ON st.item_id = i.id AND st.warehouse_id = " . (int)$cash . "
                         WHERE i.active = 1 ORDER BY i.name");
            $items = [];
            foreach ($rows as $r) {
                if ((int)$r['show_cashier'] !== 1 || $r['kind'] === 'service') { continue; }
                if ((float)$r['price'] <= 0) { continue; }
                $op = (float)$r['offer_price'];
                $hasOffer = $op > 0 && $op < (float)$r['price'];
                $items[] = [
                    'id' => (int)$r['id'], 'name' => $r['name'], 'section_id' => (int)$r['section_id'],
                    'unit' => $r['unit'], 'weighed' => (int)$r['is_weighed'] === 1,
                    'price' => money($hasOffer ? $op : $r['price']), 'was' => $hasOffer ? money($r['price']) : null,
                    'off' => $hasOffer ? (int)round((1 - $op / (float)$r['price']) * 100) : 0,
                    'image' => (string)($r['image'] ?? ''), 'qty' => qty3($r['qty']),
                    'created_at' => (string)($r['created_at'] ?? ''),
                ];
            }
            $byId = [];
            foreach ($items as $it) { $byId[$it['id']] = $it; }

            // العروض الحقيقية الفعّالة النهارده
            $today = date('Y-m-d');
            $offers = [];
            $multByItem = [];
            $multBySec = [];
            foreach (all("SELECT * FROM loyalty_offers WHERE active = 1 ORDER BY id DESC") as $o) {
                if ((string)($o['from_date'] ?? '') !== '' && $today < (string)$o['from_date']) { continue; }
                if ((string)($o['to_date'] ?? '') !== '' && $today > (string)$o['to_date']) { continue; }
                $mult = (string)$o['kind'] === 'multiplier' ? (float)$o['value'] : 0.0;
                $offers[] = [
                    'name' => (string)$o['name'],
                    'mult' => $mult,
                    'min_total' => money($o['min_total'] ?? 0),
                    'to_date' => (string)($o['to_date'] ?? ''),
                ];
                if ($mult > 1) {
                    $scope = (string)$o['scope'];
                    if ($scope === 'item' && $o['target_id']) { $multByItem[(int)$o['target_id']] = max($multByItem[(int)$o['target_id']] ?? 0, $mult); }
                    if ($scope === 'section' && $o['target_id']) { $multBySec[(int)$o['target_id']] = max($multBySec[(int)$o['target_id']] ?? 0, $mult); }
                }
            }
            foreach ($items as $i => $it) {
                $m = $multByItem[$it['id']] ?? ($multBySec[$it['section_id']] ?? 0);
                if ($m > 1) { $items[$i]['mult'] = $m; }
            }
            // الأكثر طلبًا: من فواتير البيع الحقيقية آخر ٣٠ يوم
            $since = date('Y-m-d H:i:s', strtotime('-30 days'));
            $sold = all("SELECT l.item_id, SUM(l.qty - COALESCE(l.returned,0)) AS q
                         FROM invoice_lines l JOIN invoices v ON v.id = l.invoice_id
                         WHERE v.kind = 'sale' AND COALESCE(l.kind,'stock') <> 'service' AND v.created_at >= ?
                         GROUP BY l.item_id ORDER BY q DESC LIMIT 24", [$since]);
            $best = [];
            foreach ($sold as $r) {
                $id = (int)$r['item_id'];
                if (isset($byId[$id]) && (float)$r['q'] > 0) { $best[] = $byId[$id]; }
                if (count($best) >= 10) { break; }
            }
            // وصل حديثًا: آخر الأصناف المضافة اللي عليها رصيد
            $fresh = $items;
            usort($fresh, function ($a, $b) { return strcmp((string)$b['created_at'], (string)$a['created_at']); });
            $fresh = array_slice(array_values(array_filter($fresh, function ($x) { return (float)$x['qty'] > 0; })), 0, 10);

            // بانرات العروض: بانر لكل عرض شغال، وبيفتح القسم أو الصنف صاحب العرض
            $secImg = [];
            foreach ($sections as $sc) { $secImg[(int)$sc['id']] = (string)($sc['image'] ?? ''); }
            $offerCards = [];
            foreach ($items as $it) {
                if ((float)($it['was'] ?? 0) > 0 && (int)$it['off'] > 0) {
                    $offerCards[] = [
                        'type' => 'item', 'id' => (int)$it['id'], 'title' => (string)$it['name'],
                        'badge' => '-' . (int)$it['off'] . '٪', 'sub' => 'بدل ' . money($it['was']) . ' ج.م',
                        'image' => (string)($it['image'] ?: ($secImg[(int)$it['section_id']] ?? '')),
                        'price' => money($it['price']),
                    ];
                }
            }
            foreach (all("SELECT * FROM loyalty_offers WHERE active = 1 ORDER BY id DESC") as $o) {
                if ((string)($o['from_date'] ?? '') !== '' && $today < (string)$o['from_date']) { continue; }
                if ((string)($o['to_date'] ?? '') !== '' && $today > (string)$o['to_date']) { continue; }
                $kind = (string)$o['kind'];
                $scope = (string)$o['scope'];
                $tid = (int)($o['target_id'] ?? 0);
                $card = null;
                if ($kind === 'multiplier' && (float)$o['value'] > 1) {
                    if ($scope === 'item' && $tid && isset($byId[$tid])) {
                        $it = $byId[$tid];
                        $card = ['type' => 'item', 'id' => $tid, 'title' => (string)$o['name'],
                            'badge' => 'نقاط ×' . qty3($o['value']), 'sub' => 'على ' . $it['name'],
                            'image' => (string)($it['image'] ?: ($secImg[(int)$it['section_id']] ?? '')),
                            'price' => money($it['price'])];
                    } elseif ($scope === 'section' && $tid && isset($secImg[$tid])) {
                        $sname = '';
                        foreach ($sections as $sc) { if ((int)$sc['id'] === $tid) { $sname = (string)$sc['name']; } }
                        $card = ['type' => 'section', 'id' => $tid, 'title' => (string)$o['name'],
                            'badge' => 'نقاط ×' . qty3($o['value']), 'sub' => $sname,
                            'image' => $secImg[$tid], 'price' => 0];
                    }
                }
                if (!$card && (float)($o['min_total'] ?? 0) > 0) {
                    $card = ['type' => 'none', 'id' => 0, 'title' => (string)$o['name'], 'badge' => 'عرض',
                        'sub' => 'للطلبات فوق ' . money($o['min_total']) . ' ج.م',
                        'image' => (string)($secImg ? reset($secImg) : ''), 'price' => 0];
                }
                if ($card) { $offerCards[] = $card; }
            }
            // من غير تكرار لنفس الصنف/القسم
            $seenOffer = [];
            $offerOut = [];
            foreach ($offerCards as $c) {
                $k = $c['type'] . ':' . $c['id'] . ':' . $c['badge'];
                if (isset($seenOffer[$k])) { continue; }
                $seenOffer[$k] = true;
                $offerOut[] = $c;
                if (count($offerOut) >= 8) { break; }
            }

            $counts = [];
            foreach ($items as $it) { $counts[$it['section_id']] = ($counts[$it['section_id']] ?? 0) + 1; }
            $secOut = [];
            foreach ($sections as $sc) {
                if (!isset($counts[(int)$sc['id']])) { continue; }
                $secOut[] = ['id' => (int)$sc['id'], 'name' => $sc['name'],
                    'parent_id' => $sc['parent_id'] === null ? null : (int)$sc['parent_id'],
                    'color' => $sc['color'] ?: null, 'image' => (string)($sc['image'] ?? ''),
                    'count' => $counts[(int)$sc['id']]];
            }
            ok([
                'store' => [
                    'name' => $st['store_name'] ?? 'هايبر ابن الوليد',
                    'branch' => $st['branch'] ?? 'الفرع الرئيسي',
                    'phone' => $st['store_phone'] ?? '',
                    'address' => $st['store_address'] ?? '',
                ],
                'open' => (string)($st['order_accept'] ?? '1') === '1',
                'delivery_fee' => money($st['delivery_fee'] ?? 0),
                'min_order' => money($st['min_order'] ?? 0),
                'note' => (string)($st['orders_note'] ?? ''),
                'loyalty' => (string)($st['loyalty_enabled'] ?? '1') === '1',
                'points_per_egp' => (float)($st['points_per_egp'] ?? 0.1),
                'hours' => (string)($st['order_hours'] ?? ''),
                'greeting' => (string)($st['order_greeting'] ?? ''),
                'support_note' => (string)($st['support_note'] ?? ''),
                'show_offers' => (string)($st['show_offers'] ?? '1') === '1',
                'prep_time' => (string)($st['prep_time'] ?? ''),
                'whatsapp' => (string)($st['order_whatsapp'] ?? ''),
                'offers' => $offers,
                'offer_cards' => $offerOut,
                'banners' => array_values(array_filter(array_map(function ($b) use ($today) {
                    if ((string)$b['from_date'] !== '' && $today < (string)$b['from_date']) { return null; }
                    if ((string)$b['to_date'] !== '' && $today > (string)$b['to_date']) { return null; }
                    return ['id' => (int)$b['id'], 'title' => (string)$b['title'], 'image' => (string)$b['image'],
                        'link_type' => (string)$b['link_type'], 'link_id' => $b['link_id'] === null ? null : (int)$b['link_id'],
                        'position' => (int)($b['position_section_id'] ?? 0)];
                }, all("SELECT * FROM order_banners WHERE active = 1 ORDER BY sort, id")))),
                'sections' => $secOut,
                'best' => $best,
                'fresh' => $fresh,
                'items_count' => count($items),
            ]);
        }

        case 'order_catalog': {
            $st = settings_map();
            $cash = default_warehouse();
            $sections = all("SELECT id, name, parent_id, sort, color, image FROM sections WHERE active = 1 ORDER BY sort, id");
            $rows = all("SELECT i.id, i.name, i.section_id, i.unit, i.is_weighed, i.price, i.min_qty,
                                COALESCE(i.show_cashier,1) AS show_cashier, COALESCE(i.kind,'stock') AS kind,
                                i.image, COALESCE(i.offer_price,0) AS offer_price,
                                COALESCE(st.qty,0) AS qty
                         FROM items i
                         LEFT JOIN stock st ON st.item_id = i.id AND st.warehouse_id = " . (int)$cash . "
                         WHERE i.active = 1 ORDER BY i.name");
            $items = [];
            foreach ($rows as $r) {
                if ((int)$r['show_cashier'] !== 1 || $r['kind'] === 'service') {
                    continue;
                }
                if ((float)$r['price'] <= 0) {
                    continue;
                }
                $items[] = [
                    'id' => (int)$r['id'], 'name' => $r['name'], 'section_id' => (int)$r['section_id'],
                    'unit' => $r['unit'], 'weighed' => (int)$r['is_weighed'] === 1,
                    'price' => money($r['price']), 'qty' => qty3($r['qty']),
                    'image' => ($r['image'] ?? '') ?: null,
                    'offer_price' => money($r['offer_price'] ?? 0),
                ];
            }
            $used = [];
            foreach ($items as $it) {
                $used[(int)$it['section_id']] = true;
            }
            $secOut = [];
            foreach ($sections as $sc) {
                if (isset($used[(int)$sc['id']])) {
                    $secOut[] = ['id' => (int)$sc['id'], 'name' => $sc['name'],
                        'parent_id' => $sc['parent_id'] === null ? null : (int)$sc['parent_id'],
                        'color' => $sc['color'] ?: null,
                        'image' => ($sc['image'] ?? '') ?: null];
                }
            }
            ok([
                'store' => [
                    'name' => $st['store_name'] ?? 'هايبر ابن الوليد',
                    'branch' => $st['branch'] ?? 'الفرع الرئيسي',
                    'phone' => $st['store_phone'] ?? '',
                    'address' => $st['store_address'] ?? '',
                ],
                'open' => (string)($st['order_accept'] ?? '1') === '1',
                'delivery_fee' => money($st['delivery_fee'] ?? 0),
                'min_order' => money($st['min_order'] ?? 0),
                'note' => (string)($st['orders_note'] ?? ''),
                'loyalty' => (string)($st['loyalty_enabled'] ?? '1') === '1',
                'points_per_egp' => (float)($st['points_per_egp'] ?? 0.1),
                'point_value' => (float)($st['point_value'] ?? 0.05),
                'sections' => $secOut,
                'items' => $items,
            ]);
        }

        /* ------------------------------- إدارة طلبات الأونلاين (لوحة الإدارة) */
        case 'orders_list': {
            $u = auth();
            need_manager($u);
            $status = trim((string)body('status', ''));
            $limit = max(1, min(200, (int)body('limit', 60)));
            $where = '';
            $args = [];
            if ($status !== '' && $status !== 'all') { $where = ' WHERE status = ?'; $args[] = $status; }
            $rows = all("SELECT * FROM orders" . $where . " ORDER BY id DESC LIMIT " . $limit, $args);
            $counts = ['new' => 0, 'accepted' => 0, 'ready' => 0, 'done' => 0, 'canceled' => 0];
            foreach (all("SELECT status, COUNT(*) AS c FROM orders GROUP BY status") as $r) {
                $counts[(string)$r['status']] = (int)$r['c'];
            }
            $out = [];
            foreach ($rows as $o) {
                $items = json_decode((string)$o['items_json'], true) ?: [];
                $out[] = [
                    'id' => (int)$o['id'], 'no' => (int)$o['no'], 'status' => (string)$o['status'],
                    'customer' => (string)$o['customer_name'], 'phone' => (string)$o['phone'],
                    'address' => (string)$o['address'], 'note' => (string)$o['note'],
                    'total' => money($o['total']), 'fee' => money($o['delivery_fee'] ?? 0),
                    'otype' => (string)($o['otype'] ?? 'delivery'), 'created_at' => (string)$o['created_at'],
                    'status_at' => (string)($o['status_at'] ?? ''), 'reason' => (string)($o['cancel_reason'] ?? ''),
                    'points_used' => qty3($o['points_used'] ?? 0), 'points_discount' => money($o['points_discount'] ?? 0),
                    'lines' => count($items),
                    'items' => array_map(function ($i) {
                        return ['name' => (string)($i['name'] ?? ''), 'qty' => (float)($i['qty'] ?? 0),
                            'price' => money($i['price'] ?? 0), 'total' => money($i['total'] ?? 0)];
                    }, $items),
                ];
            }
            ok(['orders' => $out, 'counts' => $counts]);
        }

        case 'orders_new_count': {
            $u = auth();
            need_manager($u);
            ok(['count' => (int)val("SELECT COUNT(*) FROM orders WHERE status = 'new'", [], 0)]);
        }

        case 'order_status': {
            $u = auth();
            need_manager($u);
            $id = (int)body('id', 0);
            $to = (string)body('status', '');
            $reason = trim((string)body('reason', ''));
            $flow = ['new', 'accepted', 'ready', 'done', 'canceled'];
            if (!in_array($to, $flow, true)) { fail('حالة غير معروفة'); }
            $o = one("SELECT * FROM orders WHERE id = ?", [$id]);
            if (!$o) { fail('الطلب غير موجود', 404); }
            if ((string)$o['status'] === 'done' || (string)$o['status'] === 'canceled') {
                fail('الطلب ده اتقفل خلاص — مش ممكن تغيير حالته');
            }
            if ($to === 'canceled' && $reason === '') { fail('اكتب سبب الرفض'); }
            q("UPDATE orders SET status = ?, status_at = ?, cancel_reason = ?, seen = 1 WHERE id = ?",
                [$to, now_iso(), $to === 'canceled' ? $reason : '', $id]);
            $names = ['new' => 'جديد', 'accepted' => 'مقبول', 'ready' => 'جاهز', 'done' => 'تم التسليم', 'canceled' => 'مرفوض'];
            audit_add($u, 'admin', 'تحديث طلب أونلاين', 'order', $id, 0,
                'طلب #' . (int)$o['no'] . ' → ' . $names[$to] . ($reason !== '' ? ' — ' . $reason : ''));
            ok(['id' => $id, 'status' => $to]);
        }

        case 'order_seen': {
            $u = auth();
            need_manager($u);
            q("UPDATE orders SET seen = 1 WHERE status = 'new' AND seen = 0");
            ok(['done' => true]);
        }

        // بيانات الولاء بقت لصاحب الحساب بس — مفيش أي بيانات لرقم موبايل لوحده
        case 'order_customer': {
            $c = customer_by_token(customer_token());
            if (!$c) {
                fail('سجّل دخول بحسابك عشان تشوف نقاطك', 401);
            }
            ok(customer_loyalty_payload($c));
        }

        case 'order_me': {
            $c = customer_by_token(customer_token());
            if (!$c) {
                fail('الجلسة انتهت — سجّل دخول تاني', 401);
            }
            ok(customer_loyalty_payload($c));
        }

        // حساب جديد للعميل: أرقام جديدة بس. الرقم اللي عليه نقاط بيتفعّل من الفرع.
        case 'order_register': {
            $name = trim((string)body('name', ''));
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $pass = (string)body('pass', '');
            if (mb_strlen($name) < 2) { fail('اكتب اسمك'); }
            if (strlen($phone) < 10) { fail('اكتب رقم موبايل صحيح'); }
            if (strlen($pass) < 4) { fail('كلمة السر ٤ حروف أو أرقام على الأقل'); }
            $c = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
            if ($c && trim((string)($c['pass_hash'] ?? '')) !== '') {
                fail('الرقم ده عليه حساب بالفعل — سجّل دخول');
            }
            if ($c && (float)$c['points'] > 0) {
                fail('الرقم ده عليه نقاط بالفعل — اطلب من الفرع يفعّل حسابك في دقيقة');
            }
            if ($c) {
                q("UPDATE customers SET name = ?, pass_hash = ?, acc_at = ?, updated_at = ? WHERE id = ?",
                    [$name, password_hash($pass, PASSWORD_DEFAULT), now_iso(), now_iso(), (int)$c['id']]);
                $id = (int)$c['id'];
            } else {
                q("INSERT INTO customers (phone, name, points, total_spent, visits, pass_hash, acc_at, created_at, updated_at)
                   VALUES (?,?,0,0,0,?,?,?,?)",
                    [$phone, $name, password_hash($pass, PASSWORD_DEFAULT), now_iso(), now_iso(), now_iso()]);
                $id = (int)db()->lastInsertId();
            }
            $token = customer_session_start($id, (string)body('device', ''));
            $row = one("SELECT * FROM customers WHERE id = ?", [$id]);
            ok(['token' => $token] + customer_loyalty_payload($row));
        }

        case 'order_login': {
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $pass = (string)body('pass', '');
            if (strlen($phone) < 8 || $pass === '') { fail('اكتب رقمك وكلمة السر'); }
            $c = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
            if (!$c || trim((string)($c['pass_hash'] ?? '')) === '' || !password_verify($pass, (string)$c['pass_hash'])) {
                fail('الرقم أو كلمة السر غير صحيحة', 401);
            }
            $token = customer_session_start((int)$c['id'], (string)body('device', ''));
            ok(['token' => $token] + customer_loyalty_payload($c));
        }

        // نسيت كلمة السر: بيطلب، والفرع بيعمل كلمة سر ويبعتها له على واتساب يدوي.
        // الرد دايمًا واحد، عشان محدش يعرف من الرد إذا كان الرقم عليه حساب أو لأ.
        case 'order_pass_request': {
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $generic = ['message' => 'لو الرقم ده عليه حساب، الفرع هيتواصل معاك على واتساب بكلمة سر جديدة.'];
            if (strlen($phone) < 10) {
                ok($generic);
            }
            // أي عميل موجود في قاعدة العملاء (حتى لو لسه ملهوش كلمة سر) — الفرع بيديله واحدة
            $c = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
            if (!$c) {
                ok($generic);
            }
            $open = one("SELECT * FROM pass_requests WHERE customer_id = ? AND status = 'new' AND created_at >= ?",
                [(int)$c['id'], date('Y-m-d H:i:s', strtotime('-24 hours'))]);
            if (!$open) {
                q("INSERT INTO pass_requests (customer_id, phone, status, note, created_at, expires_at)
                   VALUES (?,?,?,?,?,?)",
                    [(int)$c['id'], $phone, 'new', mb_substr((string)body('note', ''), 0, 200),
                     now_iso(), date('Y-m-d H:i:s', strtotime('+7 days'))]);
            }
            ok($generic);
        }

        case 'order_logout': {
            $t = customer_token();
            if ($t !== '') { q("DELETE FROM customer_sessions WHERE token = ?", [$t]); }
            ok();
        }

        case 'order_track': {
            $no = (int)body('no', 0);
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $o = one("SELECT * FROM orders WHERE no = ?", [$no]);
            if (!$o || preg_replace('/[^0-9]/', '', (string)$o['phone']) !== $phone) {
                fail('مفيش طلب بالرقم ده', 404);
            }
            $items = json_decode((string)$o['items_json'], true) ?: [];
            ok(['order' => [
                'no' => (int)$o['no'], 'status' => $o['status'], 'total' => money($o['total']),
                'otype' => $o['otype'], 'created_at' => $o['created_at'], 'items' => $items,
                'reason' => (string)($o['cancel_reason'] ?? ''),
                'prep_time' => (string)(settings_map()['prep_time'] ?? ''),
                'whatsapp' => (string)(settings_map()['order_whatsapp'] ?? ''),
            ]]);
        }

        case 'order_reorder': {
            // إعادة طلب سابق: بترجع الأصناف اللي لسه متاحة بسعرها الحالي
            $no = (int)body('no', 0);
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $o = one("SELECT * FROM orders WHERE no = ?", [$no]);
            if (!$o || preg_replace('/[^0-9]/', '', (string)$o['phone']) !== $phone) {
                fail('مش لاقي الطلب ده', 404);
            }
            $items = json_decode((string)$o['items_json'], true) ?: [];
            $out = [];
            $missing = 0;
            foreach ($items as $it) {
                $id = (int)($it['item_id'] ?? 0);
                $qty = (float)($it['qty'] ?? 0);
                if ($id <= 0 || $qty <= 0) { continue; }
                $row = one("SELECT i.id, i.name, i.price, COALESCE(i.offer_price,0) AS offer_price,
                                   COALESCE(i.show_cashier,1) AS show_cashier, COALESCE(i.kind,'stock') AS kind,
                                   i.active
                            FROM items i WHERE i.id = ?", [$id]);
                if (!$row || (int)$row['active'] !== 1 || (int)$row['show_cashier'] !== 1 || $row['kind'] === 'service') {
                    $missing++;
                    continue;
                }
                $price = (float)$row['offer_price'] > 0 && (float)$row['offer_price'] < (float)$row['price']
                    ? (float)$row['offer_price'] : (float)$row['price'];
                if ($price <= 0) { $missing++; continue; }
                $out[] = ['item_id' => $id, 'name' => (string)$row['name'], 'qty' => $qty, 'price' => money($price)];
            }
            ok(['lines' => $out, 'missing' => $missing, 'order_no' => $no]);
        }

        case 'order_new': {
            // تُستدعى من تطبيق العملاء (بدون تسجيل دخول)
            $st = settings_map();
            if ((string)($st['order_accept'] ?? '1') !== '1') {
                fail('استقبال الطلبات مقفول دلوقتي — كلم الفرع');
            }
            $name  = trim((string)body('name', ''));
            $phone = preg_replace('/[^0-9]/', '', (string)body('phone', ''));
            $otype = (string)body('otype', 'delivery') === 'pickup' ? 'pickup' : 'delivery';
            $addr  = trim((string)body('address', ''));
            if (mb_strlen($name) < 2) {
                fail('اكتب اسمك');
            }
            if (strlen($phone) < 10) {
                fail('اكتب رقم موبايل صحيح');
            }
            if ($otype === 'delivery' && mb_strlen($addr) < 6) {
                fail('اكتب العنوان بالتفصيل');
            }
            $items = (array)body('items', []);
            if (!$items) {
                fail('الطلب فاضي');
            }
            $prepared = [];
            $subtotal = 0.0;
            foreach ($items as $l) {
                $item = one("SELECT * FROM items WHERE id = ? AND active = 1", [(int)($l['item_id'] ?? 0)]);
                if (!$item) {
                    continue;
                }
                if ((int)($item['show_cashier'] ?? 1) !== 1) {
                    continue;
                }
                $qty = qty3($l['qty'] ?? 0);
                if ($qty <= 0) {
                    continue;
                }
                if (($item['kind'] ?? 'stock') === 'service' || (float)$item['price'] <= 0) {
                    continue;
                }
                $lineTotal = money($qty * $item['price']);
                $subtotal += $lineTotal;
                $prepared[] = ['item_id' => (int)$item['id'], 'name' => $item['name'], 'qty' => $qty,
                    'price' => money($item['price']), 'total' => $lineTotal];
            }
            if (!$prepared) {
                fail('مفيش أصناف متاحة في الطلب');
            }
            $minOrder = money($st['min_order'] ?? 0);
            if ($minOrder > 0 && $subtotal < $minOrder) {
                fail('أقل قيمة للطلب ' . $minOrder . ' ج.م');
            }
            $fee = $otype === 'delivery' ? money($st['delivery_fee'] ?? 0) : 0.0;
            // نقاط الولاء على الطلب: نفس قواعد الكاشير (أقل عدد للاستبدال + أقصى نسبة من الفاتورة)
            $pointsWanted = qty3(body('points_used', 0));
            $pointsDiscount = 0.0;
            if ($pointsWanted > 0) {
                if ((string)($st['loyalty_enabled'] ?? '1') !== '1') {
                    fail('برنامج الولاء مقفول دلوقتي — الطلب من غير نقاط');
                }
                $pv = (float)($st['point_value'] ?? 0.05);
                $minR = (float)($st['loyalty_min_redeem'] ?? 100);
                $maxPct = (float)($st['loyalty_max_pct'] ?? 100);
                $cust = customer_by_token(customer_token());
                if (!$cust || preg_replace('/[^0-9]/', '', (string)$cust['phone']) !== $phone) {
                    fail('استخدام النقاط محتاج تسجيل دخول بحسابك');
                }
                if ($pv <= 0) {
                    fail('قيمة النقطة مش متظبطة — كلم الفرع');
                }
                if ($pointsWanted < $minR) {
                    fail('أقل عدد نقاط للاستبدال ' . qty3($minR) . ' نقطة');
                }
                if ($pointsWanted > (float)$cust['points'] + 0.0005) {
                    fail('النقاط المتاحة على الرقم ده ' . qty3($cust['points']) . ' نقطة');
                }
                $cap = money($subtotal * ($maxPct > 0 ? $maxPct : 100) / 100);
                $pointsDiscount = money(min($pointsWanted * $pv, $cap));
                if ($pointsDiscount <= 0) {
                    fail('مش ممكن استخدام نقاط في الطلب ده');
                }
                $pointsWanted = qty3($pointsDiscount / $pv);
            }
            $total = money($subtotal + $fee - $pointsDiscount);
            q("UPDATE counters SET v = v + 1 WHERE k = ?", ['order_seq']);
            $no = (int)val("SELECT v FROM counters WHERE k = ?", ['order_seq'], 1);
            q("INSERT INTO orders (no, customer_name, phone, address, note, total, status, items_json, created_at, otype, delivery_fee, points_used, points_discount)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [$no, $name, $phone, $otype === 'delivery' ? $addr : '',
                 (string)body('note', ''), money($total), 'new', json_encode($prepared, JSON_UNESCAPED_UNICODE),
                 now_iso(), $otype, money($fee), qty3($pointsWanted), money($pointsDiscount)]);
            $per = (float)($st['points_per_egp'] ?? 0.1);
            ok(['order_no' => $no, 'subtotal' => money($subtotal), 'delivery_fee' => money($fee),
                'total' => money($total), 'otype' => $otype,
                'points_used' => qty3($pointsWanted), 'points_discount' => money($pointsDiscount),
                'points_expected' => (string)($st['loyalty_enabled'] ?? '1') === '1' ? floor($total * $per) : 0]);
        }

        case 'orders_watch': {
            auth();
            $since = (int)body('since', 0);
            $new = all("SELECT id, no, customer_name, phone, total, created_at FROM orders WHERE status = 'new' ORDER BY id DESC LIMIT 20");
            $maxId = (int)val("SELECT COALESCE(MAX(id),0) FROM orders", [], 0);
            ok(['count' => count($new), 'orders' => $new, 'max_id' => $maxId, 'has_new' => $maxId > $since]);
        }

        case 'orders_list': {
            auth();
            $st = (string)body('status', 'new');
            $rows = all("SELECT id, no, customer_name, phone, address, note, total, status, items_json, invoice_id, created_at,
                                COALESCE(points_used,0) AS points_used, COALESCE(points_discount,0) AS points_discount
                         FROM orders WHERE status = ? ORDER BY id DESC LIMIT 50", [$st]);
            foreach ($rows as &$r) {
                $r['items'] = json_decode((string)$r['items_json'], true) ?: [];
                unset($r['items_json']);
                $r['total'] = money($r['total']);
                $r['points_used'] = qty3($r['points_used']);
                $r['points_discount'] = money($r['points_discount']);
            }
            unset($r);
            ok(['orders' => $rows]);
        }

        case 'order_confirm': {
            $u = auth();
            $id = (int)body('id', 0);
            $o = one("SELECT * FROM orders WHERE id = ?", [$id]);
            if (!$o || !in_array((string)$o['status'], ['new', 'accepted', 'ready'], true)) {
                fail('الطلب غير موجود أو تم التعامل معه', 404);
            }
            $items = json_decode((string)$o['items_json'], true) ?: [];
            $lines = [];
            foreach ($items as $it) {
                $lines[] = ['item_id' => (int)$it['item_id'], 'qty' => (float)$it['qty']];
            }
            $pointsReq = qty3($o['points_used'] ?? 0);
            $dropped = '';
            try {
                $res = create_sale($u, [
                    'lines'    => $lines,
                    'discount' => 0,
                    'payments' => ['cash' => money($o['total'])],
                    'phone'    => (string)$o['phone'],
                    'device'   => (string)body('device', ''),
                    'note'     => 'طلب أونلاين رقم ' . $o['no'],
                    'uuid'     => 'order-' . $id,
                    'force'    => true,
                    'kind'     => 'sale',
                    'points_used' => $pointsReq,
                    'points_source' => 'online',
                ]);
            } catch (Throwable $ex) {
                if ($pointsReq <= 0) { throw $ex; }
                // نقاط العميل اتغيرت بعد ما طلب: بنأكد الطلب من غير النقاط وبنبلّغ الفرع بالسبب
                $dropped = $ex->getMessage();
                $res = create_sale($u, [
                    'lines'    => $lines,
                    'discount' => 0,
                    'payments' => ['cash' => money($o['total'])],
                    'phone'    => (string)$o['phone'],
                    'device'   => (string)body('device', ''),
                    'note'     => 'طلب أونلاين رقم ' . $o['no'] . ' — من غير نقاط: ' . $dropped,
                    'uuid'     => 'order-' . $id,
                    'force'    => true,
                    'kind'     => 'sale',
                    'points_used' => 0,
                    'points_source' => 'online',
                ]);
            }
            $inv = $res['invoice'];
            $usedActual = qty3($inv['points_used'] ?? 0);
            $pvNow = (float)(settings_map()['point_value'] ?? 0.05);
            $discActual = money($usedActual * $pvNow);
            $newTotal = money((float)$inv['total'] + (float)$o['delivery_fee']);
            q("UPDATE orders SET status = 'done', status_at = ?, invoice_id = ?, confirmed_at = ?, total = ?, points_used = ?, points_discount = ? WHERE id = ?",
                [now_iso(), (int)$inv['id'], now_iso(), $newTotal, $usedActual, $discActual, $id]);
            ok(['invoice' => $inv, 'shortages' => $res['shortages'], 'points_used' => $usedActual,
                'points_discount' => $discActual, 'total' => $newTotal, 'points_dropped' => $dropped]);
        }

        case 'order_cancel': {
            auth();
            $id = (int)body('id', 0);
            q("UPDATE orders SET status = 'canceled', confirmed_at = ? WHERE id = ? AND status = 'new'", [now_iso(), $id]);
            ok();
        }

        case 'settings_save': {
            $u = auth();
            need_manager($u);
            $vals = (array)body('settings', []);
            $changed = [];
            foreach ($vals as $k => $v) {
                $old = val("SELECT v FROM settings WHERE k = ?", [$k], null);
                if ($old === null) {
                    q("INSERT INTO settings (k, v) VALUES (?, ?)", [$k, (string)$v]);
                    $changed[] = $k;
                } elseif ((string)$old !== (string)$v) {
                    q("UPDATE settings SET v = ? WHERE k = ?", [(string)$v, $k]);
                    $changed[] = $k;
                }
            }
            if ($changed) {
                audit_add($u, 'admin', 'تعديل إعدادات النظام', 'settings', null, 0, implode(', ', array_slice($changed, 0, 20)));
            }
            ok(['settings' => settings_map()]);
        }

        default:
            fail('العملية دي غير متاحة', 404);
    }
} catch (PDOException $e) {
    if (db()->inTransaction()) {
        db()->rollBack();
    }
    error_log('DB error: ' . $e->getMessage());
    fail('حصلت مشكلة مؤقتة، جرّب تاني بعد لحظات', 500);
} catch (Throwable $e) {
    if (db()->inTransaction()) {
        db()->rollBack();
    }
    error_log('Error: ' . $e->getMessage());
    fail('حصلت مشكلة مؤقتة، جرّب تاني بعد لحظات', 500);
}

// ===================================================================== مساعدات

function invoice_full(int $id): ?array
{
    $inv = one("SELECT i.*, u.name AS cashier FROM invoices i LEFT JOIN users u ON u.id = i.user_id WHERE i.id = ?", [$id]);
    if (!$inv) {
        return null;
    }
    $lines = all("SELECT id, item_id, name, qty, price, cost, discount, total, returned, kind, machine FROM invoice_lines WHERE invoice_id = ? ORDER BY id", [$id]);
    foreach ($lines as &$l) {
        $l['id']       = (int)$l['id'];
        $l['item_id']  = $l['item_id'] === null ? null : (int)$l['item_id'];
        $l['qty']      = qty3($l['qty']);
        $l['returned'] = qty3($l['returned']);
        $l['price']    = money($l['price']);
        $l['discount'] = money($l['discount']);
        $l['total']    = money($l['total']);
        $l['cost']     = money($l['cost']);
    }
    unset($l);
    $inv['id']      = (int)$inv['id'];
    $inv['no']      = (int)$inv['no'];
    $inv['total']   = money($inv['total']);
    $inv['subtotal'] = money($inv['subtotal']);
    $inv['discount'] = money($inv['discount']);
    $inv['pay_cash'] = money($inv['pay_cash']);
    $inv['pay_visa'] = money($inv['pay_visa']);
    $inv['pay_fawry'] = money($inv['pay_fawry']);
    $inv['pay_makseb'] = money($inv['pay_makseb']);
    $mp = [];
    if (!empty($inv['pay_machines'])) {
        $dec = json_decode((string)$inv['pay_machines'], true);
        if (is_array($dec)) {
            foreach ($dec as $k => $v) {
                $mp[(string)$k] = money($v);
            }
        }
    }
    $inv['pay_machines'] = $mp;
    $ps = [];
    if (!empty($inv['pay_split'])) {
        $dec2 = json_decode((string)$inv['pay_split'], true);
        if (is_array($dec2)) {
            foreach ($dec2 as $k => $v) {
                $ps[(string)$k] = money($v);
            }
        }
    } else {
        if ($inv['pay_cash'] > 0) { $ps['cash'] = money($inv['pay_cash']); }
        if ($inv['pay_visa'] > 0) { $ps['visa'] = money($inv['pay_visa']); }
    }
    $inv['payments'] = $ps;
    $inv['change_due'] = money($inv['change_due']);
    $inv['service_total'] = money($inv['service_total'] ?? 0);
    $inv['points_used'] = qty3($inv['points_used'] ?? 0);
    $inv['points_earned'] = qty3($inv['points_earned'] ?? 0);
    $inv['lines']   = $lines;
    return $inv;
}



/* ------------------------------------------------------------ استيراد الأصناف */
function csv_parse(string $raw): array
{
    if (!mb_check_encoding($raw, 'UTF-8')) {
        $conv = @iconv('Windows-1256', 'UTF-8//IGNORE', $raw);
        if ($conv !== false && $conv !== '') {
            $raw = $conv;
        }
    }
    $raw = str_replace(["\r\n", "\r"], "\n", $raw);
    $first = (string)strtok($raw, "\n");
    $delims = [',' => 0, ';' => 0, "\t" => 0, '|' => 0];
    foreach ($delims as $d => $_) {
        $delims[$d] = substr_count($first, $d);
    }
    arsort($delims);
    $delim = (string)array_key_first($delims);
    if ($delims[$delim] === 0) {
        $delim = ',';
    }
    $rows = [];
    foreach (explode("\n", $raw) as $line) {
        if (trim($line) === '') {
            continue;
        }
        $cells = str_getcsv($line, $delim, '"', '\\');
        $rows[] = array_map(function ($c) {
            return trim((string)$c);
        }, $cells);
    }
    return $rows;
}

function xlsx_parse(string $bytes): array
{
    $tmp = tempnam(sys_get_temp_dir(), 'xlsx');
    file_put_contents($tmp, $bytes);
    $rows = [];
    try {
        $zip = new ZipArchive();
        if ($zip->open($tmp) !== true) {
            throw new RuntimeException('الملف مش ملف Excel صالح');
        }
        $shared = [];
        $ss = $zip->getFromName('xl/sharedStrings.xml');
        if ($ss !== false) {
            $xml = @simplexml_load_string($ss);
            if ($xml) {
                foreach ($xml->si as $si) {
                    $txt = '';
                    if (isset($si->t)) {
                        $txt = (string)$si->t;
                    } else {
                        foreach ($si->r as $r) {
                            $txt .= (string)$r->t;
                        }
                    }
                    $shared[] = $txt;
                }
            }
        }
        $sheetName = 'xl/worksheets/sheet1.xml';
        if ($zip->getFromName($sheetName) === false) {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $n = (string)$zip->getNameIndex($i);
                if (strpos($n, 'xl/worksheets/sheet') === 0) {
                    $sheetName = $n;
                    break;
                }
            }
        }
        $sheetXml = $zip->getFromName($sheetName);
        if ($sheetXml === false) {
            throw new RuntimeException('مفيش شيت في ملف الإكسل');
        }
        $xml = @simplexml_load_string($sheetXml);
        if (!$xml) {
            throw new RuntimeException('تعذّر قراءة شيت الإكسل');
        }
        foreach ($xml->sheetData->row as $row) {
            $cells = [];
            $maxIdx = -1;
            foreach ($row->c as $c) {
                $ref = (string)$c['r'];
                preg_match('/^([A-Z]+)/', $ref, $m);
                $colLetters = $m[1] ?? 'A';
                $idx = 0;
                for ($k = 0; $k < strlen($colLetters); $k++) {
                    $idx = $idx * 26 + (ord($colLetters[$k]) - 64);
                }
                $idx -= 1;
                $type = (string)$c['t'];
                if ($type === 's') {
                    $vi = (int)$c->v;
                    $val = $shared[$vi] ?? '';
                } elseif ($type === 'inlineStr') {
                    $val = (string)$c->is->t;
                } else {
                    $val = (string)$c->v;
                }
                $cells[$idx] = trim($val);
                if ($idx > $maxIdx) {
                    $maxIdx = $idx;
                }
            }
            $line = [];
            for ($i = 0; $i <= $maxIdx; $i++) {
                $line[] = $cells[$i] ?? '';
            }
            if (implode('', $line) !== '') {
                $rows[] = $line;
            }
        }
        $zip->close();
    } finally {
        @unlink($tmp);
    }
    return $rows;
}

function pdf_text_parse(string $bytes): array
{
    $text = '';
    if (preg_match_all('/stream\r?\n?(.*?)endstream/s', $bytes, $m)) {
        foreach ($m[1] as $stream) {
            $data = @gzuncompress($stream);
            if ($data === false) {
                $data = $stream;
            }
            if (strpos($data, 'Tj') === false && strpos($data, 'TJ') === false) {
                continue;
            }
            if (preg_match_all('/\((?:\\\\.|[^\\\\()])*\)\s*Tj|\[(.*?)\]\s*TJ/s', $data, $mm)) {
                foreach ($mm[0] as $chunk) {
                    if (preg_match_all('/\((?:\\\\.|[^\\\\()])*\)/s', $chunk, $parts)) {
                        foreach ($parts[0] as $p) {
                            $t = substr($p, 1, -1);
                            $t = str_replace(['\\(', '\\)', '\\\\'], ['(', ')', '\\'], $t);
                            $text .= $t;
                        }
                    }
                    $text .= "\n";
                }
            }
        }
    }
    $lines = [];
    foreach (explode("\n", $text) as $ln) {
        $ln = trim($ln);
        if ($ln === '') {
            continue;
        }
        if (strpos($ln, ',') !== false || strpos($ln, ';') !== false || strpos($ln, "\t") !== false) {
            $cells = preg_split('/\s*[,;\t]\s*/u', $ln);
        } else {
            $cells = preg_split('/\s{2,}/u', $ln);
        }
        $cells = array_values(array_filter(array_map(function ($c) {
            return trim((string)$c);
        }, $cells ?: []), function ($c) {
            return $c !== '';
        }));
        if (!$cells) {
            continue;
        }
        $lines[] = $cells;
    }
    return $lines;
}

function import_rows_from_file(string $name, string $bytes): array
{
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    if ($ext === 'csv' || $ext === 'txt') {
        return csv_parse($bytes);
    }
    if ($ext === 'xlsx') {
        return xlsx_parse($bytes);
    }
    if ($ext === 'pdf') {
        return pdf_text_parse($bytes);
    }
    if ($ext === 'xls') {
        throw new RuntimeException('صيغة xls القديمة مش مدعومة — احفظ الملف xlsx أو CSV');
    }
    throw new RuntimeException('صيغة الملف غير مدعومة — استخدم xlsx أو csv أو pdf');
}

function guess_mapping(array $header): array
{
    $map = ['name' => -1, 'code' => -1, 'cost' => -1, 'weighed' => -1, 'section' => -1, 'unit' => -1, 'wholesale' => -1, 'half' => -1, 'retail' => -1, 'qty' => -1, 'barcode' => -1];
    foreach ($header as $i => $h) {
        $h = trim((string)$h);
        $low = mb_strtolower($h);
        if ($map['code'] < 0 && mb_strpos($h, 'باركود') === false && (mb_strpos($h, 'كود') !== false || mb_strpos($low, 'code') !== false || mb_strpos($low, 'sku') !== false)) {
            $map['code'] = $i;
            continue;
        }
        if ($map['cost'] < 0 && (mb_strpos($h, 'تكلفة') !== false || mb_strpos($low, 'cost') !== false)) {
            $map['cost'] = $i;
            continue;
        }
        if ($map['weighed'] < 0 && (mb_strpos($h, 'كيلو') !== false || mb_strpos($h, 'بالوزن') !== false || mb_strpos($low, 'weigh') !== false || mb_strpos($low, 'kilo') !== false)) {
            $map['weighed'] = $i;
            continue;
        }
        if ($map['name'] < 0 && (mb_strpos($h, 'اسم') !== false || mb_strpos($low, 'name') !== false || mb_strpos($h, 'صنف') !== false || mb_strpos($h, 'منتج') !== false)) {
            $map['name'] = $i;
            continue;
        }
        if ($map['barcode'] < 0 && (mb_strpos($low, 'barcode') !== false || mb_strpos($h, 'باركود') !== false)) {
            $map['barcode'] = $i;
            continue;
        }
        if ($map['section'] < 0 && (mb_strpos($h, 'قسم') !== false || mb_strpos($low, 'categ') !== false || mb_strpos($h, 'تصنيف') !== false)) {
            $map['section'] = $i;
            continue;
        }
        if ($map['unit'] < 0 && (mb_strpos($h, 'وحدة') !== false || mb_strpos($low, 'unit') !== false)) {
            $map['unit'] = $i;
            continue;
        }
        if ($map['wholesale'] < 0 && (mb_strpos($h, 'جملة') !== false || mb_strpos($low, 'whole') !== false)) {
            $map['wholesale'] = $i;
            continue;
        }
        if ($map['half'] < 0 && (mb_strpos($h, 'نصف') !== false || mb_strpos($low, 'half') !== false)) {
            $map['half'] = $i;
            continue;
        }
        if ($map['retail'] < 0 && (mb_strpos($h, 'قطاعي') !== false || mb_strpos($h, 'بيع') !== false || mb_strpos($low, 'retail') !== false || mb_strpos($low, 'price') !== false || mb_strpos($h, 'سعر') !== false)) {
            $map['retail'] = $i;
            continue;
        }
        if ($map['qty'] < 0 && (mb_strpos($h, 'كمية') !== false || mb_strpos($h, 'رصيد') !== false || mb_strpos($low, 'qty') !== false || mb_strpos($low, 'stock') !== false)) {
            $map['qty'] = $i;
            continue;
        }
    }
    return $map;
}

function import_num($v): float
{
    $v = trim((string)$v);
    $v = str_replace(['٬', ',', ' '], '', $v);
    $v = str_replace(['٫'], '.', $v);
    if (preg_match('/-?\d+(\.\d+)?/', $v, $m)) {
        return (float)$m[0];
    }
    return 0.0;
}


/* ------------------------------------------------------------- المحاسبة */
function coa(): array
{
    return [
        '1000' => ['الخزينة النقدية', 'asset'],
        '1010' => ['البنك / الفيزا', 'asset'],
        '1020' => ['المحافظ الإلكترونية', 'asset'],
        '1100' => ['المخزون', 'asset'],
        '1200' => ['العملاء (مدينون)', 'asset'],
        '2000' => ['الموردون (دائنون)', 'liability'],
        '3000' => ['أرصدة افتتاحية / حقوق ملكية', 'equity'],
        '4000' => ['إيرادات المبيعات', 'revenue'],
        '4010' => ['مرتجع مبيعات', 'revenue'],
        '4020' => ['إيرادات خدمات ومكنات', 'revenue'],
        '5000' => ['تكلفة المبيعات', 'expense'],
        '5100' => ['مصروفات رواتب', 'expense'],
        '5110' => ['مصروفات إيجار', 'expense'],
        '5120' => ['مصروفات كهرباء', 'expense'],
        '5190' => ['مصروفات أخرى', 'expense'],
        '5200' => ['خصم مسموح به', 'expense'],
    ];
}

function acc_expense_code(string $cat): string
{
    if (mb_strpos($cat, 'رواتب') !== false || mb_strpos($cat, 'مرتب') !== false) { return '5100'; }
    if (mb_strpos($cat, 'إيجار') !== false || mb_strpos($cat, 'ايجار') !== false) { return '5110'; }
    if (mb_strpos($cat, 'كهرب') !== false) { return '5120'; }
    return '5190';
}


function need_owner_or_manager_close(array $u): void
{
    if (!is_manager($u)) {
        fail('تقفيل الفترة للمدير أو صاحب النشاط فقط', 403);
    }
}

function acc_period_of(string $date): string
{
    return substr($date, 0, 7);
}

function acc_is_closed(string $period): bool
{
    return (int)val("SELECT COUNT(*) FROM acc_periods WHERE period = ? AND status = 'closed'", [$period], 0) > 0;
}

function acc_assert_open(string $date): void
{
    $per = acc_period_of($date);
    if (acc_is_closed($per)) {
        fail('فترة ' . $per . ' مقفولة محاسبيًا — مش ممكن التسجيل فيها. صاحب النشاط بس يقدر يفتحها من صفحة المحاسبة.', 423);
    }
}

function acc_split(array $inv): array
{
    $out = ['cash' => 0.0, 'visa' => 0.0, 'wallet' => 0.0, 'other' => 0.0];
    $dec = $inv['pay_split'] ? json_decode((string)$inv['pay_split'], true) : null;
    if (is_array($dec) && $dec) {
        foreach ($dec as $k => $v) {
            $k = (string)$k;
            if ($k === 'cash') { $out['cash'] += (float)$v; }
            elseif ($k === 'visa') { $out['visa'] += (float)$v; }
            elseif ($k === 'wallet' || $k === 'instapay') { $out['wallet'] += (float)$v; }
            else { $out['other'] += (float)$v; }
        }
        return $out;
    }
    $out['cash'] = (float)$inv['pay_cash'];
    $out['visa'] = (float)$inv['pay_visa'];
    return $out;
}

function acc_add(array &$rows, string $date, string $code, float $debit, float $credit, string $refType, ?int $refId, string $note): void
{
    if (abs($debit) < 0.0001 && abs($credit) < 0.0001) {
        return;
    }
    $rows[] = [$date, acc_period_of($date), $code, money($debit), money($credit), $refType, $refId, $note];
}

function acc_build(string $period): array
{
    $from = $period . '-01 00:00:00';
    $to = date('Y-m-t', strtotime($period . '-01')) . ' 23:59:59';
    q("DELETE FROM acc_journal WHERE period = ?", [$period]);
    $rows = [];

    // فواتير البيع والمرتجع
    foreach (all("SELECT * FROM invoices WHERE created_at BETWEEN ? AND ? ORDER BY id", [$from, $to]) as $inv) {
        $d = substr((string)$inv['created_at'], 0, 10);
        $no = (int)$inv['no'];
        if ($inv['kind'] === 'sale') {
            $cost = (float)val("SELECT COALESCE(SUM(cost * qty),0) FROM invoice_lines WHERE invoice_id = ?", [(int)$inv['id']], 0);
            acc_add($rows, $d, '4000', 0, (float)$inv['subtotal'], 'invoice', (int)$inv['id'], 'فاتورة بيع رقم ' . $no);
            $sp = acc_split($inv);
            acc_add($rows, $d, '1000', $sp['cash'], 0, 'invoice', (int)$inv['id'], 'نقدية فاتورة ' . $no);
            acc_add($rows, $d, '1010', $sp['visa'], 0, 'invoice', (int)$inv['id'], 'فيزا فاتورة ' . $no);
            acc_add($rows, $d, '1020', $sp['wallet'], 0, 'invoice', (int)$inv['id'], 'محفظة فاتورة ' . $no);
            acc_add($rows, $d, '1000', $sp['other'], 0, 'invoice', (int)$inv['id'], 'دفعات أخرى فاتورة ' . $no);
            if ((float)$inv['discount'] > 0) {
                acc_add($rows, $d, '5200', (float)$inv['discount'], 0, 'invoice', (int)$inv['id'], 'خصم فاتورة ' . $no);
            }
            acc_add($rows, $d, '5000', $cost, 0, 'invoice', (int)$inv['id'], 'تكلفة مبيعات فاتورة ' . $no);
            acc_add($rows, $d, '1100', 0, $cost, 'invoice', (int)$inv['id'], 'صرف مخزون فاتورة ' . $no);
        } else {
            $cost = (float)val("SELECT COALESCE(SUM(cost * qty),0) FROM invoice_lines WHERE invoice_id = ?", [(int)$inv['id']], 0);
            acc_add($rows, $d, '4010', (float)$inv['total'], 0, 'invoice', (int)$inv['id'], 'مرتجع رقم ' . $no);
            acc_add($rows, $d, '1000', 0, (float)$inv['total'], 'invoice', (int)$inv['id'], 'رد نقدية مرتجع ' . $no);
            acc_add($rows, $d, '1100', $cost, 0, 'invoice', (int)$inv['id'], 'مرتجع مخزون ' . $no);
            acc_add($rows, $d, '5000', 0, $cost, 'invoice', (int)$inv['id'], 'عكس تكلفة مرتجع ' . $no);
        }
    }

    // المشتريات ودفعاتها
    foreach (all("SELECT p.*, COALESCE(s.name,'') AS supplier FROM purchases p
                  LEFT JOIN suppliers s ON s.id = p.supplier_id
                  WHERE p.created_at BETWEEN ? AND ? ORDER BY p.id", [$from, $to]) as $pu) {
        $d = substr((string)$pu['created_at'], 0, 10);
        acc_add($rows, $d, '1100', (float)$pu['total'], 0, 'purchase', (int)$pu['id'], 'مشتريات رقم ' . $pu['no'] . ' — ' . $pu['supplier']);
        acc_add($rows, $d, '2000', 0, (float)$pu['total'], 'purchase', (int)$pu['id'], 'مستحق مورد ' . $pu['supplier']);
        if ((float)$pu['paid'] > 0) {
            acc_add($rows, $d, '2000', (float)$pu['paid'], 0, 'purchase', (int)$pu['id'], 'سداد مع فاتورة ' . $pu['no']);
            acc_add($rows, $d, '1000', 0, (float)$pu['paid'], 'purchase', (int)$pu['id'], 'نقدية مدفوعة فاتورة ' . $pu['no']);
        }
    }

    // سداد موردين مستقل
    foreach (all("SELECT l.*, COALESCE(s.name,'') AS supplier FROM supplier_ledger l
                  LEFT JOIN suppliers s ON s.id = l.supplier_id
                  WHERE l.kind = 'payment' AND l.ref_type = 'manual' AND l.created_at BETWEEN ? AND ?", [$from, $to]) as $sl) {
        $d = substr((string)$sl['created_at'], 0, 10);
        $amt = abs((float)$sl['amount']);
        acc_add($rows, $d, '2000', $amt, 0, 'supplier_pay', (int)$sl['id'], 'سداد مورد ' . $sl['supplier']);
        acc_add($rows, $d, '1000', 0, $amt, 'supplier_pay', (int)$sl['id'], 'نقدية سداد مورد ' . $sl['supplier']);
    }

    // المصروفات (بما فيها سداد المرتبات)
    foreach (all("SELECT * FROM expenses WHERE created_at BETWEEN ? AND ?", [$from, $to]) as $ex) {
        $d = substr((string)$ex['created_at'], 0, 10);
        $code = acc_expense_code((string)$ex['category']);
        acc_add($rows, $d, $code, (float)$ex['amount'], 0, 'expense', (int)$ex['id'], 'مصروف: ' . $ex['category'] . ($ex['note'] ? ' — ' . $ex['note'] : ''));
        acc_add($rows, $d, '1000', 0, (float)$ex['amount'], 'expense', (int)$ex['id'], 'نقدية مصروف: ' . $ex['category']);
    }

    // حركات خزينة يدوية فقط (توريد الورديات وحركات المستندات بتتحسب من مستنداتها)
    foreach (all("SELECT * FROM cash_moves WHERE ref_type = 'manual' AND created_at BETWEEN ? AND ?", [$from, $to]) as $cm) {
        $d = substr((string)$cm['created_at'], 0, 10);
        if ($cm['dir'] === 'in') {
            acc_add($rows, $d, '1000', (float)$cm['amount'], 0, 'cash', (int)$cm['id'], 'إيداع: ' . ($cm['note'] ?: 'حركة خزينة'));
            acc_add($rows, $d, '3000', 0, (float)$cm['amount'], 'cash', (int)$cm['id'], 'مصدر الإيداع');
        } else {
            acc_add($rows, $d, '5190', (float)$cm['amount'], 0, 'cash', (int)$cm['id'], 'صرف: ' . ($cm['note'] ?: 'حركة خزينة'));
            acc_add($rows, $d, '1000', 0, (float)$cm['amount'], 'cash', (int)$cm['id'], 'نقدية صرف');
        }
    }

    // مخزون أول الفترة = المخزون الحالي + تكلفة المباع − المشتريات (تقديري من الحركة)
    $cogs = (float)val("SELECT COALESCE(SUM(l.cost * l.qty),0) FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                        WHERE i.kind='sale' AND COALESCE(l.kind,'stock') <> 'service' AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
    $retCost = (float)val("SELECT COALESCE(SUM(l.cost * l.qty),0) FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
                        WHERE i.kind='return' AND i.created_at BETWEEN ? AND ?", [$from, $to], 0);
    $purch = (float)val("SELECT COALESCE(SUM(total),0) FROM purchases WHERE created_at BETWEEN ? AND ?", [$from, $to], 0);
    $stockNow = (float)val("SELECT COALESCE(SUM(s.qty * i.cost),0) FROM stock s JOIN items i ON i.id = s.item_id", [], 0);
    $openingInv = round(max(0, $stockNow + ($cogs - $retCost) - $purch), 2);
    if ($openingInv > 0) {
        acc_add($rows, $period . '-01', '1100', $openingInv, 0, 'opening', null, 'مخزون أول الفترة (تقديري)');
    }

    // موازنة الأرصدة الافتتاحية — الفرق بيتحط على حساب حقوق الملكية عشان الميزان يتوازن
    $dr = 0.0;
    $cr = 0.0;
    foreach ($rows as $r) { $dr += $r[3]; $cr += $r[4]; }
    $diff = round($dr - $cr, 2);
    if (abs($diff) > 0.009) {
        if ($diff > 0) {
            acc_add($rows, $period . '-01', '3000', 0, $diff, 'opening', null, 'أرصدة افتتاحية / تسوية الفترة');
        } else {
            acc_add($rows, $period . '-01', '3000', abs($diff), 0, 'opening', null, 'أرصدة افتتاحية / تسوية الفترة');
        }
    }

    $pdo = db();
    foreach ($rows as $r) {
        q("INSERT INTO acc_journal (pdate, period, code, debit, credit, ref_type, ref_id, note, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)",
            [$r[0], $r[1], $r[2], $r[3], $r[4], $r[5], $r[6], $r[7], now_iso()]);
    }
    return ['rows' => count($rows)];
}

function acc_trial_rows(string $period): array
{
    $rows = [];
    $coa = coa();
    foreach (all("SELECT code, COALESCE(SUM(debit),0) AS d, COALESCE(SUM(credit),0) AS c
                  FROM acc_journal WHERE period = ? GROUP BY code ORDER BY code", [$period]) as $r) {
        $d = (float)$r['d'];
        $c = (float)$r['c'];
        $bal = round($d - $c, 2);
        if (abs($bal) < 0.005) { continue; }
        $rows[] = [
            'code' => $r['code'],
            'name' => $coa[$r['code']][0] ?? $r['code'],
            'type' => $coa[$r['code']][1] ?? '',
            'debit' => money($d), 'credit' => money($c),
            'balance' => money(abs($bal)),
            'side' => $bal >= 0 ? 'debit' : 'credit',
        ];
    }
    return $rows;
}

function next_no(string $key): int
{
    q("UPDATE counters SET v = v + 1 WHERE k = ?", [$key]);
    $v = val("SELECT v FROM counters WHERE k = ?", [$key], null);
    if ($v === null || $v === '') {
        // العداد مش موجود (تثبيت جديد أو نسخة قديمة) — بننشئه وبنبدأ من 1
        try {
            q("INSERT INTO counters (k, v) VALUES (?, 1)", [$key]);
        } catch (Throwable $e) {
            q("UPDATE counters SET v = v + 1 WHERE k = ?", [$key]);
        }
        $v = val("SELECT v FROM counters WHERE k = ?", [$key], 1);
    }
    return (int)$v;
}

/**
 * عداد بيبدأ من رقم معيّن (زي أرقام الجرد) — بيتأكد إن السطر موجود الأول.
 */
function next_no_from(string $key, int $start): int
{
    $v = val("SELECT v FROM counters WHERE k = ?", [$key], null);
    if ($v === null || $v === '') {
        try {
            q("INSERT INTO counters (k, v) VALUES (?, ?)", [$key, $start]);
        } catch (Throwable $e) {
            // اتحط من عملية تانية — بنكمل عادي
        }
    }
    return next_no($key);
}

/**
 * رقم فاتورة فريد — بيعيد المحاولة لو الرقم مستخدم بالفعل (تزامن أجهزة).
 */
function next_invoice_no(string $kind = 'sale', int $tries = 8): int
{
    for ($i = 0; $i < $tries; $i++) {
        $no = next_no('invoice_seq');
        $dup = val("SELECT COUNT(*) FROM invoices WHERE no = ? AND kind = ?", [$no, $kind], 0);
        if ((int)$dup === 0) {
            return $no;
        }
    }
    return next_no('invoice_seq');
}

/** باركود خاص بالقطعة المرتجعة من التالف */
function piece_barcode(): string
{
    $base = (int)(date('ymd') . substr((string)mt_rand(100, 999), 0, 3));
    return 'DR' . $base . (int)val("SELECT COUNT(*) FROM damage_returns", [], 0);
}

/** هل الصنف من إنتاج المصنع؟ (له وصفة أو تابع لقسم التصنيع) */
/** مخزن الفرع: أول مخزن تابع للفرع، ولو مفيش يرجع 0 */
function branch_warehouse(string $branch): int
{
    $b = trim($branch);
    if ($b === '') {
        return 0;
    }
    $id = (int)val("SELECT id FROM warehouses WHERE COALESCE(branch,'') = ? ORDER BY is_default DESC, id LIMIT 1", [$b], 0);
    return $id;
}

function item_is_manufactured(int $item_id): bool
{
    if ((int)val("SELECT COUNT(*) FROM recipes WHERE item_id = ? AND active = 1", [$item_id], 0) > 0) {
        return true;
    }
    $secId = (int)val("SELECT COALESCE(section_id,0) FROM items WHERE id = ?", [$item_id], 0);
    if (!$secId) {
        return false;
    }
    $root = (int)val("SELECT id FROM sections WHERE name LIKE '%التصنيع%' AND parent_id IS NULL ORDER BY id LIMIT 1", [], 0);
    if (!$root) {
        return false;
    }
    $sec = one("SELECT id, parent_id FROM sections WHERE id = ?", [$secId]);
    if (!$sec) {
        return false;
    }
    return (int)$sec['id'] === $root || (int)$sec['parent_id'] === $root;
}

/** مورد الصنف: آخر فاتورة شراء اتجاب منها */
function item_supplier_id(int $item_id): int
{
    return (int)val("SELECT COALESCE(p.supplier_id,0) FROM purchase_lines pl
                     JOIN purchases p ON p.id = pl.purchase_id
                     WHERE pl.item_id = ? ORDER BY p.id DESC LIMIT 1", [$item_id], 0);
}

function supplier_balance(int $id): float
{
    $sup = one("SELECT opening_balance FROM suppliers WHERE id = ?", [$id]);
    if (!$sup) {
        return 0.0;
    }
    $sum = (float)val("SELECT COALESCE(SUM(amount),0) FROM supplier_ledger WHERE supplier_id = ?", [$id], 0);
    return money((float)$sup['opening_balance'] + $sum);
}

function cash_balance(int $id): float
{
    $acc = one("SELECT opening FROM cash_accounts WHERE id = ?", [$id]);
    if (!$acc) {
        return 0.0;
    }
    $in  = (float)val("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE account_id = ? AND dir = 'in'", [$id], 0);
    $out = (float)val("SELECT COALESCE(SUM(amount),0) FROM cash_moves WHERE account_id = ? AND dir = 'out'", [$id], 0);
    return money((float)$acc['opening'] + $in - $out);
}

function cash_add(int $accountId, string $dir, float $amount, ?string $refType, ?int $refId, string $note, int $userId): void
{
    if ($amount <= 0) {
        return;
    }
    q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$accountId, $dir, money($amount), $refType, $refId, $note, $userId, now_iso()]);
}

function warehouses_all(): array
{
    $out = [];
    foreach (all("SELECT id, name, is_default, COALESCE(branch,'') AS branch FROM warehouses ORDER BY is_default DESC, id") as $w) {
        $out[] = ['id' => (int)$w['id'], 'name' => $w['name'], 'is_default' => (int)$w['is_default'] === 1,
            'branch' => (string)$w['branch']];
    }
    return $out;
}

function machines_all(bool $onlyActive = true): array
{
    $sql = "SELECT id, code, name, color, sort, active, COALESCE(opening,0) AS opening FROM machines";
    if ($onlyActive) {
        $sql .= " WHERE active = 1";
    }
    $sql .= " ORDER BY sort, id";
    $out = [];
    foreach (all($sql) as $m) {
        $out[] = [
            'id' => (int)$m['id'], 'code' => $m['code'], 'name' => $m['name'],
            'color' => $m['color'] ?: null, 'sort' => (int)$m['sort'], 'active' => (int)$m['active'] === 1,
            'opening' => money($m['opening']),
        ];
    }
    return $out;
}

/* --------------------------------------------------------------------------
   حسابات خدمات المدفوعات: كل خدمة (فوري/مكسب) ليها حساب وخزنة لوحدها،
   مالهاش علاقة بمبيعات الهايبر ولا بأرباحه.
   -------------------------------------------------------------------------- */

function machine_by_id(int $id): ?array
{
    $m = one("SELECT id, code, name, color, sort, active, COALESCE(fee_pct,0) AS fee_pct,
                     COALESCE(fee_fixed,0) AS fee_fixed, COALESCE(opening,0) AS opening
              FROM machines WHERE id = ?", [$id]);
    return $m ?: null;
}

function machine_by_code(string $code): ?array
{
    $m = one("SELECT id, code, name, color, sort, active, COALESCE(fee_pct,0) AS fee_pct,
                     COALESCE(fee_fixed,0) AS fee_fixed, COALESCE(opening,0) AS opening
              FROM machines WHERE code = ?", [$code]);
    return $m ?: null;
}

/** رصيد حساب الخدمة دلوقتي = الافتتاحي + اللي دخل − اللي اتصرف */
function machine_balance(int $id): float
{
    $op  = (float)val("SELECT COALESCE(opening,0) FROM machines WHERE id = ?", [$id], 0);
    $in  = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'in'", [$id], 0);
    $out = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'out'", [$id], 0);
    return money($op + $in - $out);
}

function machine_balance_upto(int $id, int $moveId): float
{
    $op  = (float)val("SELECT COALESCE(opening,0) FROM machines WHERE id = ?", [$id], 0);
    if ($moveId <= 0) {
        return money($op);
    }
    $in  = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'in' AND id <= ?", [$id, $moveId], 0);
    $out = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'out' AND id <= ?", [$id, $moveId], 0);
    return money($op + $in - $out);
}

function machine_move(int $mid, string $kind, string $dir, float $amount, ?string $refType, ?int $refId, string $note, ?array $u, ?int $shiftId = null): int
{
    q("INSERT INTO machine_moves (machine_id, ts, kind, dir, amount, ref_type, ref_id, note, user_id, user_name, shift_id, branch)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        [$mid, now_iso(), $kind, $dir, money($amount), $refType, $refId, $note,
         $u ? (int)($u['user_id'] ?? 0) : null, $u ? (string)($u['name'] ?? '') : '',
         $shiftId, $u ? trim((string)($u['branch'] ?? '')) : '']);
    return (int)db()->lastInsertId();
}

/** عمولة الخدمة على المبلغ اللي الكاشير حصّله: ثابتة لو متسجلة، وإلا نسبة */
function machine_commission(array $m, float $collected): float
{
    $fixed = (float)($m['fee_fixed'] ?? 0);
    if ($fixed > 0) {
        return money(min($fixed, $collected));
    }
    $pct = (float)($m['fee_pct'] ?? 0);
    if ($pct > 0) {
        return money($collected * $pct / (100 + $pct));
    }
    return 0.0;
}

/** أرصدة وحركة الخدمة لحد لحظة التقفيل (بدون أي تأثير على المبيعات) */
function machine_close_calc(int $mid): array
{
    $last = one("SELECT closed_at, COALESCE(last_move_id,0) AS lm FROM machine_closings WHERE machine_id = ? ORDER BY id DESC LIMIT 1", [$mid]);
    $lastMove = $last ? (int)$last['lm'] : 0;
    $opening = machine_balance_upto($mid, $lastMove);
    $agg = one("SELECT COALESCE(SUM(CASE WHEN dir = 'in' THEN amount ELSE 0 END),0) AS tin,
                       COALESCE(SUM(CASE WHEN dir = 'out' THEN amount ELSE 0 END),0) AS tout,
                       COALESCE(MAX(id),0) AS maxid
                FROM machine_moves WHERE machine_id = ? AND id > ?", [$mid, $lastMove]);
    $in  = money((float)$agg['tin']);
    $out = money((float)$agg['tout']);
    return [
        'from_at' => $last ? (string)$last['closed_at'] : '—',
        'opening' => $opening,
        'in' => $in, 'out' => $out,
        'expected' => money($opening + $in - $out),
        'last_move_id' => (int)$agg['maxid'],
        'count' => (int)val("SELECT COUNT(*) FROM service_payments WHERE machine_id = ? AND id > 0
                             AND created_at > ?", [$mid, $last ? (string)$last['closed_at'] : '1970-01-01 00:00:00'], 0),
    ];
}

/**
 * تحصيل فاتورة خدمة من الكاشير: المبلغ اللي اتحصّل من العميل بيتسجل على حساب الخدمة،
 * ونصيب المزود بيخرج من نفس الحساب. مفيش مبيعات ولا أرباح ولا مخزون.
 */
function service_payments_add(array $u, array $lines, ?int $shiftId, int $invoiceId): array
{
    $out = [];
    foreach ($lines as $l) {
        $code = (string)($l['machine'] ?? '');
        $m = $code !== '' ? machine_by_code($code) : null;
        if (!$m) {
            continue;
        }
        $amount = money($l['total']);
        if ($amount <= 0) {
            continue;
        }
        q("INSERT INTO service_payments (machine_id, item_id, name, collected, bill, commission, invoice_id, shift_id,
                                         user_id, user_name, branch, note, created_at)
           VALUES (?,?,?,?,0,0,?,?,?,?,?,?,?)",
            [(int)$m['id'], (int)($l['item_id'] ?? 0), (string)$l['name'], $amount,
             $invoiceId > 0 ? $invoiceId : null, $shiftId, (int)($u['user_id'] ?? 0), (string)($u['name'] ?? ''),
             trim((string)($u['branch'] ?? '')), '', now_iso()]);
        $spId = (int)db()->lastInsertId();
        machine_move((int)$m['id'], 'collect', 'in', $amount, 'service', $spId, 'تحصيل ' . $l['name'], $u, $shiftId);
        $out[] = [
            'id' => $spId, 'machine' => $code, 'machine_name' => (string)$m['name'],
            'name' => (string)$l['name'], 'collected' => $amount,
        ];
    }
    return $out;
}

function pay_methods_all(bool $onlyActive = true): array
{
    $sql = "SELECT id, code, name, is_cash, sort, active FROM payment_methods";
    if ($onlyActive) {
        $sql .= " WHERE active = 1";
    }
    $sql .= " ORDER BY sort, id";
    $out = [];
    foreach (all($sql) as $m) {
        $out[] = [
            'id' => (int)$m['id'], 'code' => $m['code'], 'name' => $m['name'],
            'is_cash' => (int)$m['is_cash'] === 1, 'sort' => (int)$m['sort'], 'active' => (int)$m['active'] === 1,
        ];
    }
    return $out;
}

function pay_method_name(string $code): string
{
    foreach (pay_methods_all(false) as $m) {
        if ($m['code'] === $code) {
            return $m['name'];
        }
    }
    return $code;
}

function machine_names(): array
{
    $n = [];
    foreach (machines_all(false) as $m) {
        $n[$m['code']] = $m['name'];
    }
    return $n;
}

function botnav_of(array $u): array
{
    $raw = trim((string)($u['botnav'] ?? ''));
    $def = ['home', 'pos', 'items', 'stock'];
    if ($raw === '') {
        return $def;
    }
    $arr = json_decode($raw, true);
    if (!is_array($arr) || !count($arr)) {
        return $def;
    }
    $out = [];
    foreach ($arr as $v) {
        if (is_string($v) && $v !== '') {
            $out[] = $v;
        }
    }
    return $out ?: $def;
}

function shift_payments(int $shiftId): array
{
    $tot = [];
    foreach (all("SELECT pay_split, pay_cash, pay_visa, kind FROM invoices WHERE shift_id = ?", [$shiftId]) as $r) {
        $sign = ($r['kind'] === 'return') ? -1 : 1;
        $dec = $r['pay_split'] ? json_decode((string)$r['pay_split'], true) : null;
        if (is_array($dec)) {
            foreach ($dec as $k => $v) {
                $tot[(string)$k] = ($tot[(string)$k] ?? 0) + ($sign * (float)$v);
            }
        } else {
            if ((float)$r['pay_cash'] > 0) { $tot['cash'] = ($tot['cash'] ?? 0) + ($sign * (float)$r['pay_cash']); }
            if ((float)$r['pay_visa'] > 0) { $tot['visa'] = ($tot['visa'] ?? 0) + ($sign * (float)$r['pay_visa']); }
        }
    }
    $out = [];
    foreach (pay_methods_all() as $m) {
        $out[] = [
            'code' => $m['code'],
            'name' => $m['name'],
            'is_cash' => $m['is_cash'],
            'amount' => money($tot[$m['code']] ?? 0),
        ];
    }
    foreach ($tot as $code => $amt) {
        if (!in_array($code, array_column($out, 'code'), true) && abs($amt) > 0.001) {
            $out[] = ['code' => $code, 'name' => pay_method_name($code), 'is_cash' => false, 'amount' => money($amt)];
        }
    }
    return $out;
}

function shift_machines(int $shiftId): array
{
    $rows = all("SELECT machine_id, COUNT(*) AS cnt, COALESCE(SUM(collected),0) AS collected
                 FROM service_payments WHERE shift_id = ? GROUP BY machine_id", [$shiftId]);
    $byId = [];
    foreach ($rows as $r) {
        $byId[(int)$r['machine_id']] = $r;
    }
    $out = [];
    foreach (machines_all() as $m) {
        $r = $byId[(int)$m['id']] ?? null;
        $out[] = [
            'machine'    => $m['code'],
            'name'       => $m['name'],
            'color'      => $m['color'],
            'collected'  => money((float)($r['collected'] ?? 0)),
            'net'        => money((float)($r['collected'] ?? 0)),
            'count'      => (int)($r['cnt'] ?? 0),
            'balance'    => machine_balance((int)$m['id']),
        ];
    }
    return $out;
}

function shift_out(array $s): array
{
    return [
        'id'            => (int)$s['id'],
        'opened_at'     => $s['opened_at'],
        'opening_cash'  => money($s['opening_cash']),
        'device'        => $s['device'],
        'status'        => $s['status'],
        'branch'        => (string)($s['branch'] ?? ''),
        'note'          => (string)($s['note'] ?? ''),
    ];
}

/**
 * إنشاء فاتورة بيع داخل معاملة — يرجع الفاتورة كاملة
 */
/**
 * جلسات عملاء تطبيق الطلبات: توكِن بعد تسجيل الدخول، وبيانات الولاء بترتبط بيه بس.
 */
function customer_token(): string
{
    return trim((string)body('token', ''));
}

function customer_session_start(int $customerId, string $device = ''): string
{
    $token = bin2hex(random_bytes(24));
    q("INSERT INTO customer_sessions (token, customer_id, device, created_at, last_seen) VALUES (?,?,?,?,?)",
        [$token, $customerId, mb_substr($device, 0, 80), now_iso(), now_iso()]);
    // تنظيف الجلسات القديمة (أكتر من ٩٠ يوم)
    q("DELETE FROM customer_sessions WHERE created_at < ?", [date('Y-m-d H:i:s', strtotime('-90 days'))]);
    return $token;
}

function customer_by_token(string $token): ?array
{
    if ($token === '' || strlen($token) < 20) {
        return null;
    }
    $row = one("SELECT c.* FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token = ?", [$token]);
    if (!$row) {
        return null;
    }
    q("UPDATE customer_sessions SET last_seen = ? WHERE token = ?", [now_iso(), $token]);
    return $row;
}

function customer_loyalty_payload(array $c): array
{
    $st = settings_map();
    $pv = (float)($st['point_value'] ?? 0.05);
    return [
        'found' => true,
        'name' => (string)$c['name'],
        'phone' => (string)$c['phone'],
        'points' => qty3($c['points']),
        'value' => money((float)$c['points'] * $pv),
        'visits' => (int)($c['visits'] ?? 0),
        'total_spent' => money($c['total_spent'] ?? 0),
        'point_value' => $pv,
        'loyalty' => (string)($st['loyalty_enabled'] ?? '1') === '1',
        'min_redeem' => (float)($st['loyalty_min_redeem'] ?? 100),
        'max_pct' => (float)($st['loyalty_max_pct'] ?? 100),
    ];
}

function create_sale(array $u, array $in): array
{
    acc_assert_open(now_iso());
    // الفرع بيجي من حساب المستخدم — مفيش اختيار فرع على الكاشير
    $saleBranch = trim((string)($u['branch'] ?? ''));
    if ($saleBranch === '') {
        fail('حسابك مش مربوط بفرع — كلّم صاحب النشاط يحدد فرعك قبل البيع', 403);
    }
    $saleWh = branch_warehouse($saleBranch);
    if (!$saleWh) {
        fail('الفرع «' . $saleBranch . '» مش مربوط بمخزن — كلّم صاحب النشاط', 403);
    }
    $pdo = db();
    $linesIn = array_values($in['lines'] ?? []);
    if (!$linesIn) {
        fail('الفاتورة فاضية');
    }
    $discount = money($in['discount'] ?? 0);
    if ($discount > 0 && !can($u, 'discount')) {
        fail('الخصم مش مسموح لحسابك — كلم صاحب النشاط');
    }

    $prepared = [];
    $shortages = [];
    $priceNotes = [];
    $subtotal = 0.0;
    $lineDiscTotal = 0.0;
    foreach ($linesIn as $l) {
        $itemId = (int)($l['item_id'] ?? 0);
        $item   = one("SELECT * FROM items WHERE id = ? AND active = 1", [$itemId]);
        if (!$item) {
            fail('صنف غير موجود في الفاتورة');
        }
        if ((int)($item['show_cashier'] ?? 1) !== 1 && !is_manager($u)) {
            fail('الصنف ده مش ظاهر على الكاشير: ' . $item['name']);
        }
        $roles = trim((string)($item['roles'] ?? ''));
        if ($roles !== '' && !is_manager($u)) {
            $allowed = array_map('trim', explode(',', $roles));
            if (!in_array($u['role'], $allowed, true)) {
                fail('الصنف ده مقيّد ومش متاح لحسابك: ' . $item['name']);
            }
        }
        $isService = (($item['kind'] ?? 'stock') === 'service');
        $qty = $isService ? 1.0 : qty3($l['qty'] ?? 0);
        if ($qty <= 0) {
            continue;
        }
        // استبدال نقاط بمنتج: السطر بيبقى بسعر صفر والنقاط بتتخصم
        $rewardId = (int)($l['reward_id'] ?? 0);
        $reward = null;
        if ($rewardId) {
            if (!can($u, 'loyalty_redeem') && !is_manager($u)) {
                fail('الاستبدال بالنقاط مش مسموح لحسابك');
            }
            $reward = one("SELECT * FROM loyalty_rewards WHERE id = ? AND active = 1", [$rewardId]);
            if (!$reward || (int)$reward['item_id'] !== $itemId) {
                fail('المكافأة دي مش متاحة');
            }
        }
        // وحدة بيع مختلفة (كرتونة / دستة …): بنحوّل للوحدة الأساسية
        $unitId = (int)($l['unit_id'] ?? 0);
        $unitRow = null;
        if ($unitId) {
            $unitRow = one("SELECT * FROM item_units WHERE id = ? AND item_id = ? AND active = 1", [$unitId, $itemId]);
            if (!$unitRow) {
                fail('الوحدة دي مش متاحة للصنف: ' . $item['name']);
            }
        }
        $unitFactor = $unitRow ? (float)$unitRow['factor'] : 1.0;
        $unitName   = $unitRow ? (string)$unitRow['name'] : '';
        // السعر من السيرفر دايماً، إلا لو المستخدم مدير وعدّل السعر بنفسه
        // خدمات المدفوعات (فوري/مكسب): الموظف بيدخل قيمة الفاتورة، فالسعر جاي من الشاشة
        $price = money($item['price']);
        // سعر وقت البيع على الجهاز (فاتورة اتسجلت أوفلاين) — لو اختلف عن سعر السيرفر بنعلّم الفاتورة للمراجعة
        if (isset($l['client_price']) && (float)$l['client_price'] > 0 && !$isService) {
            $seen = money($l['client_price']);
            $nowPrice = $unitRow && (float)$unitRow['price'] > 0 ? money($unitRow['price']) : money($item['price']);
            if (abs($seen - $nowPrice) > 0.009) {
                $priceNotes[] = $item['name'] . ': ' . money($seen) . ' → ' . $nowPrice;
            }
        }
        if ($isService && isset($l['price']) && (float)$l['price'] > 0) {
            $price = money($l['price']);
        } elseif (is_manager($u) && isset($l['price']) && (float)$l['price'] > 0) {
            $price = money($l['price']);
        }
        if ($isService && $price <= 0) {
            fail('أدخل قيمة الفاتورة للصنف: ' . $item['name']);
        }
        $lineDisc = money($l['discount'] ?? 0);
        if ($lineDisc > 0 && !is_manager($u) && (int)(settings_map()['cashier_can_discount'] ?? 0) !== 1) {
            fail('خصم السطر يحتاج صلاحية مدير');
        }
        $lineDiscTotal += $lineDisc;
        // لو فيه وحدة: السعر سعر الوحدة، والكمية بتتحول للوحدة الأساسية للمخزون والتقارير
        if ($unitRow && (float)$unitRow['price'] > 0) {
            $price = money($unitRow['price']);
        } elseif ($unitRow) {
            $price = money($price * $unitFactor);
        }
        if ($reward) {
            $price = 0.0;
            $lineDisc = 0.0;
        }
        // قطعة مرتجعة من التالف: سعرها اللي حدده المدير، ومفيش خصم الكاشير عليها
        $pieceId = (int)($l['piece_id'] ?? 0);
        $piece = null;
        if ($pieceId) {
            $piece = one("SELECT * FROM damage_returns WHERE id = ? AND item_id = ? AND status = 'available'", [$pieceId, $itemId]);
            if (!$piece) {
                fail('القطعة المرتجعة دي مش متاحة: ' . $item['name']);
            }
            $price = money($piece['price']);
            $lineDisc = 0.0;
        }
        $lineTotal = money($qty * $price - $lineDisc);
        $baseQty = $unitRow ? qty3($qty * $unitFactor) : $qty;
        $basePrice = $baseQty > 0 ? money($lineTotal / $baseQty) : $price;
        $lineName = $unitRow ? $item['name'] . ' (' . $unitName . ')' : $item['name'];
        $total = $lineTotal;
        if (!$isService) {
            $avail = stock_qty($itemId, $saleWh);
            if ($baseQty > $avail + 0.0005) {
                $shortages[] = ['item_id' => $itemId, 'name' => $item['name'], 'available' => $avail, 'wanted' => $baseQty];
            }
        }
        $prepared[] = [
            'item_id'  => $itemId,
            'name'     => $lineName,
            'qty'      => $baseQty,
            'price'    => $basePrice,
            'cost'     => money($item['cost']),
            'discount' => $lineDisc,
            'total'    => $total,
            'kind'     => $isService ? 'service' : 'stock',
            'machine'  => $isService ? (($item['machine'] ?? '') ?: null) : null,
            'section_id' => (int)($item['section_id'] ?? 0),
            'batch_valid' => $isService ? null : batch_valid_qty($itemId, $saleWh),
            'has_batches' => $isService ? false : (count(batch_rows($itemId, $saleWh)) > 0),
            'piece_id'   => $pieceId ?: null,
        ];
        $subtotal += $total;
    }
    // الدفعات المنتهية مش بتتباع: السطر اللي مبقى له دفعة صالحة بيتشال لوحده والباقي بيكمّل
    $dropped = [];
    $keep = [];
    foreach ($prepared as $p) {
        if (!empty($p['has_batches']) && (float)$p['batch_valid'] <= 0.0005) {
            $dropped[] = ['item_id' => $p['item_id'], 'name' => $p['name'], 'qty' => $p['qty']];
            continue;
        }
        $keep[] = $p;
    }
    if ($dropped) {
        $prepared = $keep;
        $subtotal = 0.0;
        $lineDiscTotal = 0.0;
        foreach ($prepared as $p) {
            $subtotal += (float)$p['total'];
            $lineDiscTotal += (float)$p['discount'];
        }
    }
    // خدمات المدفوعات: بتتحصّل على حساب المكنة (مش مبيعات ولا أرباح)، وبتظهر في فاتورة العميل
    $svcLines = [];
    $prepared = array_values(array_filter($prepared, function ($p) use (&$svcLines) {
        if ($p['kind'] === 'service') { $svcLines[] = $p; return false; }
        return true;
    }));
    $svcTotal = 0.0;
    foreach ($svcLines as $sl) {
        $svcTotal += (float)$sl['total'];
    }
    $svcTotal = money($svcTotal);
    if (!$prepared && !$svcLines) {
        fail('الفاتورة فاضية');
    }
    if ($shortages && empty($in['force'])) {
        fail('الرصيد غير كافي في: ' . $shortages[0]['name'], 409, ['shortages' => $shortages, 'needs_confirm' => true]);
    }

    // الفاتورة نفسها للمنتجات بس؛ مبلغ الخدمة بيتزود بعد الخصومات
    $subtotal = money($subtotal - $svcTotal);
    // حد الخصم لكل مستخدم (نسبة من الفاتورة) — المدير مش مقيد
    if (!is_manager($u)) {
        $lim = (float)val("SELECT COALESCE(discount_limit,0) FROM users WHERE id = ?", [(int)$u['user_id']], 0);
        if ($lim > 0) {
            $maxDisc = money($subtotal * $lim / 100);
            $usedDisc = money($discount + $lineDiscTotal);
            if ($usedDisc > $maxDisc + 0.009) {
                fail('حد الخصم المسموح لحسابك ' . $lim . '٪ من الفاتورة (أقصى ' . money($maxDisc) . ' ج.م) — كلم المدير');
            }
        }
    }
    $total    = money($subtotal - $discount);

    // ---------------------------------------------------------------- الولاء
    $st = settings_map();
    $loyaltyOn = (string)($st['loyalty_enabled'] ?? '1') === '1';
    $pointValue = (float)($st['point_value'] ?? 0.05);
    $pointsPerEgp = (float)($st['points_per_egp'] ?? 0.1);
    $phone = trim((string)($in['phone'] ?? ''));
    $customer = null;
    if ($loyaltyOn && $phone !== '') {
        $customer = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
        if (!$customer) {
            q("INSERT INTO customers (phone, name, points, total_spent, visits, created_at, updated_at) VALUES (?,?,0,0,0,?,?)",
                [$phone, '', now_iso(), now_iso()]);
            $customer = one("SELECT * FROM customers WHERE phone = ?", [$phone]);
        }
    }
    $usePoints = qty3($in['points_used'] ?? 0);
    $pointsSource = ((string)($in['points_source'] ?? 'pos') === 'online') ? 'online' : 'pos';
    // صلاحية «استبدال النقاط» — افتراضياً مقفولة للكاشير، والفحص هنا على السيرفر
    $hasReward = false;
    foreach ($linesIn as $lr) {
        if ((int)($lr['reward_id'] ?? 0) > 0) { $hasReward = true; break; }
    }
    if ($pointsSource === 'pos' && $loyaltyOn && ($usePoints > 0 || $hasReward) && !can($u, 'loyalty_redeem')) {
        fail('استبدال النقاط محتاج صلاحية «استبدال النقاط» من صاحب النشاط', 403);
    }
    $pointsDiscount = 0.0;
    if ($usePoints > 0) {
        if (!$customer) {
            fail('الرقم ده مش مسجل في برنامج الولاء');
        }
        // الحد الأدنى للاستبدال — مفروض هنا على السيرفر مش في الشاشة بس
        $minRedeem = (float)($st['loyalty_min_redeem'] ?? 100);
        if ($minRedeem > 0 && $usePoints < $minRedeem) {
            fail('أقل عدد نقاط للاستبدال ' . qty3($minRedeem) . ' نقطة');
        }
        $available = (float)$customer['points'];
        if ($usePoints > $available + 0.0005) {
            fail('النقاط المتاحة أقل من المطلوب استخدامه');
        }
        $pointsDiscount = money($usePoints * $pointValue);
        // أقصى نسبة من الفاتورة تقدر النقاط تغطيها (بيحددها المالك من شاشة إعدادات النقاط)
        $maxPct = (float)($st['loyalty_max_pct'] ?? 100);
        if ($maxPct > 0 && $maxPct < 100) {
            $cap = money($total * $maxPct / 100);
            if ($pointsDiscount > $cap + 0.009) {
                $pointsDiscount = $cap;
                $usePoints = qty3($pointValue > 0 ? $cap / $pointValue : 0);
            }
        }
        if ($pointsDiscount > $total) {
            $pointsDiscount = $total;
            $usePoints = qty3($pointValue > 0 ? $total / $pointValue : 0);
        }
        $total = money($total - $pointsDiscount);
    }
    // خصم نقاط المكافآت المطلوبة
    $rewardPoints = 0.0;
    foreach ($linesIn as $l) {
        if ((int)($l['reward_id'] ?? 0) > 0) {
            $rw = one("SELECT points FROM loyalty_rewards WHERE id = ?", [(int)$l['reward_id']]);
            if ($rw) { $rewardPoints += (float)$rw['points'] * max(1, qty3($l['qty'] ?? 1)); }
        }
    }
    if ($rewardPoints > 0) {
        if (!$customer) {
            fail('العميل لازم يكون مسجل عشان يستبدل نقاط');
        }
        $availPts = (float)$customer['points'] - $usePoints;
        if ($rewardPoints > $availPts + 0.0005) {
            fail('نقاط العميل مش كافية لاستبدال المكافأة (المتاح ' . qty3($availPts) . ' نقطة)');
        }
        $usePoints += $rewardPoints;
    }
    $earnedPoints = 0.0;
    $offerNote = '';
    // خدمات المدفوعات بتكتسب نقاط بس لو المالك فعّل «الولاء على الخدمات»
    $svcEarn = (string)($st['loyalty_on_services'] ?? '0') === '1';
    $earnBase = $svcEarn ? array_merge($prepared, $svcLines) : $prepared;
    if ($loyaltyOn && $customer && $pointsPerEgp > 0 && ($total > 0 || ($svcEarn && $svcTotal > 0))) {
        $calc = loyalty_points_for($earnBase, (float)($total + ($svcEarn ? $svcTotal : 0)), $pointsPerEgp);
        $earnedPoints = (float)$calc['points'];
        $offerNote = (string)$calc['note'];
    }
    $methods  = pay_methods_all();
    $mcodes   = array_column($methods, 'code');
    $cashCode = 'cash';
    foreach ($methods as $mm) {
        if (!empty($mm['is_cash'])) {
            $cashCode = $mm['code'];
            break;
        }
    }
    $split = [];
    foreach ((array)($in['payments'] ?? []) as $k => $v) {
        $k = (string)$k;
        $amt = money($v);
        if ($k === 'fawry' || $k === 'makseb') {
            $k = 'wallet'; // توافق مع النسخ القديمة
        }
        if ($amt <= 0 || !in_array($k, $mcodes, true)) {
            continue;
        }
        $split[$k] = money(($split[$k] ?? 0) + $amt);
    }
    $paid = money(array_sum($split));
    $grand = money($total + $svcTotal);
    if ($paid + 0.009 < $grand) {
        fail('المبلغ المدفوع أقل من إجمالي الفاتورة');
    }
    $change = money($paid - $grand);
    // مبلغ خدمات المدفوعات بيتحصّل كاش ويروح لخزنة المكنة، مش لدرج الكاشير
    if ($svcTotal > 0) {
        $cashPart = money($split[$cashCode] ?? 0);
        if ($cashPart + 0.009 < $svcTotal) {
            fail('خدمات المدفوعات بتتحصّل كاش — لازم الكاش يغطي ' . money($svcTotal) . ' ج.م');
        }
        $split[$cashCode] = money($cashPart - $svcTotal);
        if ($split[$cashCode] <= 0) {
            unset($split[$cashCode]);
        }
    }

    $shift = one("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);

    $pdo->beginTransaction();
    $invId = 0;
    $no = 0;
    $svcOut = [];
    if (!$prepared) {
        // كله خدمات مدفوعات: مفيش فاتورة بيع أصلاً
        $svcOut = service_payments_add($u, $svcLines, $shift['id'] ?? null, 0);
        $pdo->commit();
        return ['invoice' => null, 'services' => $svcOut, 'shortages' => $shortages, 'dropped' => $dropped];
    }
    $no = next_invoice_no((string)($in['kind'] ?? 'sale'));
    $reviewState = $priceNotes ? 'flagged' : 'ok';
    $flagReason = $priceNotes ? ('السعر اتغير بعد ما الفاتورة اتسجلت: ' . implode(' · ', array_slice($priceNotes, 0, 6))) : null;
    q("INSERT INTO invoices (no, kind, device, user_id, shift_id, customer_phone, subtotal, discount, total,
                             pay_cash, pay_visa, pay_fawry, pay_makseb, pay_split, change_due, status, uuid, note, created_at,
                             customer_id, points_used, points_earned, branch, review_state, flag_reason, offline_at, service_total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [$no, $in['kind'] ?? 'sale', $in['device'] ?? '', (int)$u['user_id'], $shift['id'] ?? null,
         $in['phone'] ?? '', $subtotal, $discount, $total,
         money($split[$cashCode] ?? 0), money($split['visa'] ?? 0), 0, 0,
         $split ? json_encode($split, JSON_UNESCAPED_UNICODE) : null, $change,
         'closed', $in['uuid'] ?? null, $in['note'] ?? '', now_iso(),
         $customer ? (int)$customer['id'] : null, $usePoints, $earnedPoints, $saleBranch,
         $reviewState, $flagReason, ($in['offline_at'] ?? null), $svcTotal]);
    $invId = (int)$pdo->lastInsertId();
    foreach ($prepared as $p) {
        q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned, kind, machine)
           VALUES (?,?,?,?,?,?,?,?,0,?,?)",
            [$invId, $p['item_id'], $p['name'], $p['qty'], $p['price'], $p['cost'], $p['discount'], $p['total'], $p['kind'], $p['machine']]);
        if ($p['kind'] !== 'service') {
            if (!empty($p['piece_id'])) {
                // القطعة المرتجعة اتخصمت من الدفعة وقت الرفض — بنعلّمها مباعة بس
                q("UPDATE damage_returns SET status = 'sold', invoice_id = ? WHERE id = ? AND status = 'available'",
                    [$invId, (int)$p['piece_id']]);
            }
            // الصرف من الدفعات: الأقرب انتهاءً الأول
            $allocs = empty($p['piece_id']) ? batch_consume($p['item_id'], $p['qty'], $saleWh) : [];
            if ($allocs) {
                q("UPDATE invoice_lines SET batch_info = ? WHERE invoice_id = ? AND item_id = ? AND batch_info IS NULL",
                    [json_encode($allocs, JSON_UNESCAPED_UNICODE), $invId, $p['item_id']]);
            }
            stock_add($p['item_id'], -$p['qty'], 'sale', 'invoice', $invId, 'فاتورة بيع رقم ' . $no, (int)$u['user_id'], $saleWh);
        }
    }
    // نقاط الولاء: خصم المستخدم + النقاط المكتسبة
    if ($loyaltyOn && $customer) {
        if ($usePoints > 0) {
            q("UPDATE customers SET points = points - ?, updated_at = ? WHERE id = ?", [$usePoints, now_iso(), (int)$customer['id']]);
            q("INSERT INTO points_log (customer_id, invoice_id, kind, points, note, created_at, user_id, user_name, value, source) VALUES (?,?,?,?,?,?,?,?,?,?)",
                [(int)$customer['id'], $invId, 'redeem', -1 * $usePoints,
                 ($pointsSource === 'online' ? 'نقاط طلب أونلاين — فاتورة رقم ' : 'استبدال نقاط في فاتورة رقم ') . $no,
                 now_iso(), (int)$u['user_id'], (string)$u['name'], money($usePoints * $pointValue), $pointsSource]);
        }
        if ($earnedPoints > 0) {
            q("UPDATE customers SET points = points + ?, updated_at = ? WHERE id = ?", [$earnedPoints, now_iso(), (int)$customer['id']]);
            q("INSERT INTO points_log (customer_id, invoice_id, kind, points, note, created_at, user_id, user_name, value, source) VALUES (?,?,?,?,?,?,?,?,?,?)",
                [(int)$customer['id'], $invId, 'earn', $earnedPoints,
                 'نقاط من فاتورة رقم ' . $no . ($offerNote !== '' ? ' — ' . $offerNote : ''), now_iso(),
                 (int)$u['user_id'], (string)$u['name'], 0, $pointsSource]);
        }
        q("UPDATE customers SET visits = visits + 1, total_spent = total_spent + ?, updated_at = ? WHERE id = ?",
            [$total, now_iso(), (int)$customer['id']]);
    }
    if ($svcLines) {
        foreach ($svcLines as $p) {
            q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned, kind, machine)
               VALUES (?,?,?,?,?,?,?,?,0,?,?)",
                [$invId, $p['item_id'], $p['name'], $p['qty'], $p['price'], 0, $p['discount'], $p['total'], 'service', $p['machine']]);
        }
        $svcOut = service_payments_add($u, $svcLines, $shift['id'] ?? null, $invId);
    }
    $pdo->commit();

    return ['invoice' => invoice_full($invId), 'services' => $svcOut, 'shortages' => $shortages, 'dropped' => $dropped];
}

/**
 * مرتجع (مع استبدال اختياري)
 */
function do_return(array $u, int $invId, array $lines, array $newLines, string $reason): array
{
    $pdo = db();
    $inv = invoice_full($invId);
    if (!$inv || $inv['kind'] !== 'sale') {
        fail('الفاتورة غير موجودة أو ليست فاتورة بيع', 404);
    }
    $byId = [];
    foreach ($inv['lines'] as $l) {
        $byId[$l['id']] = $l;
    }
    $prepared = [];
    $amount = 0.0;
    foreach ($lines as $ln) {
        $lid = (int)($ln['line_id'] ?? 0);
        $q   = qty3($ln['qty'] ?? 0);
        if (!isset($byId[$lid]) || $q <= 0) {
            continue;
        }
        $src = $byId[$lid];
        $remain = qty3($src['qty'] - $src['returned']);
        if ($q > $remain + 0.0005) {
            fail('الكمية المرتجعة أكبر من المتبقي في الفاتورة');
        }
        $unitNet = $src['qty'] > 0 ? ($src['total'] / $src['qty']) : 0;
        $prepared[] = ['line' => $src, 'qty' => $q, 'total' => money($q * $unitNet)];
        $amount += $q * $unitNet;
    }
    if (!$prepared) {
        fail('اختر كمية مرتجعة');
    }
    $amount = money($amount);
    $shift = one("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [(int)$u['user_id']]);

    $pdo->beginTransaction();
    $no = next_invoice_no();
    q("INSERT INTO invoices (no, kind, device, user_id, shift_id, customer_phone, subtotal, discount, total,
                             pay_cash, pay_visa, pay_fawry, pay_makseb, change_due, status, uuid, ref_invoice, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [$no, 'return', '', (int)$u['user_id'], $shift['id'] ?? null, $inv['customer_phone'] ?? '',
         $amount, 0, $amount, $amount, 0, 0, 0, 0, 'closed', null, $invId, $reason, now_iso()]);
    $retId = (int)$pdo->lastInsertId();
    foreach ($prepared as $p) {
        $l = $p['line'];
        q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned)
           VALUES (?,?,?,?,?,?,?,?,0)",
            [$retId, $l['item_id'], $l['name'], $p['qty'], $l['price'], $l['cost'], 0, -$p['total']]);
        q("UPDATE invoice_lines SET returned = returned + ? WHERE id = ?", [$p['qty'], $l['id']]);
        if ($l['item_id'] && ($l['kind'] ?? 'stock') !== 'service') {
            stock_add((int)$l['item_id'], $p['qty'], 'return', 'invoice', $retId, 'مرتجع فاتورة ' . $inv['no'], (int)$u['user_id']);
        }
    }
    $pdo->commit();

    $exchange = null;
    if ($newLines) {
        $exchange = create_sale($u, [
            'lines'    => $newLines,
            'discount' => 0,
            'payments' => body('payments', []),
            'phone'    => $inv['customer_phone'] ?? '',
            'device'   => (string)body('device', ''),
            'note'     => 'استبدال على فاتورة ' . $inv['no'],
            'uuid'     => (string)body('uuid', '') ?: null,
            'kind'     => 'sale',
        ]);
    }
    return ['return' => invoice_full($retId), 'amount' => $amount, 'exchange' => $exchange];
}

function loyalty_offers_active(): array
{
    $today = date('Y-m-d');
    $dow = (string)date('w');
    $out = [];
    foreach (all("SELECT * FROM loyalty_offers WHERE active = 1 ORDER BY id DESC") as $o) {
        $f = trim((string)($o['from_date'] ?? ''));
        $t = trim((string)($o['to_date'] ?? ''));
        if ($f !== '' && $today < $f) { continue; }
        if ($t !== '' && $today > $t) { continue; }
        $days = trim((string)($o['days'] ?? ''));
        if ($days !== '' && strpos(',' . $days . ',', ',' . $dow . ',') === false) { continue; }
        $out[] = $o;
    }
    return $out;
}

/**
 * حساب النقاط المكتسبة مع تطبيق عروض المضاعفة والإضافة.
 */
function loyalty_points_for(array $prepared, float $total, float $pointsPerEgp): array
{
    $offers = loyalty_offers_active();
    $base = 0.0;
    $multNames = [];
    foreach ($prepared as $p) {
        $mult = 1.0;
        foreach ($offers as $o) {
            if ((string)$o['kind'] !== 'multiplier') { continue; }
            $scope = (string)$o['scope'];
            if ($scope === 'item' && (int)$o['target_id'] !== (int)$p['item_id']) { continue; }
            if ($scope === 'section' && (int)$o['target_id'] !== (int)($p['section_id'] ?? 0)) { continue; }
            if ((float)$o['min_total'] > 0 && $total < (float)$o['min_total']) { continue; }
            $v = (float)$o['value'];
            if ($v > $mult) { $mult = $v; $multNames[(int)$o['id']] = (string)$o['name']; }
        }
        $base += floor((float)$p['total'] * $pointsPerEgp * $mult);
    }
    $bonus = 0.0;
    $bonusNames = [];
    foreach ($offers as $o) {
        if ((string)$o['kind'] !== 'bonus') { continue; }
        if ((float)$o['min_total'] > 0 && $total < (float)$o['min_total']) { continue; }
        $bonus += (float)$o['value'];
        $bonusNames[] = (string)$o['name'];
    }
    $notes = [];
    if ($multNames) { $notes[] = 'مضاعفة نقاط: ' . implode(' + ', $multNames); }
    if ($bonusNames) { $notes[] = 'نقاط إضافية: ' . implode(' + ', $bonusNames); }
    return ['points' => (float)$base + $bonus, 'note' => implode(' · ', $notes)];
}
