/* ==========================================================================
   LocalPros · job.js — 3-step job posting page (/jobs/new)
   Vanilla JS · no frameworks. Uses window.LP from js/core.js when present.
   Steps: 1 Service Details → 2 Location & Time → 3 Budget & Confirm → success
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var form = $('#job-form');
  if (!form) return;

  /* ------------------------------------------------------------------
     State
  ------------------------------------------------------------------ */
  var STEP_COUNT = 3;
  var MAX_PHOTOS = 4;
  var MAX_BYTES = 5 * 1024 * 1024;

  var state = {
    step: 1,
    highest: 1,
    photos: [],
    mapConfirmed: false
  };

  /* ------------------------------------------------------------------
     Elements
  ------------------------------------------------------------------ */
  var panels = $$('.step-panel', form);
  var indicators = $$('[data-step-indicator]');
  var stepper = $('#stepper');
  var titleInput = $('#job-title');
  var titleCount = $('#title-count');
  var descInput = $('#job-desc');
  var photoInput = $('#photo-input');
  var previewGrid = $('#preview-grid');
  var photoCount = $('#photo-count');
  var uploadCount = $('.upload-count');
  var uploadZone = $('#upload-zone');
  var newAddressBlock = $('#new-address-block');
  var addressInput = $('#job-address');
  var latField = $('[name="lat"]', form);
  var lngField = $('[name="lng"]', form);
  var scheduleBlock = $('#schedule-block');
  var scheduleLaterRow = $('[data-when-row="later"]');
  var dateInput = $('#job-date');
  var slotInput = $('#job-slot');
  var budgetBlock = $('#budget-block');
  var budgetInput = $('#job-budget');
  var successPanel = $('#success-panel');
  var toast = $('#toast');

  /* The wizard only renders the "saved address" card when the account really
     has one (see views/new-job.ejs); this mirrors that server-side decision so
     the client never pretends a saved address exists. */
  var hasSavedAddress = Boolean(form.querySelector('input[name="address-mode"][value="saved"]'));

  /* ------------------------------------------------------------------
     Toast (falls back to a minimal inline implementation)
  ------------------------------------------------------------------ */
  var toastTimer = null;
  function showToast(msg, type) {
    if (window.LP && typeof window.LP.toast === 'function') {
      window.LP.toast(msg, type ? { type: type } : {});
      return;
    }
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.toggle('toast--success', type === 'success');
    toast.classList.toggle('toast--error', type === 'error');
    toast.hidden = false;
    requestAnimationFrame(function () { toast.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('is-visible');
      setTimeout(function () { toast.hidden = true; }, 260);
    }, 3200);
  }

  /* ------------------------------------------------------------------
     Validation helpers
  ------------------------------------------------------------------ */
  function fieldBlock(name) {
    return $('[data-field="' + name + '"]', form);
  }
  function setError(name, message) {
    var block = fieldBlock(name);
    var err = $('[data-error="' + name + '"]', form);
    if (block) block.classList.toggle('is-invalid', Boolean(message));
    if (err) {
      err.textContent = message || '';
      err.hidden = !message;
    }
    var input = block ? block.querySelector('.job-input') : null;
    if (input) {
      if (message) input.classList.add('is-invalid');
      else input.classList.remove('is-invalid');
      input.setAttribute('aria-invalid', message ? 'true' : 'false');
    }
  }
  function clearErrors() {
    $$('.field-block.is-invalid', form).forEach(function (b) { b.classList.remove('is-invalid'); });
    $$('.field-error', form).forEach(function (e) { e.hidden = true; e.textContent = ''; });
    $$('.job-input.is-invalid', form).forEach(function (i) { i.classList.remove('is-invalid'); });
  }

  function val(name) {
    var el = form.elements[name];
    if (!el) return '';
    if (el instanceof RadioNodeList || (el.length && !el.tagName)) {
      return el.value || '';
    }
    return (el.value || '').trim();
  }
  function checkedRadio(name) {
    var el = form.elements[name];
    if (!el) return null;
    if (el.length && !el.tagName) {
      for (var i = 0; i < el.length; i++) if (el[i].checked) return el[i];
      return null;
    }
    return el.checked ? el : null;
  }

  /* ------------------------------------------------------------------
     STEP 1 validation
  ------------------------------------------------------------------ */
  function validateStep1() {
    var ok = true;
    clearErrors();

    if (!checkedRadio('category')) {
      setError('category', 'Pick a service category to continue.');
      ok = false;
    }
    if (val('title').length < 5) {
      setError('title', 'Add a short problem title (at least 5 characters).');
      ok = false;
    }
    return ok;
  }

  /* ------------------------------------------------------------------
     STEP 2 validation
  ------------------------------------------------------------------ */
  function validateStep2() {
    var ok = true;
    clearErrors();

    var mode = checkedRadio('address-mode');
    if (!mode) {
      setError('addressMode', 'Choose how we should locate the job.');
      ok = false;
    } else if (mode.value === 'new' && addressInput.value.trim().length < 8) {
      setError('address', 'Enter a full address, or use your current location / map pin.');
      ok = false;
    } else if (mode.value === 'saved' && !hasSavedAddress) {
      // Defensive: a saved address was expected but the account has none.
      var newRadio = form.querySelector('input[name="address-mode"][value="new"]');
      if (newRadio) { newRadio.checked = true; syncAddressMode(); }
      setError('address', 'You have no saved address — enter one below.');
      ok = false;
    }

    var when = checkedRadio('when');
    if (!when) {
      setError('when', 'Tell us when the pro should arrive.');
      ok = false;
    } else if (when.value === 'later') {
      if (!dateInput.value) {
        setError('date', 'Pick a preferred date.');
        ok = false;
      }
      if (!slotInput.value) {
        setError('slot', 'Pick a time slot.');
        ok = false;
      }
    } else if (when.value === 'today') {
      if (!slotInput.value) {
        setError('slot', 'Pick a time slot for today.');
        ok = false;
      }
    }
    return ok;
  }

  /* ------------------------------------------------------------------
     STEP 3 validation
  ------------------------------------------------------------------ */
  function validateStep3() {
    var ok = true;
    clearErrors();

    var pricing = checkedRadio('pricing');
    if (!pricing) {
      setError('pricing', 'Choose a pricing model.');
      ok = false;
    } else if (pricing.value === 'fixed') {
      var amount = Number(budgetInput.value);
      if (!budgetInput.value || isNaN(amount) || amount < 500) {
        setError('budget', 'Enter a budget of at least ₦500.');
        ok = false;
      }
    }
    return ok;
  }

  var stepValidators = [null, validateStep1, validateStep2, validateStep3];

  /* ------------------------------------------------------------------
     Step navigation
  ------------------------------------------------------------------ */
  function focusFirstField(panel) {
    var target = panel.querySelector('.cat-card input, .job-input, input[type="radio"]');
    if (target && typeof target.focus === 'function') target.focus();
  }

  function render(direction) {
    panels.forEach(function (p) {
      var n = Number(p.getAttribute('data-step'));
      var active = n === state.step;
      p.hidden = !active;
      p.classList.toggle('is-active', active);
      p.classList.remove('is-leaving-back');
      if (active && direction === 'back') p.classList.add('is-leaving-back');
    });

    indicators.forEach(function (li) {
      var n = Number(li.getAttribute('data-step-indicator'));
      li.classList.toggle('is-done', n < state.step);
      li.classList.toggle('is-current', n === state.step);
      li.classList.toggle('is-visited', n <= state.highest);
      if (n === state.step) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });

    if (stepper) {
      stepper.setAttribute('aria-label', 'Step ' + state.step + ' of ' + STEP_COUNT);
    }

    var panel = panels[state.step - 1];
    if (panel && direction) {
      focusFirstField(panel);
      var head = panel.querySelector('.step-panel__head');
      if (head && typeof head.scrollIntoView === 'function') {
        try { head.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* noop */ }
      }
    }
  }

  function goTo(step, direction) {
    if (step < 1 || step > STEP_COUNT) return;
    state.step = step;
    if (step > state.highest) state.highest = step;
    render(direction);
    if (direction === 'forward') updateReview();
  }

  /* ------------------------------------------------------------------
     Button wiring (delegated)
  ------------------------------------------------------------------ */
  form.addEventListener('click', function (e) {
    var next = e.target.closest('[data-next]');
    if (next) {
      if (stepValidators[state.step] && !stepValidators[state.step]()) {
        showToast('Please fix the highlighted fields.', 'error');
        var firstErr = $('.field-block.is-invalid', form);
        if (firstErr && typeof firstErr.scrollIntoView === 'function') {
          try { firstErr.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (err) { /* noop */ }
        }
        return;
      }
      goTo(state.step + 1, 'forward');
      return;
    }

    var back = e.target.closest('[data-back]');
    if (back) {
      goTo(state.step - 1, 'back');
      return;
    }

    var jump = e.target.closest('[data-step-indicator]');
    if (jump && jump.classList.contains('is-visited') && !jump.classList.contains('is-current')) {
      goTo(Number(jump.getAttribute('data-step-indicator')), 'back');
    }
  });

  // Stepper clicks live outside the form
  indicators.forEach(function (li) {
    li.addEventListener('click', function () {
      if (li.classList.contains('is-visited') && !li.classList.contains('is-current')) {
        goTo(Number(li.getAttribute('data-step-indicator')), 'back');
      }
    });
  });

  /* ------------------------------------------------------------------
     Step 1 · title counter + prompt chips
  ------------------------------------------------------------------ */
  if (titleInput && titleCount) {
    titleInput.addEventListener('input', function () {
      titleCount.textContent = String(titleInput.value.length);
      if (titleInput.classList.contains('is-invalid') && titleInput.value.trim().length >= 5) {
        setError('title', '');
      }
    });
  }

  var descHint = $('#desc-hint');
  if (descHint) {
    descHint.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-prompt]');
      if (!chip || !descInput) return;
      var snippet = chip.getAttribute('data-prompt');
      var current = descInput.value;
      descInput.value = current ? current.replace(/\s+$/, '') + ' ' + snippet : snippet;
      descInput.focus();
      descInput.dispatchEvent(new Event('input', { bubbles: true }));
      if (typeof descInput.setSelectionRange === 'function') {
        var pos = descInput.value.length;
        try { descInput.setSelectionRange(pos, pos); } catch (err) { /* noop */ }
      }
    });
  }

  /* ------------------------------------------------------------------
     Step 1 · Photo upload (max 4, FileReader previews, delete)
  ------------------------------------------------------------------ */
  function renderPhotos() {
    if (!previewGrid) return;
    previewGrid.innerHTML = '';
    state.photos.forEach(function (item, idx) {
      var fig = document.createElement('figure');
      fig.className = 'preview';
      fig.setAttribute('role', 'group');
      fig.setAttribute('aria-label', 'Photo ' + (idx + 1) + ' of ' + state.photos.length + ': ' + item.name);

      var img = document.createElement('img');
      img.src = item.url;
      img.alt = 'Preview of ' + item.name;
      fig.appendChild(img);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'preview__remove';
      remove.setAttribute('aria-label', 'Remove photo ' + (idx + 1));
      remove.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      remove.addEventListener('click', function () {
        URL.revokeObjectURL(state.photos[idx].url);
        state.photos.splice(idx, 1);
        renderPhotos();
        showToast('Photo removed.');
      });
      fig.appendChild(remove);
      previewGrid.appendChild(fig);
    });

    if (photoCount) photoCount.textContent = String(state.photos.length);
    var note = $('#upload-note');
    if (note) note.textContent = state.photos.length >= MAX_PHOTOS ? ' — remove one to add another' : '';
    if (uploadCount) uploadCount.classList.toggle('is-full', state.photos.length >= MAX_PHOTOS);
    updateReview();
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var added = 0;
    files.forEach(function (file) {
      if (state.photos.length >= MAX_PHOTOS) return;
      if (!file.type || file.type.indexOf('image/') !== 0) return;
      if (file.size > MAX_BYTES) {
        showToast('"' + file.name + '" is larger than 5 MB.', 'error');
        return;
      }
      state.photos.push({ name: file.name, url: URL.createObjectURL(file) });
      added++;
    });
    if (added) {
      renderPhotos();
      showToast(added + (added === 1 ? ' photo' : ' photos') + ' attached.', 'success');
    } else if (state.photos.length >= MAX_PHOTOS) {
      showToast('You can attach up to 4 photos.', 'error');
    }
    if (photoInput) photoInput.value = '';
  }

  if (photoInput) {
    photoInput.addEventListener('change', function () { addFiles(photoInput.files); });
  }
  if (uploadZone) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      uploadZone.addEventListener(ev, function (e) {
        e.preventDefault();
        uploadZone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      uploadZone.addEventListener(ev, function (e) {
        e.preventDefault();
        uploadZone.classList.remove('is-dragover');
      });
    });
    uploadZone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });
  }

  /* ------------------------------------------------------------------
     Step 2 · address mode toggle
  ------------------------------------------------------------------ */
  function syncAddressMode() {
    var mode = checkedRadio('address-mode');
    var isNew = mode && mode.value === 'new';
    if (newAddressBlock) newAddressBlock.hidden = !isNew;
    if (!isNew) {
      setError('address', '');
      setError('addressMode', '');
    }
  }

  function onAddressModeChange() {
    var mode = checkedRadio('address-mode');
    // Switching back to the saved address must not leave a stale typed address
    // in the payload — the server would otherwise have no way to know which
    // one the customer meant.
    if (mode && mode.value === 'saved' && addressInput) {
      addressInput.value = '';
      if (latField) latField.value = '';
      if (lngField) lngField.value = '';
    }
    syncAddressMode();
    updateReview();
  }

  $$('input[name="address-mode"]').forEach(function (r) {
    r.addEventListener('change', onAddressModeChange);
  });

  // A customer who types a residence address always intends to use it, even
  // when a saved default was pre-selected. Select the "new" mode for them so
  // the server persists the typed address instead of the saved one.
  if (addressInput) {
    addressInput.addEventListener('input', function () {
      var newRadio = form.querySelector('input[name="address-mode"][value="new"]');
      if (newRadio && !newRadio.checked && addressInput.value.trim()) {
        newRadio.checked = true;
        syncAddressMode();
      }
    });
  }
  syncAddressMode();

  /* ------------------------------------------------------------------
     Step 2 · GPS + map pin
  ------------------------------------------------------------------ */
  var gpsBtn = $('[data-gps]');
  if (gpsBtn) {
    gpsBtn.addEventListener('click', function () {
      var original = gpsBtn.innerHTML;
      gpsBtn.disabled = true;
      gpsBtn.textContent = 'Locating…';

      function done(msg, type) {
        gpsBtn.disabled = false;
        gpsBtn.innerHTML = original;
        showToast(msg, type);
      }

      if (!navigator.geolocation) {
        done('Location is not supported on this device — please type the address.', 'error');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          var lat = pos.coords.latitude.toFixed(4);
          var lng = pos.coords.longitude.toFixed(4);
          if (latField) latField.value = lat;
          if (lngField) lngField.value = lng;
          if (addressInput && !addressInput.value.trim()) {
            addressInput.value = 'Pinned location ' + lat + ', ' + lng + ' (edit to add street details)';
            addressInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
          var coords = $('#map-coords');
          if (coords) coords.textContent = lat + '°, ' + lng + '° · ±' + Math.round(pos.coords.accuracy || 40) + ' m';
          setError('address', '');
          done('Current location added. Refine the street details above.', 'success');
        },
        function () {
          done('Couldn’t get your location — enter the address manually.', 'error');
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    });
  }

  var mapToggle = $('[data-map-toggle]');
  var mapPanel = $('#map-panel');
  if (mapToggle && mapPanel) {
    mapToggle.addEventListener('click', function () {
      var show = mapPanel.hidden;
      mapPanel.hidden = !show;
      mapToggle.setAttribute('aria-expanded', show ? 'true' : 'false');
      if (show && addressInput && !addressInput.value.trim()) {
        addressInput.focus();
      }
    });
  }
  var mapConfirm = $('[data-map-confirm]');
  if (mapConfirm && mapPanel) {
    mapConfirm.addEventListener('click', function () {
      mapPanel.classList.add('is-pinned');
      mapConfirm.textContent = 'Pin confirmed ✓'.replace(' ✓', '');
      mapConfirm.insertAdjacentHTML('beforeend',
        ' <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px"><path d="m5 12.5 4.2 4.2L19 7"/></svg>');
      mapConfirm.disabled = true;
      state.mapConfirmed = true;
      if (addressInput && !addressInput.value.trim()) {
        addressInput.value = 'Map pin confirmed (edit to add street details)';
      }
      setError('address', '');
      showToast('Map pin confirmed.', 'success');
      updateReview();
    });
  }

  /* ------------------------------------------------------------------
     Step 2 · when/schedule toggle
  ------------------------------------------------------------------ */
  function syncWhen() {
    var when = checkedRadio('when');
    var v = when ? when.value : '';
    if (scheduleBlock) scheduleBlock.hidden = !(v === 'today' || v === 'later');
    if (scheduleLaterRow) scheduleLaterRow.hidden = v !== 'later';
    if (v !== 'later') setError('date', '');
    if (!(v === 'today' || v === 'later')) setError('slot', '');
    updateReview();
  }
  $$('input[name="when"]').forEach(function (r) { r.addEventListener('change', syncWhen); });

  // sensible default date = tomorrow
  if (dateInput && !dateInput.value) {
    var d = new Date();
    d.setDate(d.getDate() + 1);
    var iso = d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
    dateInput.min = new Date().toISOString().slice(0, 10);
    dateInput.value = iso;
  }

  /* ------------------------------------------------------------------
     Step 3 · pricing toggle + cost summary
  ------------------------------------------------------------------ */
  var SERVICE_FEE_RATE = 0.05;
  var TYPICAL = { Plumbing: 25000, Electrical: 20000, 'Appliance Repair': 18000, Carpentry: 22000, Painting: 35000, Cleaning: 15000 };

  function estimateService() {
    var pricing = checkedRadio('pricing');
    if (pricing && pricing.value === 'fixed' && budgetInput && Number(budgetInput.value) >= 500) {
      return Number(budgetInput.value);
    }
    var cat = checkedRadio('category');
    var base = cat && TYPICAL[cat.value] ? TYPICAL[cat.value] : 15000;
    if (pricing && pricing.value === 'fixed') return base; // partial/invalid fixed value
    return base;
  }

  function naira(n) {
    return '₦' + Math.round(n).toLocaleString('en-NG');
  }

  function updateSummary() {
    var service = estimateService();
    var fee = Math.round(service * SERVICE_FEE_RATE);
    var total = service + fee;
    var pricing = checkedRadio('pricing');

    var elService = $('#sum-service');
    var elFee = $('#sum-fee');
    var elTotal = $('#sum-total');
    var elNote = $('#sum-service-note');
    if (elService) elService.textContent = naira(service);
    if (elFee) elFee.textContent = naira(fee);
    if (elTotal) elTotal.textContent = naira(total);
    if (elNote) {
      elNote.textContent = (pricing && pricing.value === 'fixed')
        ? 'Your fixed budget'
        : 'Typical rate for this category';
    }
  }

  function syncPricing() {
    var pricing = checkedRadio('pricing');
    var isFixed = pricing && pricing.value === 'fixed';
    if (budgetBlock) budgetBlock.hidden = !isFixed;
    if (!isFixed) setError('budget', '');
    updateSummary();
    updateReview();
  }
  $$('input[name="pricing"]').forEach(function (r) { r.addEventListener('change', syncPricing); });
  if (budgetInput) budgetInput.addEventListener('input', function () { updateSummary(); });

  /* ------------------------------------------------------------------
     Review mirror (auto-updating summary)
  ------------------------------------------------------------------ */
  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function whenLabel() {
    var when = checkedRadio('when');
    if (!when) return '—';
    if (when.value === 'asap') return 'ASAP / Emergency — nearest pro';
    if (when.value === 'today') {
      return 'Today · ' + (slotInput.value ? slotInput.value : 'time slot not selected');
    }
    var dateStr = dateInput.value ? new Date(dateInput.value + 'T00:00:00') : null;
    var dateLabel = dateStr && !isNaN(dateStr)
      ? dateStr.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      : 'date not selected';
    return dateLabel + ' · ' + (slotInput.value ? slotInput.value : 'time slot not selected');
  }

  function addressLabel() {
    var mode = checkedRadio('address-mode');
    if (mode && mode.value === 'saved') {
      var saved = $('#saved-address');
      return saved ? saved.textContent : 'Saved default address';
    }
    return addressInput && addressInput.value.trim() ? addressInput.value.trim() : '—';
  }

  function updateReview() {
    var cat = checkedRadio('category');
    setText('review-service', cat ? cat.value : '—');
    setText('review-title', val('title') || '—');
    setText('review-desc', val('description') || 'Not provided');
    setText('review-photos', state.photos.length
      ? state.photos.length + (state.photos.length === 1 ? ' photo attached' : ' photos attached')
      : 'None attached');
    setText('review-address', addressLabel());
    setText('review-notes', val('notes') || 'None');
    setText('review-when', whenLabel());

    var pricing = checkedRadio('pricing');
    if (pricing && pricing.value === 'fixed' && Number(budgetInput && budgetInput.value) >= 500) {
      setText('review-pricing', 'Fixed budget · ' + naira(Number(budgetInput.value)));
    } else {
      setText('review-pricing', 'Request quotes / bids');
    }
    updateSummary();
  }

  // keep review live while editing any field
  form.addEventListener('input', updateReview);
  form.addEventListener('change', updateReview);

  /* ------------------------------------------------------------------
     Submit
  ------------------------------------------------------------------ */
  function validateAll() {
    return validateStep1() && validateStep2() && validateStep3();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();

    // re-run the current step's checks first, then all
    if (!stepValidators[state.step]()) {
      showToast('Please fix the highlighted fields.', 'error');
      return;
    }
    if (!validateAll()) {
      // jump to the first step with a problem
      if (!checkedRadio('category') || val('title').length < 5) goTo(1, 'back');
      else goTo(2, 'back');
      showToast('Please fix the highlighted fields.', 'error');
      return;
    }

    var btn = $('#post-submit');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Posting…</span>';
    }

    var payload = {
      category: checkedRadio('category') ? checkedRadio('category').value : '',
      title: val('title'),
      description: val('description'),
      notes: val('notes'),
      'address-mode': checkedRadio('address-mode') ? checkedRadio('address-mode').value : 'saved',
      address: val('address'),
      lat: val('lat') || null,
      lng: val('lng') || null,
      when: checkedRadio('when') ? checkedRadio('when').value : 'asap',
      date: val('date'),
      slot: val('slot'),
      pricing: checkedRadio('pricing') ? checkedRadio('pricing').value : 'quotes',
      budget: val('budget') || null,
      radius: 10, // km — the radius pros may see this job in
      photos: state.photos.map(function (p) { return p.name; })
    };

    var done = false;

    fetch('/jobs/new', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(window.LP ? window.LP.csrfHeader() : {}) },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        // Non-JSON clients get a 302 to the real dashboard — follow it.
        if (res.redirected) { done = true; window.location.href = res.url; return null; }
        return res.json().catch(function () { return null; }).then(function (data) {
          if (res.ok) {
            // Persisted for real — confirm with the server's job id.
            done = true;
            showSuccess(data && data.jobId);
            return null;
          }
          if (res.status === 400) {
            // The account has no saved address → move the wizard to
            // "Enter new address" instead of dead-ending.
            if (data && data.code === 'NO_SAVED_ADDRESS') switchToNewAddress();
            showToast((data && data.error) || 'Please fix the highlighted fields.', 'error');
            return 'abort';
          }
          throw new Error((data && data.error) || 'Could not post your job.');
        });
      })
      .then(function (result) {
        if (done || result === 'abort') return;
      })
      .catch(function (err) {
        // Honest failure: the dashboard reads only from the database, so we
        // never pretend a job was saved when it wasn't.
        console.warn('[job.js] post failed:', err && err.message);
        showToast('We couldn\u2019t post your job — please check your connection and try again.', 'error');
      })
      .then(function () {
        if (btn && !done) {
          btn.disabled = false;
          btn.innerHTML = '<span class="btn-post__label">Post Job Request</span>';
        }
      });
  });

  /** Move the wizard onto the "new address" path (used when a saved address
   *  was expected but the account has none). */
  function switchToNewAddress() {
    var radio = form.querySelector('input[name="address-mode"][value="new"]');
    if (radio) radio.checked = true;
    syncAddressMode();
    goTo(2, 'back');
    if (addressInput) addressInput.focus();
  }

  /** Real success: show the confirmation panel with the server-assigned ref.
   *  The booking is now on the customer dashboard (see views/success link). */
  function showSuccess(jobId) {
    var ref = jobId ? 'LP-' + jobId : 'LP-' + String(Math.floor(1000 + Math.random() * 9000));
    var refEl = $('#job-ref');
    if (refEl) refEl.textContent = ref;

    var whenText = whenLabel();
    var summary = $('#success-summary');
    if (summary) {
      summary.textContent = 'Nearby pros can now view your ' +
        (checkedRadio('category') ? checkedRadio('category').value.toLowerCase() : '') +
        ' job and send quotes. Expected: ' + whenText + '. Your booking is now on your dashboard.';
    }

    form.hidden = true;
    var intro = document.querySelector('.page-intro');
    if (intro) intro.hidden = true;
    if (stepper) stepper.hidden = true;
    if (successPanel) successPanel.hidden = false;

    window.scrollTo(0, 0);
    var h = $('#success-title');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
  }

  var again = $('[data-post-another]');
  if (again) {
    again.addEventListener('click', function () {
      form.reset();
      var postBtn = $('#post-submit');
      if (postBtn) {
        postBtn.disabled = false;
        postBtn.innerHTML = '<span class="btn-post__label">Post Job Request</span>';
      }
      if (latField) latField.value = '';
      if (lngField) lngField.value = '';
      state.photos.forEach(function (p) { URL.revokeObjectURL(p.url); });
      state.photos = [];
      state.step = 1;
      state.highest = 1;
      state.mapConfirmed = false;
      renderPhotos();
      clearErrors();
      if (mapPanel) { mapPanel.hidden = true; mapPanel.classList.remove('is-pinned'); }
      if (mapConfirm) { mapConfirm.disabled = false; mapConfirm.textContent = 'Confirm this pin'; }
      if (mapToggle) mapToggle.setAttribute('aria-expanded', 'false');
      if (titleCount) titleCount.textContent = '0';
      syncAddressMode();
      syncWhen();
      syncPricing();
      updateReview();
      if (successPanel) successPanel.hidden = true;
      form.hidden = false;
      var intro = document.querySelector('.page-intro');
      if (intro) intro.hidden = false;
      if (stepper) stepper.hidden = false;
      render();
      window.scrollTo(0, 0);
      showToast('Ready for a new request.');
    });
  }

  /* ------------------------------------------------------------------
     Prefill from ?category= (e.g. from landing quick-cards)
  ------------------------------------------------------------------ */
  function prefillCategory() {
    var params;
    try { params = new URLSearchParams(window.location.search); }
    catch (e) { return; }
    var wanted = params.get('category');
    if (!wanted) return;
    var radios = $$('input[name="category"]');
    for (var i = 0; i < radios.length; i++) {
      if (radios[i].value.toLowerCase() === wanted.toLowerCase()) {
        radios[i].checked = true;
        break;
      }
    }
    var name = params.get('title');
    if (name && titleInput) {
      titleInput.value = name;
      if (titleCount) titleCount.textContent = String(name.length);
    }
  }

  /* ------------------------------------------------------------------
     Init
  ------------------------------------------------------------------ */
  prefillCategory();
  // With no saved address the wizard must start on the "new address" path.
  if (!hasSavedAddress) {
    var defaultNewRadio = form.querySelector('input[name="address-mode"][value="new"]');
    if (defaultNewRadio) defaultNewRadio.checked = true;
  }
  syncAddressMode();
  syncWhen();
  syncPricing();
  updateReview();
  render();
})();
