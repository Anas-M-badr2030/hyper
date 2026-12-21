/* ==========================================================================
   الخزينة والحسابات: الخزائن، الإيداع والصرف، والمصروفات
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let accounts = [], moves = [], expenses = [], total = 0;

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الخزينة والحسابات</h2><span class="sub">أرصدة الخزائن، الحركة اليومية، والمصروفات</span>' +
      '<div class="spacer"></div>' +
      '<button class="btn" id="t-exp">+ مصروف</button>' +
      '<button class="btn pri" id="t-move">+ حركة خزينة</button></div>' +
      '<div class="grid g3" id="t-accounts"></div>' +
      '<div class="grid g2" style="margin-top:14px;align-items:start">' +
      '<div class="card"><div class="card-h"><h3>حركة الخزينة</h3><div class="spacer"></div><span class="sub" id="t-mcount"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ</th><th>الخزينة</th><th>البيان</th><th class="n">وارد</th><th class="n">صادر</th></tr></thead><tbody id="t-moves"></tbody></table></div></div>' +
      '<div class="card"><div class="card-h"><h3>المصروفات</h3><div class="spacer"></div><span class="sub" id="t-etotal"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>التاريخ</th><th>البند</th><th>ملاحظة</th><th class="n">المبلغ</th></tr></thead><tbody id="t-expenses"></tbody></table></div></div>' +
      '</div>';
    el.querySelector('#t-move').onclick = moveForm;
    el.querySelector('#t-exp').onclick = expenseForm;
    load();
    S.onCatalog = () => { if (S.view === 'treasury') load(); };
  }

  async function load() {
    try {
      const a = await A.api('cash_accounts', {});
      accounts = a.accounts; total = a.total;
      moves = (await A.api('cash_moves', {})).moves;
      const ex = await A.api('expenses', {});
      expenses = ex.expenses;
      paint(ex.total);
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function paint(expTotal) {
    const host = document.getElementById('t-accounts');
    if (host) {
      host.innerHTML =
        '<div class="kpi acc"><span>إجمالي النقدية في الخزائن</span><div class="v">' + A.money(total) + '</div></div>' +
        accounts.map(a => '<div class="kpi"><span>' + A.esc(a.name) + '</span><div class="v">' + A.money(a.balance) + '</div></div>').join('');
    }
    const mc = document.getElementById('t-mcount');
    if (mc) mc.textContent = moves.length + ' حركة';
    const mb = document.getElementById('t-moves');
    if (mb) {
      mb.innerHTML = moves.length ? moves.map(m =>
        '<tr><td>' + A.esc((m.created_at || '').slice(5, 16)) + '</td><td>' + A.esc(m.account || '') + '</td>' +
        '<td>' + A.esc(m.note || '') + '</td>' +
        '<td class="n num" style="color:var(--g2)">' + (m.dir === 'in' ? A.money(m.amount) : '') + '</td>' +
        '<td class="n num" style="color:var(--red)">' + (m.dir === 'out' ? A.money(m.amount) : '') + '</td></tr>').join('')
        : '<tr><td colspan="5"><div class="empty">مفيش حركات</div></td></tr>';
    }
    const et = document.getElementById('t-etotal');
    if (et) et.textContent = 'إجمالي ' + A.money(expTotal || 0);
    const eb = document.getElementById('t-expenses');
    if (eb) {
      eb.innerHTML = expenses.length ? expenses.map(x =>
        '<tr><td>' + A.esc((x.created_at || '').slice(5, 16)) + '</td><td>' + A.esc(x.category) + '</td>' +
        '<td>' + A.esc(x.note || '') + '</td><td class="n num">' + A.money(x.amount) + '</td></tr>').join('')
        : '<tr><td colspan="4"><div class="empty">مفيش مصروفات</div></td></tr>';
    }
  }

  function moveForm() {
    A.modal({
      title: 'حركة خزينة', size: 'narrow',
      body: '<div class="fld"><label>الخزينة</label><select id="cm-acc">' +
        accounts.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — ' + A.money(a.balance) + '</option>').join('') + '</select></div>' +
        '<div class="grid g2" style="margin-top:10px">' +
        '<div class="fld"><label>النوع</label><select id="cm-dir"><option value="in">إيداع</option><option value="out">صرف</option></select></div>' +
        '<div class="fld"><label>المبلغ</label><input type="text" inputmode="decimal" id="cm-amount" value="0.00"></div>' +
        '</div><div class="fld" style="margin-top:10px"><label>البيان</label><input type="text" id="cm-note" placeholder="إيداع من الكاشير / مصروف نقل"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('cash_move', {
              account_id: Number(el.querySelector('#cm-acc').value),
              dir: el.querySelector('#cm-dir').value,
              amount: A.parseNum(el.querySelector('#cm-amount').value),
              note: el.querySelector('#cm-note').value.trim()
            });
            close(); load(); A.toast('تم تسجيل الحركة', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function expenseForm() {
    A.modal({
      title: 'مصروف جديد', size: 'narrow',
      body: '<div class="grid g2">' +
        '<div class="fld"><label>البند</label><input type="text" id="ex-cat" list="ex-list" placeholder="كهرباء / إيجار / نقل">' +
        '<datalist id="ex-list"><option>كهرباء</option><option>مياه</option><option>إيجار</option><option>نقل</option><option>صيانة</option><option>مرتبات</option><option>مصروفات عامة</option></datalist></div>' +
        '<div class="fld"><label>المبلغ</label><input type="text" inputmode="decimal" id="ex-amount" value="0.00"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px"><label>الخزينة</label><select id="ex-acc">' +
        accounts.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — ' + A.money(a.balance) + '</option>').join('') + '</select></div>' +
        '<div class="fld" style="margin-top:10px"><label>ملاحظة</label><input type="text" id="ex-note"></div>',
      footer: '<button class="btn pri" data-ok>تسجيل المصروف</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('expense_save', {
              account_id: Number(el.querySelector('#ex-acc').value),
              category: el.querySelector('#ex-cat').value.trim() || 'مصروفات عامة',
              amount: A.parseNum(el.querySelector('#ex-amount').value),
              note: el.querySelector('#ex-note').value.trim()
            });
            close(); load(); A.toast('تم تسجيل المصروف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.views.treasury = render;
})();
