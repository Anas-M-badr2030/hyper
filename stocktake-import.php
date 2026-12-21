<?php
declare(strict_types=1);
/**
 * هايبر ابن الوليد — استيراد جرد من ملف Excel
 * POST JSON: { token, session_id, file_name, file_b64 }
 * بيقرأ كشف الجرد (كود الصنف / الباركود / اسم الصنف / الوحدة / العدد) وبيسجل الأعداد
 * في جلسة الجرد المفتوحة على مخزنها. مش بينشئ أصناف، ومش بيلمس أسعار ولا تكاليف، ومش بيعتمد الجلسة.
 */

require_once __DIR__ . '/lib/db.php';

header('Content-Type: application/json; charset=utf-8');

function out(array $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(string $msg, int $code = 400, array $extra = []): void
{
    out(['ok' => false, 'error' => $msg] + $extra, $code);
}

$raw = file_get_contents('php://input');
$in  = json_decode($raw ?: '[]', true);
if (!is_array($in)) {
    $in = [];
}

/* ------------------------------------------------------------------ الصلاحية */
$token = trim((string)($in['token'] ?? ''));
if ($token === '') {
    fail('الجلسة منتهية، سجّل الدخول من جديد', 401);
}
$pdo = db();
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

$st = $pdo->prepare('SELECT s.user_id, u.role, u.permissions, u.active
                     FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = ?');
$st->execute([$token]);
$me = $st->fetch(PDO::FETCH_ASSOC);
if (!$me || (int)$me['active'] !== 1) {
    fail('الجلسة منتهية، سجّل الدخول من جديد', 401);
}
$role = (string)$me['role'];
$perms = trim((string)($me['permissions'] ?? ''));
if ($role !== 'owner' && $role !== 'manager') {
    $list = $perms === '' ? ($role === 'stock' ? ['stock'] : []) : array_map('trim', explode(',', $perms));
    if (!in_array('stock', $list, true)) {
        fail('مش مسموح لك بالعملية دي — كلم صاحب النشاط', 403);
    }
}

/* -------------------------------------------------------------------- الجلسة */
$sessionId = (int)($in['session_id'] ?? 0);
if ($sessionId < 1) {
    fail('اختار جلسة الجرد الأول');
}
$ss = $pdo->prepare('SELECT * FROM stocktake_sessions WHERE id = ?');
$ss->execute([$sessionId]);
$session = $ss->fetch(PDO::FETCH_ASSOC);
if (!$session) {
    fail('جلسة الجرد مش موجودة');
}
if ((string)$session['status'] !== 'open') {
    fail('الجلسة دي معتمدة ومقفولة — افتح جلسة جديدة');
}
$wh = (int)$session['warehouse_id'];

/* ------------------------------------------------------------------ الملف */
$b64 = (string)($in['file_b64'] ?? '');
if ($b64 === '') {
    fail('مفيش ملف');
}
if (strpos($b64, 'base64,') !== false) {
    $b64 = substr($b64, strpos($b64, 'base64,') + 7);
}
$bin = base64_decode(preg_replace('/\s+/', '', $b64) ?: '', true);
if ($bin === false || $bin === '') {
    fail('الملف مش مقروء');
}
if (strlen($bin) > 12 * 1024 * 1024) {
    fail('الملف كبير أكتر من اللازم');
}

/** يقرأ شيت xlsx ويرجّع صفوف نصية */
function read_xlsx(string $bin): array
{
    if (!class_exists('ZipArchive')) {
        fail('قراءة Excel مش متاحة على السيرفر — استخدم ملف CSV', 500);
    }
    if (!function_exists('simplexml_load_string')) {
        fail('السيرفر مش بيدعم قراءة Excel دلوقتي — حوّل الكشف لـCSV وارفعه', 500);
    }
    $tmp = tempnam(sys_get_temp_dir(), 'stk');
    file_put_contents($tmp, $bin);
    $zip = new ZipArchive();
    $rows = [];
    try {
        if ($zip->open($tmp) !== true) {
            fail('الملف مش ملف Excel صالح');
        }
        $shared = [];
        $sx = $zip->getFromName('xl/sharedStrings.xml');
        if ($sx !== false && $sx !== '') {
            $xml = @simplexml_load_string($sx);
            if ($xml !== false) {
                foreach ($xml->si as $si) {
                    $txt = '';
                    if (isset($si->t)) {
                        $txt .= (string)$si->t;
                    }
                    if (isset($si->r)) {
                        foreach ($si->r as $run) {
                            $txt .= (string)$run->t;
                        }
                    }
                    $shared[] = $txt;
                }
            }
        }
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        if ($sheet === false || $sheet === '') {
            fail('مفيش شيت في الملف');
        }
        $xml = @simplexml_load_string($sheet);
        if ($xml === false) {
            fail('الملف مش مقروء');
        }
        $colIdx = static function (string $ref): int {
            $letters = preg_replace('/[^A-Z]/', '', strtoupper($ref));
            $n = 0;
            for ($i = 0, $len = strlen($letters); $i < $len; $i++) {
                $n = $n * 26 + (ord($letters[$i]) - 64);
            }
            return max(0, $n - 1);
        };
        foreach ($xml->sheetData->row as $row) {
            $line = [];
            foreach ($row->c as $c) {
                $ref = (string)$c['r'];
                $idx = $colIdx($ref);
                $type = (string)$c['t'];
                $val = '';
                if ($type === 's') {
                    $v = (int)$c->v;
                    $val = $shared[$v] ?? '';
                } elseif ($type === 'inlineStr') {
                    $val = (string)$c->is->t;
                } else {
                    $val = (string)$c->v;
                }
                $line[$idx] = trim($val);
            }
            if (!$line) {
                $rows[] = [];
                continue;
            }
            $max = max(array_keys($line));
            $full = [];
            for ($i = 0; $i <= $max; $i++) {
                $full[] = $line[$i] ?? '';
            }
            $rows[] = $full;
        }
    } finally {
        $zip->close();
        @unlink($tmp);
    }
    return $rows;
}

/** يقرأ CSV ويرجّع صفوف نصية */
function read_csv(string $bin): array
{
    if (substr($bin, 0, 3) === "\xEF\xBB\xBF") {
        $bin = substr($bin, 3);
    }
    $rows = [];
    $fh = fopen('php://memory', 'r+');
    fwrite($fh, $bin);
    rewind($fh);
    while (($r = fgetcsv($fh, 0, ',', '"', '')) !== false) {
        $rows[] = array_map(static fn($v) => trim((string)$v), $r);
    }
    fclose($fh);
    return $rows;
}

$isZip = substr($bin, 0, 2) === 'PK';
$rows = $isZip ? read_xlsx($bin) : read_csv($bin);
if (!$rows) {
    fail('الملف فاضي');
}

/* --------------------------------------------------------- تحديد صف العناوين */
$headerAt = -1;
$cols = [];
$want = ['code' => ['كود الصنف', 'الكود', 'كود'], 'barcode' => ['الباركود', 'باركود'],
         'name' => ['اسم الصنف', 'الصنف', 'الاسم'], 'unit' => ['الوحدة', 'الوحده'],
         'qty' => ['العدد', 'الكمية', 'الكميه', 'العدد الفعلي']];
$norm = static function (string $s): string {
    $s = str_replace(['أ', 'إ', 'آ'], 'ا', $s);
    $s = str_replace(['ى'], 'ي', $s);
    $s = str_replace(['ة'], 'ه', $s);
    return trim(preg_replace('/\s+/u', ' ', $s));
};
foreach ($rows as $ri => $row) {
    $found = [];
    foreach ($row as $ci => $cell) {
        $c = $norm((string)$cell);
        if ($c === '') {
            continue;
        }
        foreach ($want as $key => $labels) {
            if (isset($found[$key])) {
                continue;
            }
            foreach ($labels as $l) {
                if ($c === $norm($l)) {
                    $found[$key] = $ci;
                    break;
                }
            }
        }
    }
    if (isset($found['name'], $found['qty'])) {
        $headerAt = $ri;
        $cols = $found;
        break;
    }
}
if ($headerAt < 0) {
    fail('مش لاقي صف العناوين في الملف — لازم يكون فيه عمود «اسم الصنف» وعمود «العدد»');
}

/** تحويل الأرقام: عربي/هندي/فواصل */
function to_num(string $s): ?float
{
    $s = trim($s);
    if ($s === '') {
        return null;
    }
    $s = str_replace(
        ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹', '٫', ',', '٬'],
        ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '.', ''],
        $s
    );
    $s = str_replace(' ', '', $s);
    if (!preg_match('/^-?\d+(\.\d+)?$/', $s)) {
        return null;
    }
    return (float)$s;
}

/* ------------------------------------------------------------------ المطابقة */
$byCode = [];
$byBarcode = [];
$byName = [];
$q = $pdo->query("SELECT id, name, code, barcode, kind FROM items WHERE active = 1");
foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $it) {
    $c = trim((string)$it['code']);
    if ($c !== '') {
        $byCode[$c] = (int)$it['id'];
    }
    $b = trim((string)$it['barcode']);
    if ($b !== '' && !isset($byBarcode[$b])) {
        $byBarcode[$b] = (int)$it['id'];
    }
    $nkey = $norm((string)$it['name']);
    if (isset($byName[$nkey])) {
        // اسم متكرر على أكتر من صنف — مش بنطابق بالاسم عشان ما نغلطش
        $byName[$nkey] = 0;
    } else {
        $byName[$nkey] = (int)$it['id'];
    }
}

$selLine = $pdo->prepare('SELECT id, applied, counted_qty FROM stocktake_lines WHERE session_id = ? AND item_id = ?');
$insLine = $pdo->prepare('INSERT INTO stocktake_lines (session_id, item_id, system_qty, counted_qty, counted_at, counted_by)
                          VALUES (?,?,?,?,?,?)');
$updLine = $pdo->prepare('UPDATE stocktake_lines SET counted_qty = ?, counted_at = ?, counted_by = ? WHERE id = ?');
$stockQ = $pdo->prepare('SELECT COALESCE(qty,0) FROM stock WHERE item_id = ? AND warehouse_id = ?');

$now = now_iso();
$uid = (int)$me['user_id'];
$stat = ['read' => 0, 'counted' => 0, 'updated' => 0, 'empty' => 0, 'unchanged' => 0];
$unmatched = [];
$invalid = [];
$appliedSkip = [];
$seenItems = [];

$pdo->beginTransaction();
try {
    for ($i = $headerAt + 1, $n = count($rows); $i < $n; $i++) {
        $row = $rows[$i];
        if (!$row || count(array_filter($row, static fn($v) => trim((string)$v) !== '')) === 0) {
            continue;
        }
        $stat['read']++;
        $code    = isset($cols['code'], $row[$cols['code']]) ? trim((string)$row[$cols['code']]) : '';
        $barcode = isset($cols['barcode'], $row[$cols['barcode']]) ? trim((string)$row[$cols['barcode']]) : '';
        $name    = isset($cols['name'], $row[$cols['name']]) ? trim((string)$row[$cols['name']]) : '';
        $qtyRaw  = isset($cols['qty'], $row[$cols['qty']]) ? trim((string)$row[$cols['qty']]) : '';

        // خانة العدد فاضية = الصنف ما اتعدّش — بيتجاهل تماماً
        if ($qtyRaw === '') {
            $stat['empty']++;
            continue;
        }
        $qty = to_num($qtyRaw);
        if ($qty === null) {
            $invalid[] = ['row' => $i + 1, 'name' => $name, 'value' => $qtyRaw, 'why' => 'مش رقم'];
            continue;
        }
        if ($qty < 0) {
            $invalid[] = ['row' => $i + 1, 'name' => $name, 'value' => $qtyRaw, 'why' => 'عدد سالب'];
            continue;
        }

        $itemId = 0;
        if ($code !== '' && isset($byCode[$code])) {
            $itemId = $byCode[$code];
        } elseif ($barcode !== '' && isset($byBarcode[$barcode])) {
            $itemId = $byBarcode[$barcode];
        } elseif ($name !== '' && !empty($byName[$norm($name)])) {
            $itemId = (int)$byName[$norm($name)];
        }
        if (!$itemId) {
            $unmatched[] = ['row' => $i + 1, 'name' => $name, 'code' => $code, 'barcode' => $barcode];
            continue;
        }
        if (isset($seenItems[$itemId])) {
            $invalid[] = ['row' => $i + 1, 'name' => $name, 'value' => $qtyRaw, 'why' => 'الصنف متكرر في الملف'];
            continue;
        }
        $seenItems[$itemId] = true;

        $stockQ->execute([$itemId, $wh]);
        $sys = (float)$stockQ->fetchColumn();

        $selLine->execute([$sessionId, $itemId]);
        $line = $selLine->fetch(PDO::FETCH_ASSOC);
        if ($line) {
            if ((int)$line['applied'] === 1) {
                $appliedSkip[] = ['row' => $i + 1, 'name' => $name];
                continue;
            }
            if (abs((float)$line['counted_qty'] - $qty) < 0.0005) {
                $stat['unchanged']++;
                continue;
            }
            $updLine->execute([$qty, $now, $uid, (int)$line['id']]);
            $stat['updated']++;
        } else {
            $insLine->execute([$sessionId, $itemId, $sys, $qty, $now, $uid]);
            $stat['counted']++;
        }
    }
    $pdo->commit();
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fail('حصل خطأ أثناء التسجيل: ' . $e->getMessage(), 500);
}

$total = (int)$pdo->query('SELECT COUNT(*) FROM items WHERE active = 1 AND COALESCE(kind,\'stock\') <> \'service\'')->fetchColumn();
$linesNow = $pdo->prepare('SELECT COUNT(*) FROM stocktake_lines WHERE session_id = ?');
$linesNow->execute([$sessionId]);
$countedNow = (int)$linesNow->fetchColumn();

out([
    'ok' => true,
    'session' => ['id' => $sessionId, 'no' => (int)$session['no'], 'warehouse_id' => $wh],
    'stats' => $stat,
    'unmatched' => $unmatched,
    'invalid' => $invalid,
    'applied_skipped' => $appliedSkip,
    'lines_in_session' => $countedNow,
    'items_total' => $total,
]);
