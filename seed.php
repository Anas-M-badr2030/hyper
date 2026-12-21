<?php
/**
 * بيانات تجريبية للنظام — تُشغَّل مرة واحدة على قاعدة فاضية.
 * من المتصفح: افتح seed.php — من الطرفية: php seed.php
 */
declare(strict_types=1);
require_once __DIR__ . '/lib/db.php';

$cli = (PHP_SAPI === 'cli');
ensure_schema();
migrate();

if ((int)val("SELECT COUNT(*) FROM items", [], 0) > 0) {
    $msg = 'البيانات موجودة بالفعل — لم يتم إدخال شيء.';
    if ($cli) {
        echo $msg . "\n";
    } else {
        echo '<div style="font-family:sans-serif;direction:rtl;padding:20px">' . $msg . '</div>';
    }
    exit;
}

/* ------------------------------------------------------------------ المستخدمون */
$users = [
    ['إدارة الهايبر', 'admin', '1234', 'owner'],
    ['أحمد سيد', 'ahmed', '1111', 'manager'],
    ['محمود عبد الله', 'cashier1', '1234', 'cashier'],
    ['سيد إبراهيم', 'cashier2', '2345', 'cashier'],
    ['رامي فتحي', 'cashier3', '3456', 'cashier'],
];
foreach ($users as $u) {
    q("INSERT INTO users (name, username, pin_hash, role, active, created_at) VALUES (?,?,?,?,1,?)",
        [$u[0], $u[1], password_hash($u[2], PASSWORD_DEFAULT), $u[3], now_iso()]);
}

/* ---------------------------------------------------------------------- الأقسام */
$sections = [
    'بقالة' => ['أرز ومكرونة', 'زيوت وسمن', 'سكر ومنتجات جافة', 'معلبات'],
    'ألبان وأجبان' => ['أجبان', 'ألبان', 'زبدة'],
    'لحوم ودواجن' => ['لحوم', 'دواجن', 'مصنعات'],
    'خضار وفاكهة' => ['خضار', 'فاكهة'],
    'مشروبات' => ['مياه وعصائر', 'مشروبات غازية', 'شاي وقهوة'],
    'مخبوزات' => [],
    'منظفات وعناية' => ['منظفات', 'عناية شخصية'],
];
// ألوان الأقسام الرئيسية — الكاشير بيفرّق بالعين بين الأقسام في الزحمة
$secColors = [
    'بقالة' => '#c98a12',
    'ألبان وأجبان' => '#1f7fb8',
    'لحوم ودواجن' => '#b23a3a',
    'خضار وفاكهة' => '#2f8f4e',
    'مشروبات' => '#7a3fa8',
    'مخبوزات' => '#a9731a',
    'منظفات وعناية' => '#3f6fb8',
];
$secId = [];
$sort = 0;
foreach ($sections as $main => $subs) {
    $col = $secColors[$main] ?? null;
    q("INSERT INTO sections (name, parent_id, sort, active, color) VALUES (?, NULL, ?, 1, ?)", [$main, $sort, $col]);
    $mid = (int)db()->lastInsertId();
    $secId[$main] = $mid;
    $sort++;
    $s2 = 0;
    foreach ($subs as $sub) {
        q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?, ?, ?, 1)", [$sub, $mid, $s2]);
        $secId[$sub] = (int)db()->lastInsertId();
        $s2++;
    }
}

/* ------------------------------------------------------------------- الخزينة */
q("UPDATE cash_accounts SET opening = ? WHERE id = (SELECT id FROM (SELECT id FROM cash_accounts ORDER BY id LIMIT 1) t)", [25000]);

/* -------------------------------------------------------------------- الموردون */
$suppliers = [
    ['شركة النيل للتوزيع', '01001234567', 'الجيزة — فيصل', 0],
    ['مصنع الألبان الحديثة', '01112223334', '6 أكتوبر — المنطقة الصناعية', 3500],
    ['شركة الدلتا للزيوت', '01223334445', 'طنطا', 0],
    ['مخازن الشرق للتوريدات', '01555667788', 'القاهرة — العبور', 1200],
];
$supIds = [];
foreach ($suppliers as $sup) {
    q("INSERT INTO suppliers (name, phone, address, opening_balance, active, created_at) VALUES (?,?,?,?,1,?)",
        [$sup[0], $sup[1], $sup[2], $sup[3], now_iso()]);
    $supIds[$sup[0]] = (int)db()->lastInsertId();
}

/* ---------------------------------------------------------------------- الأصناف */
// [الاسم, القسم, الوحدة, بالوزن, التكلفة, البيع, الرصيد, حد الطلب, كود الميزان]
$items = [
    ['أرز مصري فاخر 1 كجم', 'أرز ومكرونة', 'قطعة', 0, 26, 32, 120, 20, '00001'],
    ['أرز بسمتي 5 كجم', 'أرز ومكرونة', 'قطعة', 0, 210, 260, 24, 6, '00002'],
    ['مكرونة إسباجتي 400 جم', 'أرز ومكرونة', 'قطعة', 0, 9.5, 13, 200, 30, '00003'],
    ['مكرونة بنة 400 جم', 'أرز ومكرونة', 'قطعة', 0, 10, 14, 160, 30, '00004'],
    ['زيت عباد الشمس 1 لتر', 'زيوت وسمن', 'قطعة', 0, 68, 79, 90, 15, '00005'],
    ['زيت ذرة 800 مل', 'زيوت وسمن', 'قطعة', 0, 92, 108, 36, 10, '00006'],
    ['سمن نباتي 700 جم', 'زيوت وسمن', 'قطعة', 0, 55, 68, 40, 8, '00007'],
    ['سكر أبيض 1 كجم', 'سكر ومنتجات جافة', 'قطعة', 0, 24, 29, 150, 25, '00008'],
    ['دقيق فاخر 1 كجم', 'سكر ومنتجات جافة', 'قطعة', 0, 18, 23, 110, 20, '00009'],
    ['شاي عادي 250 جم', 'شاي وقهوة', 'قطعة', 0, 42, 52, 70, 12, '00010'],
    ['نسكافيه 100 جم', 'شاي وقهوة', 'قطعة', 0, 78, 95, 3, 6, '00011'],
    ['قهوة تركي 200 جم', 'شاي وقهوة', 'قطعة', 0, 55, 70, 30, 8, '00012'],
    ['صلصة طماطم 320 جم', 'معلبات', 'قطعة', 0, 11, 15, 130, 20, '00013'],
    ['تونة قطع 140 جم', 'معلبات', 'قطعة', 0, 38, 48, 0, 10, '00014'],
    ['فول مدمس 400 جم', 'معلبات', 'قطعة', 0, 9, 12, 140, 20, '00015'],
    ['جبنة رومي قديم', 'أجبان', 'كيلو', 1, 240, 310, 12.5, 3, '00016'],
    ['جبنة بيضاء مصري', 'أجبان', 'كيلو', 1, 95, 125, 18, 4, '00017'],
    ['جبنة شيدر شرائح 150 جم', 'أجبان', 'قطعة', 0, 42, 55, 40, 8, '00018'],
    ['جبنة قريش 500 جم', 'أجبان', 'قطعة', 0, 28, 36, 26, 6, '00019'],
    ['لبن جهينة 1 لتر', 'ألبان', 'قطعة', 0, 33, 39, 80, 15, '00020'],
    ['زبادي 100 جم', 'ألبان', 'قطعة', 0, 5, 7, 200, 40, '00021'],
    ['زبدة طبيعية 250 جم', 'زبدة', 'قطعة', 0, 92, 115, 25, 6, '00022'],
    ['بيض بلدي طبق 30', 'ألبان', 'قطعة', 0, 145, 175, 30, 8, '00023'],
    ['لحمة بتلو مفرومة', 'لحوم', 'كيلو', 1, 380, 450, 15, 4, '00024'],
    ['لحمة كندوز قطع', 'لحوم', 'كيلو', 1, 340, 410, 12, 4, '00025'],
    ['بسطرمة', 'لحوم', 'كيلو', 1, 320, 420, 2, 3, '00026'],
    ['فراخ بلدي كاملة', 'دواجن', 'كيلو', 1, 85, 105, 40, 10, '00027'],
    ['صدور فراخ', 'دواجن', 'كيلو', 1, 150, 185, 20, 6, '00028'],
    ['برجر لحم 500 جم', 'مصنعات', 'قطعة', 0, 95, 120, 22, 6, '00029'],
    ['سجق بلدي', 'مصنعات', 'كيلو', 1, 210, 260, 8, 3, '00030'],
    ['طماطم', 'خضار', 'كيلو', 1, 8, 12, 60, 10, '00031'],
    ['بطاطس', 'خضار', 'كيلو', 1, 9, 13, 80, 15, '00032'],
    ['خيار', 'خضار', 'كيلو', 1, 10, 15, 35, 8, '00033'],
    ['بصل', 'خضار', 'كيلو', 1, 7, 11, 70, 15, '00034'],
    ['موز', 'فاكهة', 'كيلو', 1, 18, 25, 40, 10, '00035'],
    ['تفاح أحمر', 'فاكهة', 'كيلو', 1, 42, 55, 30, 8, '00036'],
    ['برتقال', 'فاكهة', 'كيلو', 1, 12, 17, 50, 12, '00037'],
    ['مياه معدنية 1.5 لتر', 'مياه وعصائر', 'قطعة', 0, 5, 7, 300, 50, '00038'],
    ['كولا 1 لتر', 'مشروبات غازية', 'قطعة', 0, 12, 15, 180, 30, '00039'],
    ['عصير مانجو 1 لتر', 'مياه وعصائر', 'قطعة', 0, 18, 24, 90, 20, '00040'],
    ['عيش بلدي 5 أرغفة', 'مخبوزات', 'قطعة', 0, 6, 8, 100, 20, '00041'],
    ['توست أبيض', 'مخبوزات', 'قطعة', 0, 18, 24, 35, 10, '00042'],
    ['كرواسون شوكولاتة', 'مخبوزات', 'قطعة', 0, 9, 14, 24, 10, '00043'],
    ['صابون غسيل 2.5 كجم', 'منظفات', 'قطعة', 0, 85, 105, 45, 10, '00044'],
    ['كلور 1 لتر', 'منظفات', 'قطعة', 0, 14, 19, 60, 15, '00045'],
    ['سائل أطباق 500 مل', 'منظفات', 'قطعة', 0, 22, 29, 55, 12, '00046'],
    ['شامبو 400 مل', 'عناية شخصية', 'قطعة', 0, 68, 88, 25, 6, '00047'],
    ['معجون أسنان 100 مل', 'عناية شخصية', 'قطعة', 0, 25, 34, 40, 10, '00048'],
];

$n = 0;
foreach ($items as $it) {
    $barcode = '6221' . str_pad((string)(1000000 + $n), 9, '0', STR_PAD_LEFT);
    q("INSERT INTO items (name, code, barcode, section_id, unit, is_weighed, cost, price, min_qty, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,1,?,?)",
        [$it[0], $it[8], $barcode, $secId[$it[1]] ?? null, $it[2], $it[3], $it[4], $it[5], $it[7], now_iso(), now_iso()]);
    $id = (int)db()->lastInsertId();
    if ($it[6] != 0) {
        stock_add($id, (float)$it[6], 'opening', 'seed', $id, 'رصيد افتتاحي');
    }
    $n++;
}

/* ------------------------------------------------- خدمات المدفوعات (فوري/مكسب) */
q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?, NULL, ?, 1)", ['خدمة مدفوعات', 99]);
$paySec = (int)db()->lastInsertId();
$machines = [['فوري', 'fawry'], ['مكسب', 'makseb']];
$sortM = 0;
foreach ($machines as $m) {
    q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?,?,?,1)", [$m[0], $paySec, $sortM++]);
    $mid = (int)db()->lastInsertId();
    q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?,?,?,1)", ['كروت شحن', $mid, 0]);
    $cards = (int)db()->lastInsertId();
    q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?,?,?,1)", ['فواتير', $mid, 1]);
    $bills = (int)db()->lastInsertId();
    foreach ([50, 100, 200, 500] as $v) {
        q("INSERT INTO items (name, section_id, unit, is_weighed, cost, price, min_qty, kind, machine, ask_amount, active, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)",
            ['كارت شحن ' . $m[0] . ' ' . $v . ' جنيه', $cards, 'خدمة', 0, 0, $v, 0, 'service', $m[1], 0, now_iso(), now_iso()]);
    }
    foreach (['كهرباء', 'مياه', 'غاز', 'خدمات'] as $b) {
        q("INSERT INTO items (name, section_id, unit, is_weighed, cost, price, min_qty, kind, machine, ask_amount, active, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)",
            ['فاتورة ' . $b . ' — ' . $m[0], $bills, 'خدمة', 0, 0, 0, 0, 'service', $m[1], 1, now_iso(), now_iso()]);
    }
}

/* ------------------------------------------------- مواد خام للتصنيع */
q("INSERT INTO sections (name, parent_id, sort, active) VALUES (?, NULL, ?, 1)", ['مواد خام', 98]);
$rawSec = (int)db()->lastInsertId();
// [الاسم, سعر التكلفة, الكمية في مخزن التصنيع, الوحدة]
$rawItems = [
    ['بن محمص حبوب (كيلو)', 210, 14, 'كيلو'],
    ['لبن بودرة (كيلو)', 185, 9, 'كيلو'],
    ['سيرب كراميل (لتر)', 130, 6, 'لتر'],
    ['سيرب فانيليا (لتر)', 95, 4, 'لتر'],
    ['كاسات ورق 12 أونصة (100)', 95, 22, 'كرتونة'],
    ['أكواب بلاستيك 500 مل (50)', 45, 16, 'كرتونة'],
    ['أغطية أكواب (100)', 30, 11, 'كرتونة'],
    ['سكر أبيض (كيلو)', 38, 45, 'كيلو'],
    ['دقيق فاخر (كيلو)', 32, 55, 'كيلو'],
    ['زبدة طبيعي (كيلو)', 240, 12, 'كيلو'],
    ['بيض (طبق 30)', 165, 14, 'طبق'],
    ['كاكاو بودرة (كيلو)', 280, 5, 'كيلو'],
    ['شوكولاتة خام (كيلو)', 320, 7, 'كيلو'],
    ['جبنة كريمي (كيلو)', 260, 9, 'كيلو'],
    ['لبن طازج (لتر)', 42, 40, 'لتر'],
    ['خميرة (كيلو)', 120, 3, 'كيلو'],
    ['ملح (كيلو)', 12, 9, 'كيلو'],
    ['عسل نحل (كيلو)', 340, 4, 'كيلو'],
    ['مكسرات مشكلة (كيلو)', 420, 6, 'كيلو'],
    ['لبن مكثف محلى (كيلو)', 130, 7, 'كيلو'],
    ['كيس تغليف (100)', 40, 18, 'كرتونة'],
];
$rawIds = [];
$rawCost = [];
foreach ($rawItems as $r) {
    q("INSERT INTO items (name, section_id, unit, is_weighed, cost, price, min_qty, kind, roles, show_cashier, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?)",
        [$r[0], $rawSec, $r[3], 0, $r[1], 0, 3, 'raw', '', 0, now_iso(), now_iso()]);
    $rid = (int)db()->lastInsertId();
    $rawIds[$r[0]] = $rid;
    $rawCost[$r[0]] = (float)$r[1];
    stock_add($rid, (float)$r[2], 'opening', 'seed', $rid, 'رصيد افتتاحي', null, manufacturing_warehouse());
}

/* ------------------------------------------------- أقسام التصنيع */
q("INSERT INTO sections (name, parent_id, sort, active, color) VALUES (?, NULL, ?, 1, ?)", ['التصنيع', 96, '#7a4a1f']);
$manSec = (int)db()->lastInsertId();
$manSections = [
    ['الكوفي كورنر', '#a9731a'],
    ['حلويات', '#8a3b5c'],
    ['ألبان مصنّعة', '#2b6cb0'],
    ['ميكسات', '#b7791f'],
];
$manIds = [];
$msort = 0;
foreach ($manSections as $ms) {
    q("INSERT INTO sections (name, parent_id, sort, active, color) VALUES (?, ?, ?, 1, ?)",
        [$ms[0], $manSec, $msort++, $ms[1]]);
    $manIds[$ms[0]] = (int)db()->lastInsertId();
}

/* ------------------------------------- منتجات التصنيع ووصفاتها */
// [القسم, الوحدة, [[اسم المنتج, سعر البيع, رصيد افتتاحي في مخزن البيع, [[الخامة, الكمية], ...]], ...]]
$mfg = [
    ['الكوفي كورنر', 'كوب', [
        ['كابتشينو وسط', 45, 24, [['بن محمص حبوب (كيلو)', 0.018], ['لبن بودرة (كيلو)', 0.020], ['كاسات ورق 12 أونصة (100)', 0.010], ['سكر أبيض (كيلو)', 0.005]]],
        ['لاتيه وسط', 50, 18, [['بن محمص حبوب (كيلو)', 0.020], ['لبن بودرة (كيلو)', 0.030], ['كاسات ورق 12 أونصة (100)', 0.010]]],
        ['إسبريسو دوبل', 35, 20, [['بن محمص حبوب (كيلو)', 0.018], ['كاسات ورق 12 أونصة (100)', 0.010]]],
        ['نسكافيه باللبن', 40, 16, [['لبن بودرة (كيلو)', 0.025], ['سيرب كراميل (لتر)', 0.020], ['كاسات ورق 12 أونصة (100)', 0.010], ['سكر أبيض (كيلو)', 0.005]]],
        ['آيس لاتيه', 55, 12, [['بن محمص حبوب (كيلو)', 0.020], ['لبن بودرة (كيلو)', 0.030], ['سيرب فانيليا (لتر)', 0.020], ['أكواب بلاستيك 500 مل (50)', 0.020], ['أغطية أكواب (100)', 0.010]]],
    ]],
    ['حلويات', 'قطعة', [
        ['بسبوسة قطعة', 30, 30, [['دقيق فاخر (كيلو)', 0.090], ['سكر أبيض (كيلو)', 0.050], ['زبدة طبيعي (كيلو)', 0.030], ['لبن بودرة (كيلو)', 0.010], ['عسل نحل (كيلو)', 0.008]]],
        ['براوني قطعة', 45, 26, [['شوكولاتة خام (كيلو)', 0.020], ['زبدة طبيعي (كيلو)', 0.020], ['دقيق فاخر (كيلو)', 0.050], ['سكر أبيض (كيلو)', 0.030], ['بيض (طبق 30)', 0.060]]],
        ['تشيز كيك قطعة', 55, 22, [['جبنة كريمي (كيلو)', 0.060], ['سكر أبيض (كيلو)', 0.030], ['زبدة طبيعي (كيلو)', 0.020], ['لبن مكثف محلى (كيلو)', 0.020], ['دقيق فاخر (كيلو)', 0.020]]],
        ['كوكيز قطعة', 18, 40, [['دقيق فاخر (كيلو)', 0.030], ['زبدة طبيعي (كيلو)', 0.015], ['سكر أبيض (كيلو)', 0.015], ['شوكولاتة خام (كيلو)', 0.012]]],
    ]],
    ['ألبان مصنّعة', 'كوب', [
        ['زبادي بلدي كوب', 22, 30, [['لبن طازج (لتر)', 0.250], ['أكواب بلاستيك 500 مل (50)', 0.020], ['أغطية أكواب (100)', 0.010]]],
        ['جبنة قريش كيلو', 95, 12, [['لبن طازج (لتر)', 0.900], ['ملح (كيلو)', 0.004], ['كيس تغليف (100)', 0.010]]],
        ['رايب كوب', 18, 35, [['لبن طازج (لتر)', 0.220], ['أكواب بلاستيك 500 مل (50)', 0.020], ['أغطية أكواب (100)', 0.010]]],
    ]],
    ['ميكسات', 'عبوة', [
        ['ميكس مكسرات 250 جم', 165, 18, [['مكسرات مشكلة (كيلو)', 0.250], ['كيس تغليف (100)', 0.010]]],
        ['ميكس فطار 500 جم', 150, 15, [['مكسرات مشكلة (كيلو)', 0.200], ['شوكولاتة خام (كيلو)', 0.040], ['كيس تغليف (100)', 0.010]]],
        ['ميكس كوفي 250 جم', 130, 20, [['بن محمص حبوب (كيلو)', 0.180], ['كاكاو بودرة (كيلو)', 0.050], ['كيس تغليف (100)', 0.010]]],
        ['ميكس حلويات مشكل 500 جم', 140, 14, [['مكسرات مشكلة (كيلو)', 0.150], ['شوكولاتة خام (كيلو)', 0.050], ['عسل نحل (كيلو)', 0.020], ['كيس تغليف (100)', 0.010]]],
    ]],
];
$cashWh = default_warehouse();
$mfgCount = 0;
foreach ($mfg as $grp) {
    $secName = $grp[0];
    $unit = $grp[1];
    foreach ($grp[2] as $prod) {
        list($pname, $pprice, $pstock, $comps) = $prod;
        $cost = 0.0;
        foreach ($comps as $c) {
            if (isset($rawCost[$c[0]])) {
                $cost += $rawCost[$c[0]] * (float)$c[1];
            }
        }
        $cost = round($cost, 2);
        q("INSERT INTO items (name, section_id, unit, is_weighed, cost, price, min_qty, kind, roles, show_cashier, active, created_at, updated_at)
           VALUES (?,?,?,0,?,?,5,'stock','',1,1,?,?)",
            [$pname, $manIds[$secName] ?? null, $unit, $cost, $pprice, now_iso(), now_iso()]);
        $pid = (int)db()->lastInsertId();
        if ($pstock > 0) {
            stock_add($pid, (float)$pstock, 'opening', 'seed', $pid, 'رصيد افتتاحي', null, $cashWh);
        }
        q("INSERT INTO recipes (item_id, qty_out, note, active, updated_at) VALUES (?,?,?,1,?)",
            [$pid, 1, 'وصفة ' . $pname, now_iso()]);
        $recId = (int)db()->lastInsertId();
        foreach ($comps as $c) {
            if (!isset($rawIds[$c[0]])) {
                continue;
            }
            q("INSERT INTO recipe_lines (recipe_id, component_id, qty) VALUES (?,?,?)", [$recId, $rawIds[$c[0]], (float)$c[1]]);
        }
        $mfgCount++;
    }
}

$itemIds = [];
$itemPrice = [];
$itemCost = [];
foreach (all("SELECT id, name, price, cost FROM items") as $it) {
    $itemIds[$it['name']] = (int)$it['id'];
    $itemPrice[$it['name']] = (float)$it['price'];
    $itemCost[$it['name']] = (float)$it['cost'];
}

/* ---------------------------------------------------------- الموظفون */
$demoEmployees = [
    ['محمود عبد الله', '01001112223', 'كاشير', 'الفرع الرئيسي', 6500, '2025-03-01'],
    ['سيد إبراهيم', '01002223334', 'كاشير', 'الفرع الرئيسي', 6200, '2025-06-15'],
    ['رامي فتحي', '01003334445', 'كاشير', 'الفرع الرئيسي', 6000, '2025-09-01'],
    ['حسن عبد الرحيم', '01004445556', 'عامل مخزن', 'الفرع الرئيسي', 5200, '2024-11-10'],
    ['نادية كمال', '01005556667', 'محاسبة', 'الفرع الرئيسي', 8000, '2024-02-01'],
];
$empIds = [];
foreach ($demoEmployees as $de) {
    q("INSERT INTO employees (name, phone, job, branch, salary, hire_date, active, note, created_at)
       VALUES (?,?,?,?,?,?,1,'',?)",
        [$de[0], $de[1], $de[2], $de[3], $de[4], $de[5], now_iso()]);
    $empIds[$de[0]] = (int)db()->lastInsertId();
}
$demoMoves = [
    ['محمود عبد الله', 'advance', 500, 'سلفة نص الشهر', '2026-12-05 11:00:00'],
    ['محمود عبد الله', 'deduction', 120, 'تأخير ٣ أيام', '2026-12-10 09:30:00'],
    ['سيد إبراهيم', 'advance', 300, 'سلفة', '2026-12-07 13:00:00'],
    ['رامي فتحي', 'bonus', 250, 'مكافأة التزام', '2026-12-08 18:00:00'],
    ['حسن عبد الرحيم', 'advance', 400, 'سلفة', '2026-12-03 10:00:00'],
    ['حسن عبد الرحيم', 'deduction', 80, 'تالف بضاعة', '2026-12-09 17:00:00'],
];
foreach ($demoMoves as $dm) {
    if (!isset($empIds[$dm[0]])) { continue; }
    q("INSERT INTO emp_moves (employee_id, kind, amount, note, user_id, created_at) VALUES (?,?,?,?,1,?)",
        [$empIds[$dm[0]], $dm[1], $dm[2], $dm[3], $dm[4]]);
}
foreach ($empIds as $nm => $eid) {
    foreach ([['2026-12-11', '09:02', '22:10'], ['2026-12-12', '08:55', '']] as $a) {
        q("INSERT INTO emp_attendance (employee_id, day, in_at, out_at, note) VALUES (?,?,?,?,'')",
            [$eid, $a[0], $a[1], $a[2]]);
    }
}

/* ------------------------------- فواتير بيع وورديات مقفولة (للتقارير) */
mt_srand(20261212);
$cashUsers = [];
foreach (all("SELECT id, name, username FROM users WHERE role = 'cashier' ORDER BY id") as $cu) {
    $cashUsers[$cu['username']] = ['id' => (int)$cu['id'], 'name' => $cu['name']];
}
$salePool = all("SELECT id, name, price, cost FROM items
                 WHERE active = 1 AND price > 0 AND COALESCE(kind,'stock') <> 'service'
                 ORDER BY id LIMIT 45");
$devices = ['كاشير ١' => 'cashier1', 'كاشير ٢' => 'cashier2', 'كاشير ٣' => 'cashier3'];
$accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);
$ino = 1000;
$soldQty = [];
$shiftAgg = [];   // [device][day] => ['user'=>id,'sales'=>x,'count'=>n,'cash'=>x]
$days = [];
for ($dd = 11; $dd >= 0; $dd--) { $days[] = date('Y-m-d', strtotime('-' . $dd . ' days')); }
$todayStr = date('Y-m-d');
$devList = array_keys($devices);
foreach ($days as $day) {
    foreach ($devList as $di => $dev) {
        // كل كاشير بيفتح وردية كل يوم — عدد الفواتير بيتغير حسب اليوم والجهاز
        $cnt = 4 + ($di * 2) + (int)($day === $todayStr) * 4 + mt_rand(0, 2);
        for ($i = 0; $i < $cnt; $i++) {
            $lines = [];
            $subtotal = 0.0;
            $nLines = 4 + mt_rand(0, 4);
            $picked = [];
            for ($k = 0; $k < $nLines; $k++) {
                $it = $salePool[mt_rand(0, count($salePool) - 1)];
                if (isset($picked[(int)$it['id']])) { continue; }
                $picked[(int)$it['id']] = true;
                $qty = mt_rand(1, 4);
                if ((float)$it['price'] >= 200) { $qty = 1; }
                $lt = round((float)$it['price'] * $qty, 2);
                $subtotal += $lt;
                $lines[] = [(int)$it['id'], $it['name'], $qty, (float)$it['price'], (float)$it['cost'], $lt];
                $soldQty[(int)$it['id']] = ($soldQty[(int)$it['id']] ?? 0) + $qty;
            }
            if (!$lines) { continue; }
            $ino++;
            $hour = 9 + (int)($i * 9 / max(1, $cnt));
            $when = $day . ' ' . str_pad((string)$hour, 2, '0', STR_PAD_LEFT) . ':' . str_pad((string)mt_rand(0, 59), 2, '0', STR_PAD_LEFT) . ':00';
            $cashShare = [0.7, 0.55, 0.65][$di];
            $visaShare = [0.2, 0.3, 0.2][$di];
            $split = [
                'cash' => round($subtotal * $cashShare, 2),
                'visa' => round($subtotal * $visaShare, 2),
                'wallet' => round($subtotal * (1 - $cashShare - $visaShare), 2),
            ];
            q("INSERT INTO invoices (no, kind, device, user_id, customer_phone, subtotal, discount, total,
                                     pay_cash, pay_visa, pay_fawry, pay_makseb, pay_split, change_due, status, uuid, note, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [$ino, 'sale', $dev, $cashUsers[$devices[$dev]]['id'], '', $subtotal, 0, $subtotal,
                 $split['cash'], $split['visa'], 0, 0,
                 json_encode($split, JSON_UNESCAPED_UNICODE), 0, 'closed', 'seed-' . $ino, '', $when]);
            $invId = (int)db()->lastInsertId();
            foreach ($lines as $l) {
                q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned)
                   VALUES (?,?,?,?,?,?,?,?,0)",
                    [$invId, $l[0], $l[1], $l[2], $l[3], $l[4], 0, $l[5]]);
            }
            // توريد الجزء النقدي من الفاتورة للخزينة
            if ($split['cash'] > 0) {
                q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at)
                   VALUES (?,?,?,?,?,?,?,?)",
                    [$accId, 'in', $split['cash'], 'invoice', $invId, 'نقدية فاتورة رقم ' . $ino, $cashUsers[$devices[$dev]]['id'], $when]);
            }
            $key = $dev . '|' . $day;
            if (!isset($shiftAgg[$key])) {
                $shiftAgg[$key] = ['user' => $cashUsers[$devices[$dev]]['id'], 'device' => $dev,
                    'day' => $day, 'sales' => 0.0, 'count' => 0, 'cash' => 0.0];
            }
            $shiftAgg[$key]['sales'] += $subtotal;
            $shiftAgg[$key]['cash'] += $split['cash'];
            $shiftAgg[$key]['count']++;
        }
    }
}
// مخزون افتتاحي يكفي المبيعات — عشان مفيش صنف يطلع بالسالب
foreach ($soldQty as $iid => $q) {
    $row = one("SELECT COALESCE(qty,0) AS qty FROM stock WHERE item_id = ? AND warehouse_id = ?", [$iid, default_warehouse()]);
    $have = $row ? (float)$row['qty'] : 0;
    $min = (float)val("SELECT min_qty FROM items WHERE id = ?", [$iid], 0);
    $target = (float)$q + max($min * 2, 20);
    if ($have < $target) {
        stock_add((int)$iid, $target - $have, 'opening', 'seed', (int)$iid, 'رصيد افتتاحي الشهر', null, default_warehouse());
    }
}
// نخلي كام صنف تحت حد الطلب عشان تقرير «أصناف محتاجة طلب» يبان فيه شغل
$lowPick = all("SELECT i.id, i.min_qty, COALESCE(st.qty,0) AS qty FROM items i
                JOIN stock st ON st.item_id = i.id AND st.warehouse_id = " . (int)default_warehouse() . "
                WHERE i.active = 1 AND i.min_qty > 0 AND COALESCE(i.kind,'stock') = 'stock'
                ORDER BY i.id LIMIT 40");
$picked = 0;
foreach ($lowPick as $lp) {
    if ($picked >= 5) { break; }
    if ($picked % 2 !== 0) { $picked++; continue; }
    // صنفين خلصانين خالص وتلاتة تحت حد الطلب — عشان شاشة النواقص تبان فيها شغل حقيقي
    $target = $picked < 2 ? 0.0 : max(1.0, (float)$lp['min_qty'] - 1);
    $tot = (float)val("SELECT COALESCE(SUM(qty),0) FROM stock WHERE item_id = ?", [(int)$lp['id']], 0);
    if ($tot > $target) {
        q("DELETE FROM stock WHERE item_id = ?", [(int)$lp['id']]);
        if ($target > 0) {
            q("INSERT INTO stock (item_id, warehouse_id, qty) VALUES (?,?,?)", [(int)$lp['id'], default_warehouse(), $target]);
        }
        q("INSERT INTO stock_moves (item_id, warehouse_id, qty, kind, ref_type, ref_id, note, user_id, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)",
            [(int)$lp['id'], default_warehouse(), $target - $tot, 'adjust', 'seed', (int)$lp['id'], 'جرد — تحت حد الطلب', null, now_iso()]);
    }
    $picked++;
}

// ورديات مقفولة — عجز وزيادة بسيطة على بعض الورديات
$diffPlan = ['كاشير ١' => -35.0, 'كاشير ٢' => 12.5, 'كاشير ٣' => 0.0];
foreach ($shiftAgg as $key => $si) {
    $opening = 500.0;
    $expected = round($opening + $si['cash'], 2);
    $diff = (float)($diffPlan[$si['device']] ?? 0);
    $counted = round($expected + $diff, 2);
    q("INSERT INTO shifts (user_id, device, opened_at, closed_at, opening_cash, expected_cash, counted_cash, diff,
                           sales_total, invoices_count, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,'closed')",
        [$si['user'], $si['device'], $si['day'] . ' 09:00:00', $si['day'] . ' 22:00:00',
         $opening, $expected, $counted, $diff, round($si['sales'], 2), $si['count']]);
}

/* ------------------------------- فواتير بيع وورديات مقفولة (للتقارير) */
$cashUsers = [];
foreach (all("SELECT id, name, username FROM users WHERE role = 'cashier' ORDER BY id") as $cu) {
    $cashUsers[$cu['username']] = (int)$cu['id'];
}
$demoSales = [
    ['cashier1', 'كاشير ١', '2026-12-12T10:20:00', [['أرز مصري فاخر 1 كجم', 3], ['زيت عباد الشمس 1 لتر', 2], ['لبن جهينة 1 لتر', 4]], ['cash' => 1]],
    ['cashier1', 'كاشير ١', '2026-12-12T13:05:00', [['كابتشينو وسط', 2], ['تشيز كيك قطعة', 1], ['بسبوسة قطعة', 2]], ['cash' => 0.6, 'visa' => 0.4]],
    ['cashier2', 'كاشير ٢', '2026-12-12T11:40:00', [['سكر أبيض 1 كجم', 4], ['دقيق فاخر 1 كجم', 3], ['شاي عادي 250 جم', 1]], ['cash' => 1]],
    ['cashier2', 'كاشير ٢', '2026-12-12T16:15:00', [['ميكس مكسرات 250 جم', 2], ['براوني قطعة', 3]], ['wallet' => 1]],
    ['cashier3', 'كاشير ٣', '2026-12-12T18:30:00', [['جبنة بيضاء مصري', 1], ['زبادي 100 جم', 6], ['مياه معدنية 1.5 لتر', 4]], ['cash' => 1]],
    ['cashier3', 'كاشير ٣', '2026-12-11T19:10:00', [['أرز بسمتي 5 كجم', 1], ['زيت ذرة 800 مل', 2]], ['visa' => 1]],
];
$ino = (int)val("SELECT COALESCE(MAX(no),1000) FROM invoices", [], 1000);
$shiftInfo = [];
foreach ($demoSales as $ds) {
    $uid = $cashUsers[$ds[0]] ?? 1;
    $ino++;
    $lines = [];
    $subtotal = 0.0;
    foreach ($ds[3] as $ln) {
        if (!isset($itemIds[$ln[0]])) { continue; }
        $pr = $itemPrice[$ln[0]] ?? 0;
        $cs = $itemCost[$ln[0]] ?? 0;
        $lt = round($pr * $ln[1], 2);
        $subtotal += $lt;
        $lines[] = [$itemIds[$ln[0]], $ln[0], $ln[1], $pr, $cs, $lt];
    }
    if (!$lines) { continue; }
    $split = [];
    foreach ($ds[4] as $code => $share) {
        $split[$code] = round($subtotal * (float)$share, 2);
    }
    q("INSERT INTO invoices (no, kind, device, user_id, customer_phone, subtotal, discount, total,
                             pay_cash, pay_visa, pay_fawry, pay_makseb, pay_split, change_due, status, uuid, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [$ino, 'sale', $ds[1], $uid, '', $subtotal, 0, $subtotal,
         $split['cash'] ?? 0, $split['visa'] ?? 0, 0, 0,
         json_encode($split, JSON_UNESCAPED_UNICODE), 0, 'closed', 'seed-' . $ino, '', str_replace('T', ' ', $ds[2])]);
    $invId = (int)db()->lastInsertId();
    foreach ($lines as $l) {
        q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned)
           VALUES (?,?,?,?,?,?,?,?,0)",
            [$invId, $l[0], $l[1], $l[2], $l[3], $l[4], 0, $l[5]]);
        stock_add($l[0], -1 * $l[2], 'sale', 'invoice', $invId, 'فاتورة بيع رقم ' . $ino, $uid);
    }
    $day = substr($ds[2], 0, 10);
    if (!isset($shiftInfo[$ds[0] . $day])) {
        $shiftInfo[$ds[0] . $day] = ['user' => $uid, 'device' => $ds[1], 'day' => $day, 'sales' => 0.0, 'count' => 0];
    }
    $shiftInfo[$ds[0] . $day]['sales'] += $subtotal;
    $shiftInfo[$ds[0] . $day]['count']++;
}
$diffs = ['cashier1' => -35.0, 'cashier2' => 12.5, 'cashier3' => 0.0];
foreach ($shiftInfo as $key => $si) {
    $uname = '';
    foreach ($cashUsers as $un => $uid2) { if ($uid2 === $si['user']) { $uname = $un; } }
    $opening = 500.0;
    $expected = round($opening + $si['sales'], 2);
    $diff = (float)($diffs[$uname] ?? 0);
    $counted = round($expected + $diff, 2);
    q("INSERT INTO shifts (user_id, device, opened_at, closed_at, opening_cash, expected_cash, counted_cash, diff,
                           sales_total, invoices_count, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,'closed')",
        [$si['user'], $si['device'], str_replace('T', ' ', $si['day']) . ' 09:00:00', str_replace('T', ' ', $si['day']) . ' 22:00:00',
         $opening, $expected, $counted, $diff, round($si['sales'], 2), $si['count']]);
}

/* ---------------------------------------------- بيانات تجريبية للمعاينة */
q("UPDATE counters SET v = (SELECT COALESCE(MAX(no),100) FROM invoices) WHERE k = ?", ['invoice_seq']);
q("UPDATE counters SET v = 3 WHERE k = ?", ['order_seq']);
$accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);

/* فواتير مشتريات + أرصدة موردين */
$demoPurchases = [
    ['شركة النيل للتوزيع', 'NIL-4821', '2026-12-02', 1.0, [['أرز مصري فاخر 1 كجم', 60], ['مكرونة إسباجتي 400 جم', 100], ['سكر أبيض 1 كجم', 40]]],
    ['مصنع الألبان الحديثة', 'MLK-771', '2026-12-06', 0.4, [['لبن جهينة 1 لتر', 80], ['جبنة بيضاء مصري', 20], ['زبادي 100 جم', 60]]],
    ['شركة الدلتا للزيوت', 'DLT-1190', '2026-12-09', 0.0, [['زيت عباد الشمس 1 لتر', 40], ['سمن نباتي 700 جم', 24]]],
];
$pno = 2000;
foreach ($demoPurchases as $dp) {
    $sid = $supIds[$dp[0]] ?? null;
    if (!$sid) { continue; }
    $lines = [];
    $total = 0.0;
    foreach ($dp[4] as $ln) {
        if (!isset($itemIds[$ln[0]])) { continue; }
        $cost = $itemCost[$ln[0]] ?? 0;
        $lineTotal = round($cost * $ln[1], 2);
        $total += $lineTotal;
        $lines[] = [$itemIds[$ln[0]], $ln[0], $ln[1], $cost, $lineTotal];
    }
    if (!$lines) { continue; }
    $pno++;
    $paid = round($total * (float)$dp[3], 2);
    q("INSERT INTO purchases (no, supplier_id, invoice_no, pdate, total, paid, note, user_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)",
        [$pno, $sid, $dp[1], str_replace('T', ' ', $dp[2]) . ' 10:00:00', $total, $paid, 'فاتورة توريد', 1, str_replace('T', ' ', $dp[2]) . ' 10:00:00']);
    $pid = (int)db()->lastInsertId();
    foreach ($lines as $l) {
        q("INSERT INTO purchase_lines (purchase_id, item_id, name, qty, cost, total) VALUES (?,?,?,?,?,?)",
            [$pid, $l[0], $l[1], $l[2], $l[3], $l[4]]);
    }
    q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$sid, 'purchase', $total, 'purchase', $pid, 'فاتورة مشتريات رقم ' . $pno, 1, str_replace('T', ' ', $dp[2]) . ' 10:00:00']);
    if ($paid > 0) {
        q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
            [$sid, 'payment', -1 * $paid, 'purchase', $pid, 'دفعة على فاتورة رقم ' . $pno, 1, str_replace('T', ' ', $dp[2]) . ' 11:30:00']);
        q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
            [$accId, 'out', $paid, 'purchase', $pid, 'دفعة مورد: ' . $dp[0], 1, str_replace('T', ' ', $dp[2]) . ' 11:30:00']);
    }
}

/* مصروفات تشغيل */
$demoExpenses = [
    ['إيجار', 12000, 'إيجار المحل — ديسمبر', '2026-12-01'],
    ['كهرباء', 1850, 'فاتورة كهرباء نوفمبر', '2026-12-05'],
    ['رواتب', 9500, 'سلفة رواتب الفريق', '2026-12-08'],
];
foreach ($demoExpenses as $ex) {
    q("INSERT INTO expenses (account_id, category, amount, note, user_id, created_at) VALUES (?,?,?,?,?,?)",
        [$accId, $ex[0], $ex[1], $ex[2], 1, str_replace('T', ' ', $ex[3]) . ' 12:00:00']);
    $eid = (int)db()->lastInsertId();
    q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$accId, 'out', $ex[1], 'expense', $eid, 'مصروف: ' . $ex[0], 1, str_replace('T', ' ', $ex[3]) . ' 12:00:00']);
}

/* عملاء الولاء */
$demoCustomers = [
    ['01001234567', 'مصطفى بدر', 320, 4860, 14],
    ['01122334455', 'سارة محمود', 150, 2140, 7],
    ['01233445566', 'أحمد فتحي', 60, 940, 4],
    ['01555667788', 'منى عبد العال', 480, 7250, 21],
    ['01099887766', 'خالد سمير', 25, 310, 2],
];
foreach ($demoCustomers as $c) {
    q("INSERT INTO customers (phone, name, points, total_spent, visits, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
        [$c[0], $c[1], $c[2], $c[3], $c[4], '2026-11-20 09:00:00', '2026-12-11 20:00:00']);
    $cid = (int)db()->lastInsertId();
    q("INSERT INTO points_log (customer_id, invoice_id, kind, points, note, created_at) VALUES (?,?,?,?,?,?)",
        [$cid, null, 'earn', $c[2], 'نقاط من مشتريات سابقة', '2026-12-11 20:00:00']);
}

/* طلبات أونلاين جاهزة للمعاينة */
$demoOrders = [
    ['محمد عبد الله', '01111222333', 'delivery', 'شارع الهرم، عمارة 24، الدور التاني، أمام مسجد الرحمة', 'من فضلك كلمني قبل الوصول', 'new',
        [['كابتشينو وسط', 2], ['تشيز كيك قطعة', 1], ['مياه معدنية 1.5 لتر', 2]]],
    ['هدى صلاح', '01044556677', 'pickup', '', 'هستلم الساعة ٧ بالليل', 'new',
        [['ميكس مكسرات 250 جم', 1], ['بسبوسة قطعة', 3], ['لبن جهينة 1 لتر', 2]]],
    ['كريم مصطفى', '01277889900', 'delivery', 'فيصل — شارع الملك فيصل، برج النخيل، الدور الخامس', '', 'confirmed',
        [['لاتيه وسط', 2], ['براوني قطعة', 2]]],
];
$ono = 0;
foreach ($demoOrders as $o) {
    $ono++;
    $prepared = [];
    $total = 0.0;
    foreach ($o[6] as $ln) {
        if (!isset($itemIds[$ln[0]])) { continue; }
        $pr = $itemPrice[$ln[0]] ?? 0;
        $lt = round($pr * $ln[1], 2);
        $total += $lt;
        $prepared[] = ['item_id' => $itemIds[$ln[0]], 'name' => $ln[0], 'qty' => $ln[1], 'price' => $pr, 'total' => $lt];
    }
    if (!$prepared) { continue; }
    $created = $o[5] === 'new' ? '2026-12-12 20:4' . $ono . ':00' : '2026-12-12 19:15:00';
    q("INSERT INTO orders (no, customer_name, phone, address, note, total, status, items_json, created_at, otype, delivery_fee, confirmed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        [$ono, $o[0], $o[1], $o[3], $o[4], $total, $o[5], json_encode($prepared, JSON_UNESCAPED_UNICODE),
         $created, $o[2], 0, $o[5] === 'confirmed' ? '2026-12-12 19:20:00' : null]);
}


/* ======================================================================
   إغناء بيانات الديمو: خصومات، مرتجعات، نقاط، موردون متعددون، صلاحية،
   جرد معتمد، عروض ولاء، وسجل مراجعة — عشان كل شاشة جديدة يبان فيها شغل
   ====================================================================== */
mt_srand(20261214);
$ownId  = (int)val("SELECT id FROM users WHERE role = 'owner' ORDER BY id", [], 1);
$mgrId  = (int)val("SELECT id FROM users WHERE role = 'manager' ORDER BY id", [], 1);
$cashIds = [];
foreach (all("SELECT id FROM users WHERE role = 'cashier' ORDER BY id") as $cu2) { $cashIds[] = (int)$cu2['id']; }
$pickUser = function (int $i) use ($cashIds, $mgrId) { return $cashIds ? $cashIds[$i % count($cashIds)] : $mgrId; };

$saleInv = all("SELECT id, subtotal FROM invoices WHERE kind = 'sale' ORDER BY id");

/* ١) خصومات على الفواتير */
foreach (array_slice($saleInv, 0, 20) as $i => $iv) {
    $pct = [3, 5, 8, 10][$i % 4];
    $disc = round((float)$iv['subtotal'] * $pct / 100, 2);
    if ($disc <= 0) { continue; }
    q("UPDATE invoices SET discount = ?, total = ? WHERE id = ?",
        [$disc, max(0, (float)$iv['subtotal'] - $disc), (int)$iv['id']]);
}
/* ٢) خصومات على سطور الأصناف */
foreach (array_slice($saleInv, 20, 14) as $iv) {
    $ln = one("SELECT id, price, total FROM invoice_lines WHERE invoice_id = ? ORDER BY id LIMIT 1", [(int)$iv['id']]);
    if (!$ln) { continue; }
    $ld = round((float)$ln['price'] * 0.15, 2);
    q("UPDATE invoice_lines SET discount = ?, total = ? WHERE id = ?", [$ld, max(0, (float)$ln['total'] - $ld), (int)$ln['id']]);
    $newTot = (float)val("SELECT total FROM invoices WHERE id = ?", [(int)$iv['id']], 0);
    q("UPDATE invoices SET total = ? WHERE id = ?", [max(0, $newTot - $ld), (int)$iv['id']]);
}
/* ٣) استبدال نقاط على فواتير عملاء مسجلين + نقاط مكتسبة */
$custRows = all("SELECT id, phone, points FROM customers ORDER BY id");
foreach (array_slice($saleInv, 34, 5) as $i => $iv) {
    if (!$custRows) { break; }
    $c = $custRows[$i % count($custRows)];
    $use = min(50, (float)$c['points']);
    $val = round($use * 0.05, 2);
    if ($use > 0) {
        $newTot2 = (float)val("SELECT total FROM invoices WHERE id = ?", [(int)$iv['id']], 0);
        q("UPDATE invoices SET customer_id = ?, customer_phone = ?, points_used = ?, total = ? WHERE id = ?",
            [(int)$c['id'], $c['phone'], $use, max(0, $newTot2 - $val), (int)$iv['id']]);
        q("UPDATE customers SET points = points - ? WHERE id = ?", [$use, (int)$c['id']]);
        q("INSERT INTO points_log (customer_id, invoice_id, kind, points, note, created_at) VALUES (?,?,?,?,?,?)",
            [(int)$c['id'], (int)$iv['id'], 'redeem', -1 * $use, 'استبدال نقاط في فاتورة', '2026-12-10 17:00:00']);
    }
    $earn = floor((float)$iv['subtotal'] * 0.1);
    if ($earn > 0) {
        q("UPDATE invoices SET points_earned = ? WHERE id = ?", [$earn, (int)$iv['id']]);
        q("UPDATE customers SET points = points + ? WHERE id = ?", [$earn, (int)$c['id']]);
        q("INSERT INTO points_log (customer_id, invoice_id, kind, points, note, created_at) VALUES (?,?,?,?,?,?)",
            [(int)$c['id'], (int)$iv['id'], 'earn', $earn, 'نقاط من فاتورة رقم ' . ($ino - 40 + $i), '2026-12-10 17:05:00']);
    }
}
/* ٤) مرتجعات بيع بأسباب */
$retReasons = ['العميل غيّر رأيه', 'صنف تالف من التخزين', 'تاريخ صلاحية قريب',
    'صنف غلط من الكاشير', 'زيادة عن طلب العميل', 'عيب في العبوة'];
foreach (array_slice($saleInv, 40, 6) as $i => $iv) {
    $ln = one("SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id LIMIT 1", [(int)$iv['id']]);
    if (!$ln) { continue; }
    $ino++;
    $price = (float)$ln['price'];
    $cost  = (float)$ln['cost'];
    $total = round($price, 2);
    $when  = '2026-12-' . str_pad((string)(7 + $i), 2, '0', STR_PAD_LEFT) . ' 18:20:00';
    q("INSERT INTO invoices (no, kind, device, user_id, customer_phone, subtotal, discount, total, pay_cash, pay_visa,
                             pay_fawry, pay_makseb, pay_split, change_due, status, uuid, note, created_at, ref_invoice)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [$ino, 'return', 'كاشير ١', $pickUser($i), '', $total, 0, $total, 0, 0, 0, 0, null, 0, 'closed',
         'seed-ret-' . $ino, $retReasons[$i], $when, (int)$iv['id']]);
    $rid = (int)db()->lastInsertId();
    q("INSERT INTO invoice_lines (invoice_id, item_id, name, qty, price, cost, discount, total, returned)
       VALUES (?,?,?,?,?,?,?,?,0)",
        [$rid, (int)$ln['item_id'], $ln['name'], 1, $price, $cost, 0, $total]);
    stock_add((int)$ln['item_id'], 1, 'return', 'invoice', $rid, 'مرتجع بيع رقم ' . $ino, $pickUser($i));
    q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$accId, 'out', $total, 'invoice', $rid, 'مرتجع بيع رقم ' . $ino, $pickUser($i), $when]);
}
/* ٥) نفس الأصناف من ٣ موردين بأسعار مختلفة + استحقاقات (متأخر وقادم) */
$multiItems = all("SELECT id, name, cost FROM items WHERE COALESCE(kind,'stock') = 'stock' AND active = 1 ORDER BY id LIMIT 4");
$supList = array_values($supIds);
$duePlan = ['2026-12-05', '2026-12-26', '', '2027-01-10'];
foreach ($multiItems as $mi) {
    foreach ($supList as $si => $sid) {
        $pno++;
        $factor = [0.92, 1.0, 1.12][$si % 3];
        $cost = max(1, round((float)$mi['cost'] * $factor, 2));
        $qty = 20 + $si * 10;
        $total = round($cost * $qty, 2);
        $paid = $si === 0 ? $total : round($total * 0.4, 2);
        $when = '2026-12-' . str_pad((string)(3 + $si), 2, '0', STR_PAD_LEFT) . ' 09:30:00';
        $due = $duePlan[$si % 4];
        q("INSERT INTO purchases (no, supplier_id, invoice_no, pdate, total, paid, note, user_id, created_at, due_date)
           VALUES (?,?,?,?,?,?,?,?,?,?)",
            [$pno, $sid, 'S-' . $pno, $when, $total, $paid, 'توريد أصناف', $mgrId, $when, $due]);
        $pid = (int)db()->lastInsertId();
        q("INSERT INTO purchase_lines (purchase_id, item_id, name, qty, cost, total) VALUES (?,?,?,?,?,?)",
            [$pid, (int)$mi['id'], $mi['name'], $qty, $cost, $total]);
        stock_add((int)$mi['id'], $qty, 'purchase', 'purchase', $pid, 'فاتورة شراء رقم ' . $pno, $mgrId);
        q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
            [$sid, 'purchase', $total, 'purchase', $pid, 'فاتورة مشتريات رقم ' . $pno, $mgrId, $when]);
        if ($paid > 0) {
            q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                [$sid, 'payment', -1 * $paid, 'purchase', $pid, 'دفعة على فاتورة رقم ' . $pno, $mgrId, $when]);
            q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                [$accId, 'out', $paid, 'purchase', $pid, 'دفعة مورد', $mgrId, $when]);
        }
    }
}
/* ٦) مرتجعان مشتريات */
foreach (all("SELECT id, supplier_id, no FROM purchases ORDER BY id DESC LIMIT 2") as $i => $p) {
    $ln = one("SELECT * FROM purchase_lines WHERE purchase_id = ? ORDER BY id LIMIT 1", [(int)$p['id']]);
    if (!$ln) { continue; }
    $qty = 2;
    $amt = round((float)$ln['cost'] * $qty, 2);
    q("UPDATE purchase_lines SET returned = ? WHERE id = ?", [$qty, (int)$ln['id']]);
    stock_add((int)$ln['item_id'], -1 * $qty, 'purchase_return', 'purchase', (int)$p['id'],
        'مرتجع مشتريات رقم ' . $p['no'], $mgrId);
    q("INSERT INTO supplier_ledger (supplier_id, kind, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [(int)$p['supplier_id'], 'return', -1 * $amt, 'purchase', (int)$p['id'],
         'مرتجع مشتريات رقم ' . $p['no'] . ' — بضاعة مكسورة', $mgrId, '2026-12-11 12:00:00']);
}
/* ٧) تواريخ صلاحية: منتهي وقريب */
$expSet = ['2026-12-04', '2026-12-07', '2026-12-19', '2026-12-23', '2026-12-29', '2027-01-15', '2027-02-20', '2027-03-10'];
$expItems = all("SELECT id FROM items WHERE COALESCE(kind,'stock') = 'stock' AND active = 1 ORDER BY id LIMIT 8");
foreach ($expItems as $k => $ei) {
    if (!isset($expSet[$k])) { break; }
    q("UPDATE items SET expiry_date = ? WHERE id = ?", [$expSet[$k], (int)$ei['id']]);
}
/* ٨) جلسة جرد معتمدة فيها فروق */
q("INSERT INTO stocktake_sessions (no, warehouse_id, note, status, user_id, created_at, closed_at, closed_by)
   VALUES (?,?,?,?,?,?,?,?)",
    [3001, default_warehouse(), 'جرد أسبوعي — مخزن البيع', 'closed', $mgrId,
     '2026-12-10 21:00:00', '2026-12-10 22:10:00', $mgrId]);
$stSid = (int)db()->lastInsertId();
$stItems = all("SELECT id FROM items WHERE COALESCE(kind,'stock') = 'stock' AND active = 1 ORDER BY id LIMIT 6");
foreach ($stItems as $k => $si3) {
    $sys = stock_qty((int)$si3['id']);
    $cnt = max(0, $sys - ($k % 3) + 1);
    q("INSERT INTO stocktake_lines (session_id, item_id, system_qty, counted_qty, counted_at, counted_by, applied)
       VALUES (?,?,?,?,?,?,1)",
        [$stSid, (int)$si3['id'], $sys, $cnt, '2026-12-10 21:30:00', $mgrId]);
    $diff = $cnt - $sys;
    if (abs($diff) > 0.0005) {
        stock_add((int)$si3['id'], $diff, 'stocktake', 'stocktake', $stSid, 'جرد رقم 3001', $mgrId);
    }
}
/* ٩) عروض ومضاعفة نقاط شغالة */
$oilSection = one("SELECT id FROM sections WHERE name LIKE '%زيت%' LIMIT 1");
$offers = [
    ['مضاعفة نقاط الويك إند', 'multiplier', 'all', null, 3, 0, '4,5', '2026-12-01', '2027-01-31'],
    ['نقاط مضاعفة على الزيوت', 'multiplier', $oilSection ? 'section' : 'all', $oilSection ? (int)$oilSection['id'] : null, 2, 0, '', '2026-12-01', ''],
    ['١٠٠ نقطة هدية فوق ٥٠٠ جنيه', 'bonus', 'all', null, 100, 500, '', '2026-12-01', '2026-12-31'],
];
foreach ($offers as $of) {
    q("INSERT INTO loyalty_offers (name, kind, scope, target_id, value, min_total, days, from_date, to_date, active, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,1,?)",
        [$of[0], $of[1], $of[2], $of[3], $of[4], $of[5], $of[6], $of[7], $of[8], now_iso()]);
}
/* ١٠) حركات في سجل المراجعة بأسماء مستخدمين مختلفة */
$mgrName = (string)val("SELECT name FROM users WHERE id = ?", [$mgrId], 'مدير');
$ownName = (string)val("SELECT name FROM users WHERE id = ?", [$ownId], 'صاحب النشاط');
$auditSeed = [
    [$ownId, $ownName, 'إضافة مستخدم جديد — cashier3', '2026-12-02 10:12:00'],
    [$mgrId, $mgrName, 'تعديل إعدادات النظام: نقاط الولاء والفاتورة', '2026-12-04 12:40:00'],
    [$ownId, $ownName, 'إقفال فترة محاسبية 2026-11', '2026-12-05 21:15:00'],
    [$mgrId, $mgrName, 'نسخة احتياطية يدوية', '2026-12-09 23:10:00'],
    [$mgrId, $mgrName, 'اعتماد جلسة جرد رقم 3001', '2026-12-10 22:10:00'],
    [$ownId, $ownName, 'تعديل صلاحيات مستخدم — إضافة صلاحية التقارير', '2026-12-11 09:05:00'],
];
foreach ($auditSeed as $au) {
    q("INSERT INTO audit_log (ts, user_id, user_name, kind, action, entity, entity_id, amount, detail)
       VALUES (?,?,?,?,?,?,?,?,?)",
        [$au[3], $au[0], $au[1], 'admin', $au[2], 'system', null, 0, '']);
}

$out = 'تم إدخال ' . count($users) . ' مستخدم، ' . count($sections) . ' قسم رئيسي، ' . count($items) . ' صنف، ' . $mfgCount . ' وصفة تصنيع.';
if ($cli) {
    echo $out . "\n";
} else {
    echo '<div style="font-family:sans-serif;direction:rtl;padding:24px;font-size:16px">' . $out .
        '<div style="margin-top:10px;color:#555">كلمات السر: admin/1234 · ahmed/1111 · cashier1/1234 · cashier2/2345 · cashier3/3456</div></div>';
}

/* ======================================================================
   فرعان في بيانات المعاينة: الفرع الرئيسي + فرع تاني، وكل حركة مربوطة بفرعها
   ====================================================================== */
$branches = ['الفرع الرئيسي', 'فرع المهندسين'];
// كل مستخدم على فرعه: المالك والمدير على الرئيسي، وكاشير ٣ على الفرع التاني
q("UPDATE users SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
q("UPDATE users SET branch = ? WHERE username = 'cashier3'", ['فرع المهندسين']);
// المخازن على الفروع
q("UPDATE warehouses SET branch = ? WHERE is_default = 1", ['الفرع الرئيسي']);
q("UPDATE warehouses SET branch = ? WHERE is_default = 0", ['الفرع الرئيسي']);
if (!one("SELECT id FROM warehouses WHERE name = ?", ['مخزن البيع — فرع المهندسين'])) {
    q("INSERT INTO warehouses (name, is_default, branch) VALUES (?, 0, ?)", ['مخزن البيع — فرع المهندسين', 'فرع المهندسين']);
}
$br2Wh = (int)val("SELECT id FROM warehouses WHERE name = ?", ['مخزن البيع — فرع المهندسين'], 0);
// حركات الفرع التاني: الفواتير اللي عملها كاشير ٣ تتحول لفرعه
q("UPDATE invoices SET branch = ? WHERE user_id IN (SELECT id FROM users WHERE username = 'cashier3')", ['فرع المهندسين']);
q("UPDATE invoices SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
q("UPDATE shifts SET branch = ? WHERE user_id IN (SELECT id FROM users WHERE username = 'cashier3')", ['فرع المهندسين']);
q("UPDATE shifts SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
q("UPDATE stock_moves SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
q("UPDATE purchases SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
q("UPDATE expenses SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
// رصيد افتتاحي في مخزن الفرع التاني + تحويل بين الفرعين
if ($br2Wh) {
    foreach (all("SELECT id, cost FROM items WHERE COALESCE(kind,'stock') = 'stock' AND active = 1 ORDER BY id LIMIT 20") as $bi) {
        $q0 = 15 + ((int)$bi['id'] % 7) * 5;
        stock_add((int)$bi['id'], $q0, 'opening', 'seed', null, 'رصيد افتتاحي — فرع المهندسين', $mgrId, $br2Wh);
    }
    foreach (all("SELECT id FROM items WHERE COALESCE(kind,'stock') = 'stock' AND active = 1 ORDER BY id LIMIT 6") as $ti) {
        stock_add((int)$ti['id'], -6, 'transfer', 'manual', null, 'تحويل إلى فرع المهندسين', $mgrId, default_warehouse());
        stock_add((int)$ti['id'], 6, 'transfer', 'manual', null, 'تحويل من الفرع الرئيسي', $mgrId, $br2Wh);
    }
}

/* خزينة لكل فرع */
q("UPDATE cash_accounts SET branch = ? WHERE COALESCE(branch,'') = ''", ['الفرع الرئيسي']);
if (!one("SELECT id FROM cash_accounts WHERE name = ?", ['خزينة فرع المهندسين'])) {
    q("INSERT INTO cash_accounts (name, kind, opening, sort, active, branch) VALUES (?,?,?,?,1,?)",
        ['خزينة فرع المهندسين', 'cash', 8000, 2, 'فرع المهندسين']);
}
$br2Acc = (int)val("SELECT id FROM cash_accounts WHERE name = ?", ['خزينة فرع المهندسين'], 0);
if ($br2Acc) {
    q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$br2Acc, 'in', 42000, 'manual', null, 'توريد نقدية فرع المهندسين', $mgrId, '2026-12-09 11:00:00']);
    q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [$br2Acc, 'out', 9500, 'manual', null, 'مصروفات تشغيل الفرع', $mgrId, '2026-12-11 13:00:00']);
}

/* الفروع: كل فرع مكتوب على مخزن أو موظف لازم يكون له سجل ومربوط بالمعرّف */
foreach (['users', 'warehouses', 'employees'] as $tbl) {
    foreach (all("SELECT DISTINCT branch AS b FROM $tbl WHERE COALESCE(branch,'') <> ''") as $r) {
        $nm = trim((string)$r['b']);
        if ($nm === '') {
            continue;
        }
        $bid = (int)val("SELECT id FROM branches WHERE name = ?", [$nm], 0);
        if (!$bid) {
            q("INSERT INTO branches (name, sort, active, created_at) VALUES (?,?,1,?)", [$nm, 5, now_iso()]);
            $bid = (int)db()->lastInsertId();
        }
        q("UPDATE $tbl SET branch_id = ? WHERE branch = ? AND (branch_id IS NULL OR branch_id = 0)", [$bid, $nm]);
    }
}
q("DELETE FROM settings WHERE k = ?", ['branches_seeded']);
q("INSERT INTO settings (k, v) VALUES (?, ?)", ['branches_seeded', '1']);

/* التواريخ: بنزحزح كل تواريخ العرض بحيث آخر يوم في البيانات = النهاردة */
$SEED_BASE = '2026-12-12';
$SEED_SHIFT = (int)round((strtotime(date('Y-m-d')) - strtotime($SEED_BASE)) / 86400);
$shiftDate = function (string $v) use ($SEED_SHIFT): string {
    if ($SEED_SHIFT === 0 || $v === '') {
        return $v;
    }
    return preg_replace_callback('/(20\d\d)-(\d\d)-(\d\d)/', function ($m) use ($SEED_SHIFT) {
        return date('Y-m-d', strtotime($m[0]) + $SEED_SHIFT * 86400);
    }, $v);
};
if ($SEED_SHIFT !== 0) {
    $dateCols = [
        'invoices' => ['created_at'], 'purchases' => ['pdate', 'created_at', 'due_date'],
        'expenses' => ['created_at'], 'emp_moves' => ['created_at'],
        'cash_moves' => ['created_at'], 'stock_moves' => ['created_at'],
        'shifts' => ['opened_at', 'closed_at'], 'customers' => ['created_at', 'updated_at'],
        'points_log' => ['created_at'], 'orders' => ['created_at', 'confirmed_at'],
        'audit_log' => ['ts'], 'supplier_ledger' => ['created_at'], 'productions' => ['created_at'],
        'acc_journal' => ['pdate', 'created_at'], 'held_invoices' => ['created_at', 'decided_at'],
        'loyalty_offers' => ['from_date', 'to_date'],
    ];
    foreach ($dateCols as $tbl => $cols) {
        foreach ($cols as $c) {
            foreach (all("SELECT id, $c AS v FROM $tbl WHERE COALESCE($c,'') <> ''") as $r) {
                $nv = $shiftDate((string)$r['v']);
                if ($nv !== (string)$r['v']) {
                    q("UPDATE $tbl SET $c = ? WHERE id = ?", [$nv, (int)$r['id']]);
                }
            }
        }
    }
    foreach (all("SELECT employee_id, day FROM emp_attendance") as $r) {
        $nv = $shiftDate((string)$r['day']);
        if ($nv !== (string)$r['day']) {
            q("UPDATE emp_attendance SET day = ? WHERE employee_id = ? AND day = ?", [$nv, (int)$r['employee_id'], (string)$r['day']]);
        }
    }
}

/* بيانات العرض: فرعين بأرقام وعناوين واقعية + فواتير محجوزة للمراجعة */
q("UPDATE branches SET phone = ?, address = ? WHERE name = ?", ['0233456712', 'شارع الهرم — الجيزة', 'الفرع الرئيسي']);
q("UPDATE branches SET phone = ?, address = ? WHERE name = ?", ['0233458890', 'شارع جامعة الدول — المهندسين', 'فرع المهندسين']);
if ((int)val("SELECT COUNT(*) FROM held_invoices", [], 0) === 0) {
    $hWhen = date('Y-m-d H:i:s', strtotime('-3 hours'));
    $heldItems = all("SELECT id, name, price FROM items WHERE active = 1 AND COALESCE(kind,'stock') = 'stock' AND price > 0 ORDER BY id LIMIT 2");
    $hLines = [];
    $hTotal = 0.0;
    foreach ($heldItems as $hi) {
        $oldPrice = round((float)$hi['price'] * 0.9, 2);
        $hLines[] = ['item_id' => (int)$hi['id'], 'qty' => 2, 'client_price' => $oldPrice, 'price' => $oldPrice];
        $hTotal += $oldPrice * 2;
    }
    $hTotal = round($hTotal, 2);
    $hPayload = json_encode(['uuid' => 'seed-held-1', 'device' => 'كاشير ٢', 'lines' => $hLines,
        'payments' => ['cash' => $hTotal], 'total' => $hTotal], JSON_UNESCAPED_UNICODE);
    $hReason = 'السعر اتغير بعد ما الفاتورة اتسجلت على الجهاز';
    foreach ($heldItems as $hi) {
        $hReason .= ' — ' . $hi['name'] . ': ' . round((float)$hi['price'] * 0.9, 2) . ' → ' . (float)$hi['price'];
    }
    q("INSERT INTO held_invoices (uuid, device, user_id, phone, total, reason, payload, status, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)",
        ['seed-held-1', 'كاشير ٢', $mgrId, '', $hTotal, $hReason, $hPayload, 'pending', '', $hWhen]);
    $dWhen = date('Y-m-d H:i:s', strtotime('-1 day'));
    q("INSERT INTO held_invoices (uuid, device, user_id, phone, total, reason, payload, status, note, created_at, decided_at, decided_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        ['seed-held-2', 'كاشير ١', $mgrId, '', 0, 'الكمية أكبر من رصيد المخزن وقت المزامنة', $hPayload, 'rejected',
         'اتأكدت من الرصيد — الفاتورة اتلغت والعميل اتصرف', $dWhen, date('Y-m-d H:i:s', strtotime('-20 hours')), $mgrId]);
}

/* الأجل والأقساط: فاتورة آجلة متأخرة + خطة أقساط لمورد، عشان شاشة المستحقات تبان فيها شغل */
$supA = 0;
$supBal = 0.0;
foreach (all("SELECT id, opening_balance FROM suppliers ORDER BY id") as $sp) {
    $b = (float)$sp['opening_balance'] + (float)val("SELECT COALESCE(SUM(amount),0) FROM supplier_ledger WHERE supplier_id = ?", [(int)$sp['id']], 0);
    if ($b > $supBal) { $supBal = $b; $supA = (int)$sp['id']; }
}
if ($supA) {
    $latePu = (int)val("SELECT id FROM purchases WHERE supplier_id = ? ORDER BY id LIMIT 1", [$supA], 0);
    if ($latePu) {
        $puTot = (float)val("SELECT total FROM purchases WHERE id = ?", [$latePu], 0);
        q("UPDATE purchases SET due_date = ?, paid = ? WHERE id = ?",
            [date('Y-m-d', strtotime('-6 days')), round($puTot * 0.5, 2), $latePu]);
    }
    if ((int)val("SELECT COUNT(*) FROM purchase_instalments", [], 0) === 0) {
        $bal = round(max(0, $supBal) * 0.6, 2);
        if ($bal > 0) {
            $each = floor(($bal / 3) * 100) / 100;
            $left = $bal;
            for ($ii = 1; $ii <= 3; $ii++) {
                $amt = $ii === 3 ? round($left, 2) : $each;
                $due = date('Y-m-d', strtotime('-' . (30 - $ii * 15) . ' days'));
                q("INSERT INTO purchase_instalments (supplier_id, purchase_id, seq, due_date, amount, paid, status, note, user_id, created_at)
                   VALUES (?,?,?,?,?,0,'open',?,?,?)",
                    [$supA, null, $ii, $due, $amt, 'اتفاق سداد على دفعات', $mgrId, now_iso()]);
                $left = round($left - $amt, 2);
            }
        }
    }
}

/* خدمات المدفوعات: حساب وخزنة مستقلة لكل مكنة — مالهاش علاقة بمبيعات الهايبر */
q("UPDATE machines SET fee_fixed = 0, fee_pct = 0, opening = 0 WHERE code = 'fawry'");
q("UPDATE machines SET fee_fixed = 0, fee_pct = 0, opening = 0 WHERE code = 'makseb'");
$machRows = all("SELECT id, code, name FROM machines WHERE active = 1 ORDER BY id");
$svcItems = all("SELECT id, name, price, machine FROM items WHERE COALESCE(kind,'stock') = 'service' AND active = 1 ORDER BY id");
if ($machRows && $svcItems) {
    $svcUids = [];
    foreach (all("SELECT id, name FROM users WHERE role = 'cashier' ORDER BY id") as $cu2) { $svcUids[] = $cu2; }
    $machById = [];
    foreach ($machRows as $mr) { $machById[(string)$mr['code']] = $mr; }

    // رصيد بيتحمّل على كل مكنة أول التشغيل من الخزينة
    $accId = (int)val("SELECT id FROM cash_accounts WHERE active = 1 ORDER BY sort, id", [], 1);
    foreach ($machRows as $mr) {
        $load = 1000.0;
        $when = date('Y-m-d', strtotime('-6 days')) . ' 09:05:00';
        q("INSERT INTO machine_moves (machine_id, ts, kind, dir, amount, ref_type, ref_id, note, user_id, user_name, shift_id, branch)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            [(int)$mr['id'], $when, 'load', 'in', $load, 'cash', $accId, 'تحميل رصيد بداية التشغيل', $mgrId, 'المدير', null, 'الفرع الرئيسي']);
        if ($accId) {
            q("INSERT INTO cash_moves (account_id, dir, amount, ref_type, ref_id, note, user_id, created_at)
               VALUES (?,?,?,?,?,?,?,?)",
                [$accId, 'out', $load, 'machine', (int)$mr['id'], 'تحميل رصيد ' . $mr['name'], $mgrId, $when]);
        }
    }

    for ($dd = 6; $dd >= 0; $dd--) {
        $dayStr = date('Y-m-d', strtotime('-' . $dd . ' days'));
        $txCount = 5 + (7 - $dd);
        for ($t = 0; $t < $txCount; $t++) {
            $sv = $svcItems[mt_rand(0, count($svcItems) - 1)];
            $mcode = (string)$sv['machine'];
            if ($mcode === '' || !isset($machById[$mcode])) { continue; }
            $m = $machById[$mcode];
            $collected = (float)$sv['price'];
            if ($collected <= 0) { $collected = [50, 100, 200, 500][mt_rand(0, 3)]; }
            $commission = 0.0;
            $bill = 0.0;
            // النهارده: مفيش حركات في المستقبل
            $nowMin = ((int)date('G')) * 60 + (int)date('i');
            $hiMin = $dd === 0 ? max(5, $nowMin - 5) : (21 * 60);
            $loMin = $dd === 0 ? 0 : (9 * 60);
            $pickMin = $hiMin > $loMin ? mt_rand($loMin, $hiMin) : mt_rand(0, max(1, $hiMin));
            $when = $dayStr . ' ' . str_pad((string)intdiv($pickMin, 60), 2, '0', STR_PAD_LEFT) . ':' . str_pad((string)($pickMin % 60), 2, '0', STR_PAD_LEFT) . ':00';
            $cu = $svcUids ? $svcUids[mt_rand(0, count($svcUids) - 1)] : ['id' => $mgrId, 'name' => 'المدير'];
            q("INSERT INTO service_payments (machine_id, item_id, name, collected, bill, commission, invoice_id, shift_id,
                                             user_id, user_name, branch, note, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [(int)$m['id'], (int)$sv['id'], (string)$sv['name'], $collected, $bill, $commission, null, null,
                 (int)$cu['id'], (string)$cu['name'], 'الفرع الرئيسي', '', $when]);
            $spId = (int)db()->lastInsertId();
            q("INSERT INTO machine_moves (machine_id, ts, kind, dir, amount, ref_type, ref_id, note, user_id, user_name, shift_id, branch)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                [(int)$m['id'], $when, 'collect', 'in', $collected, 'service', $spId, 'تحصيل ' . $sv['name'], (int)$cu['id'], (string)$cu['name'], null, 'الفرع الرئيسي']);
            // المبلغ كله بيتحفظ في خزنة الخدمة زي ما هو — مفيش أي تفصيل أو عمولة
        }
    }

    // تقفيل المكن: آخر تقفيلين لكل مكنة، واحد مطابق وواحد بفرق بسيط
    foreach ($machRows as $mr) {
        $mid = (int)$mr['id'];
        $isFawry = ((string)$mr['code'] === 'fawry');
        $firstTs = (string)val("SELECT COALESCE(MIN(ts),?) FROM machine_moves WHERE machine_id = ?", [now_iso(), $mid], now_iso());
        $lastTs  = (string)val("SELECT COALESCE(MAX(ts),?) FROM machine_moves WHERE machine_id = ?", [now_iso(), $mid], now_iso());
        $prevTo = '';
        for ($k = 1; $k >= 0; $k--) {
            $fromAt = $k === 1 ? $firstTs : $prevTo;
            $toAt = $k === 1 ? date('Y-m-d', strtotime('-1 days')) . ' 23:59:00' : $lastTs;
            $prevTo = $toAt;
            $in = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'in' AND ts BETWEEN ? AND ?", [$mid, $fromAt, $toAt], 0);
            $out = (float)val("SELECT COALESCE(SUM(amount),0) FROM machine_moves WHERE machine_id = ? AND dir = 'out' AND ts BETWEEN ? AND ?", [$mid, $fromAt, $toAt], 0);
            $opening = 0.0;
            $expected = round($opening + $in - $out, 2);
            $diff = ($isFawry && $k === 0) ? 5.0 : 0.0;
            $commission = 0.0;
            $counted = round($expected + $diff, 2);
            $lastMove = (int)val("SELECT COALESCE(MAX(id),0) FROM machine_moves WHERE machine_id = ? AND ts <= ?", [$mid, $toAt], 0);
            q("INSERT INTO machine_closings (machine_id, from_at, closed_at, opening, in_total, out_total, commission,
                                            expected, counted, diff, note, user_id, user_name, branch, last_move_id)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [$mid, $fromAt, $toAt, $opening, round($in, 2), round($out, 2), 0,
                 $expected, $counted, round($counted - $expected, 2),
                 $diff != 0 ? 'فرق بسيط في العد — اتسجل في المراجعة' : 'مطابق',
                 $mgrId, 'المدير', 'الفرع الرئيسي', $lastMove]);
        }
    }
}

/* ورديات مفتوحة للكاشيرية النهاردة عشان تقفيل الوردية يبان فيه درج لكل كاشير */
$devNames = ['كاشير ١', 'كاشير ٢', 'كاشير ٣'];
foreach (all("SELECT id, name FROM users WHERE role = 'cashier' ORDER BY id") as $ci => $cu) {
    $exists = (int)val("SELECT COUNT(*) FROM shifts WHERE user_id = ? AND status = 'open'", [(int)$cu['id']], 0);
    if ($exists) { continue; }
    $dev = $devNames[$ci % 3];
    $openAt = date('Y-m-d') . ' ' . str_pad((string)(8 + $ci), 2, '0', STR_PAD_LEFT) . ':00:00';
    if (strtotime($openAt) > time()) { $openAt = date('Y-m-d H:i:s', strtotime('-2 hours')); }
    q("INSERT INTO shifts (user_id, device, opened_at, opening_cash, status, branch) VALUES (?,?,?,?, 'open', ?)",
        [(int)$cu['id'], $dev, $openAt, 500, 'الفرع الرئيسي']);
    $sid = (int)db()->lastInsertId();
    q("UPDATE invoices SET shift_id = ? WHERE device = ? AND created_at >= ? AND COALESCE(shift_id,0) = 0",
        [$sid, $dev, date('Y-m-d') . ' 00:00:00']);
}

/* كل قسم من غير صورة بياخد صورة القسم الأب، والمعلبات ليها صورة علبة طماطم */
q("UPDATE sections SET image = ? WHERE name = ? AND COALESCE(image,'') = ''",
    ['assets/demo/canned-open-tin-tomato-sauce.jpg', 'معلبات']);
for ($pass = 0; $pass < 3; $pass++) {
    foreach (all("SELECT id, parent_id FROM sections WHERE COALESCE(image,'') = '' AND parent_id IS NOT NULL") as $sc) {
        $pimg = (string)val("SELECT COALESCE(image,'') FROM sections WHERE id = ?", [(int)$sc['parent_id']], '');
        if ($pimg !== '') {
            q("UPDATE sections SET image = ? WHERE id = ?", [$pimg, (int)$sc['id']]);
        }
    }
}

/* بانرات تطبيق الطلبات: كل بانر ليه صورة وقسم بيتفتح، ومكان يظهر فيه فوق القسم اللي يختاره صاحب النشاط */
$bannerSpec = [
    ['عروض اللحوم — خصم لحد ٢٠٪', 'meat-cover-raw-ribeye-rosemary.jpg', 'لحوم', 1],
    ['مخبوزات طازة كل يوم', 'bakery-cover-croissants.jpg', 'مخبوزات', 2],
    ['خصم على الألبان والجبن', 'dairy-cover-yogurt-bowl.jpg', 'ألبان', 3],
    ['عروض الخضار والفاكهة', 'vegetables-cover-tomatoes.jpg', 'خضار', 0],
];
foreach ($bannerSpec as $bs) {
    $secId = (int)val("SELECT id FROM sections WHERE name = ? AND parent_id IS NULL", [$bs[2]], 0);
    if (!$secId) {
        $secId = (int)val("SELECT id FROM sections WHERE name = ?", [$bs[2]], 0);
    }
    q("INSERT INTO order_banners (title, image, link_type, link_id, from_date, to_date, active, sort, position_section_id, created_at)
       VALUES (?,?,?,?,?,?,1,?,?,?)",
        [$bs[0], 'assets/demo/' . $bs[1], $secId ? 'section' : 'none', $secId ?: null, '', '', $bs[3],
         $bs[3] === 0 ? 0 : $secId, now_iso()]);
}

/* النواقص: بنعملها في الآخر بعد كل الحركات (مشتريات/تحويلات) عشان تفضل ظاهرة */
$lowFinal = all("SELECT i.id, i.name, i.min_qty, (SELECT COALESCE(SUM(qty),0) FROM stock WHERE item_id = i.id) AS tot
                 FROM items i WHERE i.active = 1 AND COALESCE(i.kind,'stock') = 'stock' AND i.min_qty > 0
                 ORDER BY i.id DESC LIMIT 40");
$fp = 0;
foreach ($lowFinal as $lf) {
    if ($fp >= 5) { break; }
    if ($fp % 2 !== 0) { $fp++; continue; }
    $target = $fp < 2 ? 0.0 : max(1.0, (float)$lf['min_qty'] - 1);
    $tot = (float)$lf['tot'];
    if ($tot <= $target) { $fp++; continue; }
    q("DELETE FROM stock WHERE item_id = ?", [(int)$lf['id']]);
    if ($target > 0) {
        q("INSERT INTO stock (item_id, warehouse_id, qty) VALUES (?,?,?)", [(int)$lf['id'], default_warehouse(), $target]);
    }
    q("INSERT INTO stock_moves (item_id, warehouse_id, qty, kind, ref_type, ref_id, note, user_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)",
        [(int)$lf['id'], default_warehouse(), $target - $tot, 'adjust', 'seed', (int)$lf['id'], 'جرد — تحت حد الطلب', null, now_iso()]);
    $fp++;
}

/* تطبيع توزيع الدفع: الخصم واستبدال النقاط بيغيّروا إجمالي الفاتورة، فبنظبط التوزيع يطابق الإجمالي */
foreach (all("SELECT id, total, pay_split FROM invoices WHERE COALESCE(pay_split,'') <> ''") as $ivx) {
    $sp = json_decode((string)$ivx['pay_split'], true);
    if (!is_array($sp) || !$sp) { continue; }
    $sum = 0.0;
    foreach ($sp as $v) { $sum += (float)$v; }
    $tot = (float)$ivx['total'];
    if ($sum <= 0.005 || $tot <= 0 || abs($sum - $tot) < 0.01) { continue; }
    $out = [];
    $acc = 0.0;
    $keys = array_keys($sp);
    $last = end($keys);
    foreach ($sp as $k => $v) {
        if ($k === $last) {
            $out[$k] = round($tot - $acc, 2);
        } else {
            $val = round((float)$v * $tot / $sum, 2);
            $out[$k] = $val;
            $acc += $val;
        }
    }
    q("UPDATE invoices SET pay_split = ? WHERE id = ?", [json_encode($out, JSON_UNESCAPED_UNICODE), (int)$ivx['id']]);
}

/* صور العرض: صور حرة الحقوق مربوطة بالأقسام والأصناف (assets/demo) */
$secImg = [
    'مخبوزات' => 'bakery-cover-croissants.jpg',
    'أجبان' => 'cheese-cover-soft-cheese-raspberries.jpg',
    'الكوفي كورنر' => 'coffee-corner-cover-cappuccino.jpg',
    'مصنعات' => 'cold-cuts-cover-hot-dogs.jpg',
    'ألبان' => 'dairy-cover-yogurt-bowl.jpg',
    'ألبان مصنّعة' => 'dairy-milk-bottle.jpg',
    'فاكهة' => 'fruit-cover-citrus-bowl.jpg',
    'لحوم' => 'meat-cover-raw-ribeye-rosemary.jpg',
    'ميكسات' => 'mixes-cover-pistachios.jpg',
    'زيوت وسمن' => 'oils-ghee-cover-olive-oil.jpg',
    'عناية شخصية' => 'personal-care-cover-toothbrush-bristles.jpg',
    'دواجن' => 'poultry-cover-roast-chicken-salad.jpg',
    'أرز ومكرونة' => 'rice-pasta-cover-pasta-bowl.jpg',
    'مشروبات غازية' => 'soft-drinks-cover-lemonade.jpg',
    'سكر ومنتجات جافة' => 'sugar-dry-goods-cover-flour.jpg',
    'حلويات' => 'sweets-cover-macarons.jpg',
    'شاي وقهوة' => 'tea-coffee-cover-tea-glass.jpg',
    'خضار' => 'vegetables-cover-tomatoes.jpg',
    'مياه وعصائر' => 'water-juices-cover-juice-bottles.jpg',
    'منظفات' => 'detergents-soap-bars-foam.jpg',
];
foreach ($secImg as $sName => $sFile) {
    q("UPDATE sections SET image = ? WHERE name = ?", ['assets/demo/' . $sFile, $sName]);
}
$itemImg = [
    'عيش بلدي 5 أرغفة' => 'bakery-bread-loaf.jpg',
    'كرواسون شوكولاتة' => 'bakery-cover-croissants.jpg',
    'توست أبيض' => 'sugar-dry-goods-cover-flour.jpg',
    'زبدة طبيعية 250 جم' => 'butter-butter-block.jpg',
    'صلصة طماطم 320 جم' => 'canned-open-tin-tomato-sauce.jpg',
    'جبنة رومي قديم' => 'cheese-wedges-dark-background.jpg',
    'جبنة بيضاء مصري' => 'cheese-cover-soft-cheese-raspberries.jpg',
    'جبنة شيدر شرائح 150 جم' => 'cheese-wedges-dark-background.jpg',
    'كابتشينو وسط' => 'coffee-corner-cover-cappuccino.jpg',
    'لاتيه وسط' => 'coffee-corner-latte-cup.jpg',
    'بسطرمة' => 'cold-cuts-salami-slices.jpg',
    'سجق بلدي' => 'cold-cuts-cover-hot-dogs.jpg',
    'لبن جهينة 1 لتر' => 'dairy-milk-bottle.jpg',
    'زبادي 100 جم' => 'dairy-cover-yogurt-bowl.jpg',
    'موز' => 'fruit-bananas.jpg',
    'برتقال' => 'fruit-cover-citrus-bowl.jpg',
    'لحمة كندوز قطع' => 'meat-raw-beef-steak.jpg',
    'لحمة بتلو مفرومة' => 'meat-cover-raw-ribeye-rosemary.jpg',
    'ميكس مكسرات 250 جم' => 'mixes-mixed-nuts-bowls.jpg',
    'ميكس كوفي 250 جم' => 'tea-coffee-coffee-beans.jpg',
    'زيت عباد الشمس 1 لتر' => 'oils-ghee-cooking-oil-bottle.jpg',
    'زيت ذرة 800 مل' => 'oils-ghee-cover-olive-oil.jpg',
    'معجون أسنان 100 مل' => 'personal-care-toothbrush.jpg',
    'شامبو 400 مل' => 'personal-care-cover-toothbrush-bristles.jpg',
    'صدور فراخ' => 'poultry-grilled-chicken-breast.jpg',
    'فراخ بلدي كاملة' => 'poultry-cover-roast-chicken-salad.jpg',
    'مكرونة إسباجتي 400 جم' => 'rice-pasta-dry-pasta-nests.jpg',
    'مكرونة بنة 400 جم' => 'rice-pasta-cover-pasta-bowl.jpg',
    'كولا 1 لتر' => 'soft-drinks-sparkling-water-glass.jpg',
    'مياه معدنية 1.5 لتر' => 'water-juices-bottled-water.jpg',
    'عصير مانجو 1 لتر' => 'water-juices-orange-juice-glass.jpg',
    'سكر أبيض 1 كجم' => 'sugar-dry-goods-white-sugar.jpg',
    'دقيق فاخر 1 كجم' => 'sugar-dry-goods-cover-flour.jpg',
    'شوكولاتة خام (كيلو)' => 'sweets-dark-chocolate.jpg',
    'كوكيز قطعة' => 'sweets-cover-macarons.jpg',
    'قهوة تركي 200 جم' => 'tea-coffee-coffee-beans.jpg',
    'شاي عادي 250 جم' => 'tea-coffee-cover-tea-glass.jpg',
    'طماطم' => 'vegetables-cover-tomatoes.jpg',
    'خيار' => 'vegetables-fresh-vegetables-white.jpg',
    'بطاطس' => 'vegetables-fresh-vegetables-white.jpg',
    'بصل' => 'vegetables-fresh-vegetables-white.jpg',
    'صابون غسيل 2.5 كجم' => 'detergents-soap-bars-foam.jpg',
];
foreach ($itemImg as $iName => $iFile) {
    q("UPDATE items SET image = ? WHERE name = ?", ['assets/demo/' . $iFile, $iName]);
}

/* آخر خطوة: نخلي عدّاد الفواتير بعد أكبر رقم موجود فعلاً */
q("UPDATE counters SET v = (SELECT COALESCE(MAX(no),100) FROM invoices) WHERE k = ?", ['invoice_seq']);

/* --------------------------------------------------------------------------
   مفيش أي تاريخ في المستقبل: بنزحزح أي جدول فيه تاريخ بعد النهاردة لورا بنفس المقدار
   -------------------------------------------------------------------------- */
function seed_clamp_dates(array $pairs): void
{
    $now = time();
    foreach ($pairs as $p) {
        [$tab, $col] = $p;
        $max = (string)val("SELECT MAX($col) FROM $tab", [], '');
        if ($max === '') { continue; }
        $mt = strtotime($max);
        if ($mt === false || $mt <= $now + 60) { continue; }
        $delta = $mt - $now + 300;
        foreach (all("SELECT id, $col AS v FROM $tab WHERE COALESCE($col,'') <> ''") as $r) {
            $t = strtotime((string)$r['v']);
            if ($t === false) { continue; }
            q("UPDATE $tab SET $col = ? WHERE id = ?", [date('Y-m-d H:i:s', $t - $delta), (int)$r['id']]);
        }
    }
    // أعمدة التواريخ (يوم بس)
    $today = date('Y-m-d');
    foreach ([['emp_attendance', 'day'], ['purchases', 'due_date'], ['purchase_instalments', 'due_date']] as $p) {
        q("UPDATE {$p[0]} SET {$p[1]} = ? WHERE {$p[1]} > ? AND COALESCE({$p[1]},'') <> ''", [$today, $today]);
    }
}
seed_clamp_dates([
    ['invoices', 'created_at'], ['shifts', 'opened_at'], ['shifts', 'closed_at'],
    ['machine_moves', 'ts'], ['machine_closings', 'closed_at'], ['service_payments', 'created_at'],
    ['orders', 'created_at'], ['orders', 'status_at'], ['expenses', 'created_at'],
    ['stock_moves', 'created_at'], ['customers', 'created_at'], ['customers', 'updated_at'],
    ['purchases', 'created_at'], ['supplier_ledger', 'created_at'], ['points_log', 'created_at'],
    ['audit_log', 'ts'], ['held_invoices', 'created_at'], ['productions', 'created_at'],
]);

// ---------------------------------------------------------------------------
// دفعات المنتجات المصنّعة = الرصيد الفعلي بعد كل الحركات (مبيعات الشهر وغيره)
$cashWhR = default_warehouse();
foreach (all("SELECT DISTINCT i.id, COALESCE(i.expiry_date,'') AS exp, COALESCE(i.cost,0) AS cost, COALESCE(st.qty,0) AS qty
              FROM items i
              JOIN recipes r ON r.item_id = i.id AND r.active = 1
              LEFT JOIN stock st ON st.item_id = i.id AND st.warehouse_id = ?
              WHERE i.active = 1", [$cashWhR]) as $mi) {
    q("DELETE FROM batches WHERE item_id = ? AND warehouse_id = ?", [(int)$mi['id'], $cashWhR]);
    $bq = (float)$mi['qty'];
    if ($bq <= 0.0005) {
        continue;
    }
    $bexp = (string)$mi['exp'];
    if ($bexp === '') {
        $bexp = date('Y-m-d', strtotime('+' . (15 + ((int)$mi['id'] % 5) * 7) . ' days'));
    }
    batch_add((int)$mi['id'], $cashWhR, $bq, (float)$mi['cost'], $bexp, null);
}
