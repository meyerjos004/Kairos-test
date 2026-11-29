// Public by design: the publishable key only works through row-level security (invite list + own rows).
// KING_TEST: the same file serves both sites. Anything under /Kairos-test/ talks to the separate TEST database.
(function () {
  // KING_DOMAIN (Nov 28): TEST also lives at test.kairos.meyerlabs.dev (and localhost / the test desktop app); Live is app.kairos.meyerlabs.dev
  const test = /^\/kairos-test(\/|$)/i.test(location.pathname) || /^test\.kairos\./i.test(location.hostname) || window.KAIROS_CHANNEL === "test";
  window.REWIND = test ? {
    test: true,
    url: "https://cqetawiuvnwkmmcrluxj.supabase.co",
    key: "sb_publishable_lpyZu3BGBfMRHRzEqLmqXw_VbxFAN5U",
    spotify: "7ebb4e11f8a94637b0529753f6f0c51b", google: "795918612368-idq3mt08bq0hgrk2uaeqdkn3v7od2d3t.apps.googleusercontent.com",
  } : {
    url: "https://ojmjhqzmkombxrqlknuw.supabase.co",
    key: "sb_publishable_Omp2Vf0fZPRPlVxVz27O-Q_IXtx-38j",
    spotify: "7ebb4e11f8a94637b0529753f6f0c51b",   // Spotify app Client ID (public). Each person signs into their own Spotify.
    google: "795918612368-idq3mt08bq0hgrk2uaeqdkn3v7od2d3t.apps.googleusercontent.com",    // Google OAuth Client ID (public). Each person signs into their own YouTube.
  };
  if (window.KAIROS_DESKTOP || /Electron/.test(navigator.userAgent) || matchMedia("(display-mode: standalone)").matches) document.documentElement.classList.add("kz-desktop");   // KING_APPNOGET
  // KING_HANDOFF: a device that isn't signed in on this address bounces once to the old address, which hands back the sign-in it remembers.
  window.REWIND.handoff = test ? null : (/^app\.kairos\./i.test(location.hostname) ? "https://meyerjos004.github.io/rewind/handoff.html" : null);
  try { if (location.hash.indexOf("#kzh=") === 0) { window.KZ_HANDOFF = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(location.hash.slice(5)))))); history.replaceState(null, "", location.pathname + location.search); sessionStorage.setItem("kz-handoff", "1"); }
    else if (window.REWIND.handoff && !sessionStorage.getItem("kz-handoff") && !Object.keys(localStorage).some(function (k) { return /^sb-[a-z0-9]+-auth-token$/.test(k); })) {
      sessionStorage.setItem("kz-handoff", "1"); location.replace(window.REWIND.handoff + "?back=" + encodeURIComponent(location.href.replace(/#.*$/, ""))); } } catch (e) {}
  if (test) document.addEventListener("DOMContentLoaded", () => { const b = document.createElement("div"); b.className = "testbadge"; b.textContent = "TEST"; b.title = "Test build: separate database, not the real app"; document.body.appendChild(b); document.title = "TEST · " + document.title; });
})();
