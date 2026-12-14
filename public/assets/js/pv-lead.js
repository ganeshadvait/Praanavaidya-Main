/*
 * Shared sender for every enquiry form on the site.
 * Posts to this site's own proxy (/api/lead/), which forwards the enquiry to the hospital's
 * email (Google Apps Script) and to DecentCare. No external API URL is exposed in the browser.
 *
 *   window.pvLead.send(fields) -> Promise<boolean>   (fields: URLSearchParams or plain object)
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

  function send(fields) {
    var body = new URLSearchParams();
    if (fields instanceof URLSearchParams) {
      fields.forEach(function (v, k) { body.append(k, v); });
    } else {
      Object.keys(fields || {}).forEach(function (k) { body.append(k, fields[k] == null ? '' : fields[k]); });
    }
    var ids = trackerIds();
    body.set('page_url', window.location.href);
    body.set('page_title', document.title);
    body.set('anonymous_id', ids.anonymous_id);
    body.set('session_id', ids.session_id);
    if (!body.has('website')) body.set('website', '');

    return fetch('/api/lead/', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: body,
    }).then(function (res) { return res.ok; });
  }

  window.pvLead = { send: send, trackerIds: trackerIds };
})();
