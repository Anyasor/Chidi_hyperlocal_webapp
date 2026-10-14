/* ==========================================================================
   LocalPros · admin.js — Super Admin Verification & Dispute Operations
   Vanilla JS · no frameworks. Uses window.LP from js/core.js when present.

   Sections:
    1. Helpers + toast          2. Sidebar drawer + panel routing
    3. Profile dropdown + shortcuts
    4. Global search            5. Verification (KYC) queue + modal
    6. Dispute desk + drawer    7. Zones
    8. Payouts + commission     9. Settings
   10. Audit log + init
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var ADMIN = 'Adaeze Okonkwo';
  var ADMIN_IP = '102.89.34.11';

  /* ------------------------------------------------------------------
     1. Helpers + toast
  ------------------------------------------------------------------ */
  var toastTimer = null;
  function toast(msg, type) {
    if (window.LP && typeof window.LP.toast === 'function') {
      window.LP.toast(msg, type ? { type: type } : {});
      return;
    }
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('toast--success', type === 'success');
    el.classList.toggle('toast--error', type === 'error');
    el.hidden = false;
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () { el.hidden = true; }, 260);
    }, 3400);
  }

  function naira(n) {
    return '₦' + Math.round(n).toLocaleString('en-NG');
  }

  function clock() {
    var d = new Date();
    var p = function (v) { return String(v).padStart(2, '0'); };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  var lastFocused = null;
  function lockScroll(on) {
    document.body.classList.toggle('is-locked', Boolean(on));
  }
  function focusIn(root) {
    var el = root.querySelector('button, [href], input, select, textarea');
    if (el && typeof el.focus === 'function') el.focus();
  }

  /* ------------------------------------------------------------------
     2. Sidebar drawer + panel routing
  ------------------------------------------------------------------ */
  var side = $('#admin-side');
  var sideBackdrop = $('#side-backdrop');

  function openSide() {
    if (!side) return;
    side.classList.add('is-open');
    if (sideBackdrop) sideBackdrop.hidden = false;
    lockScroll(true);
  }
  function closeSide() {
    if (!side) return;
    side.classList.remove('is-open');
    if (sideBackdrop) sideBackdrop.hidden = true;
    lockScroll(false);
  }
  var sideOpenBtn = $('[data-side-open]');
  if (sideOpenBtn) sideOpenBtn.addEventListener('click', openSide);
  var sideCloseBtn = $('[data-side-close]');
  if (sideCloseBtn) sideCloseBtn.addEventListener('click', closeSide);
  if (sideBackdrop) sideBackdrop.addEventListener('click', closeSide);

  var navLinks = $$('[data-admin-nav]');

  function showPanel(name, opts) {
    opts = opts || {};
    var target = $('[data-panel="' + name + '"]');
    if (!target) return;

    $$('[data-panel]').forEach(function (p) {
      var on = p === target;
      p.hidden = !on;
      p.classList.toggle('is-active', on);
    });

    navLinks.forEach(function (a) {
      var on = a.getAttribute('data-admin-nav') === name && a.classList.contains('side-link');
      if (a.classList.contains('side-link')) a.classList.toggle('is-active', on);
    });

    closeProfile();
    closeSide();
    if (!opts.silent && window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', '#' + target.id); } catch (e) { /* noop */ }
    }
    if (!opts.noFocus) {
      target.focus();
      window.scrollTo(0, 0);
    }
  }

  navLinks.forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      showPanel(link.getAttribute('data-admin-nav'));
    });
  });

  /* ------------------------------------------------------------------
     3. Profile dropdown + keyboard shortcuts
  ------------------------------------------------------------------ */
  var profile = $('#profile');
  var profileBtn = $('#profile-btn');
  var profileMenu = $('#profile-menu');

  function openProfile() {
    if (!profileMenu || !profileBtn) return;
    profileMenu.hidden = false;
    profileBtn.setAttribute('aria-expanded', 'true');
  }
  function closeProfile() {
    if (!profileMenu || !profileBtn) return;
    if (profileMenu.hidden) return;
    profileMenu.hidden = true;
    profileBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleProfile() {
    if (profileMenu && profileMenu.hidden) openProfile();
    else closeProfile();
  }
  if (profileBtn) {
    profileBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleProfile();
    });
  }
  if (profile) {
    document.addEventListener('click', function (e) {
      if (profile && !profile.contains(e.target)) closeProfile();
    });
  }

  var logoutBtn = $('[data-logout]');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      closeProfile();
      toast('Signed out of Super Admin console (demo session).', 'success');
    });
  }

  document.addEventListener('keydown', function (e) {
    // "/" focuses global search
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      var si = $('#gsearch-input');
      if (si) { e.preventDefault(); si.focus(); }
      return;
    }
    if (e.key === 'Escape') {
      if ($('#kyc-modal') && !$('#kyc-modal').hidden) { closeKyc(); return; }
      if ($('#dispute-drawer') && !$('#dispute-drawer').hidden) { closeDrawer(); return; }
      if ($('#zone-modal') && !$('#zone-modal').hidden) { closeZoneModal(); return; }
      if (profileMenu && !profileMenu.hidden) { closeProfile(); profileBtn.focus(); return; }
      if (side && side.classList.contains('is-open')) closeSide();
    }
  });

  /* ------------------------------------------------------------------
     4. Global search (User ID / Booking ID / Phone)
  ------------------------------------------------------------------ */
  var SEARCH_INDEX = [
    { terms: ['usr-1042', '08035551234'], label: 'USR-1042 · Chidi Nwosu (customer)', panel: 'overview' },
    { terms: ['usr-1096'], label: 'USR-1096 · new signup, Gwarinpa', panel: 'overview' },
    { terms: ['lp-4821'], label: 'LP-4821 · booking tied to DSP-1043', panel: 'disputes', row: '[data-dispute-id="DSP-1043"]' },
    { terms: ['lp-4809'], label: 'LP-4809 · booking tied to DSP-1042', panel: 'disputes', row: '[data-dispute-id="DSP-1042"]' },
    { terms: ['lp-4796', 'lp-4782', 'lp-4771', 'lp-4754'], label: 'Booking matched in dispute desk', panel: 'disputes', row: '[data-dispute-row]' },
    { terms: ['dsp-1043'], label: 'DSP-1043 · Property Damage (Escalated)', panel: 'disputes', row: '[data-dispute-id="DSP-1043"]' },
    { terms: ['dsp-1042'], label: 'DSP-1042 · Unfinished Work', panel: 'disputes', row: '[data-dispute-id="DSP-1042"]' },
    { terms: ['dsp-1041', 'dsp-1040', 'dsp-1039', 'dsp-1038'], label: 'Incident matched in dispute desk', panel: 'disputes', row: '[data-dispute-row]' },
    { terms: ['08031234567', 'kyc-2041'], label: 'Ibrahim Sule · KYC-2041 (plumber)', panel: 'verification', row: '[data-kyc-id="KYC-2041"]' },
    { terms: ['08098765432', 'kyc-2040'], label: 'Grace Adeyemi · KYC-2040 (electrician)', panel: 'verification', row: '[data-kyc-id="KYC-2040"]' },
    { terms: ['07011223344', 'kyc-2039'], label: 'Emeka Obi · KYC-2039 (carpenter)', panel: 'verification', row: '[data-kyc-id="KYC-2039"]' },
    { terms: ['08155667788', 'kyc-2038'], label: 'Aisha Mohammed · KYC-2038 (cleaner)', panel: 'verification', row: '[data-kyc-id="KYC-2038"]' }
  ];

  var searchForm = $('#gsearch');
  if (searchForm) {
    searchForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = ($('#gsearch-input').value || '').trim().toLowerCase();
      if (!q) { toast('Enter a User ID, Booking ID or phone number.', 'error'); return; }

      var hit = null;
      for (var i = 0; i < SEARCH_INDEX.length; i++) {
        var entry = SEARCH_INDEX[i];
        for (var j = 0; j < entry.terms.length; j++) {
          var t = entry.terms[j];
          if (q === t || q.indexOf(t) === 0 || t.indexOf(q) === 0) { hit = entry; break; }
        }
        if (hit) break;
      }

      $$('.dt tbody tr').forEach(function (r) { r.classList.remove('is-flash'); });

      if (!hit) {
        toast('No match for “' + q + '” — try USR-1042, LP-4821 or 08031234567.', 'error');
        return;
      }

      showPanel(hit.panel);
      toast('Found: ' + hit.label, 'success');
      if (hit.row) {
        var row = $(hit.row);
        if (row && row.closest('[data-panel]').hidden === false) {
          row.classList.add('is-flash');
          if (typeof row.scrollIntoView === 'function') {
            try { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (err) { /* noop */ }
          }
          setTimeout(function () { row.classList.remove('is-flash'); }, 3200);
        }
      }
    });
  }

  /* ------------------------------------------------------------------
     5. Verification (KYC) queue + modal
  ------------------------------------------------------------------ */
  var KYC_DATA = {
    'KYC-2041': {
      name: 'Ibrahim Sule', trade: 'Plumbing', radius: '5 km — Wuse Zone 2',
      date: '07 Oct 2026, 08:31', docLabel: 'NIN Slip', certLabel: 'Plumbing Level II (NISS)',
      idNum: '2451 8837 4410', expiry: '— (NIN does not expire)', dob: '14 Mar 1991', state: 'FCT Abuja',
      match: ['green', 'Exact match (100%)'], liveness: ['green', 'Passed · 96%'],
      auth: 98, face: 96
    },
    'KYC-2040': {
      name: 'Grace Adeyemi', trade: 'Electrical', radius: '7 km — Maitama',
      date: '07 Oct 2026, 07:12', docLabel: 'Driver’s Licence', certLabel: 'Electrical Craft Grade II',
      idNum: 'LGS-4471902', expiry: '09 Nov 2028', dob: '02 Jul 1988', state: 'Lagos',
      match: ['amber', 'Middle name missing'], liveness: ['green', 'Passed · 94%'],
      auth: 91, face: 94
    },
    'KYC-2039': {
      name: 'Emeka Obi', trade: 'Carpentry', radius: '10 km — Gwarinpa',
      date: '06 Oct 2026, 19:48', docLabel: 'NIN Slip + Trade Cert.', certLabel: 'Carpentry & Joinery Level III',
      idNum: '3320 7745 1189', expiry: '— (NIN does not expire)', dob: '21 Dec 1985', state: 'Enugu',
      match: ['green', 'Exact match (100%)'], liveness: ['green', 'Passed · 97%'],
      auth: 99, face: 97
    },
    'KYC-2038': {
      name: 'Aisha Mohammed', trade: 'Cleaning', radius: '4 km — Garki',
      date: '06 Oct 2026, 16:05', docLabel: 'International Passport', certLabel: 'Professional Cleaning Cert.',
      idNum: 'A09837214', expiry: '18 Jun 2031', dob: '30 Apr 1994', state: 'Kaduna',
      match: ['green', 'Exact match (100%)'], liveness: ['amber', 'Retake requested once'],
      auth: 93, face: 88
    },
    'KYC-2037': {
      name: 'Musa Bello', trade: 'Appliance Repair', radius: '6 km — Wuse Zone 1',
      date: '05 Oct 2026, 11:20', docLabel: 'NIN Slip', certLabel: 'Home Appliance Repair Level II',
      idNum: '1187 6654 0092', expiry: '— (NIN does not expire)', dob: '11 Jan 1990', state: 'Kano',
      match: ['green', 'Exact match (100%)'], liveness: ['green', 'Passed · 98%'],
      auth: 99, face: 98
    },
    'KYC-2036': {
      name: 'Ngozi Eze', trade: 'Painting', radius: '8 km — Asokoro',
      date: '05 Oct 2026, 09:03', docLabel: 'Driver’s Licence', certLabel: 'Industrial Painting Level I',
      idNum: 'FKJ-8823410', expiry: '04 Feb 2030', dob: '17 Sep 1992', state: 'Abia',
      match: ['green', 'Exact match (100%)'], liveness: ['green', 'Passed · 95%'],
      auth: 96, face: 95
    },
    'KYC-2035': {
      name: 'Tunde Bakare', trade: 'Plumbing', radius: '5 km — Jabi',
      date: '04 Oct 2026, 14:44', docLabel: 'NIN Slip', certLabel: 'Plumbing Level I (NISS)',
      idNum: '7729 4410 5583', expiry: '— (NIN does not expire)', dob: '05 May 1987', state: 'Ogun',
      match: ['green', 'Exact match (100%)'], liveness: ['green', 'Passed · 93%'],
      auth: 97, face: 93
    },
    'KYC-2034': {
      name: 'Kelechi Umeh', trade: 'Electrical', radius: '5 km — Nyanya',
      date: '03 Oct 2026, 17:30', docLabel: 'NIN Slip', certLabel: 'Not provided',
      idNum: '5540 1128 7736', expiry: '— (NIN does not expire)', dob: '23 Aug 1996', state: 'Anambra',
      match: ['red', 'Surname mismatch'], liveness: ['red', 'Failed liveness (2 retries)'],
      auth: 62, face: 54
    },
    'KYC-2033': {
      name: 'Segun Alabi', trade: 'Carpentry', radius: '6 km — Lugbe',
      date: '03 Oct 2026, 10:15', docLabel: 'Voter’s Card', certLabel: 'Not provided',
      idNum: 'VIN-993002145', expiry: '—', dob: '09 Feb 1993', state: 'Osun',
      match: ['amber', 'Photo quality low'], liveness: ['amber', 'Manual review flagged'],
      auth: 71, face: 76
    }
  };

  var pendingTotal = 14;          // waiting applications platform-wide
  var activeKycId = null;
  var kycModal = $('#kyc-modal');

  function countKycRows(status) {
    return $$('[data-kyc-row]').filter(function (r) {
      return r.getAttribute('data-status') === status;
    }).length;
  }

  function syncKycCounts() {
    ['pending', 'approved', 'rejected'].forEach(function (s) {
      var el = $('[data-kyc-count="' + s + '"]');
      if (el) el.textContent = String(countKycRows(s));
    });
    var m = $('#metric-kyc');
    if (m) m.textContent = String(pendingTotal);
    var nav = $('#nav-kyc-count');
    if (nav) nav.textContent = String(pendingTotal);
    var showing = $('[data-kyc-showing]');
    if (showing) showing.textContent = String(countKycRows('pending'));
    var total = $('[data-kyc-total]');
    if (total) total.textContent = String(pendingTotal);
  }

  /* ---- tabs ---- */
  var activeKycTab = 'pending';
  function applyKycTab(status) {
    activeKycTab = status;
    $$('[data-kyc-tab]').forEach(function (t) {
      var on = t.getAttribute('data-kyc-tab') === status;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    var visible = 0;
    $$('[data-kyc-row]').forEach(function (row) {
      var on = row.getAttribute('data-status') === status;
      row.hidden = !on;
      if (on) visible++;
    });
    var empty = $('[data-kyc-empty]');
    if (empty) empty.hidden = visible > 0;
    syncKycCounts();
  }
  $$('[data-kyc-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () { applyKycTab(tab.getAttribute('data-kyc-tab')); });
  });

  /* ---- modal ---- */
  function setPill(el, kind, text) {
    if (!el) return;
    el.className = 'pill pill--' + kind;
    el.textContent = text;
  }

  function openKyc(id) {
    var data = KYC_DATA[id];
    var row = $('[data-kyc-id="' + id + '"]');
    if (!data || !row || !kycModal) return;

    activeKycId = id;
    lastFocused = document.activeElement;

    $('#kyc-modal-id').textContent = id;
    $('#kyc-modal-title').textContent = data.name;
    $('#kyc-modal-trade').textContent = data.trade;
    $('#kyc-modal-radius').textContent = data.radius;
    $('#kyc-modal-date').textContent = data.date;

    $('#kyc-doc-idnum').textContent = data.idNum;
    $('#kyc-doc-idlabel').textContent = data.docLabel;
    $('#kyc-doc-certlabel').textContent = data.certLabel;

    $('#ext-idnum').textContent = data.idNum;
    $('#ext-expiry').textContent = data.expiry;
    $('#ext-dob').textContent = data.dob;
    $('#ext-state').textContent = data.state;
    setPill($('#ext-match'), data.match[0], data.match[1]);
    setPill($('#ext-liveness'), data.liveness[0], data.liveness[1]);

    $('#score-auth').textContent = data.auth + '%';
    $('#score-auth-bar').style.width = data.auth + '%';
    $('#score-auth-bar').classList.toggle('is-warn', data.auth < 85);
    $('#score-face').textContent = data.face + '%';
    $('#score-face-bar').style.width = data.face + '%';
    $('#score-face-bar').classList.toggle('is-warn', data.face < 85);

    // reset action sub-panels
    $('#kyc-reupload-box').hidden = true;
    $('#kyc-reject-box').hidden = true;
    $('#kyc-reupload-error').hidden = true;
    $('#kyc-reject-error').hidden = true;
    $('#kyc-reupload-reason').value = '';
    $('#kyc-reject-note').value = '';

    // approved / rejected rows are read-only
    var status = row.getAttribute('data-status');
    $$('[data-kyc-action]').forEach(function (b) { b.disabled = status !== 'pending'; });
    $('#kyc-foot-meta').innerHTML = status === 'pending'
      ? 'Reviewing as <strong>' + ADMIN + '</strong> · action will be audit-logged'
      : 'Application already <strong>' + status + '</strong> · read-only view';

    kycModal.hidden = false;
    lockScroll(true);
    focusIn(kycModal);
  }

  function closeKyc() {
    if (!kycModal || kycModal.hidden) return;
    kycModal.hidden = true;
    activeKycId = null;
    lockScroll(false);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }
  $$('[data-modal-close]').forEach(function (el) { el.addEventListener('click', closeKyc); });

  $$('[data-kyc-open]').forEach(function (btn) {
    btn.addEventListener('click', function () { openKyc(btn.getAttribute('data-kyc-open')); });
  });

  function moveKycRow(id, nextStatus, pillKind, pillText) {
    var row = $('[data-kyc-id="' + id + '"]');
    if (!row) return;
    row.setAttribute('data-status', nextStatus);
    var statusCell = row.children[5];
    if (statusCell) setPill(statusCell.querySelector('.pill'), pillKind, pillText);
    var actionCell = row.children[6];
    if (actionCell) {
      var b = actionCell.querySelector('button');
      if (b) {
        b.className = 'btn btn-ghost btn-xs';
        b.textContent = 'View';
      }
    }
    applyKycTab(activeKycTab);
  }

  function kycAction(action) {
    if (!activeKycId) return;
    var id = activeKycId;
    var data = KYC_DATA[id];

    if (action === 'approve') {
      pendingTotal = Math.max(0, pendingTotal - 1);
      moveKycRow(id, 'approved', 'green', 'Approved');
      logAudit('Approved KYC & granted verified badge', id);
      closeKyc();
      toast(data.name + ' approved — verified badge granted.', 'success');
      return;
    }

    if (action === 'reupload') {
      var box = $('#kyc-reupload-box');
      if (box.hidden) {
        box.hidden = false;
        $('#kyc-reupload-reason').focus();
        return;
      }
      var reason = $('#kyc-reupload-reason').value;
      if (!reason) {
        $('#kyc-reupload-error').hidden = false;
        $('#kyc-reupload-reason').classList.add('is-invalid');
        toast('Select a reason before requesting re-upload.', 'error');
        return;
      }
      logAudit('Requested document re-upload — ' + reason, id);
      closeKyc();
      toast('Re-upload requested from ' + data.name + ': ' + reason, 'success');
      return;
    }

    if (action === 'reject') {
      var rbox = $('#kyc-reject-box');
      if (rbox.hidden) {
        rbox.hidden = false;
        $('#kyc-reject-note').focus();
        return;
      }
      var note = $('#kyc-reject-note').value.trim();
      if (note.length < 10) {
        $('#kyc-reject-error').hidden = false;
        $('#kyc-reject-note').classList.add('is-invalid');
        toast('A reason note (min 10 chars) is required to reject.', 'error');
        return;
      }
      pendingTotal = Math.max(0, pendingTotal - 1);
      moveKycRow(id, 'rejected', 'red', 'Rejected');
      logAudit('Rejected application — ' + note.slice(0, 60), id);
      closeKyc();
      toast(data.name + '’s application rejected.', 'success');
    }
  }
  $$('[data-kyc-action]').forEach(function (btn) {
    btn.addEventListener('click', function () { kycAction(btn.getAttribute('data-kyc-action')); });
  });

  var loadMore = $('[data-load-more]');
  if (loadMore) {
    loadMore.addEventListener('click', function () {
      toast('All visible pending applications are loaded (demo dataset).');
    });
  }

  /* ------------------------------------------------------------------
     6. Dispute desk + drawer
  ------------------------------------------------------------------ */
  var DISPUTE_DATA = {
    'DSP-1043': {
      title: 'Property Damage — AC unit scratched',
      sub: 'LP-4821 · Appliance Repair · Chidi Nwosu vs Musa Bello',
      escrow: 24000,
      timeline: [
        ['06 Oct · 08:12', 'Booking <strong>LP-4821</strong> created by Chidi Nwosu', ''],
        ['06 Oct · 08:41', 'Provider <strong>Musa Bello</strong> arrived on site (11 min early)', 'is-done'],
        ['06 Oct · 09:37', 'Job marked <strong>Completed</strong> · escrow funded ₦24,000', 'is-done'],
        ['06 Oct · 10:05', 'Customer reported <strong>property damage</strong> — wall unit scratched', 'is-alert'],
        ['06 Oct · 14:20', 'Auto-escalated to super admin after 2 failed mediations', 'is-alert']
      ],
      chat: [
        ['c', 'The AC unit was fine before he started. There’s a deep scratch on the panel.', 'Chidi · 10:07'],
        ['flag', 'Message flagged by safety filter', ''],
        ['p', 'I protected the unit. The scratch was already there when I arrived — see arrival photos.', 'Musa · 10:14'],
        ['c', 'I want a full refund, the unit cost ₦120,000 to buy.', 'Chidi · 10:19'],
        ['p', 'Happy to settle for a repair cost. I have photos from 08:41.', 'Musa · 10:26']
      ]
    },
    'DSP-1042': {
      title: 'Unfinished Work — piping re-run',
      sub: 'LP-4809 · Plumbing · Amina Yusuf vs Tunde Bakare',
      escrow: 15500,
      timeline: [
        ['06 Oct · 09:05', 'Booking <strong>LP-4809</strong> created by Amina Yusuf', ''],
        ['06 Oct · 09:52', 'Provider arrived · 25 min late', 'is-alert'],
        ['06 Oct · 11:30', 'Provider marked <strong>Completed</strong>', 'is-done'],
        ['06 Oct · 12:02', 'Customer reported <strong>unfinished work</strong> — 2 of 5 joints re-run', 'is-alert'],
        ['06 Oct · 15:44', 'Escalated after provider no-showed the callback', 'is-alert']
      ],
      chat: [
        ['c', 'Only two joints were replaced. The others are still leaking.', 'Amina · 12:04'],
        ['p', 'I ran out of fittings, coming back tomorrow morning.', 'Tunde · 12:22'],
        ['c', 'You didn’t come back. I’ve escalated this.', 'Amina · 09:10'],
        ['flag', 'Provider stopped responding after 14:02', '']
      ]
    },
    'DSP-1041': {
      title: 'No-Show — kitchen cabinet install',
      sub: 'LP-4796 · Carpentry · Bola Martins vs Kelechi Umeh',
      escrow: 9000,
      timeline: [
        ['05 Oct · 07:40', 'Booking <strong>LP-4796</strong> created by Bola Martins', ''],
        ['05 Oct · 10:00', 'Slot start — provider did not arrive', 'is-alert'],
        ['05 Oct · 10:35', 'Customer contacted support · no response from provider', 'is-alert'],
        ['05 Oct · 11:12', 'Job auto-cancelled as <strong>No-Show</strong>', 'is-done'],
        ['05 Oct · 16:00', 'Escalated — customer requesting cancellation fee refund', 'is-alert']
      ],
      chat: [
        ['c', 'Hello? It’s 10:20 and nobody is here.', 'Bola · 10:21'],
        ['c', 'I took the day off work for this.', 'Bola · 10:34'],
        ['flag', 'No provider response in thread', '']
      ]
    },
    'DSP-1040': {
      title: 'Non-Payment — balance after service',
      sub: 'LP-4782 · Cleaning · Zainab Aliyu vs Aisha Mohammed',
      escrow: 12000,
      timeline: [
        ['05 Oct · 13:15', 'Booking <strong>LP-4782</strong> created by Zainab Aliyu', ''],
        ['05 Oct · 14:02', 'Provider arrived · job started', 'is-done'],
        ['05 Oct · 16:40', 'Job completed · escrow funded ₦12,000', 'is-done'],
        ['05 Oct · 18:05', 'Provider reports customer requesting extra unpaid work', 'is-alert']
      ],
      chat: [
        ['p', 'The service included 3 rooms but she asked for the garage too.', 'Aisha · 16:52'],
        ['c', 'That wasn’t agreed. I’m not paying more than the quote.', 'Zainab · 17:04'],
        ['flag', 'Payment terms disputed in thread', '']
      ]
    },
    'DSP-1039': {
      title: 'Unfinished Work — wiring fault persists',
      sub: 'LP-4771 · Electrical · Ifeanyi Duru vs Grace Adeyemi',
      escrow: 21500,
      timeline: [
        ['04 Oct · 11:00', 'Booking <strong>LP-4771</strong> created by Ifeanyi Duru', ''],
        ['04 Oct · 11:48', 'Provider arrived · began fault tracing', 'is-done'],
        ['04 Oct · 13:20', 'Job marked <strong>Completed</strong> · escrow funded ₦21,500', 'is-done'],
        ['04 Oct · 20:31', 'Customer reports same fault returns under load', 'is-alert'],
        ['05 Oct · 08:15', 'Under review — awaiting provider response', '']
      ],
      chat: [
        ['c', 'The trip happened again last night with the cooker on.', 'Ifeanyi · 20:33'],
        ['p', 'Send me a video of the distribution board when it trips.', 'Grace · 08:02']
      ]
    },
    'DSP-1038': {
      title: 'Property Damage — painted floor scuff',
      sub: 'LP-4754 · Painting · Sarah Danjuma vs Ngozi Eze',
      escrow: 18500,
      timeline: [
        ['04 Oct · 09:00', 'Booking <strong>LP-4754</strong> created by Sarah Danjuma', ''],
        ['04 Oct · 09:35', 'Provider arrived · prep completed', 'is-done'],
        ['04 Oct · 15:10', 'Job completed · escrow funded ₦18,500', 'is-done'],
        ['04 Oct · 17:40', 'Customer reported scuffed tiles', 'is-alert'],
        ['05 Oct · 10:25', '<strong>Resolved</strong> — 40% refunded from escrow, 60% released', 'is-done']
      ],
      chat: [
        ['c', 'Tile scuff near the balcony door.', 'Sarah · 17:42'],
        ['p', 'Apologies — dropping sheets were used, sending cleaning crew.', 'Ngozi · 18:10'],
        ['flag', 'Settled off-thread at 40/60 split', '']
      ]
    }
  };

  var drawer = $('#dispute-drawer');
  var activeDispute = null;

  function renderTimeline(rows) {
    var ol = $('#dsp-timeline');
    ol.innerHTML = '';
    rows.forEach(function (r) {
      var li = document.createElement('li');
      if (r[2]) li.className = r[2];
      li.innerHTML = '<strong>' + r[1] + '</strong><span class="timeline__time">' + r[0] + '</span>';
      ol.appendChild(li);
    });
  }

  function renderChat(msgs) {
    var box = $('#dsp-chat');
    box.innerHTML = '';
    msgs.forEach(function (m) {
      var div = document.createElement('div');
      if (m[0] === 'flag') {
        div.className = 'chat__flag';
        div.textContent = m[1];
      } else {
        div.className = 'chat__msg chat__msg--' + m[0];
        div.innerHTML = m[1] + '<span class="chat__meta">' + m[2] + '</span>';
      }
      box.appendChild(div);
    });
  }

  function statusPillFor(status) {
    if (status === 'resolved') return ['green', 'Resolved'];
    if (status === 'escalated') return ['red', 'Escalated'];
    return ['amber', 'Under Review'];
  }

  function syncDisputeCounts() {
    var escalated = $$('[data-dispute-row]').filter(function (r) {
      return r.getAttribute('data-status') === 'escalated';
    }).length;
    var open = $$('[data-dispute-row]').filter(function (r) {
      return r.getAttribute('data-status') !== 'resolved';
    }).length;
    var set = function (sel, v) { var el = $(sel); if (el) el.textContent = String(v); };
    set('#metric-disputes', escalated);
    set('#metric-disputes-open', open);
    set('#critical-count', escalated);
    set('#nav-dispute-count', open);
  }

  function openDrawer(id) {
    var data = DISPUTE_DATA[id];
    var row = $('[data-dispute-id="' + id + '"]');
    if (!data || !row || !drawer) return;

    activeDispute = id;
    lastFocused = document.activeElement;

    $('#dsp-id').textContent = id;
    $('#dispute-drawer-title').textContent = data.title;
    $('#dsp-sub').textContent = data.sub;
    $('#dsp-escrow').textContent = naira(data.escrow);
    $('#dsp-fee').textContent = naira(data.escrow * 0.05);
    $('#split-escrow-ref').textContent = naira(data.escrow);

    renderTimeline(data.timeline);
    renderChat(data.chat);

    var status = row.getAttribute('data-status');
    var pill = statusPillFor(status);
    setPill($('#dsp-status-pill'), pill[0], pill[1]);

    var resolved = status === 'resolved';
    var statePill = $('#dsp-escrow-state');
    if (resolved) setPill(statePill, 'green', 'Settled · 40% refunded');
    else setPill(statePill, 'amber', 'Held in escrow');

    $('#dsp-note').value = '';
    $('#dsp-note').classList.remove('is-invalid');
    $('#dsp-note-error').hidden = true;
    $('#split-box').hidden = true;
    $('#split-amount').value = '';
    $('#split-error').hidden = true;
    $$('[data-escrow]').forEach(function (b) { b.disabled = resolved; });

    drawer.hidden = false;
    lockScroll(true);
    focusIn(drawer);
  }

  function closeDrawer() {
    if (!drawer || drawer.hidden) return;
    drawer.hidden = true;
    activeDispute = null;
    lockScroll(false);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }
  $$('[data-drawer-close]').forEach(function (el) { el.addEventListener('click', closeDrawer); });
  $$('[data-dispute-open]').forEach(function (btn) {
    btn.addEventListener('click', function () { openDrawer(btn.getAttribute('data-dispute-open')); });
  });

  function noteOk() {
    var note = $('#dsp-note');
    var ok = note.value.trim().length >= 10;
    $('#dsp-note-error').hidden = ok;
    note.classList.toggle('is-invalid', !ok);
    if (!ok) {
      note.focus();
      toast('Resolution note is mandatory before any escrow override.', 'error');
    }
    return ok;
  }

  function resolveDispute(id, outcomeText, escrowLabel) {
    var row = $('[data-dispute-id="' + id + '"]');
    if (!row) return;
    row.setAttribute('data-status', 'resolved');
    var statusCell = row.children[6];
    if (statusCell) setPill(statusCell.querySelector('.pill'), 'green', 'Resolved');
    var actionCell = row.children[7];
    if (actionCell) {
      var b = actionCell.querySelector('button');
      if (b) { b.className = 'btn btn-ghost btn-xs'; b.textContent = 'View'; }
    }
    setPill($('#dsp-status-pill'), 'green', 'Resolved');
    setPill($('#dsp-escrow-state'), 'green', escrowLabel);
    $$('[data-escrow]').forEach(function (b) { b.disabled = true; });
    syncDisputeCounts();

    var data = DISPUTE_DATA[id];
    if (data) data.timeline.push([new Date().toDateString().slice(0, 10), outcomeText, 'is-done']);

    logAudit(outcomeText.split('—')[0].trim(), id);
    toast(outcomeText, 'success');
    closeDrawer();
  }

  $$('[data-escrow]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!activeDispute) return;
      var kind = btn.getAttribute('data-escrow');
      var data = DISPUTE_DATA[activeDispute];
      var id = activeDispute;

      if (kind === 'split') {
        if (!noteOk()) return;
        var box = $('#split-box');
        box.hidden = !box.hidden;
        if (!box.hidden) $('#split-amount').focus();
        return;
      }

      if (!noteOk()) return;

      if (kind === 'refund') {
        resolveDispute(id, 'Issued 100% full refund to customer — ' + naira(data.escrow), 'Refunded 100% to customer');
      } else if (kind === 'release') {
        resolveDispute(id, 'Released payout to provider — ' + naira(data.escrow), 'Released to provider');
      } else if (kind === 'split-confirm') {
        var amount = Number($('#split-amount').value);
        if (!amount || amount < 1 || amount > data.escrow) {
          $('#split-error').hidden = false;
          $('#split-amount').classList.add('is-invalid');
          toast('Enter an amount between ₦1 and ' + naira(data.escrow) + '.', 'error');
          return;
        }
        var toProvider = data.escrow - amount;
        resolveDispute(
          id,
          'Partial split applied — refunded ' + naira(amount) + ', released ' + naira(toProvider),
          naira(amount) + ' refunded'
        );
      }
    });
  });

  /* ------------------------------------------------------------------
     7. Zones
  ------------------------------------------------------------------ */
  $$('[data-zone-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var on = !btn.classList.contains('is-on');
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', String(on));
      btn.querySelector('.switch__text').textContent = on ? 'Active' : 'Paused';
      var zone = btn.closest('[data-zone-row]').getAttribute('data-zone');
      logAudit((on ? 'Activated' : 'Paused') + ' zone', zone);
      toast('Zone ' + zone + ' ' + (on ? 'activated' : 'paused') + '.', on ? 'success' : undefined);
    });
  });

  $$('[data-zone-expand]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var row = btn.closest('[data-zone-row]');
      var span = row.querySelector('[data-zone-radius]');
      var next = Math.min(30, Number(span.textContent) + 1);
      if (next === Number(span.textContent)) {
        toast('Maximum geo-fence radius is 30 km.', 'error');
        return;
      }
      span.textContent = String(next);
      var zone = row.getAttribute('data-zone');
      logAudit('Expanded zone radius → ' + next + ' km', zone);
      toast('Radius for ' + zone + ' expanded to ' + next + ' km.', 'success');
    });
  });

  var zoneModal = $('#zone-modal');
  function openZoneModal() {
    if (!zoneModal) return;
    lastFocused = document.activeElement;
    zoneModal.hidden = false;
    lockScroll(true);
    focusIn(zoneModal);
  }
  function closeZoneModal() {
    if (!zoneModal || zoneModal.hidden) return;
    zoneModal.hidden = true;
    $('#zone-form').reset();
    $('#zone-form-error').hidden = true;
    lockScroll(false);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }
  var zoneAddBtn = $('[data-zone-add]');
  if (zoneAddBtn) zoneAddBtn.addEventListener('click', openZoneModal);
  $$('[data-zone-close]').forEach(function (el) { el.addEventListener('click', closeZoneModal); });

  var zoneForm = $('#zone-form');
  if (zoneForm) {
    zoneForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#zone-name').value.trim();
      var pin = $('#zone-pincode').value.trim();
      var radius = Number($('#zone-radius').value) || 5;
      var demand = $('#zone-demand').value;
      if (!name || !pin) {
        $('#zone-form-error').hidden = false;
        toast('Zone name and pincode are required.', 'error');
        return;
      }
      var kind = demand === 'High' || demand === 'Supply Deficit' ? 'red' : 'amber';
      var tbody = $('#zone-table tbody');
      var tr = document.createElement('tr');
      tr.setAttribute('data-zone-row', '');
      tr.setAttribute('data-zone', name);
      tr.innerHTML =
        '<td data-label="Zone"><strong></strong><span class="sub"></span></td>' +
        '<td data-label="Providers">0</td>' +
        '<td data-label="Demand"><span class="pill pill--' + kind + '"></span></td>' +
        '<td data-label="Radius" class="mono"><span data-zone-radius>' + radius + '</span> km</td>' +
        '<td data-label="Status"><button class="switch is-on" type="button" role="switch" aria-checked="true" data-zone-toggle>' +
        '<span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>' +
        '<span class="switch__text">Active</span></button></td>' +
        '<td class="dt__actions"><button class="btn btn-ghost btn-xs" type="button" data-zone-expand>+ Radius</button></td>';
      tr.children[0].querySelector('strong').textContent = name;
      tr.children[0].querySelector('.sub').textContent = 'FCT · pincodes ' + pin;
      tr.children[2].querySelector('.pill').textContent = demand;
      tbody.appendChild(tr);

      tr.querySelector('[data-zone-toggle]').addEventListener('click', function () {
        var b = this;
        var on = !b.classList.contains('is-on');
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', String(on));
        b.querySelector('.switch__text').textContent = on ? 'Active' : 'Paused';
        toast('Zone ' + name + ' ' + (on ? 'activated' : 'paused') + '.', on ? 'success' : undefined);
      });
      tr.querySelector('[data-zone-expand]').addEventListener('click', function () {
        var span = tr.querySelector('[data-zone-radius]');
        span.textContent = String(Math.min(30, Number(span.textContent) + 1));
        toast('Radius for ' + name + ' expanded to ' + span.textContent + ' km.', 'success');
      });

      logAudit('Created zone (' + radius + ' km, pincode ' + pin + ')', name);
      closeZoneModal();
      toast('Zone ' + name + ' activated with a ' + radius + ' km fence.', 'success');
    });
  }

  /* ------------------------------------------------------------------
     8. Payouts + commission
  ------------------------------------------------------------------ */
  function syncPayouts() {
    var pending = 0;
    var batches = 0;
    $$('[data-payout-row]').forEach(function (row) {
      if (row.getAttribute('data-payout-status') === 'released') return;
      if (row.querySelector('[data-payout-release]') === null) return;
      pending += Number(row.getAttribute('data-amount')) || 0;
      batches++;
    });
    var total = $('#payout-pending-total');
    if (total) total.textContent = naira(pending);
    var count = $('#payout-pending-count');
    if (count) count.textContent = batches + (batches === 1 ? ' batch' : ' batches');
  }

  var releasedToday = 0;
  $$('[data-payout-release]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var row = btn.closest('[data-payout-row]');
      var amount = Number(row.getAttribute('data-amount'));
      var name = row.children[0].querySelector('strong').textContent;

      row.setAttribute('data-payout-status', 'released');
      var pill = row.querySelector('.pill');
      setPill(pill, 'green', 'Released');
      var actions = row.querySelector('.dt__actions');
      actions.innerHTML = '<span class="muted-text">Settled</span>';

      releasedToday += amount;
      var rel = $('#payout-released-total');
      if (rel) rel.textContent = naira(releasedToday);

      syncPayouts();
      logAudit('Released payout batch ' + naira(amount), name);
      toast('Payout of ' + naira(amount) + ' released to ' + name + '.', 'success');
    });
  });

  var commissionForm = $('#commission-form');
  if (commissionForm) {
    commissionForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var rate = Number($('#commission-rate').value);
      if (isNaN(rate) || rate < 0 || rate > 30) {
        toast('Commission must be between 0% and 30%.', 'error');
        return;
      }
      $('#commission-current').textContent = rate + '%';
      $('#commission-example').textContent = naira(100000 * (1 - rate / 100));
      logAudit('Updated platform commission rate', rate + '%');
      toast('Commission settings saved — new rate ' + rate + '%.', 'success');
    });
    $('#commission-rate').addEventListener('input', function () {
      var rate = Number(this.value);
      if (!isNaN(rate) && rate >= 0 && rate <= 30) {
        $('#commission-example').textContent = naira(100000 * (1 - rate / 100));
      }
    });
  }

  /* ------------------------------------------------------------------
     9. Settings
  ------------------------------------------------------------------ */
  $$('[data-setting-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var on = !btn.classList.contains('is-on');
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', String(on));
      btn.querySelector('.switch__text').textContent = on ? 'On' : 'Off';
      var label = btn.getAttribute('data-setting-toggle');
      logAudit((on ? 'Enabled' : 'Disabled') + ' setting', label);
      toast(label + ': ' + (on ? 'enabled' : 'disabled') + '.', on ? 'success' : undefined);
    });
  });

  var settingsForm = $('#settings-form');
  if (settingsForm) {
    settingsForm.addEventListener('submit', function (e) {
      e.preventDefault();
      logAudit('Saved system settings', 'Configuration');
      toast('System settings saved and audit-logged.', 'success');
    });
  }

  /* ------------------------------------------------------------------
     10. Audit log + generic actions + init
  ------------------------------------------------------------------ */
  function logAudit(action, target) {
    var tbody = $('#audit-rows');
    if (!tbody) return;
    var tr = document.createElement('tr');
    var d = new Date();
    var p = function (v) { return String(v).padStart(2, '0'); };
    var stamp = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    tr.innerHTML =
      '<td class="mono"></td><td></td><td></td><td class="mono"></td><td class="mono"></td>';
    tr.children[0].textContent = stamp;
    tr.children[1].textContent = ADMIN;
    tr.children[2].textContent = action;
    tr.children[3].textContent = target;
    tr.children[4].textContent = ADMIN_IP;
    tbody.insertBefore(tr, tbody.firstChild);
  }

  $$('[data-export]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      toast('Export queued — CSV will land in your admin inbox.', 'success');
    });
  });

  var refreshBtn = $('[data-refresh]');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      refreshBtn.disabled = true;
      var original = refreshBtn.textContent;
      refreshBtn.textContent = 'Refreshing…';
      setTimeout(function () {
        refreshBtn.disabled = false;
        refreshBtn.textContent = original;
        toast('Platform metrics refreshed at ' + clock() + '.', 'success');
      }, 700);
    });
  }

  // deep-link on load (#admin-…)
  function initRoute() {
    var hash = (window.location.hash || '').replace('#', '');
    if (hash && $('[data-panel="' + hash.replace('admin-', '') + '"]')) {
      showPanel(hash.replace('admin-', ''), { silent: true, noFocus: true });
      return;
    }
    if (hash.indexOf('admin-') === 0 && $('#' + hash)) {
      var panel = $('#' + hash).getAttribute('data-panel');
      showPanel(panel, { silent: true, noFocus: true });
      return;
    }
    showPanel('overview', { silent: true, noFocus: true });
  }

  applyKycTab('pending');
  syncKycCounts();
  syncDisputeCounts();
  syncPayouts();
  initRoute();
})();
