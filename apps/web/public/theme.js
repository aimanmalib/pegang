// Sets the colour theme before the first paint (J4f): the saved choice, else the device setting. Kept tiny and in sync with
// src/theme.ts, which owns the switch and the storage key "pegang.theme".
(function () {
  var t = null;
  try {
    t = window.localStorage.getItem("pegang.theme");
  } catch (e) {}
  if (t !== "dark" && t !== "light") t = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
})();
