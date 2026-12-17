/* Anyone who has used the app in this browser goes straight to it (/dashboard), so it still opens like
   an app. Loaded in the head, before the page paints. A visit inside the website (its links, the back
   button) isn't sent on: the page remembers it was here for this tab. */
(function () {
  try {
    var seen = sessionStorage.getItem('tdw.site');
    sessionStorage.setItem('tdw.site', '1');
    if (seen) return;
    for (var i = 0; i < localStorage.length; i++) {
      if (localStorage.key(i).indexOf('tdw.') === 0) { location.replace('/dashboard'); return; }
    }
  } catch (e) { /* storage blocked: stay on the page */ }
})();

/* Two navigation lists (the top and the foot of the page): screen readers need a name to tell them apart. */
document.addEventListener('DOMContentLoaded', function () {
  var navs = document.querySelectorAll('header nav, footer nav');
  if (navs[0]) navs[0].setAttribute('aria-label', 'Site');
  if (navs[1]) navs[1].setAttribute('aria-label', 'Footer');
});
