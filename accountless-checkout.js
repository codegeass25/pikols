(function (global) {
  'use strict';

  const imageTypes = 'image/jpeg,image/png,image/webp';
  const credentialLabels = { valid_id: 'Valid ID', profile_picture: 'Profile picture' };

  function mobileNumber(value) {
    const raw = value.trim();
    if (/^\+?[0-9(][0-9\s().-]*[0-9)]$/.test(raw) && !/[()]/.test(raw.replace(/\(\d+\)/g, ''))) {
      const compact = raw.replace(/[\s().-]/g, '');
      const local = /^(?:\+63|0063|63|0)?(9\d{9})$/.exec(compact);
      if (local) return '+63' + local[1];
      const international = /^(?:\+|00)((?!63)[1-9]\d{7,14})$/.exec(compact);
      if (international) return '+' + international[1];
    }
    throw new Error('Enter a valid Philippine mobile number, such as 0910 115 3351. For other countries, include the international dialing code.');
  }

  function uploadField(key) {
    const label = credentialLabels[key];
    return '<fieldset class="field checkout-image" data-checkout-file="' + key + '">' +
      '<legend class="label">' + label + '</legend><label class="sr-only" for="checkout-' + key + '">Upload ' + label + '</label>' +
      '<input class="input" type="file" id="checkout-' + key + '" accept="' + imageTypes + '">' +
      '<label class="btn btn-outline btn-sm checkout-camera" role="button" tabindex="0">Use camera<input type="file" class="sr-only" tabindex="-1" accept="' + imageTypes + '" capture="' + (key === 'valid_id' ? 'environment' : 'user') + '" aria-label="Capture ' + label + '"></label>' +
      '<div class="field-hint" data-image-feedback aria-live="polite">JPEG, PNG or WebP, up to 12 MB.</div>' +
      '<img alt="' + label + ' preview" hidden><button class="btn btn-ghost btn-sm" type="button" data-image-remove hidden>Remove image</button></fieldset>';
  }

  function imageField(field) {
    const inputs = Array.from(field.querySelectorAll('input'));
    const camera = field.querySelector('.checkout-camera');
    const feedback = field.querySelector('[data-image-feedback]');
    const preview = field.querySelector('img');
    const remove = field.querySelector('[data-image-remove]');
    const label = credentialLabels[field.dataset.checkoutFile];
    let chosen, previewUrl;
    function clear() {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = chosen = undefined;
      preview.removeAttribute('src');
      preview.hidden = remove.hidden = true;
    }
    function reset() {
      clear();
      inputs.forEach(input => { input.value = ''; });
      feedback.textContent = 'JPEG, PNG or WebP, up to 12 MB.';
    }
    inputs.forEach(input => input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) return;
      clear();
      if (!imageTypes.split(',').includes(file.type) || file.size > 12 * 1024 * 1024) {
        input.value = '';
        feedback.textContent = 'Choose a JPEG, PNG or WebP image up to 12 MB.';
        return;
      }
      chosen = file;
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.hidden = remove.hidden = false;
      feedback.textContent = file.name;
    }));
    preview.addEventListener('error', () => {
      clear();
      feedback.textContent = 'This image could not be opened. Choose another image.';
    });
    camera.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inputs[1].click(); }
    });
    remove.addEventListener('click', reset);
    return {
      async payload() {
        if (!chosen) throw new Error(label + ' is required.');
        const file = chosen;
        const raw = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error(label + ' could not be read.'));
          reader.readAsDataURL(file);
        });
        const image = await global.PikolVenueUI.optimize(raw, field.dataset.checkoutFile === 'valid_id' ? 'identity' : 'profile');
        return { mime: image.slice(5, image.indexOf(';')), data: image.split(',')[1] };
      },
      clear
    };
  }

  function install({ api, modal, esc, termsHtml, bindTerms, toast, money, humanDate, humanTime, refresh, onCourtBenefits, queueBookingStep }) {
    let privateGrant;

    function checkEmail(purpose, targetId, proceed) {
      if (privateGrant && privateGrant.purpose === purpose && Number(privateGrant.target_id) === Number(targetId) &&
          !(Date.parse(privateGrant.expires_at) <= Date.now())) {
        const grant = privateGrant;
        privateGrant = undefined;
        queueBookingStep(() => proceed(grant));
        return;
      }
      const dialog = modal({
        title: 'Your email', protectCheckout: true,
        initialFocus: '#checkout-email',
        confirmText: 'Continue',
        body: '<form class="checkout-fields"><div class="field"><label class="label" for="checkout-email">Email address</label>' +
          '<input class="input" id="checkout-email" type="email" maxlength="254" autocomplete="email" required></div>' +
          '<p class="field-hint">Use your own email. We send your confirmation and private tracking link there.</p></form>',
        async onConfirm(host) {
          const input = host.querySelector('#checkout-email');
          if (!input.reportValidity()) return false;
          const checkout = await api('/api/checkout/lookup', {
            method: 'POST', body: { email: input.value.trim(), purpose, target_id: targetId }
          });
          if (checkout.enrollment_required || checkout.member_status === 'new') {
            queueBookingStep(() => enroll(checkout, proceed));
          } else {
            queueBookingStep(() => recognized(checkout, proceed));
          }
        }
      });
      const form = dialog.host.querySelector('#checkout-email').form;
      form?.addEventListener('submit', event => {
        event.preventDefault();
        form.closest('.modal')?.querySelector('[data-confirm]')?.click();
      });
    }

    function recognized(checkout, proceed) {
      const dialog = modal({
        title: 'Existing member found', protectCheckout: true,
        confirmText: 'Continue to checkout',
        body: '<p>We found a PIKOL member record for this email' +
          (checkout.display_name ? ' (' + esc(checkout.display_name) + ')' : '') +
          '. We’ll use the details already on file.</p>' +
          '<button type="button" class="btn btn-outline" data-checkout-benefits>Use membership benefits or credit</button><p class="field-hint" data-benefits-result role="status"></p>',
        onConfirm() { queueBookingStep(() => proceed(checkout)); }
      });
      const request = dialog.host.querySelector('[data-checkout-benefits]');
      request.addEventListener('click', async () => {
        request.disabled = true;
        try {
          await api('/api/checkout/benefits/request', { method: 'POST', body: { checkout_token: checkout.checkout_token } });
          dialog.host.querySelector('[data-benefits-result]').textContent =
            'Check your email for a private link. Open it and select the same booking, event or plan to use your benefits.';
        } catch (error) {
          request.disabled = false;
          toast(error.message, 'error');
        }
      });
    }

    function enroll(checkout, proceed) {
      const uploads = {};
      const dialog = modal({
        title: 'First-time player details', protectCheckout: true,
        initialFocus: '#checkout-name',
        confirmText: 'Continue to checkout',
        body: '<div class="checkout-fields">' +
          '<p>Enter your details once. Staff review your identity with your first payment.</p>' +
          '<div class="field"><label class="label" for="checkout-name">Complete name</label><input class="input" id="checkout-name" autocomplete="name" maxlength="120" minlength="2" required></div>' +
          '<div class="field"><label class="label" for="checkout-mobile">Cellphone number</label><input class="input" id="checkout-mobile" type="tel" autocomplete="tel" maxlength="64" placeholder="0910 115 3351" required></div>' +
          '<div class="checkout-images">' + uploadField('valid_id') + uploadField('profile_picture') + '</div>' +
          '<details class="checkout-privacy"><summary>Privacy Notice</summary><p>PIKOL uses your name, contact details and uploaded images to process your transaction, create your member record, verify your identity and send updates. Identity images are accessible to authorized staff for verification. Contact venue management for questions about your information or to request a correction.</p></details>' +
          '<details class="checkout-privacy"><summary>Booking Terms &amp; Venue Rules</summary>' + termsHtml('accountless') + '</details>' +
          '<label class="checkout-accept"><input type="checkbox" id="checkout-accept"> <span>I acknowledge the Privacy Notice and agree to the Booking Terms and Venue Rules.</span></label></div>',
        onClose() { Object.values(uploads).forEach(upload => upload.clear()); },
        async onConfirm(host) {
          const name = host.querySelector('#checkout-name');
          const mobile = host.querySelector('#checkout-mobile');
          if (!name.reportValidity() || !mobile.reportValidity()) return false;
          if (!host.querySelector('#checkout-accept').checked) throw new Error('Acknowledge the Privacy Notice and agree to the terms to continue.');
          const normalized = mobileNumber(mobile.value);
          const [validId, photo] = await Promise.all([uploads.valid_id.payload(), uploads.profile_picture.payload()]);
          const enrolled = await api('/api/checkout/enroll', {
            method: 'POST',
            body: {
              checkout_token: checkout.checkout_token, full_name: name.value.trim(), mobile: normalized,
              privacy_accepted: true, valid_id: validId, profile_picture: photo
            }
          });
          queueBookingStep(() => proceed(enrolled));
        }
      });
      dialog.host.querySelectorAll('[data-checkout-file]').forEach(field => {
        uploads[field.dataset.checkoutFile] = imageField(field);
      });
      bindTerms(dialog.host, 'accountless');
    }

    function trackingToken(value) {
      const supplied = value.trim();
      if (/^[a-f0-9]{64}$/i.test(supplied)) return supplied;
      try {
        return (/^#track=([a-f0-9]{64})$/i.exec(new URL(supplied).hash) || [])[1];
      } catch (_) {
        return undefined;
      }
    }

    function statusLabel(status) {
      return ({
        checkout_hold: 'Awaiting payment', pending_payment: 'Awaiting payment', payment_submitted: 'Payment under review',
        payment_review: 'Payment under review', under_review: 'Payment under review', pending: 'Pending approval', pending_approval: 'Pending approval',
        verified: 'Payment verified', confirmed: 'Confirmed', approved: 'Approved', active: 'Active', rejected: 'Rejected',
        cancelled: 'Cancelled', expired: 'Expired', completed: 'Completed'
      })[String(status).toLowerCase()] || String(status || 'Status unavailable').replace(/_/g, ' ');
    }

    async function openTracking(token) {
      try {
        const tracking = await api('/api/checkout/track', { method: 'POST', body: { tracking_token: token } });
        const hosted = tracking.hosted_open_play;
        const booking = hosted && {
          id: hosted.group_id, group_id: hosted.group_id, status: tracking.status,
          booking_purpose: 'hosted_open_play', hosted_open_play: hosted,
          segments: (hosted.schedule || []).map(slot => ({ ...slot, court_id: slot.court_id || slot.court_name, booking_date: slot.date, status: tracking.status }))
        };
        const scheduleDetails = tracking.segments?.length
          ? global.PikolBookingPurpose.itineraryHtml(tracking.segments, {esc,humanDate,humanTime}, {showDates:true,statusLabel})
          : booking?.segments.length ? '<ul class="purpose-schedule">' +
          booking.segments.map(slot => '<li>' + esc(slot.court_name) + ' · ' + esc(humanDate(slot.booking_date)) +
            ' · ' + esc(humanTime(slot.start_time)) + ' – ' + esc(humanTime(slot.end_time)) + '</li>').join('') + '</ul>' : '';
        const hostedDetails = booking ? global.PikolBookingPurpose.ownedDetails(booking, { esc, money }) : '';
        const dialog = modal({
          title: 'Transaction status', dockDestination: 'track',
          cancelText: 'Close',
          body: '<dl class="checkout-tracking"><div><dt>Reference</dt><dd>' + esc(tracking.reference || '—') +
            '</dd></div><div><dt>Status</dt><dd>' + esc(statusLabel(tracking.status)) + '</dd></div></dl>' +
            scheduleDetails + hostedDetails +
            '<p class="field-hint">Contact venue management for corrections, cancellations, credits or refunds.</p>'
        });
        dialog.host.querySelector('[data-reconfirm-open-play]')?.addEventListener('click', () => {
          global.PikolBookingPurpose.reconcile(booking, {
            esc, money, humanDate, humanTime, toast, refresh,
            modal: options => modal({ ...options, transactionDraft: true }),
            api: (path, options) => api(path, { ...options, trackingToken: token }),
            loadBookings() {
              dialog.close();
              return openTracking(token);
            }
          });
        });
      } catch (error) { toast(error.message, 'error'); return false; }
    }

    function promptTracking() {
      modal({
        title: 'Track a transaction', dockDestination: 'track',
        initialFocus: '#checkout-track',
        confirmText: 'View status',
        body: '<p>Open the private tracking link from your confirmation email or paste it below.</p>' +
          '<div class="field"><label class="label" for="checkout-track">Tracking link</label><input class="input" id="checkout-track" autocomplete="off" spellcheck="false"></div>',
        onConfirm(host) {
          const token = trackingToken(host.querySelector('#checkout-track').value);
          if (!token) throw new Error('Paste the complete private tracking link from your confirmation email.');
          return openTracking(token);
        }
      });
    }

    async function redeemBenefits(secret) {
      try {
        const redeemed = await api('/api/checkout/benefits/redeem', { method: 'POST', body: { benefit_token: secret } });
        if (!redeemed.private_benefits || !redeemed.checkout_token) throw new Error('This membership link could not be activated.');
        privateGrant = redeemed;
        if (redeemed.purpose === 'court') onCourtBenefits(redeemed);
        modal({
          title: 'Private checkout ready', protectCheckout: true, cancelText: 'Continue',
          body: '<p>Select the same booking, event or membership plan to apply eligible benefits. Keep this browser tab open while you check out.</p>'
        });
      } catch (error) { toast(error.message, 'error'); }
    }

    function loadTrackingFragment() {
      const match = /^#track=([a-f0-9]{64})$/i.exec(global.location.hash);
      const benefits = /^#benefits=([a-f0-9]{64})$/i.exec(global.location.hash);
      if (!match && !benefits) return;
      global.history.replaceState(null, '', global.location.pathname + global.location.search);
      if (match) openTracking(match[1]);
      else redeemBenefits(benefits[1]);
    }

    function creditHtml(checkout, amount, id, format = money) {
      const available = checkout?.private_benefits ? Number(checkout.credit_available || 0) : 0;
      const applicable = Math.min(Number(amount) || 0, available);
      if (!(applicable > 0.009)) return '';
      return '<label class="checkout-accept" for="' + esc(id) + '"><input type="checkbox" id="' + esc(id) + '">' +
        '<span><strong>Use PIKOL Credit</strong><br><small>Available ' + esc(format(available)) +
        ' · Apply up to ' + esc(format(applicable)) + ' to this payment.</small></span></label>';
    }

    function confirmation(transaction, title) {
      const reference = transaction?.tracking_reference || transaction?.reference || transaction?.booking?.reference ||
        transaction?.registration?.reference || transaction?.registration?.registration_code || transaction?.membership?.reference;
      const itinerary = transaction?.multi_venue && transaction.segments?.length
        ? global.PikolBookingPurpose.itineraryHtml(transaction.segments, {esc,humanDate,humanTime}, {showDates:true}) : '';
      modal({
        title, cancelText: 'Done', transactionResult: true,
        body: (reference ? '<dl class="checkout-tracking"><div><dt>Reference</dt><dd>' + esc(reference) + '</dd></div></dl>' : '') +
          itinerary + '<p>Check your email for updates and your private tracking link.</p>'
      });
    }

    return { start: checkEmail, promptTracking, loadTrackingFragment, confirmation, creditHtml,
      hasPrivateGrant: () => !!privateGrant && Date.parse(privateGrant.expires_at) > Date.now() };
  }

  global.PikolAccountlessCheckout = { install };
})(window);
