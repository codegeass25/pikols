(function (global) {
  'use strict';

  const purposes = [
    ['just_playing', 'Just Playing', 'Reserve court time'],
    ['hosted_open_play', 'Hosting an Open Play', 'Share an external registration link'],
    ['private_event', 'Hosting an Event', 'Book a private gathering']
  ];
  const eventTypes = new Map([
    ['birthday_party', 'Birthday Party'], ['corporate_event', 'Corporate Event'],
    ['team_building', 'Team Building'], ['family_gathering', 'Family Gathering'],
    ['private_party', 'Private Party'], ['other_event', 'Other Event']
  ]);
  const invoiceMoney = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

  function safeEventRegistrationURL(value) {
    if (typeof value !== 'string') return '';
    const raw = value.trim();
    if (raw.length > 500 || !/^https:\/\/[^/?#]+/i.test(raw) || /[\s\\\x00-\x1f\x7f]/u.test(raw) ||
        raw.slice(8).split(/[/?#]/, 1)[0].includes('@')) return '';
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 500) return '';
      const host = url.hostname.replace(/\.$/, '');
      if (host.startsWith('[')) {
        const [first, next] = host.slice(1, -1).split(':');
        const second = next ? Number.parseInt(next, 16) : 0;
        if (!/^[23][0-9a-f]{3}$/i.test(first) ||
            (first === '2001' && (second < 0x200 || second === 0xdb8)) ||
            first === '2002' || (first === '3fff' && second < 0x1000)) return '';
      } else if (/^\d+(?:\.\d+){3}$/.test(host)) {
        const [a, b, c] = host.split('.').map(Number);
        if ([0, 10, 127].includes(a) || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)) || (b === 88 && c === 99))) ||
            (a === 198 && ([18, 19].includes(b) || (b === 51 && c === 100))) ||
            (a === 203 && b === 0 && c === 113)) return '';
      } else if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host) ||
          /\.(?:localhost|local|internal|lan|home|corp|test|example|invalid|onion|alt|arpa)$/i.test(host)) return '';
      return url.href;
    } catch (_) { return ''; }
  }

  function plainText(value) {
    return value.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069<>]/g, '').trim();
  }

  function ranges(selections) {
    const sorted = [...selections].sort((a, b) => (a.booking_date || '').localeCompare(b.booking_date || '') ||
      a.court_id - b.court_id || a.start_time.localeCompare(b.start_time));
    return sorted.reduce((rows, slot) => {
      const last = rows[rows.length - 1];
      if (last && last.court_id === slot.court_id && last.booking_date === slot.booking_date && last.end_time === slot.start_time) {
        last.end_time = slot.end_time;
      } else {
        rows.push({ ...slot });
      }
      return rows;
    }, []);
  }

  function scheduleHtml(selections, c, showDates = false) {
    return ranges(selections).map(slot => '<li><strong>' + c.esc(slot.court_name) + '</strong><span>' +
      (showDates && slot.booking_date ? c.humanDate(slot.booking_date) + ' · ' : '') +
      c.humanTime(slot.start_time) + ' – ' + c.humanTime(slot.end_time) + '</span></li>').join('');
  }

  function itineraryHtml(slots, c, {showDates = false, showAmounts = false, statusLabel} = {}) {
    const venues = new Map();
    for (const slot of slots) {
      const name = slot.venue_name || 'Court venue';
      const key = slot.venue_id ?? name;
      if (!venues.has(key)) venues.set(key, {name, slots: []});
      venues.get(key).slots.push(slot);
    }
    if (!venues.size) return '';
    return '<div class="purpose-venue-itinerary">' + [...venues.values()].map(({name, slots}) =>
      '<section aria-label="' + c.esc(name) + '"><h4>' + c.esc(name) + '</h4><ul class="purpose-schedule">' + slots.map(slot => {
        const date = slot.booking_date || slot.date;
        return '<li><strong>' + c.esc(slot.court_name) + '</strong><span>' +
          (showDates && date ? c.esc(c.humanDate(date)) + ' · ' : '') +
          c.esc(c.humanTime(slot.start_time) + ' – ' + c.humanTime(slot.end_time)) + '</span>' +
          (showAmounts && slot.amount != null ? '<strong>' + c.esc(c.money(slot.amount)) + '</strong>' : '') +
          (statusLabel && slot.status ? '<small>' + c.esc(statusLabel(slot.status)) + '</small>' : '') + '</li>';
      }).join('') + '</ul></section>').join('') + '</div>';
  }

  function field(name, label, html) {
    return '<div class="field"><label class="label" for="pikol-purpose-' + name + '">' + label + '</label>' +
      html.replace('FIELD', 'id="pikol-purpose-' + name + '" name="' + name + '"') + '</div>';
  }

  function checkoutHtml() {
    return '<div class="purpose-checkout">' +
      '<form class="purpose-entry" aria-label="Booking purpose" novalidate><fieldset class="purpose-choices"><legend>What are you booking for?</legend><div class="purpose-choice-list">' +
      purposes.map(([value, title, detail]) => '<label class="purpose-choice" data-purpose-choice="' + value + '"><input type="radio" name="booking_purpose" value="' + value + '"><span><strong>' + title + '</strong><small>' + detail + '</small></span></label>').join('') +
      '</div></fieldset><p class="purpose-multi-note field-hint" hidden>Multiple venues can be booked together for regular court rentals.</p><div class="purpose-fields purpose-playing" data-purpose-panel="just_playing" hidden>' +
      '<div class="field"><label class="label" for="pikol-purpose-players">Number of Players</label><div class="player-stepper">' +
      '<button type="button" data-purpose-player-step="-1" aria-label="Fewer players">−</button>' +
      '<select class="select" id="pikol-purpose-players" aria-describedby="pikol-purpose-player-limit"></select>' +
      '<button type="button" data-purpose-player-step="1" aria-label="More players">+</button></div>' +
      '<span class="field-hint" id="pikol-purpose-player-limit"></span></div></div>' +
      '<div class="purpose-fields" data-purpose-panel="hosted_open_play" hidden>' +
      '<h3>Open Play details</h3><p>Players register and pay the host through the linked event. PIKOL collects your court rental.</p>' +
      field('title', 'Open Play title', '<input FIELD class="input" type="text" maxlength="100" required>') +
      field('event_registration_url', 'Event Registration Link', '<input FIELD class="input" type="url" maxlength="500" placeholder="https://…" required>') +
      '<div class="purpose-pair">' + field('player_fee', 'Player fee, ₱ <small>Optional</small>', '<input FIELD class="input" type="number" inputmode="decimal" min="0" max="1000000" step="0.01" placeholder="0.00">') +
      field('max_players', 'Max. players <small>Optional</small>', '<input FIELD class="input" type="number" inputmode="numeric" min="1" max="10000" step="1">') + '</div>' +
      field('description', 'Description <small>Optional</small>', '<textarea FIELD class="textarea" maxlength="500" rows="2"></textarea>') +
      '<div class="purpose-incentive" hidden><strong>Host incentive</strong><p></p></div></div>' +
      '<div class="purpose-fields" data-purpose-panel="private_event" hidden>' +
      '<h3>Private event details</h3><p>These details are visible to you and authorized venue staff.</p>' +
      field('event_type', 'Event type', '<select FIELD class="select" required><option value="">Select event type</option>' + [...eventTypes].map(([id, label]) => '<option value="' + id + '">' + label + '</option>').join('') + '</select>') +
      '<div class="purpose-pair">' + field('event_name', 'Event name', '<input FIELD class="input" type="text" maxlength="100" required>') +
      field('guest_count', 'Estimated guests', '<input FIELD class="input" type="number" inputmode="numeric" min="1" max="10000" step="1" required>') + '</div>' +
      field('special_requests', 'Special requests <small>Optional</small>', '<textarea FIELD class="textarea" maxlength="500" rows="3"></textarea>') + '</div>' +
      '<details class="purpose-notes"><summary>Additional notes</summary><div class="purpose-fields"><div class="field">' +
      '<label class="label" for="pikol-purpose-notes">Additional Notes (Optional)</label><textarea class="textarea" id="pikol-purpose-notes" maxlength="300" placeholder="Special requests, equipment, occasion…"></textarea>' +
      '</div></div></details></form>' +
      '<div class="purpose-review"><section class="purpose-preview" aria-labelledby="pikol-purpose-preview-title" hidden><h3 id="pikol-purpose-preview-title">Public listing preview</h3><div class="purpose-preview-content"></div></section>' +
      '<section class="purpose-invoice" aria-labelledby="pikol-purpose-invoice-title"><h3 id="pikol-purpose-invoice-title">Booking summary</h3>' +
      '<p class="purpose-schedule-context"></p><ul class="purpose-schedule"></ul><div data-purpose-itinerary hidden></div><dl class="summary-list purpose-quote-lines"></dl><p class="purpose-quote-status" aria-live="polite" hidden></p><div class="purpose-credit"></div>' +
      '<p class="purpose-policy">Player cancellations and no-shows are non-refundable. PIKOL Credit already used is not restored.</p></section></div></div>';
  }

  function mount(root, options) {
    const { money, esc, humanDate, creditHtml, onChange, draft } = options;
    const form = root.querySelector('.purpose-entry');
    const controls = [...form.elements].filter(input => input.name);
    const radios = controls.filter(input => input.type === 'radio');
    const previews = root.querySelector('.purpose-preview');
    const previewContent = previews.querySelector('.purpose-preview-content');
    const incentive = root.querySelector('.purpose-incentive');
    const schedule = root.querySelector('.purpose-schedule');
    const scheduleContext = root.querySelector('.purpose-schedule-context');
    const itinerary = root.querySelector('[data-purpose-itinerary]');
    const multiNote = root.querySelector('.purpose-multi-note');
    const quoteLines = root.querySelector('.purpose-quote-lines');
    const quoteStatus = root.querySelector('.purpose-quote-status');
    const credit = root.querySelector('.purpose-credit');
    const players = form.querySelector('#pikol-purpose-players');
    const playerHint = form.querySelector('#pikol-purpose-player-limit');
    const fewerPlayers = form.querySelector('[data-purpose-player-step="-1"]');
    const morePlayers = form.querySelector('[data-purpose-player-step="1"]');
    const notes = form.querySelector('#pikol-purpose-notes');
    notes.value = draft.notes || '';
    let playerLimit = 0;
    let context = { venue: null, date: '', selections: [] };
    let contextKey = '', invoiceHtml = '', creditHtmlCache = '', previewHtml = '';
    let wantsCredit = !!draft.use_credit;

    controls.forEach(input => {
      if (input.type === 'radio') input.checked = input.value === (draft.booking_purpose || 'just_playing');
      else if (input.name === 'event_registration_url') input.value = draft.event_registration_url ?? draft.reclub_url ?? '';
      else if (draft[input.name] != null) input.value = draft[input.name];
    });
    root.classList.add('purpose-modal-host');

    function selection() { return radios.find(input => input.checked)?.value || 'just_playing'; }
    function trimmed(name) { return form.elements[name].value.trim(); }
    function text(name) { return plainText(form.elements[name].value); }
    function optionalNumber(name) { return form.elements[name].value === '' ? null : Number(form.elements[name].value); }

    function syncPlayerButtons() {
      const count = Number(players.value);
      fewerPlayers.disabled = count <= 1;
      morePlayers.disabled = count >= playerLimit;
    }

    function setPlayerLimit(value) {
      const max = Number(value);
      const limit = Number.isSafeInteger(max) && max > 0 ? max : 1;
      if (limit === playerLimit) return;
      const previous = Number(playerLimit ? players.value : draft.players) || 1;
      playerLimit = limit;
      players.innerHTML = Array.from({ length: limit }, (_, index) => {
        const count = index + 1;
        return '<option value="' + count + '">' + count + '</option>';
      }).join('');
      players.value = String(Math.max(1, Math.min(previous, limit)));
      playerHint.textContent = limit === 1 ? '1 player' : '1 to ' + limit + ' players';
      syncPlayerButtons();
    }

    setPlayerLimit(options.maximumPlayers);
    players.addEventListener('change', syncPlayerButtons);
    fewerPlayers.addEventListener('click', () => {
      players.value = String(Number(players.value) - 1);
      syncPlayerButtons();
    });
    morePlayers.addEventListener('click', () => {
      players.value = String(Number(players.value) + 1);
      syncPlayerButtons();
    });

    function read(report = false) {
      const choice = selection();
      const link = form.elements.event_registration_url;
      link.setCustomValidity(link.value && !safeEventRegistrationURL(link.value) ? 'Enter a public HTTPS event registration link.' : '');
      for (const name of ['title', 'event_name']) {
        const input = form.elements[name];
        input.setCustomValidity(input.value && !text(name) ? 'Enter a name.' : '');
      }
      const valid = report ? form.reportValidity() : controls.every(input => !input.willValidate || input.validity.valid);
      if (!valid) return null;
      if (choice === 'hosted_open_play') return { booking_purpose: choice, hosted_open_play: {
        title: text('title'), event_registration_url: safeEventRegistrationURL(link.value), player_fee: optionalNumber('player_fee'),
        max_players: optionalNumber('max_players'), description: text('description')
      } };
      if (choice === 'private_event') return { booking_purpose: choice, private_event: {
        event_type: trimmed('event_type'), event_name: text('event_name'), guest_count: optionalNumber('guest_count'),
        special_requests: text('special_requests')
      } };
      return { booking_purpose: choice };
    }

    function preview() {
      previews.hidden = selection() !== 'hosted_open_play';
      if (previews.hidden) return;
      const link = safeEventRegistrationURL(trimmed('event_registration_url'));
      const fee = optionalNumber('player_fee'), capacity = optionalNumber('max_players');
      const title = text('title'), description = text('description');
      const html = '<span class="purpose-preview-source">Hosted Open Play</span><strong class="purpose-preview-name">' + esc(title || 'Your Open Play title') + '</strong>' +
        '<p>' + esc(context.venue?.name || '') + (context.date ? ' · ' + humanDate(context.date) : '') + '</p>' +
        (context.selections.length ? '<ul class="purpose-schedule">' + scheduleHtml(context.selections, options) + '</ul>' : '') +
        (fee !== null && form.elements.player_fee.validity.valid ? '<p>' + money(fee) + ' per player</p>' : '') +
        (capacity && form.elements.max_players.validity.valid ? '<p>Host limit · ' + capacity + ' players</p>' : '') +
        (description ? '<p>' + esc(description) + '</p>' : '') +
        (link ? '<a class="purpose-registration-link" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">Join Open Play ↗</a>' : '<span class="purpose-registration-link" aria-disabled="true">Join Open Play ↗</span>');
      if (html !== previewHtml) { previewContent.innerHTML = html; previewHtml = html; }
    }

    function paintFields() {
      const choice = selection();
      root.querySelectorAll('[data-purpose-panel]').forEach(panel => {
        panel.hidden = panel.dataset.purposePanel !== choice;
        panel.querySelectorAll('input[name],select[name],textarea[name]').forEach(input => { input.disabled = panel.hidden; });
      });
    }

    function setContext(next) {
      setPlayerLimit(next.maximumPlayers);
      const config = next.venue?.booking_configuration || {};
      const nextKey = JSON.stringify([next.venue?.id, next.venue?.name, next.date, config, next.multiVenue,
        next.selections.map(slot => [slot.venue_id, slot.venue_name, slot.court_id, slot.court_name, slot.start_time, slot.end_time])]);
      if (nextKey === contextKey) return;
      context = next;
      contextKey = nextKey;
      const showByPurpose = { just_playing: true, hosted_open_play: !next.multiVenue && !!config.customer_hosted_open_play,
        private_event: !next.multiVenue && !!config.private_event_booking };
      radios.forEach(input => {
        input.disabled = !showByPurpose[input.value];
        input.closest('label').hidden = input.disabled;
      });
      if (!showByPurpose[selection()]) radios[0].checked = true;
      incentive.hidden = !config.host_incentives || !config.host_incentive_description;
      incentive.querySelector('p').textContent = config.host_incentive_description || '';
      multiNote.hidden = !next.multiVenue;
      itinerary.hidden = !next.multiVenue;
      schedule.hidden = !!next.multiVenue;
      scheduleContext.textContent = next.multiVenue ? humanDate(next.date) : next.venue?.name ? next.venue.name + ' · ' + humanDate(next.date) : '';
      itinerary.innerHTML = next.multiVenue ? itineraryHtml(next.selections, options) : '';
      schedule.innerHTML = next.multiVenue ? '' : scheduleHtml(next.selections, options);
      paintFields();
      preview();
    }

    function paintInvoice(q, status) {
      const row = (label, value, classes = '') => '<div class="summary-row ' + classes + '"><dt>' + esc(label) + '</dt><dd>' + value + '</dd></div>';
      const fee = q && Number(q.private_event_fee);
      const totalDiscount = Math.round(Number(q?.discount_amount) * 100);
      const discounts = new Map([['Membership discount', 0]]);
      let itemized = 0;
      if (totalDiscount > 0) {
        for (const slot of q.selections || []) {
          const cents = Math.round(Number(slot.discount_amount) * 100);
          if (!(cents > 0)) continue;
          const promoTitle = slot.promotion?.title?.trim();
          const title = slot.discount_source === 'membership' ? 'Membership discount' :
            slot.discount_source === 'occasion' && promoTitle ? promoTitle + ' promo' : '';
          if (!title) continue;
          discounts.set(title, (discounts.get(title) || 0) + cents);
          itemized += cents;
        }
        if (itemized > totalDiscount) {
          discounts.clear();
          itemized = 0;
        }
        if (itemized < totalDiscount) discounts.set('Applied discount', totalDiscount - itemized);
      }
      const discountRows = [...discounts].filter(([, cents]) => cents > 0).map(([title, cents]) =>
        row(title, '−' + invoiceMoney.format(cents / 100), 'purpose-applied-discount')).join('');
      const rentals = q?.multi_venue && q.venue_totals?.length ? q.venue_totals.map(venue =>
        row(venue.venue_name + ' rental subtotal', invoiceMoney.format(venue.base_amount))).join('') :
        row('Court rental subtotal', q ? invoiceMoney.format(q.court_rental_base_amount ?? q.base_amount) : '—');
      const nextInvoice = rentals +
        (fee > 0 ? row('Private event fee', invoiceMoney.format(fee)) + (q.private_event_fee_description ? '<div class="purpose-fee-description"><dt class="sr-only">Fee description</dt><dd>' + esc(q.private_event_fee_description) + '</dd></div>' : '') : '') +
        discountRows + row('Total', q ? '<strong>' + invoiceMoney.format(q.amount) + '</strong>' : '—', 'purpose-total');
      if (nextInvoice !== invoiceHtml) { quoteLines.innerHTML = nextInvoice; invoiceHtml = nextInvoice; }
      if (quoteStatus.textContent !== status) quoteStatus.textContent = status;
      quoteStatus.hidden = !status;
      const nextCredit = q ? creditHtml(q.amount, 'bk-use-credit', invoiceMoney.format) : '';
      if (nextCredit !== creditHtmlCache) {
        credit.innerHTML = nextCredit;
        creditHtmlCache = nextCredit;
        const box = credit.querySelector('input');
        if (box) box.checked = wantsCredit;
      }
    }

    form.addEventListener('input', event => {
      if (!controls.includes(event.target)) return;
      paintFields();
      preview();
      onChange();
    });
    form.addEventListener('submit', event => event.preventDefault());
    credit.addEventListener('change', event => { wantsCredit = event.target.checked; });

    return {
      setContext, read, paintInvoice,
      players: () => Number(players.value),
      notes: () => notes.value,
      useCredit: () => !!credit.querySelector('input')?.checked,
      saveDraft: () => ({
        ...Object.fromEntries(controls.filter(input => input.type !== 'radio').map(input => [input.name, input.value])),
        booking_purpose: selection(), use_credit: wantsCredit, players: players.value, notes: notes.value
      })
    };
  }

  function label(purpose) { return purposes.find(row => row[0] === purpose)?.[1] || purposes[0][1]; }

  function upcomingSlots(booking) {
    return (booking.segments || []).filter(slot => slot.status === 'confirmed' && !global.PikolVenueUI.attendanceEnded(slot));
  }

  function ownedDetails(booking, c) {
    if (!booking.booking_purpose || booking.booking_purpose === 'just_playing') return '';
    const hosted = booking.hosted_open_play, event = booking.private_event;
    const row = (key, value) => value === null || value === undefined || value === '' ? '' :
      '<div class="summary-row"><dt>' + c.esc(key) + '</dt><dd>' + c.esc(value) + '</dd></div>';
    const link = safeEventRegistrationURL(hosted?.event_registration_url ?? hosted?.reclub_url);
    let action = link ? '<a class="btn btn-outline btn-sm" href="' + c.esc(link) + '" target="_blank" rel="noopener noreferrer">External Event Registration ↗</a>' : '';
    if (booking.status === 'confirmed' && hosted?.needs_reconfirmation && hosted.schedule_token) {
      const upcoming = upcomingSlots(booking);
      const dates = new Set(upcoming.map(slot => slot.booking_date)).size;
      if (dates === 1) action = '<p>Your court schedule changed. Update the external event, then confirm the new schedule to republish the listing.</p><button type="button" class="btn btn-outline btn-sm" data-reconfirm-open-play="' + Number(booking.id) + '">Confirm Event Schedule</button>';
      if (dates > 1) action = '<p>The listing is paused because the updated court schedule spans several dates. A hosted listing requires a single booking date.</p>';
    }
    return '<section class="purpose-owned"><h3>' + label(booking.booking_purpose) + '</h3><dl class="summary-list">' +
      (hosted ? row('Open Play title', hosted.title) + (hosted.player_fee != null ? row('External player fee', c.money(hosted.player_fee)) : '') +
        row('Host limit', hosted.max_players) : '') +
      (event ? row('Event type', eventTypes.get(event.event_type)) + row('Event name', event.event_name) + row('Estimated guests', event.guest_count) +
        row('Special requests', event.special_requests) : '') + '</dl>' + action + '</section>';
  }

  function reconcile(booking, c) {
    const hosted = booking.hosted_open_play;
    if (!booking.group_id || booking.status !== 'confirmed' || !hosted?.needs_reconfirmation || !hosted.schedule_token) return;
    const upcoming = upcomingSlots(booking);
    if (new Set(upcoming.map(slot => slot.booking_date)).size !== 1) return;
    const dialog = c.modal({
      title: 'Confirm Event Schedule',
      body: '<p>Update the event on your registration platform, then confirm that it matches the court schedule below.</p><ul class="purpose-schedule purpose-confirm-schedule">' +
        scheduleHtml(upcoming, c, true) + '</ul>' +
        field('updated_event_registration_url', 'Event Registration Link', '<input FIELD class="input" type="url" maxlength="500" value="' + c.esc(hosted.event_registration_url ?? hosted.reclub_url ?? '') + '" required>') +
        '<label class="terms-check"><input type="checkbox" id="pikol-event-schedule-match"><span>The external event matches this schedule.</span></label>',
      confirmText: 'Confirm schedule', initialFocus: '#pikol-purpose-updated_event_registration_url',
      onConfirm: async root => {
        const link = root.querySelector('#pikol-purpose-updated_event_registration_url');
        const url = safeEventRegistrationURL(link.value);
        link.setCustomValidity(url ? '' : 'Enter a public HTTPS event registration link.');
        if (!link.reportValidity()) return false;
        if (!root.querySelector('#pikol-event-schedule-match').checked) throw new Error('Confirm that the external event matches the court schedule.');
        await c.api('/api/booking-groups/' + Number(booking.group_id) + '/hosted-open-play/schedule', {
          method: 'PUT', body: { event_registration_url: url, confirmed_schedule_token: hosted.schedule_token }
        });
        await c.loadBookings();
        c.refresh();
        c.toast('Event schedule confirmed.', 'success');
      }
    });
    dialog.host.classList.add('purpose-modal-host');
  }

  global.PikolBookingPurpose = { checkoutHtml, mount, safeEventRegistrationURL, ranges, itineraryHtml, label, ownedDetails, reconcile };
})(window);
