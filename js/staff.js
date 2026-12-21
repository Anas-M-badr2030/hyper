/* ==========================================================================
   الموظفون: المرتبات، السلف، الخصومات، الحضور، كشف الحساب
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let list = [], month = '';

  const KIND_AR = { advance: 'سلفة', deduction: 'خصم', bonus: 'مكافأة', salary: 'سداد مرتب' };

  function curMonth() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function render(el) {
    if (!month) month = curMonth();
    el.innerHTML =
      '<div class="page-head"><h2>الموظفين</h2><span class="sub">مرتبات وسلف وخصومات وحضور — منفصلة عن حسابات الدخول</span>' +
      '<div class="spacer"></div>' +
      '<div class="fld" style="width:170px;margin:0"><label>الشهر</label><input type="month" id="st-month" value="' + month + '"></div>' +
      '<button class="btn pri" id="st-new">+ موظف جديد</button></div>' +
      '<div class="kpis" id="st-kpis" style="grid-template-columns:repeat(4,1fr)"></div>' +
      '<div class="tw" style="margin-top:14px"><table class="tbl"><thead><tr>' +
      '<th>الموظف</th><th>الوظيفة</th><th>الفرع</th><th class="n">المرتب</th><th class="n">السلف</th><th class="n">الخصومات</th><th class="n">الصافي</th><th></th>' +
      '</tr></thead><tbody id="st-body"></tbody></table></div>';

    el.querySelector('#st-month').onchange = e => { month = e.target.value || curMonth(); load(); };
    el.querySelector('#st-new').onclick = () => empForm(null);
    load();
  }

  async function load() {
    try {
      const d = await A.api('employees_list', { month: month });
      list = d.employees || [];
    } catch (e) { A.toast(e.message, 'bad'); return; }
    const act = list.filter(e => e.active);
    const tot = act.reduce((s, e) => s + e.salary, 0);
    const adv = act.reduce((s, e) => s + e.advances, 0);
    const ded = act.reduce((s, e) => s + e.deductions, 0);
    const net = act.reduce((s, e) => s + e.net, 0);
    const k = document.getElementById('st-kpis');
    if (k) {
      k.innerHTML =
        '<div class="kpi acc"><span>عدد الموظفين</span><div class="v">' + act.length + '</div><div class="foot">منهم ' + (list.length - act.length) + ' موقوف</div></div>' +
        '<div class="kpi"><span>إجمالي المرتبات</span><div class="v">' + A.money(tot) + ' <small>ج.م</small></div><div class="foot">شهر ' + month + '</div></div>' +
        '<div class="kpi"><span>السلف</span><div class="v">' + A.money(adv) + ' <small>ج.م</small></div><div class="foot">خصومات ' + A.money(ded) + '</div></div>' +
        '<div class="kpi good"><span>الصافي المستحق</span><div class="v">' + A.money(net) + ' <small>ج.م</small></div><div class="foot">بعد السلف والخصومات</div></div>';
    }
    const body = document.getElementById('st-body');
    if (!body) return;
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty">مفيش موظفين — اضغط «موظف جديد»</div></td></tr>';
      return;
    }
    body.innerHTML = list.map(e =>
      '<tr' + (e.active ? '' : ' style="opacity:.55"') + '>' +
      '<td style="font-weight:500">' + A.esc(e.name) + (e.user_id ? ' <span class="badge info" style="font-size:10px">له حساب</span>' : '') + '</td>' +
      '<td style="font-size:12.5px;color:var(--ink2)">' + A.esc(e.job || '—') + '</td>' +
      '<td style="font-size:12.5px;color:var(--ink2)">' + A.esc(e.branch || '—') + '</td>' +
      '<td class="n num">' + A.money(e.salary) + '</td>' +
      '<td class="n num">' + A.money(e.advances) + '</td>' +
      '<td class="n num">' + A.money(e.deductions) + '</td>' +
      '<td class="n num" style="font-weight:600;color:var(--g2)">' + A.money(e.net) + '</td>' +
      '<td style="white-space:nowrap">' +
      '<button class="btn ghost" data-st="' + e.id + '" style="font-size:11.5px;padding:4px 9px">كشف الحساب</button>' +
      '<button class="btn ghost" data-ed="' + e.id + '" style="font-size:11.5px;padding:4px 9px">تعديل</button>' +
      '</td></tr>').join('');
    body.querySelectorAll('[data-st]').forEach(b => b.onclick = () => statement(list.find(x => String(x.id) === b.dataset.st)));
    body.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => empForm(list.find(x => String(x.id) === b.dataset.ed)));
  }

  function empForm(e) {
    const isNew = !e;
    const cur = e || { name: '', phone: '', job: '', branch: S.store.branch || '', salary: 0, hire_date: '', note: '', active: true };
    A.modal({
      title: isNew ? 'موظف جديد' : 'تعديل موظف — ' + cur.name, size: 'wide',
      body: '<div class="grid g2">' +
        '<div class="fld"><label>الاسم</label><input type="text" id="e-name" value="' + A.esc(cur.name) + '"></div>' +
        '<div class="fld"><label>التليفون</label><input type="text" id="e-phone" inputmode="numeric" value="' + A.esc(cur.phone || '') + '"></div>' +
        '<div class="fld"><label>الوظيفة</label><input type="text" id="e-job" value="' + A.esc(cur.job || '') + '" placeholder="كاشير / عامل مخزن / محاسب"></div>' +
        '<div class="fld"><label>الفرع</label><input type="text" id="e-branch" value="' + A.esc(cur.branch || '') + '"></div>' +
        '<div class="fld"><label>المرتب الشهري</label><input type="text" inputmode="decimal" id="e-salary" value="' + (cur.salary || 0) + '"></div>' +
        '<div class="fld"><label>تاريخ التعيين</label><input type="date" id="e-hire" value="' + A.esc((cur.hire_date || '').slice(0, 10)) + '"></div>' +
        '</div>' +
        '<div class="fld"><label>ملاحظات</label><input type="text" id="e-note" value="' + A.esc(cur.note || '') + '"></div>' +
        '<div class="hint">الموظف مش لازم يكون له حساب دخول للسيستم — دي خانة مستقلة للحضور والمرتبات.</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button>' +
        (isNew ? '' : '<button class="btn" data-tg>' + (cur.active ? 'إيقاف الموظف' : 'تفعيل الموظف') + '</button>') +
        '<button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        const tg = m.querySelector('[data-tg]');
        if (tg) tg.onclick = async () => {
          try { await A.api('employee_toggle', { id: cur.id }); close(); load(); A.toast('تم التحديث', 'ok'); }
          catch (err) { A.toast(err.message, 'bad'); }
        };
        m.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('employee_save', {
              id: isNew ? 0 : cur.id,
              name: m.querySelector('#e-name').value.trim(),
              phone: m.querySelector('#e-phone').value.trim(),
              job: m.querySelector('#e-job').value.trim(),
              branch: m.querySelector('#e-branch').value.trim(),
              salary: A.parseNum(m.querySelector('#e-salary').value),
              hire_date: m.querySelector('#e-hire').value,
              note: m.querySelector('#e-note').value.trim()
            });
            close(); load(); A.toast('تم حفظ الموظف', 'ok');
          } catch (err) { A.toast(err.message, 'bad'); }
        };
      }
    });
  }

  async function statement(e) {
    if (!e) return;
    let d;
    try {
      const from = month + '-01 00:00:00';
      const to = month + '-31 23:59:59';
      d = await A.api('employee_statement', { id: e.id, from: from, to: to });
    } catch (err) { A.toast(err.message, 'bad'); return; }
    const t = d.totals;
    const today = new Date().toISOString().slice(0, 10);
    const att = d.attendance || [];
    const todayRow = att.find(x => x.day === today) || { in: '', out: '' };

    A.modal({
      title: 'كشف حساب — ' + d.employee.name, size: 'wide',
      body: '<div class="kpis" style="grid-template-columns:repeat(4,1fr)">' +
        '<div class="kpi"><span>المرتب</span><div class="v">' + A.money(t.salary) + '</div><div class="foot">' + A.esc(d.employee.job || '—') + '</div></div>' +
        '<div class="kpi"><span>السلف</span><div class="v">' + A.money(t.advances) + '</div></div>' +
        '<div class="kpi"><span>الخصومات</span><div class="v">' + A.money(t.deductions) + '</div></div>' +
        '<div class="kpi acc"><span>الصافي المستحق</span><div class="v">' + A.money(t.net) + '</div><div class="foot">مكافآت ' + A.money(t.bonus) + '</div></div>' +
        '<div class="kpi"><span>المسدد</span><div class="v">' + A.money(t.paid || 0) + '</div><div class="foot">مسجل كمصروف في الخزينة</div></div>' +
        '<div class="kpi ' + ((t.net - (t.paid || 0)) > 0.009 ? 'bad' : 'good') + '"><span>المتبقي</span><div class="v">' + A.money(Math.max(0, t.net - (t.paid || 0))) + '</div><div class="foot">لسه ما اتصرفش</div></div>' +
        '</div>' +
        '<div style="display:flex;gap:8px;margin:14px 0;flex-wrap:wrap">' +
        '<button class="btn" data-mv="advance" style="flex:1;min-width:120px">+ سلفة</button>' +
        '<button class="btn" data-mv="deduction" style="flex:1;min-width:120px">+ خصم</button>' +
        '<button class="btn" data-mv="bonus" style="flex:1;min-width:120px">+ مكافأة</button>' +
        '<button class="btn" data-mv="salary" style="flex:1;min-width:120px">سداد مرتب</button>' +
        '</div>' +
        '<div class="card" style="margin-bottom:12px"><div class="card-h"><h3>حضور اليوم (' + today + ')</h3></div><div class="card-b" style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">' +
        '<div class="fld" style="margin:0;width:130px"><label>دخول</label><input type="time" id="a-in" value="' + A.esc(todayRow.in || '') + '"></div>' +
        '<div class="fld" style="margin:0;width:130px"><label>خروج</label><input type="time" id="a-out" value="' + A.esc(todayRow.out || '') + '"></div>' +
        '<button class="btn" id="a-save" style="width:auto;padding:11px 18px">تسجيل</button>' +
        '</div></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ</th><th>الحركة</th><th>ملاحظة</th><th class="n">المبلغ</th><th></th></tr></thead><tbody id="mv-body">' +
        ((d.moves || []).length ? d.moves.map(m => '<tr><td style="font-size:12px;color:var(--ink2)">' + A.esc((m.created_at || '').slice(0, 10)) + '</td>' +
          '<td>' + A.esc(KIND_AR[m.kind] || m.kind) + '</td><td style="font-size:12px;color:var(--ink3)">' + A.esc(m.note || '') + '</td>' +
          '<td class="n num">' + A.money(m.amount) + '</td>' +
          '<td><button class="btn-icon" data-del="' + m.id + '">✕</button></td></tr>').join('')
          : '<tr><td colspan="5"><div class="empty">مفيش حركات في الشهر ده</div></td></tr>') +
        '</tbody></table></div>',
      footer: '<button class="btn" data-no>إغلاق</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => moveForm(d.employee, b.dataset.mv, () => { close(); statement(e); load(); }));
        m.querySelector('#a-save').onclick = async () => {
          try {
            await A.api('attendance_save', {
              employee_id: d.employee.id, day: today,
              in: m.querySelector('#a-in').value, out: m.querySelector('#a-out').value
            });
            A.toast('تم تسجيل الحضور', 'ok');
          } catch (err) { A.toast(err.message, 'bad'); }
        };
        m.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
          try {
            await A.api('emp_move_delete', { id: Number(b.dataset.del) });
            close(); statement(e); load();
          } catch (err) { A.toast(err.message, 'bad'); }
        });
      }
    });
  }

  function moveForm(emp, kind, done) {
    A.modal({
      title: (KIND_AR[kind] || 'حركة') + ' — ' + emp.name, size: 'narrow',
      body: '<div class="fld"><label>المبلغ</label><input type="text" inputmode="decimal" id="m-amt" value="" placeholder="0" style="font-size:18px;text-align:center"></div>' +
        '<div class="fld"><label>التاريخ</label><input type="date" id="m-date" value="' + new Date().toISOString().slice(0, 10) + '"></div>' +
        '<div class="fld"><label>ملاحظة</label><input type="text" id="m-note" placeholder="سبب السلفة أو الخصم"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('#m-amt').focus();
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          const amt = A.parseNum(m.querySelector('#m-amt').value);
          if (amt <= 0) { A.toast('اكتب مبلغ صحيح', 'bad'); return; }
          try {
            await A.api('emp_move_save', {
              employee_id: emp.id, kind: kind, amount: amt,
              date: m.querySelector('#m-date').value, note: m.querySelector('#m-note').value.trim()
            });
            close(); done();
          } catch (err) { A.toast(err.message, 'bad'); }
        };
      }
    });
  }

  A.views.staff = render;
})();
