/* ===== js/print.js — طباعة الإيصال في نسخة مستقلة داخل الصفحة =====
   المشكلة القديمة: كنا بنطبع النافذة المعروضة، ولو النافذة اتقفلت أو اتعمل
   لها أي حاجة في الـlayout، الورق يطلع فاضي.
   الحل: بنبني نسخة من الإيصال لوحده جوه #print-root، والـCSS يطبعها هي بس. */
(function () {
  'use strict';

  function ensureRoot(html) {
    var old = document.getElementById('print-root');
    if (old) old.remove();
    var d = document.createElement('div');
    d.id = 'print-root';
    d.innerHTML = html;
    document.body.appendChild(d);
    document.body.classList.add('printing');
    return d;
  }
  function clearRoot() {
    var d = document.getElementById('print-root');
    if (d) d.remove();
    document.body.classList.remove('printing');
  }
  function appRef() { try { return App; } catch (e) { return null; } }

  /* أي زرار طباعة: printReceipt(inv) أو printReceipt(html) */
  window.printReceipt = function (inv) {
    var html = '';
    if (typeof inv === 'string') html = inv;
    else { var A = appRef(); if (A && A.receiptHTML) html = A.receiptHTML(inv); }
    if (!html) return false;
    ensureRoot(html);
    window.print();
    setTimeout(clearRoot, 2000);
    return true;
  };

  var A = appRef();
  if (A) A.printReceipt = window.printReceipt;

  /* أي طباعة تانية (Ctrl+P أو window.print من مكان قديم):
     لو فيه إيصال مفتوح على الشاشة، اطبعه هو لوحده */
  window.addEventListener('beforeprint', function () {
    if (document.getElementById('print-root')) return;
    var r = document.querySelector('#modal-host .receipt') || document.querySelector('.receipt');
    if (r) ensureRoot(r.outerHTML);
  });
  window.addEventListener('afterprint', clearRoot);
})();
