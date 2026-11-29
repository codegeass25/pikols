(function (global) {
  'use strict';

  function format(value) {
    const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(String(value ?? '').trim());
    if (!match) return '';
    const hour = Number(match[1]);
    if (hour > 23) return '';
    return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  function clock(value, options = {}) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', ...options, hour12: true }).format(date);
  }

  function stamp(value, dateOptions = { dateStyle: 'medium' }, timeZone = 'Asia/Manila') {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const day = new Intl.DateTimeFormat('en-PH', { ...dateOptions, timeZone }).format(date);
    return `${day}, ${clock(date, { timeZone })}`;
  }

  global.PikolTime = { format, clock, stamp };
})(window);
