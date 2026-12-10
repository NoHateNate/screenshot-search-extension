/* Shared theme toggle. Load this script from the document head so the
   saved choice is applied before the first paint. A control with
   [data-theme-toggle] switches between light and dark. The choice is
   stored in localStorage under the key "theme". With no saved choice,
   the page follows prefers-color-scheme. */
(function () {
  var KEY = "theme";
  var root = document.documentElement;

  function readStored() {
    try {
      var value = localStorage.getItem(KEY);
      return value === "light" || value === "dark" ? value : "";
    } catch (error) {
      return "";
    }
  }

  var stored = readStored();
  var media = window.matchMedia("(prefers-color-scheme: dark)");

  function effective() {
    if (stored === "light" || stored === "dark") return stored;
    return media.matches ? "dark" : "light";
  }

  function applyAttribute() {
    root.setAttribute("data-theme", effective());
  }

  function syncThemeColor() {
    var bg = getComputedStyle(root).getPropertyValue("--color-bg").trim();
    if (!bg) return;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i += 1) metas[i].setAttribute("content", bg);
  }

  function syncButtons() {
    var mode = effective();
    var next = mode === "dark" ? "light" : "dark";
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < buttons.length; i += 1) {
      var button = buttons[i];
      button.setAttribute("aria-pressed", mode === "dark" ? "true" : "false");
      button.setAttribute(
        "aria-label",
        next === "dark" ? "Switch to dark theme" : "Switch to light theme",
      );
    }
  }

  function refresh() {
    applyAttribute();
    syncButtons();
    syncThemeColor();
  }

  applyAttribute();

  function bind() {
    var buttons = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].addEventListener("click", function () {
        stored = effective() === "dark" ? "light" : "dark";
        try {
          localStorage.setItem(KEY, stored);
        } catch (error) {
          /* The page still switches for this visit when storage is blocked. */
        }
        refresh();
      });
    }
    refresh();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();

  media.addEventListener("change", function () {
    if (stored === "light" || stored === "dark") return;
    refresh();
  });
})();
