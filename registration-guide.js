(function () {
  'use strict';

  const version = 1;
  const seenInPage = new Set();
  const names = { openplay: 'Open Play', tournament: 'Tournament' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const strong = value => '<strong>' + esc(value) + '</strong>';
  const note = html => '<p class="guide-callout">' + html + '</p>';
  const steps = rows => '<ol class="guide-steps registration-guide-steps">' + rows.map(([title, content]) =>
    '<li><h3>' + esc(title) + '</h3>' + content + '</li>').join('') + '</ol>';

  function key(kind, player) {
    return 'pikol.registration-guide.v' + version + '.' + player + '.' + kind;
  }
  function seen(kind, player) {
    const id = key(kind, player);
    if (seenInPage.has(id)) return true;
    try { if (window.localStorage.getItem(id) === '1') return true; } catch (_) {}
    try { return window.sessionStorage.getItem(id) === '1'; } catch (_) { return false; }
  }
  function remember(kind, player) {
    const id = key(kind, player);
    seenInPage.add(id);
    try { window.localStorage.setItem(id, '1'); return; } catch (_) {}
    try { window.sessionStorage.setItem(id, '1'); } catch (_) { /* Keep the current-page preference. */ }
  }
  function eventFacts(name, date, venue, fee, capacity) {
    if (!name) return '';
    const facts = [['Date', date], ['Venue', venue], ['Fee', fee], ['Capacity', capacity]].filter(([, value]) => value);
    return '<div class="guide-status"><strong>' + esc(name) + '</strong><dl class="registration-guide-facts">' +
      facts.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>').join('') +
      '</dl></div>';
  }
  function openPlay(context) {
    const { event, quote, date, money, warning } = context;
    const venue = event?.venue_name || event?.location;
    const map = window.PikolVenueUI?.safeMapsURL(event?.venue_maps_url);
    const capacity = event?.capacity ? event.slots_left + ' available of ' + event.capacity : '';
    return eventFacts(event?.title,date,venue,quote && money(quote.amount),capacity) +
      (warning ? note(esc(warning)) : '') + steps([
        ['Choose a session','<p>Open Events and select Open Play. Check the venue, courts, schedule, entry fee and available slots before selecting Register.</p>'],
        ['Enter your email','<p>Returning players can use their existing member details. For a first booking, add your name, mobile number, valid ID and profile photo.</p>'],
        ['Add guests','<p>Use Add Guest for each person joining you. Enter each guest’s complete name and review your group total before registering.</p>'],
        ['Complete payment if due','<p>Follow the payment instructions and upload the receipt before the hold expires. A submitted receipt keeps your places during review. If you sent money after the hold ended, contact Management before paying again.</p>'],
        ['Track the registration','<p>Keep the confirmation link to see your registration status and reference.</p>'],
        ['Find your venue','<p>'+esc(venue||'Check your confirmation for the venue.')+
          (event?.venue_address?' · '+esc(event.venue_address):'')+'</p>'+
          (map?'<a class="btn btn-outline btn-sm" href="'+esc(map)+'" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>':'')],
      ]);
  }

  function tournament(context) {
    const { event, info, available = [], date, money, warning } = context;
    const formats = { singles: 'Singles', doubles: 'Doubles', mixed_doubles: 'Mixed Doubles' };
    const needsPartner = available.some(division => Number(division.team_size) > 1);
    const canOwe = available.some(division => Number(division.fee) > 0);
    const fees = [...new Set(available.map(division => money(division.fee)))].join(' / ');
    const choices = available.length ? '<ul>' + available.map(division =>
      '<li>' + strong(division.name) + (formats[division.match_type] ? ' · ' + formats[division.match_type] : '') +
      ' · ' + esc(money(division.fee)) + (division.description ? '<br>' + esc(division.description) : '') + '</li>').join('') + '</ul>' : '';
    return eventFacts(event?.name, date, event?.venue_name || event?.venue, fees) + (warning ? note(esc(warning)) : '') + steps([
      ['Find Tournaments', '<p>On mobile, tap <strong>Events</strong> to reach <strong>Events &amp; Registrations</strong>, then choose <strong>Tournaments</strong>. On desktop, choose <strong>Tournaments</strong> in the main navigation.</p>'],
      ['Review the tournament', '<p>Open the event and review its date, venue, published details and registration fee. Check <strong>Overview</strong> for the selected division’s format and any rules supplied by the organiser. Use the event’s <strong>Register Now</strong> button to enter.</p>' +
        (event?.description ? '<p>' + esc(event.description) + '</p>' : '')],
      ['Check your Official Division', '<p>' + (info?.player_division ? 'Your Official Division is ' + strong(info.player_division) + '. ' : '') +
        'You may enter an eligible division that matches your Official Division and still has room. A full or ineligible option cannot be selected. Playing Open Play does not change your Tournament Official Division.</p>'],
      ['Check the format and team requirements', choices +
        (available.some(division => division.match_type === 'singles') ? '<p>For <strong>Singles</strong>, register as one player.</p>' : '') +
        (needsPartner ? '<p>For a two-player division, use <strong>Partner (registered player)</strong> on <strong>Player / Team</strong>. Type at least two characters and select an eligible player from the results. Only players in your current division are offered. Review any rules the organiser lists for your format.</p>' : '') +
        (available.length ? '<p><strong>Team name (optional)</strong> can be left blank.</p>' :
          '<p>' + (info ? 'There are no eligible open options to choose here.' : 'Check the selected division’s team size and follow the partner and optional team-name fields shown in the form.') + '</p>')],
      ['Review and submit', '<p>Choose <strong>Continue to Division →</strong>. Review <strong>Division</strong>, <strong>Registration Fee</strong>, and <strong>Notes for the organiser (optional)</strong>. When the details are correct, use <strong>Submit &amp; Continue to Payment →</strong>.</p>'],
      ['Complete payment if required', info && available.length && !canOwe ?
        '<p>The currently available division fees are zero. Follow the registration result for any further instructions.</p>' :
        '<p>If <strong>Amount due</strong> is shown, follow the configured <strong>Payment method</strong> instructions. Upload the <strong>Receipt / screenshot (required)</strong> and choose <strong>Submit payment</strong>. A receipt submission goes to verification. If no balance is due, follow the registration confirmation shown.</p>'],
      ['Read the two statuses', '<p><strong>Pending approval</strong> means the organiser has yet to approve the entry. <strong>Approved</strong> makes the entry official. A <strong>disapproved</strong> entry can show a reason. <strong>Under review</strong>, <strong>Verified</strong> and <strong>Action needed</strong> are payment statuses. If a receipt is rejected, read the receipt issue and use <strong>Choose payment method</strong> when offered.</p>'],
      ['Follow your matches', '<p>Use the confirmation link for approval or receipt updates. Once the draw is generated, open the tournament’s division workspace and check <strong>Schedule</strong> and <strong>Bracket</strong> for current times, courts and matchups.</p>']
    ]);
  }

  function open(modal, kind, context, options = {}) {
    const { first, start, fromForm } = options;
    const body = kind === 'openplay' ? openPlay(context) : tournament(context);
    const dialog = modal({
      title: names[kind] + ' Registration Guide',
      wide: true,
      cancelText: first ? 'Not now' : fromForm ? 'Back to registration' : 'Close',
      confirmText: start ? 'Start registration' : undefined,
      body: '<div class="registration-guide-content"><span class="guide-kicker">Help &amp; User Guide</span>' +
        '<p>' + (first ? 'Review the steps before opening the registration form.' : 'Use this guide to review the registration steps.') +
        '</p>' + body + '</div>',
      onConfirm: () => { dialog.close(); return start(); }
    });
    dialog.host.classList.add('guide-modal-host', 'registration-guide-host');
    const scroll = dialog.host.querySelector('.modal-body');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', names[kind] + ' registration steps');
    return dialog;
  }

  window.PikolRegistrationGuide = { seen, remember, open };
})();
