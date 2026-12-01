(() => {
  'use strict';

  const dock = document.querySelector('[data-pikol-dock]');
  const grid = dock?.querySelector('[data-pikol-dock-grid]');
  if (!grid || typeof ResizeObserver === 'undefined') return;

  const buttons = [...grid.querySelectorAll(':scope > button')];
  const admin = dock.dataset.pikolDock === 'admin';
  const more = grid.querySelector('[data-mobile-page="more"]');
  const modalRoot = document.getElementById('modal-root');
  const siteOverlay = document.getElementById('site-overlay');
  const events = document.getElementById('tab-tournaments');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const shape = document.createElement('canvas');
  const context = shape.getContext('2d');
  if (!context) return;
  shape.className = 'pikol-dock-shape';
  shape.setAttribute('aria-hidden', 'true');
  const marker = document.createElement('span');
  marker.className = 'pikol-dock-marker';
  marker.setAttribute('aria-hidden', 'true');
  grid.prepend(shape, marker);

  let tappedButton;
  let raisedButton;
  let center;
  let frame = 0;
  let animation = 0;

  function paint(width, height, x, palette) {
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (shape.width !== pixelWidth || shape.height !== pixelHeight) {
      shape.width = pixelWidth;
      shape.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const left = .75;
    const top = .75;
    const right = width - .75;
    const bottom = height - .75;
    const radius = 18;
    const shoulder = Math.min(42, x - 13, width - x - 13);
    const topLeft = Math.min(left + radius, x - shoulder);
    const topRight = Math.max(right - radius, x + shoulder);

    context.beginPath();
    context.moveTo(topLeft, top);
    context.lineTo(x - shoulder, top);
    context.bezierCurveTo(x - shoulder * .72, top, x - 29, 7, x - 24, 15);
    context.bezierCurveTo(x - 19, 23, x - 11, 27, x, 27);
    context.bezierCurveTo(x + 11, 27, x + 19, 23, x + 24, 15);
    context.bezierCurveTo(x + 29, 7, x + shoulder * .72, top, x + shoulder, top);
    context.lineTo(topRight, top);
    context.quadraticCurveTo(right, top, right, top + radius);
    context.lineTo(right, bottom - radius);
    context.quadraticCurveTo(right, bottom, right - radius, bottom);
    context.lineTo(left + radius, bottom);
    context.quadraticCurveTo(left, bottom, left, bottom - radius);
    context.lineTo(left, top + radius);
    context.quadraticCurveTo(left, top, topLeft, top);
    context.closePath();

    const surface = context.createLinearGradient(0, 0, 0, height);
    surface.addColorStop(0, palette.top);
    surface.addColorStop(1, palette.bottom);
    context.fillStyle = surface;
    context.fill();
    context.strokeStyle = palette.border;
    context.lineWidth = 1;
    context.stroke();
    marker.style.left = `${x}px`;
  }

  function currentBookingLayer(dialog) {
    if (dialog?.querySelector('#checkout-track, .checkout-tracking')) return 'track';
    if (dialog?.matches('.guide-modal-host:not(.registration-guide-host)')) return 'help';
    if (!dialog && siteOverlay && events && !siteOverlay.classList.contains('hidden') && !events.classList.contains('hidden')) return 'events';
    return '';
  }

  function update() {
    frame = 0;
    const shown = buttons.filter(button => !button.hidden && !button.classList.contains('role-hidden'));
    const dialog = modalRoot?.lastElementChild;
    const moreOpen = !!dialog?.hasAttribute('data-pikol-more-host');
    const layer = admin ? '' : currentBookingLayer(dialog);
    const layerButton = {
      track: '[data-track-transaction]', help: '[data-booking-help]', events: '[data-tab="tournaments"]'
    }[layer];
    const selected = (layerButton && shown.find(button => button.matches(layerButton))) ||
      shown.find(button => button.classList.contains('is-active')) || shown[0];
    const raised = shown.includes(more) ? more : selected;
    const reveal = moreOpen ? more : tappedButton === selected ? selected : null;

    dock.toggleAttribute('data-pikol-more-open', moreOpen);
    if (!admin) {
      const body = document.body;
      if (layer) body.dataset.pikolDockLayer = layer;
      else delete body.dataset.pikolDockLayer;
    }
    if (moreOpen) dialog.dataset.pikolMorePageCount = dialog.querySelectorAll('[data-more-page]').length;

    for (const button of buttons) {
      button.toggleAttribute('data-pikol-dock-current', button === selected);
      button.toggleAttribute('data-pikol-dock-raised', button === raised);
      button.toggleAttribute('data-pikol-dock-caption', button === reveal);
      if (!admin) {
        if (button === selected) button.setAttribute('aria-current', layer ? 'true' : 'page');
        else button.removeAttribute('aria-current');
      }
    }

    if (raised && raisedButton !== raised) {
      marker.replaceChildren(raised.querySelector('.ico svg').cloneNode(true));
      raisedButton = raised;
    }
    const bounds = grid.getBoundingClientRect();
    if (animation) cancelAnimationFrame(animation);
    if (!raised || bounds.width === 0 || bounds.height === 0) {
      center = undefined;
      return;
    }

    const active = raised.getBoundingClientRect();
    const target = active.left + active.width / 2 - bounds.left;
    const styles = getComputedStyle(dock);
    const palette = {
      top: styles.getPropertyValue('--pikol-dock-surface-top').trim(),
      bottom: styles.getPropertyValue('--pikol-dock-surface-bottom').trim(),
      border: styles.getPropertyValue('--pikol-dock-outline').trim()
    };
    if (center === undefined || center === target || reduceMotion.matches) {
      center = target;
      paint(bounds.width, bounds.height, center, palette);
      return;
    }
    const from = center;
    const started = performance.now();
    const step = now => {
      const elapsed = Math.min((now - started) / 240, 1);
      center = from + (target - from) * (1 - (1 - elapsed) ** 3);
      paint(bounds.width, bounds.height, center, palette);
      if (elapsed < 1) animation = requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  dock.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!buttons.includes(button)) return;
    tappedButton = button;
    schedule();
  }, true);

  const observer = new MutationObserver(schedule);
  for (const button of buttons) observer.observe(button, {attributes:true,attributeFilter:['class','hidden']});
  if (modalRoot) observer.observe(modalRoot, {childList:true});
  if (siteOverlay) observer.observe(siteOverlay, {attributes:true,attributeFilter:['class']});
  if (events) observer.observe(events, {attributes:true,attributeFilter:['class']});
  observer.observe(document.documentElement, {attributes:true,attributeFilter:['data-theme']});
  new ResizeObserver(schedule).observe(grid);
  window.addEventListener('resize', schedule);
  dock.setAttribute('data-pikol-dock-ready', '');
  document.body.setAttribute('data-pikol-dock-ready', '');
  schedule();
})();
