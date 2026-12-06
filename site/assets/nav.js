// Shared site nav. Every page includes this file and a <nav id="site-nav"></nav>.
// To add a topic: add an entry to TOPICS. "soon" topics show as greyed-out cards on the homepage
// and stay out of the nav bar.
(function () {
  "use strict";

  var TOPICS = [
    {
      id: "rpm",
      title: "Spin speed",
      href: "/rpm/",
      blurb: "Do 7200 RPM drives fail more often than 5700 and 5900 RPM drives? Annualized failure rate and failures over time for each speed class.",
      status: "live"
    },
    {
      id: "models",
      title: "Model vs model",
      href: "/models/",
      blurb: "Power-on hours at failure and failures per drive-year for each HDD model and capacity, run for each manufacturer.",
      status: "soon"
    },
    {
      id: "manufacturers",
      title: "Seagate vs Western Digital vs Toshiba",
      href: "/manufacturers/",
      blurb: "The spin speed page for each of the three big manufacturers: failure rate per RPM class and failures over time.",
      status: "live"
    }
  ];

  /*
   * Color theme. With no saved choice the site follows the system setting (the CSS checks
   * prefers-color-scheme). A saved choice sets data-theme on <html>, which the CSS checks
   * first. Pages load this script without "defer", so this runs before the page is drawn
   * and the saved theme never flashes the wrong colors.
   */
  var THEME_KEY = "theme";
  var root = document.documentElement;
  var darkSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

  /**
   * Check that a value names one of the site's themes.
   *
   * @param {unknown} value - The value to check, e.g. a saved setting.
   * @returns {boolean} True for "light" or "dark".
   */
  function isValidTheme(value) {
    return value === "light" || value === "dark";
  }

  /**
   * Read the theme the reader picked earlier.
   *
   * @returns {string|null} "light" or "dark", or null if they never picked one.
   */
  function readSavedTheme() {
    try {
      var savedTheme = localStorage.getItem(THEME_KEY);
      return isValidTheme(savedTheme) ? savedTheme : null;
    } catch (storageError) {
      return null; // storage blocked, e.g. some private windows
    }
  }

  /**
   * Work out which theme the page shows right now.
   *
   * @returns {string} "light" or "dark".
   */
  function currentTheme() {
    var chosenTheme = root.getAttribute("data-theme");
    if (isValidTheme(chosenTheme)) return chosenTheme;
    return darkSchemeQuery.matches ? "dark" : "light";
  }

  /**
   * The theme a click on the button switches to.
   *
   * @returns {string} "light" when the page is dark, otherwise "dark".
   */
  function oppositeTheme() {
    return currentTheme() === "dark" ? "light" : "dark";
  }

  /**
   * Switch the page to a theme and remember it. Fires "themechange" on document so
   * scripts that copy colors into the page (like the charts) can update them.
   *
   * @param {string} theme - "light" or "dark".
   */
  function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (storageError) {
      // storage blocked: the choice still applies to this page
    }
    document.dispatchEvent(new CustomEvent("themechange"));
  }

  var initialTheme = readSavedTheme();
  if (initialTheme !== null) root.setAttribute("data-theme", initialTheme);

  /**
   * Build the button that switches between light and dark.
   *
   * @returns {HTMLButtonElement} The button, labeled with the theme it switches to.
   */
  function makeThemeButton() {
    var button = el("button", "theme-toggle");
    button.type = "button";
    /** Label the button with the theme a click switches to. */
    function updateLabel() {
      var nextTheme = oppositeTheme();
      button.textContent = nextTheme === "light" ? "☀ Light mode" : "☾ Dark mode";
      button.setAttribute("aria-label", "Switch to " + nextTheme + " mode");
    }
    button.addEventListener("click", function () {
      setTheme(oppositeTheme());
      updateLabel();
    });
    /**
     * With no saved choice, a system theme change flips the page: fix the label and tell
     * the charts. With a saved choice nothing visible changes, so this just reapplies the
     * same label and colors.
     */
    function onSystemThemeChange() {
      updateLabel();
      document.dispatchEvent(new CustomEvent("themechange"));
    }
    // Older Safari (before 14) only has addListener
    if (darkSchemeQuery.addEventListener) {
      darkSchemeQuery.addEventListener("change", onSystemThemeChange);
    } else {
      darkSchemeQuery.addListener(onSystemThemeChange);
    }
    updateLabel();
    return button;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // "/rpm/all_eras.html" -> "rpm"; "/" -> "" (home)
  var section = location.pathname.replace(/^\/+/, "").split("/")[0];
  if (section === "index.html") section = "";

  function renderNav(nav) {
    nav.setAttribute("aria-label", "Site");
    var inner = el("div", "site-nav-inner");
    var brand = el("a", "site-nav-brand", "Drive Reliability");
    brand.href = "/";
    inner.appendChild(brand);

    var links = el("div", "site-nav-links");
    var items = [{ id: "", title: "Home", href: "/" }].concat(
      TOPICS.filter(function (t) { return t.status === "live"; })
    );
    items.forEach(function (t) {
      var a = el("a", "site-nav-link", t.title);
      a.href = t.href;
      if (t.id === section) a.setAttribute("aria-current", "page");
      links.appendChild(a);
    });
    inner.appendChild(links);
    inner.appendChild(makeThemeButton());
    nav.appendChild(inner);
  }

  function renderCards(box) {
    TOPICS.forEach(function (t) {
      var live = t.status === "live";
      var card = el(live ? "a" : "div", "topic-card" + (live ? "" : " soon"));
      if (live) card.href = t.href;
      card.appendChild(el("h3", "", t.title));
      card.appendChild(el("p", "", t.blurb));
      card.appendChild(el("span", "topic-cta", live ? "Open →" : "Coming soon"));
      box.appendChild(card);
    });
  }

  function init() {
    var nav = document.getElementById("site-nav");
    if (nav) renderNav(nav);
    var cards = document.getElementById("topic-cards");
    if (cards) renderCards(cards);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
