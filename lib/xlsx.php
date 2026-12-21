<?php
/**
 * كاتب ملفات Excel (.xlsx) بدون أي مكتبات خارجية — بيستخدم ZipArchive المتاحة في PHP.
 * كل ورقة: ['name' => اسم الشيت, 'headers' => [...], 'rows' => [[...], ...], 'total' => [...اختياري]]
 * النص العربي بيتكتب inlineStr وبيطلع سليم في Excel، والورقة من اليمين لليسار.
 */

function xlsx_col(int $n): string
{
    $s = '';
    $n++;
    while ($n > 0) {
        $m = ($n - 1) % 26;
        $s = chr(65 + $m) . $s;
        $n = (int)(($n - $m) / 26);
    }
    return $s;
}

function xlsx_esc(string $s): string
{
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', $s);
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_XML1, 'UTF-8');
}

/** هل القيمة رقم؟ (بنسيب الأرقام أرقام في Excel عشان المجاميع تشتغل) */
function xlsx_is_num($v): bool
{
    if (is_int($v) || is_float($v)) {
        return true;
    }
    $s = trim((string)$v);
    if ($s === '') {
        return false;
    }
    $s = str_replace([',', '٬', ' '], '', $s);
    $s = str_replace('٫', '.', $s);
    return (bool)preg_match('/^-?\d+(\.\d+)?$/', $s);
}

function xlsx_num($v): string
{
    $s = str_replace([',', '٬', ' ', '٫'], ['', '', '', '.'], trim((string)$v));
    return (string)(0 + (float)$s);
}

function xlsx_sheet_xml(array $sheet): string
{
    $headers = array_values($sheet['headers'] ?? []);
    $rows = array_values($sheet['rows'] ?? []);
    $total = $sheet['total'] ?? null;
    $nCols = max(1, count($headers));
    $nRows = count($rows) + 1 + ($total ? 1 : 0);

    // عرض الأعمدة على قد أطول نص فيها
    $widths = [];
    for ($c = 0; $c < $nCols; $c++) {
        $w = mb_strlen((string)($headers[$c] ?? ''), 'UTF-8') + 4;
        $widths[$c] = $w;
    }
    foreach ($rows as $r) {
        for ($c = 0; $c < $nCols; $c++) {
            $len = mb_strlen((string)($r[$c] ?? ''), 'UTF-8') + 2;
            if ($len > $widths[$c]) {
                $widths[$c] = min($len, 60);
            }
        }
    }

    $cols = '';
    for ($c = 0; $c < $nCols; $c++) {
        $cols .= '<col min="' . ($c + 1) . '" max="' . ($c + 1) . '" width="' . $widths[$c] . '" customWidth="1"/>';
    }

    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' .
        '<sheetPr><outlinePr summaryBelow="1"/></sheetPr>' .
        '<dimension ref="A1:' . xlsx_col($nCols - 1) . $nRows . '"/>' .
        '<sheetViews><sheetView rightToLeft="1" workbookViewId="0" tabSelected="1">' .
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' .
        '</sheetView></sheetViews>' .
        '<sheetFormatPr defaultRowHeight="18"/>' .
        '<cols>' . $cols . '</cols><sheetData>';

    // صف العناوين
    $xml .= '<row r="1" ht="26" customHeight="1">';
    for ($c = 0; $c < $nCols; $c++) {
        $ref = xlsx_col($c) . '1';
        $xml .= '<c r="' . $ref . '" s="1" t="inlineStr"><is><t>' . xlsx_esc((string)($headers[$c] ?? '')) . '</t></is></c>';
    }
    $xml .= '</row>';

    $r = 2;
    foreach ($rows as $row) {
        $xml .= '<row r="' . $r . '">';
        for ($c = 0; $c < $nCols; $c++) {
            $val = $row[$c] ?? '';
            $ref = xlsx_col($c) . $r;
            if (xlsx_is_num($val) && !preg_match('#[/\-:]#', (string)$val)) {
                $xml .= '<c r="' . $ref . '" s="2"><v>' . xlsx_num($val) . '</v></c>';
            } else {
                $xml .= '<c r="' . $ref . '" s="2" t="inlineStr"><is><t>' . xlsx_esc((string)$val) . '</t></is></c>';
            }
        }
        $xml .= '</row>';
        $r++;
    }
    if ($total) {
        $xml .= '<row r="' . $r . '" ht="22" customHeight="1">';
        for ($c = 0; $c < $nCols; $c++) {
            $val = $total[$c] ?? '';
            $ref = xlsx_col($c) . $r;
            if (xlsx_is_num($val) && !preg_match('#[/\-:]#', (string)$val)) {
                $xml .= '<c r="' . $ref . '" s="3"><v>' . xlsx_num($val) . '</v></c>';
            } else {
                $xml .= '<c r="' . $ref . '" s="3" t="inlineStr"><is><t>' . xlsx_esc((string)$val) . '</t></is></c>';
            }
        }
        $xml .= '</row>';
    }
    $xml .= '</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/></worksheet>';
    return $xml;
}

function xlsx_make(array $sheets, string $title = 'تقرير'): string
{
    if (!$sheets) {
        $sheets = [['name' => 'تقرير', 'headers' => ['—'], 'rows' => []]];
    }
    // أسماء الشيتات: فريدة، بدون رموز ممنوعة، أقصى ٣١ حرف
    $used = [];
    foreach ($sheets as $i => $sh) {
        $nm = preg_replace('#[\\\\/*?:\[\]]#u', ' ', (string)($sh['name'] ?? ('ورقة ' . ($i + 1))));
        $nm = trim(preg_replace('/\s+/u', ' ', $nm));
        if ($nm === '') {
            $nm = 'ورقة ' . ($i + 1);
        }
        $nm = mb_substr($nm, 0, 31, 'UTF-8');
        $base = $nm;
        $k = 2;
        while (isset($used[$nm])) {
            $nm = mb_substr($base, 0, 27, 'UTF-8') . ' ' . $k;
            $k++;
        }
        $used[$nm] = true;
        $sheets[$i]['name'] = $nm;
    }

    $tmp = tempnam(sys_get_temp_dir(), 'xlsx');
    $zip = new ZipArchive();
    if ($zip->open($tmp, ZipArchive::OVERWRITE) !== true) {
        throw new RuntimeException('مش قادر أجهز الملف');
    }

    $ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' .
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' .
        '<Default Extension="xml" ContentType="application/xml"/>' .
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' .
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    foreach ($sheets as $i => $sh) {
        $ct .= '<Override PartName="/xl/worksheets/sheet' . ($i + 1) . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    }
    $ct .= '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' .
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' .
        '</Types>';
    $zip->addFromString('[Content_Types].xml', $ct);

    $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' .
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' .
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' .
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' .
        '</Relationships>');

    $wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' .
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' .
        '<workbookPr/><bookViews><workbookView rightToLeft="1" activeTab="0"/></bookViews><sheets>';
    $rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    foreach ($sheets as $i => $sh) {
        $n = $i + 1;
        $wb .= '<sheet name="' . xlsx_esc($sh['name']) . '" sheetId="' . $n . '" r:id="rId' . $n . '"/>';
        $rels .= '<Relationship Id="rId' . $n . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $n . '.xml"/>';
        $zip->addFromString('xl/worksheets/sheet' . $n . '.xml', xlsx_sheet_xml($sh));
    }
    $wb .= '</sheets><calcPr calcId="191029"/></workbook>';
    $rels .= '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    $zip->addFromString('xl/workbook.xml', $wb);
    $zip->addFromString('xl/_rels/workbook.xml.rels', $rels);

    $styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' .
        '<fonts count="3">' .
        '<font><sz val="11"/><name val="Calibri"/></font>' .
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' .
        '<font><b/><sz val="11"/><name val="Calibri"/></font>' .
        '</fonts>' .
        '<fills count="4">' .
        '<fill><patternFill patternType="none"/></fill>' .
        '<fill><patternFill patternType="gray125"/></fill>' .
        '<fill><patternFill patternType="solid"><fgColor rgb="FF0D3B2E"/><bgColor indexed="64"/></patternFill></fill>' .
        '<fill><patternFill patternType="solid"><fgColor rgb="FFEDF3F0"/><bgColor indexed="64"/></patternFill></fill>' .
        '</fills>' .
        '<borders count="2"><border/><border><left style="thin"><color rgb="FFD5DFDA"/></left><right style="thin"><color rgb="FFD5DFDA"/></right><top style="thin"><color rgb="FFD5DFDA"/></top><bottom style="thin"><color rgb="FFD5DFDA"/></bottom></border></borders>' .
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' .
        '<cellXfs count="4">' .
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' .
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' .
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' .
        '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' .
        '</cellXfs>' .
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' .
        '</styleSheet>';
    $zip->addFromString('xl/styles.xml', $styles);

    $zip->addFromString('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' .
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' .
        '<dc:title>' . xlsx_esc($title) . '</dc:title><dc:creator>Pudio POS</dc:creator>' .
        '<cp:lastModifiedBy>Pudio POS</cp:lastModifiedBy>' .
        '<dcterms:created xsi:type="dcterms:W3CDTF">' . gmdate('Y-m-d\TH:i:s\Z') . '</dcterms:created>' .
        '<dcterms:modified xsi:type="dcterms:W3CDTF">' . gmdate('Y-m-d\TH:i:s\Z') . '</dcterms:modified>' .
        '</cp:coreProperties>');
    $zip->addFromString('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' .
        'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' .
        '<Application>Microsoft Excel</Application></Properties>');

    $zip->close();
    $bin = (string)file_get_contents($tmp);
    @unlink($tmp);
    return $bin;
}
