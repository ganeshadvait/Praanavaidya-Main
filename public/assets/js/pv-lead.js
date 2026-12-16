/*
 * Shared sender for every enquiry form on the site. One submission makes two requests to this
 * site's own proxy (they show separately in DevTools → Network):
 *   POST /api/google-sheet-lead/  the Sheet / enquiry email (existing setup)
 *   POST /api/decentcare-lead/    DecentCare lead tracking, with exactly DecentCare's payload
 * No external API URL is exposed in the browser.
 *
 *   window.pvLead.send(fields) -> Promise<boolean>   (true when the enquiry email/Sheet accepted it)
 *   fields: URLSearchParams or object with form_type, full_name, country_code, phone_number,
 *           email, message, website
 */
(function () {
  'use strict';

  /** DecentCare (OmniLens) tracker IDs: the same values the tracker sends to virtual-numbers/assign. */
  function trackerIds() {
    var ids = { anonymous_id: '', session_id: '' };
    try {
      var t = window.OmnilensTracker;
      var identity = t && typeof t.getIdentity === 'function' ? t.getIdentity() : null;
      ids.anonymous_id = (identity && identity.anonymousId) || localStorage.getItem('anonymous_id') || '';
      ids.session_id = (identity && identity.sessionId) || sessionStorage.getItem('session_id') || '';
    } catch (e) { /* storage blocked: send without analytics IDs */ }
    return ids;
  }

  /** DecentCare phone format: 10 digits for India, otherwise with the country code (e.g. +1...). */
  function decentcarePhone(countryCode, phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    var code = String(countryCode || '+91').replace(/[^\d+]/g, '') || '+91';
    if (code === '+91') return digits.length === 12 && digits.indexOf('91') === 0 ? digits.slice(2) : digits;
    return code + digits;
  }

  function toObject(fields) {
    var out = {};
    if (fields instanceof URLSearchParams) fields.forEach(function (v, k) { out[k] = v; });
    else Object.keys(fields || {}).forEach(function (k) { out[k] = fields[k] == null ? '' : String(fields[k]); });
    return out;
  }

  function sendToSheet(f) {
    var body = new URLSearchParams({
      form_type: f.form_type || 'book_appointment',
      full_name: f.full_name || '',
      country_code: f.country_code || '+91',
      phone_number: f.phone_number || '',
      email: f.email || '',
      message: f.message || '',
      page_url: window.location.href,
      website: f.website || '',
    });
    return fetch('/api/google-sheet-lead/', { method: 'POST', headers: { Accept: 'application/json' }, body: body })
      .then(function (res) { return res.ok; });
  }

  function sendToDecentcare(f) {
    var ids = trackerIds();
    var payload = {
      name: f.full_name || '',
      phone: decentcarePhone(f.country_code, f.phone_number),
      page_url: window.location.href,
      page_title: document.title,
      anonymous_id: ids.anonymous_id,
      session_id: ids.session_id,
      website: f.website || '',
    };
    return fetch('/api/decentcare-lead/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (reply) {
          if (!res.ok) console.warn('[DecentCare] lead was not accepted (' + res.status + '):', reply);
          return res.ok;
        });
      })
      .catch(function (err) {
        console.warn('[DecentCare] lead request failed:', err);
        return false;
      });
  }

  function send(fields) {
    var f = toObject(fields);
    // DecentCare is tracking only: its result never decides what the visitor sees
    sendToDecentcare(f);
    return sendToSheet(f);
  }

  window.pvLead = { send: send, trackerIds: trackerIds };
})();
