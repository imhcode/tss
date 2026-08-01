/* ============================================================
   ANALYTICS HELPER — pelontar event GA4.
   gtag() & dataLayer didefinisikan oleh Google tag snippet di
   index.html (ID dari .env via {{GA_MEASUREMENT_ID}}).
   ============================================================ */
"use strict";
window.trackEvent = function (name, params) {
  try {
    if (typeof window.gtag === "function") window.gtag("event", name, params || {});
  } catch (e) { /* abaikan */ }
};
