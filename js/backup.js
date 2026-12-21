/* ==========================================================================
   النسخ الاحتياطي: نسخة تلقائية مجدولة + نسخ يدوية + تنزيل
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let st = null;

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>النسخ الاحتياطي</h2><span class="sub">نسخة كاملة من بيانات المحل — تلقائية أو بزرار</span>' +
      '<div class="spacer"></div><button class="btn pri" id="b-run">خذ نسخة الآن</button></div>' +
      '<div id="b-body"><div class="card"><div class="card-b">جاري التحميل…</div></div></div>';
    el.querySelector('#b-run').onclick = runNow;
    load();
  }

  async function load() {
    const host = document.getElementById('b-body');
    if (!host) return;
    try {
      st = await A.api('backup_settings_get', {});
    } catch (e) {
      host.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">' + A.esc(e.message) + '</div></div>';
      return;
    }
    const files = st.files || [];
    host.innerHTML =
      '<div class="kpis" style="grid-template-columns:repeat(4,1fr);margin-bottom:12px">' +
      kpi('حالة النسخ التلقائي', st.enabled ? '<span style="color:var(--g2)">مفعّل</span>' : '<span style="color:var(--red)">مقفول</span>',
        st.enabled ? (st.freq === 'weekly' ? 'كل أسبوع' : 'كل يوم') + ' الساعة ' + st.hour + ':00' : 'مقفول دلوقتي') +
      kpi('آخر نسخة', st.last ? A.esc(String(st.last).slice(0, 16)) : 'مفيش', st.last ? 'اتعملت بنجاح' : 'خذ أول نسخة') +
      kpi('عدد النسخ المحفوظة', String(st.count || 0), 'بنحتفظ بآخر ' + st.keep + ' نسخة') +
      kpi('النسخ اليدوية', String(files.filter(f => !f.auto).length), 'النسخ التلقائية ' + files.filter(f => f.auto).length) +
      '</div>' +

      '<div class="grid g2" style="align-items:start">' +
      '<div class="card"><div class="card-h"><h3>إعدادات النسخ التلقائي</h3></div><div class="card-b">' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:12px">' +
      '<input type="checkbox" id="b-enabled"' + (st.enabled ? ' checked' : '') + ' style="width:18px;height:18px"> النسخ التلقائي شغّال</label>' +
      '<div class="grid g3">' +
      '<div class="fld"><label>التكرار</label><select id="b-freq">' +
      '<option value="daily"' + (st.freq === 'daily' ? ' selected' : '') + '>كل يوم</option>' +
      '<option value="weekly"' + (st.freq === 'weekly' ? ' selected' : '') + '>كل أسبوع</option></select></div>' +
      '<div class="fld"><label>الساعة</label><select id="b-hour">' +
      Array.from({ length: 24 }, (_, h) => '<option value="' + h + '"' + (Number(st.hour) === h ? ' selected' : '') + '>' + String(h).padStart(2, '0') + ':00</option>').join('') +
      '</select></div>' +
      '<div class="fld"><label>نحتفظ بكام نسخة</label><input type="number" id="b-keep" value="' + st.keep + '" min="3" max="60"></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:12px"><button class="btn pri" id="b-save">حفظ الإعدادات</button></div>' +
      '<div class="hint" style="margin-top:10px">النسخ بتتعمل تلقائي في الميعاد اللي تختاره، والأقدم بيتشال لوحده عشان مساحة المحل تفضل فاضية.</div>' +
      '</div></div>' +

      '<div class="card"><div class="card-h"><h3>النسخ المحفوظة</h3><div class="spacer"></div><span class="sub">' + (st.count || 0) + ' نسخة</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ والوقت</th><th>النوع</th><th></th></tr></thead><tbody id="b-files"></tbody></table></div></div>' +
      '</div>';

    document.getElementById('b-save').onclick = save;
    paintFiles(files);
  }

  function kpi(lbl, val, foot) {
    return '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="v">' + val + '</div><div class="foot">' + foot + '</div></div>';
  }

  function paintFiles(files) {
    const body = document.getElementById('b-files');
    if (!body) return;
    if (!files.length) {
      body.innerHTML = '<tr><td colspan="3"><div class="empty">مفيش نسخ محفوظة لسه — اضغط «خذ نسخة الآن»</div></td></tr>';
      return;
    }
    body.innerHTML = files.map(f =>
      '<tr><td style="font-size:12.5px">' + A.esc(String(f.at).slice(0, 16)) + '</td>' +
      '<td>' + (f.auto ? '<span class="badge ok">تلقائية</span>' : '<span class="badge" style="background:var(--line2);color:var(--ink2)">يدوية</span>') + '</td>' +
      '<td style="white-space:nowrap"><button class="btn ghost" data-dl="' + f.i + '" style="font-size:11.5px;padding:3px 8px">تنزيل</button>' +
      '<button class="btn ghost" data-del="' + f.i + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">حذف</button></td></tr>').join('');
    body.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => download(Number(b.dataset.dl)));
    body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => del(Number(b.dataset.del)));
  }

  async function save() {
    const enabled = document.getElementById('b-enabled').checked ? 1 : 0;
    const freq = document.getElementById('b-freq').value;
    const hour = Number(document.getElementById('b-hour').value);
    const keep = Number(document.getElementById('b-keep').value) || 14;
    try {
      await A.api('backup_settings_save', { enabled: enabled, freq: freq, hour: hour, keep: keep });
      A.toast('اتحفظت الإعدادات', 'ok');
      load();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function runNow() {
    try {
      await A.api('backup_run', {});
      A.toast('اتعملت نسخة جديدة', 'ok');
      load();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function download(i) {
    try {
      const tok = localStorage.getItem('hyper_token') || '';
      const res = await fetch('api.php?action=backup_download&i=' + i, { headers: { Authorization: 'Bearer ' + tok } });
      if (!res.ok) { throw new Error('مش قدرنا ننزّل النسخة'); }
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'نسخة-احتياطية-' + new Date().toISOString().slice(0, 10) + '.zip';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      A.toast('بينزل…', 'ok');
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function del(i) {
    A.confirmBox('حذف نسخة', 'النسخة دي هتتحذف نهائي. متأكد؟', 'احذف', async () => {
      try {
        await A.api('backup_delete', { i: i });
        A.toast('اتحذفت', 'ok');
        load();
      } catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  A.views.backup = render;
})();
