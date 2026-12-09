(function () {
  var size = '';
  var shot = null;       // the chosen screenshot File
  var amountRead = null; // amount the screenshot showed, if any
  var cfg = { fee: 699, closed: '' };
  var $ = function (id) { return document.getElementById(id); };
  var v = function (id) { return $(id).value.trim(); };

  // ---- full-screen sections with animated transitions ----
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var dotBtns = Array.prototype.slice.call(document.querySelectorAll('#dots button'));
  var cur = 0, lock = false;
  slides.forEach(function (sl) {
    Array.prototype.slice.call(sl.querySelectorAll('[data-a]')).forEach(function (el, i) { el.style.setProperty('--i', i); });
  });
  function show(i, instant) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    if (i === cur && !instant) return;
    cur = i;
    slides.forEach(function (sl, k) {
      sl.classList.toggle('active', k === i);
      sl.classList.toggle('past', k < i);
    });
    dotBtns.forEach(function (d, k) { d.classList.toggle('on', k === i); });
    document.body.setAttribute('data-s', i);
    slides[i].scrollTop = 0;
    try { history.replaceState(null, '', i === 2 ? '#register' : location.pathname); } catch (e) {}
    lock = true; setTimeout(function () { lock = false; }, 950);
  }
  function canScroll(el, dir) {
    if (el.scrollHeight - el.clientHeight < 70) return false;   // a few pixels of overflow should not block moving on
    return dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 2 : el.scrollTop > 2;
  }
  window.addEventListener('wheel', function (e) {
    var dir = e.deltaY > 0 ? 1 : -1;
    if (Math.abs(e.deltaY) < 8) return;
    if (canScroll(slides[cur], dir)) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target.tagName || ''))) { /* normal */ }
    e.preventDefault();
    if (!lock) show(cur + dir);
  }, { passive: false });
  var ty = null;
  window.addEventListener('touchstart', function (e) { ty = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchend', function (e) {
    if (ty === null) return;
    var dy = ty - e.changedTouches[0].clientY; ty = null;
    if (Math.abs(dy) < 60) return;
    var dir = dy > 0 ? 1 : -1;
    if (canScroll(slides[cur], dir)) return;
    if (!lock) show(cur + dir);
  }, { passive: true });
  window.addEventListener('keydown', function (e) {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (['ArrowDown', 'PageDown', ' '].indexOf(e.key) >= 0) { if (!canScroll(slides[cur], 1)) { e.preventDefault(); if (!lock) show(cur + 1); } }
    if (['ArrowUp', 'PageUp'].indexOf(e.key) >= 0) { if (!canScroll(slides[cur], -1)) { e.preventDefault(); if (!lock) show(cur - 1); } }
  });
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-slide]') : null;
    if (!t) return;
    e.preventDefault(); show(+t.getAttribute('data-slide'));
  });
  show(location.hash === '#register' ? 2 : 0, true);

  // ---- load settings from the server ----
  fetch('/api/config').then(function (r) { return r.json(); }).then(function (c) {
    cfg = c;
    document.querySelectorAll('[data-fee]').forEach(function (e) { e.textContent = c.fee; });
    if (c.closed) {
      $('closed').textContent = c.closed; $('closed').hidden = false;
      ['p1', 'p2', 'p3'].forEach(function (id) { $(id).hidden = true; });
      var st = document.querySelector('.steps'); if (st) st.hidden = true;
    }
  }).catch(function () {});

  // ---- steps ----
  function go(n) {
    ['p1', 'p2', 'p3', 'p4'].forEach(function (p, i) { $(p).hidden = (i + 1 !== n); });
    ['s1', 's2', 's3'].forEach(function (s, i) {
      $(s).className = 'stp' + ((i + 1 === n || (n === 4 && i === 2)) ? ' on' : (i + 1 < n ? ' done' : ''));
    });
    $('register').scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { go(+b.dataset.go); }; });

  document.querySelectorAll('#sz button').forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll('#sz button').forEach(function (x) { x.classList.remove('sel'); });
      b.classList.add('sel'); size = b.textContent;
    };
  });

  $('b1').onclick = function () {
    var e = $('e1');
    if (!v('fn') || !v('ln2')) { e.textContent = 'Please enter your first and last name.'; return; }
    if (v('ph').replace(/\D/g, '').length < 10) { e.textContent = 'Please enter a valid phone number.'; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('em'))) { e.textContent = 'Please enter a valid email ID.'; return; }
    if (!v('bt')) { e.textContent = 'Please choose your batch.'; return; }
    if (!size) { e.textContent = 'Please choose a jacket size.'; return; }
    e.textContent = ''; go(2);
  };

  // ---- screenshot ----
  // Phone screenshots can be big. Shrink to a ~1 MB JPEG so uploads are quick and fit the host's size limit.
  function compress(file) {
    return new Promise(function (resolve) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        var q = 0.85;
        (function attempt() {
          c.toBlob(function (bl) {
            if (bl && bl.size > 1.6 * 1024 * 1024 && q > 0.45) { q -= 0.15; attempt(); return; }
            resolve(bl ? new File([bl], 'payment.jpg', { type: 'image/jpeg' }) : file);
          }, 'image/jpeg', q);
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(u); resolve(file); };
      img.src = u;
    });
  }

  var ocrPromise = null;
  function loadScript(src) {
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function ocr(file) {
    $('rd').textContent = 'Reading your screenshot... (first time takes a few seconds)';
    ocrPromise = ocrPromise || Promise.all([loadScript('/vendor/tesseract/tesseract.min.js'), loadScript('/parse.js')]);
    return ocrPromise.then(function () {
      return Tesseract.createWorker('eng', 1, {
        workerPath: '/vendor/tesseract/worker.min.js',
        corePath: '/vendor/tesseract/',
        langPath: '/vendor/tesseract/lang',
        gzip: true,
        workerBlobURL: false
      });
    }).then(function (w) {
      return w.recognize(file).then(function (r) {
        var first = window.parsePayment(r.data.text);
        if (first.amount && first.utr && first.date) return w.terminate().then(function () { return first; });
        // Second look: bigger, black-and-white copy, read as one block of text.
        return enhance(file).then(function (blob) {
          return w.setParameters({ tessedit_pageseg_mode: '6' }).then(function () { return w.recognize(blob); });
        }).then(function (r2) {
          var second = window.parsePayment(r2.data.text);
          Object.keys(second).forEach(function (k) { if (!first[k] && second[k]) first[k] = second[k]; });
          return w.terminate().then(function () { return first; });
        }).catch(function () { return w.terminate().then(function () { return first; }); });
      });
    });
  }

  function enhance(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(2.2, 2600 / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        var x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
        var d = x.getImageData(0, 0, c.width, c.height), p = d.data, n = p.length, sum = 0, i;
        for (i = 0; i < n; i += 4) { var g = p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11; p[i] = p[i + 1] = p[i + 2] = g; sum += g; }
        var mean = sum / (n / 4), dark = mean < 110;   // dark-mode screenshots get flipped to dark-on-light
        for (i = 0; i < n; i += 4) { var v = p[i]; v = dark ? 255 - v : v; v = Math.max(0, Math.min(255, (v - 90) * 2.1 + 70)); p[i] = p[i + 1] = p[i + 2] = v; }
        x.putImageData(d, 0, 0); URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? resolve(b) : reject(); }, 'image/png');
      };
      img.onerror = function () { URL.revokeObjectURL(u); reject(); };
      img.src = u;
    });
  }

  function apply(j) {
    var found = 0;
    if (j.upiId) { $('up').value = j.upiId; found++; }
    if (j.utr) { $('tx').value = j.utr; found++; }
    if (j.date) { $('dt').value = j.date; found++; }
    if (j.transactionId) $('tid').value = j.transactionId;
    amountRead = j.amount || null;
    var chip = $('amtchip');
    if (j.amount) {
      chip.hidden = false;
      if (j.amount === cfg.fee) { chip.textContent = 'Amount matches ₹' + cfg.fee; chip.style.background = '#e8f2ea'; chip.style.color = '#245c3a'; }
      else { chip.textContent = 'Screenshot shows ₹' + j.amount + ', expected ₹' + cfg.fee; chip.style.background = '#fdeec5'; chip.style.color = '#7a5200'; }
    } else chip.hidden = true;
    $('readnote').textContent = found === 3
      ? 'We read these from your screenshot. Please check them and correct anything that is wrong.'
      : (found ? 'We could read some details. Please fill in the rest and check everything.' : 'We could not read this screenshot clearly. Please type the details below from your payment app.');
  }

  $('file').onchange = function () {
    if (!this.files.length) return;
    var original = this.files[0];
    $('e3').textContent = '';
    if (original.size > 25 * 1024 * 1024) { $('e3').textContent = 'That image is too large. Please choose a smaller screenshot.'; return; }
    $('upname').textContent = original.name;
    $('rd').textContent = 'Reading your screenshot...';
    $('rd').hidden = false; $('fields').hidden = true;
    shot = null;
    compress(original).then(function (small) {
      shot = small;
      var viaServer = cfg.vision
        ? (function () {
            var fd = new FormData(); fd.append('screenshot', small);
            return fetch('/api/extract', { method: 'POST', body: fd }).then(function (r) { return r.json(); }).catch(function () { return { engine: 'none' }; });
          })()
        : Promise.resolve({ engine: 'none' });
      return viaServer.then(function (j) {
        if (j && j.engine === 'claude') return j;
        return ocr(small);
      });
    }).then(function (j) { $('rd').hidden = true; $('fields').hidden = false; apply(j || {}); })
      .catch(function () { $('rd').hidden = true; $('fields').hidden = false; $('e3').textContent = 'We could not read the image. Please type the details below.'; });
  };

  // ---- submit ----
  $('b3').onclick = function () {
    var e = $('e3'), btn = $('b3');
    if (!shot) { e.textContent = 'Please upload your payment screenshot first.'; return; }
    if (!v('up')) { e.textContent = 'Please enter your UPI ID.'; return; }
    if (!/^\d{12}$/.test(v('tx').replace(/\s/g, ''))) { e.textContent = 'The transaction ID / UPI reference number must be 12 digits.'; return; }
    if (!v('dt')) { e.textContent = 'Please enter the payment date.'; return; }
    if (!$('ok').checked) { e.textContent = 'Please tick the box to confirm you have checked the payment details.'; return; }
    e.textContent = '';
    btn.disabled = true; btn.textContent = 'Please wait...';
    var fd = new FormData();
    fd.append('firstName', v('fn')); fd.append('lastName', v('ln2')); fd.append('phone', v('ph')); fd.append('email', v('em'));
    fd.append('batch', v('bt')); fd.append('jacket', size);
    fd.append('upiId', v('up')); fd.append('transactionId', v('tid')); fd.append('confirmed', 'yes'); fd.append('utr', v('tx').replace(/\s/g, '')); fd.append('payDate', v('dt'));
    if (amountRead) fd.append('amountRead', amountRead);
    fd.append('screenshot', shot);
    fetch('/api/register', { method: 'POST', body: fd })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        btn.disabled = false; btn.textContent = 'Submit registration';
        if (!x.ok) { e.textContent = x.j.error || 'Something went wrong. Please try again.'; return; }
        showTicket(x.j);
      })
      .catch(function () { btn.disabled = false; btn.textContent = 'Submit registration'; e.textContent = 'Could not reach the server. Please check your internet and try again.'; });
  };

  function showTicket(j) {
    var t = j.ticket;
    $('tn').textContent = t.name;
    $('tb').textContent = 'Batch ' + t.batch + ' · Jacket size ' + t.jacket;
    $('tno').textContent = 'Reference ' + t.ticketNo;
    $('mailnote').textContent = 'Thank you. Your registration is received. We will check your payment details against our bank record, and your ticket will be emailed to you once they are confirmed. Please keep this reference number and check your spam folder too.';
    go(4);
  }

  // ---- fade-in on scroll ----
  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } });
  }, { threshold: .12 }) : null;
  document.querySelectorAll('.rv').forEach(function (el) { if (io) io.observe(el); else el.classList.add('in'); });
})();
