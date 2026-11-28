(function () {
  'use strict';

  const width = 1080;
  const height = 1350;
  const crestPath = 'icons/wenjelly-v73-192.png';
  const artworkPath = 'assets/booking/openplay-night-court.webp';
  const lime = '#d9ff17';
  const white = '#f6f8fc';
  const ink = '#020d26';
  const images = new Map();
  const dateFormat = new Intl.DateTimeFormat('en-PH', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });
  const feeFormat = new Intl.NumberFormat('en-PH', {
    style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 2
  });

  function loadImage(url) {
    if (!images.has(url)) {
      images.set(url, new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => {
          images.delete(url);
          reject(new Error('The poster artwork could not load. Try again after reconnecting.'));
        };
        image.src = url;
      }));
    }
    return images.get(url);
  }

  function setFont(ctx, size, italic = false, headline = false) {
    ctx.font = (italic ? 'italic 900 ' : '800 ') + size + 'px ' +
      (headline ? 'Impact, "Arial Black", Arial' : 'Arial') + ', sans-serif';
  }

  function lettering(ctx, value, x, y, size, color, maxWidth, italic = false) {
    setFont(ctx, size, italic);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  }

  function wrap(ctx, value, maxWidth) {
    const lines = [];
    let line = '';
    for (const word of value.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const character of word) {
        if (line && ctx.measureText(line + character).width > maxWidth) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawHeadline(ctx, title) {
    const value = (String(title || '').trim() || 'Open Play').toUpperCase();
    const trailingCategory = /\sOPEN PLAY$/.test(value);
    const name = trailingCategory ? value.slice(0, -9).trimEnd() : value;
    const maxWidth = 740;
    const squeeze = .89;
    let lines = [];
    let size = 143;
    for (; size > 38; size -= 3) {
      setFont(ctx, size, true, true);
      lines = wrap(ctx, name, maxWidth / squeeze);
      if (trailingCategory) lines.push('OPEN PLAY');
      if (lines.length <= 3 && size * (1 + (lines.length - 1) * .96) <= 291) break;
    }
    const firstBaseline = 157 + size * .94;
    let lineWidth = 0;
    lines.forEach((line, index) => {
      setFont(ctx, size, true, true);
      lineWidth = Math.min(maxWidth, ctx.measureText(line).width * squeeze);
      ctx.save();
      ctx.translate(63, firstBaseline + index * size * .96);
      ctx.transform(squeeze, -.052, 0, 1, 0, 0);
      ctx.shadowColor = 'rgba(0,0,0,.66)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = index === lines.length - 1 ? lime : white;
      ctx.fillText(line, 0, 0, maxWidth / squeeze);
      ctx.restore();
    });
    const underlineY = firstBaseline + (lines.length - 1) * size * .96 + 22;
    ctx.fillStyle = lime;
    ctx.beginPath();
    ctx.moveTo(63, underlineY);
    ctx.lineTo(63 + lineWidth, underlineY - 40);
    ctx.lineTo(63, underlineY + 7);
    ctx.closePath();
    ctx.fill();
  }

  function timeParts(value) {
    const [, hour, minute] = /^(\d{2}):(\d{2})$/.exec(value || '') || [];
    if (!hour) return null;
    return { clock: (Number(hour) % 12 || 12) + (minute === '00' ? '' : ':' + minute), period: Number(hour) < 12 ? 'AM' : 'PM' };
  }

  function posterSchedule(event) {
    const date = new Date(event.event_date + 'T00:00:00Z');
    const day = Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
    const start = timeParts(event.start_time);
    const end = timeParts(event.end_time);
    const time = start && end
      ? start.clock + (start.period === end.period ? '' : ' ' + start.period) + '–' + end.clock + ' ' + end.period
      : '';
    return [day, time].filter(Boolean).join('  ·  ').toUpperCase();
  }

  function drawArtwork(ctx, artwork) {
    const scale = Math.max(width / artwork.naturalWidth, height / artwork.naturalHeight);
    const imageWidth = artwork.naturalWidth * scale;
    const imageHeight = artwork.naturalHeight * scale;
    ctx.drawImage(artwork, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);

    const headlineShade = ctx.createLinearGradient(0, 0, 880, 504);
    headlineShade.addColorStop(0, 'rgba(2,13,38,.76)');
    headlineShade.addColorStop(.47, 'rgba(2,13,38,.25)');
    headlineShade.addColorStop(1, 'rgba(2,13,38,0)');
    ctx.fillStyle = headlineShade;
    ctx.fillRect(0, 0, width, height);

    const footerShade = ctx.createLinearGradient(0, 910, 0, height);
    footerShade.addColorStop(0, 'rgba(2,13,38,0)');
    footerShade.addColorStop(.38, 'rgba(2,13,38,.53)');
    footerShade.addColorStop(1, 'rgba(2,13,38,.79)');
    ctx.fillStyle = footerShade;
    ctx.fillRect(0, 910, width, height - 910);
  }

  function decodedAt(source, size) {
    const probe = document.createElement('canvas');
    probe.width = probe.height = size;
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, size, size);
    return window.jsQR(ctx.getImageData(0, 0, size, size).data, size, size, {
      inversionAttempts: 'dontInvert'
    })?.data;
  }

  function registrationQr(registrationUrl, crest) {
    if (!window.PIKOL_QR?.canvas || !window.jsQR) {
      throw Error('The QR generator could not load. Refresh the page and try again.');
    }
    const target = document.createElement('canvas');
    target.width = target.height = 254;
    const checks = [254, 169, 141];
    // Find the most readable crest size that also decodes after feed resizing.
    // The default layout falls back to a cleared area away from functional modules.
    const layouts = [{ logoWidth: 46 }, { logoWidth: 41 }, { logoWidth: 36 }, {}, { logoWidth: 28 }, { logoWidth: 22 }];
    for (const options of layouts) {
      try {
        window.PIKOL_QR.canvas(registrationUrl, target, crest, options);
      } catch (error) {
        if (!/branded QR|finder clearance/.test(error.message)) throw error;
        continue;
      }
      if (checks.every(size => decodedAt(target, size) === registrationUrl)) return target;
    }
    throw Error('The registration QR could not be verified. Check that the public Booking Site URL is correct and short.');
  }

  function drawFooter(ctx, event, brand, qr) {
    const x = 63;
    const fee = Number(event.entrance_fee || 0);
    const capacity = Number(event.capacity);
    const venue = String(event.venue_name || event.location || brand.name || '').toUpperCase();
    const courts = String(event.court_name || '').toUpperCase();
    const feeLabel = fee ? feeFormat.format(fee) + ' PER PLAYER' : 'FREE REGISTRATION';
    const offer = feeLabel + (capacity > 0 ? '  ·  ' + capacity + ' SLOTS' : '');
    const box = { x: 765, y: 1006, size: 254 };

    ctx.fillStyle = lime;
    ctx.fillRect(x - 16, 1025, 6, 132);
    lettering(ctx, posterSchedule(event), x, 1056, 33, white, 674, true);
    lettering(ctx, venue, x, 1114, 46, white, 674, true);
    if (courts) lettering(ctx, courts, x, 1154, 24, '#bbd5ff', 674);
    lettering(ctx, offer, x, 1204, 39, white, 674, true);

    ctx.beginPath();
    ctx.moveTo(x + 16, 1235);
    ctx.lineTo(x + 605, 1235);
    ctx.lineTo(x + 584, 1300);
    ctx.lineTo(x - 5, 1300);
    ctx.closePath();
    ctx.fillStyle = lime;
    ctx.fill();
    lettering(ctx, 'REGISTER VIA PIKOL', x + 24, 1281, 42, ink, 540, true);

    ctx.fillStyle = qr ? white : 'rgba(246,248,252,.10)';
    ctx.fillRect(box.x - 5, box.y - 5, box.size + 10, box.size + 10);
    ctx.textAlign = 'center';
    if (qr) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qr, box.x, box.y);
      ctx.imageSmoothingEnabled = true;
      lettering(ctx, 'SCAN TO REGISTER', box.x + box.size / 2, 1295, 22, lime, 264);
    } else {
      ctx.strokeStyle = 'rgba(246,248,252,.48)';
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.size, box.size);
      lettering(ctx, 'REGISTRATION QR', box.x + box.size / 2, box.y + 116, 22, white, 226);
      lettering(ctx, 'ADDED AFTER SAVING', box.x + box.size / 2, box.y + 150, 18, '#bbd5ff', 226);
    }
    ctx.textAlign = 'start';
  }

  async function poster(event, brand = {}, registrationUrl) {
    const [artwork, crest] = await Promise.all([loadImage(artworkPath), loadImage(crestPath)]);
    const logo = brand.logo ? await loadImage(brand.logo).catch(() => crest) : crest;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('This browser does not support poster rendering.');
    const qr = registrationUrl ? registrationQr(registrationUrl, crest) : null;

    drawArtwork(ctx, artwork);
    const logoScale = 112 / Math.max(logo.naturalWidth, logo.naturalHeight);
    ctx.drawImage(logo, 60, 37, logo.naturalWidth * logoScale, logo.naturalHeight * logoScale);
    lettering(ctx, String(brand.name || 'WenJelly Sports Center').toUpperCase(), 197, 104, 41, white, 805, true);
    drawHeadline(ctx, event.title);
    drawFooter(ctx, event, brand, qr);
    if (qr) canvas.dataset.registrationUrl = registrationUrl;
    return canvas;
  }

  function download(canvas, filename) {
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  window.PikolOpenPlayPoster = { poster, download };
})();
