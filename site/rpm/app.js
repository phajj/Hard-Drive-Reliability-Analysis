(function () {
  "use strict";

  // Mark the current sample in the switch.
  var page = location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll(".sample-switch a").forEach(function (a) {
    if (a.getAttribute("href") === page) a.setAttribute("aria-current", "page");
  });

  /* Some pages also carry a second fit of the same model with one bad drive model left out
     (DATA.excluded_model, DATA.without_excluded_model). "?exclude=<model>" shows that one. */
  var PAGE_DATA = window.DATA;
  var EXCLUDED_MODEL = PAGE_DATA.excluded_model || null;
  var urlParams = new URLSearchParams(location.search);
  var isExcludingModel = EXCLUDED_MODEL !== null && urlParams.get("exclude") === EXCLUDED_MODEL;
  var DATA = isExcludingModel ? PAGE_DATA.without_excluded_model : PAGE_DATA;
  var SVG_NS = "http://www.w3.org/2000/svg";
  var META = DATA.meta;
  var SUMMARY = DATA.summary;
  var CLASSES = SUMMARY.map(function (c) { return c.rpm; });
  var QUARTERS = DATA.quarters;
  var N = QUARTERS.length;

  /* Running totals per class: CUM[rpm][i] = failures up to and including quarter i */
  var CUM = {};
  CLASSES.forEach(function (rpm) {
    var run = 0;
    CUM[rpm] = DATA.series[rpm].map(function (v) { run += v; return run; });
  });

  function $(id) { return document.getElementById(id); }
  function fmt(n, digits) {
    return Number(n).toLocaleString("en-US", {
      minimumFractionDigits: digits || 0,
      maximumFractionDigits: digits || 0
    });
  }
  // "2026-09-30" -> "09/30/2026" (month/day/year)
  function mdy(iso) {
    var p = String(iso).split("-");
    return p.length === 3 ? p[1] + "/" + p[2] + "/" + p[0] : iso;
  }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function s(tag, attrs, parent) {
    var e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  // Series are RPM classes unless the data says otherwise: the manufacturer comparison
  // passes DATA.labels (key -> display name) and DATA.class_noun (e.g. "manufacturer").
  var LABELS = DATA.labels || null;
  var NOUN = DATA.class_noun || "speed class";
  function label(rpm) { return LABELS ? LABELS[rpm] : rpm + " RPM"; }

  // Manufacturer logos (from Wikimedia Commons). Decorative: the name is always shown as text.
  var LOGOS = { seagate: 1, wd: 1, toshiba: 1 };
  function logo(maker) {
    var wrap = h("span", "logo");
    var img = h("img");
    img.src = "/assets/logos/" + maker + ".svg";
    img.alt = "";
    wrap.appendChild(img);
    return wrap;
  }
  var SHOWS_LOGOS = !!(LABELS || LOGOS[DATA.maker]);

  /* Toggle for the excluded model, under the page's tabs. Each option is a link to this page
     with or without "?exclude=". The scroll position is saved so the reload doesn't jump. */
  var SCROLL_KEY = "restoreScrollY";
  if (EXCLUDED_MODEL !== null) {
    var toggle = h("nav", "sample-switch model-toggle");
    toggle.setAttribute("aria-label", EXCLUDED_MODEL + " drives");
    var excludedNote = PAGE_DATA.excluded_model_note ? " (" + PAGE_DATA.excluded_model_note + ")" : "";
    toggle.appendChild(h("span", "toggle-label", EXCLUDED_MODEL + excludedNote + ":"));
    var toggleOptions = [
      { text: "Included", href: page, isCurrent: !isExcludingModel },
      { text: "Removed", href: page + "?exclude=" + encodeURIComponent(EXCLUDED_MODEL), isCurrent: isExcludingModel }
    ];
    for (var optionIndex = 0; optionIndex < toggleOptions.length; optionIndex++) {
      var option = toggleOptions[optionIndex];
      var optionLink = h("a", "", option.text);
      optionLink.href = option.href;
      if (option.isCurrent) optionLink.setAttribute("aria-current", "true");
      optionLink.addEventListener("click", function (e) {
        // Only a plain click reloads this tab; a ctrl/middle click opens another one
        var isPlainClick = e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
        if (isPlainClick) sessionStorage.setItem(SCROLL_KEY, String(window.scrollY));
      });
      toggle.appendChild(optionLink);
    }
    var tabs = document.querySelector(".sample-switch");
    tabs.insertAdjacentElement("afterend", toggle);
  }

  /* Subtitle */
  var perClass = Array.from(new Set(SUMMARY.map(function (c) { return c.drives; })));
  var perClassText = perClass.length === 1
    ? fmt(perClass[0])
    : fmt(Math.min.apply(null, perClass)) + "–" + fmt(Math.max.apply(null, perClass));
  $("subtitle").textContent =
    "Backblaze drive stats · " + fmt(META.drives) + " drives, " + perClassText +
    " per " + NOUN + " · drives first seen " + mdy(META.first_seen_min) + " to " +
    mdy(META.first_seen_max) + ", followed through " + mdy(META.data_end);

  /* Failure-rate cards */
  var cards = $("cards");
  SUMMARY.forEach(function (c) {
    var card = h("article", "card");
    var lab = h("div", "card-label");
    lab.appendChild(h("span", "swatch rpm-" + c.rpm));
    lab.appendChild(h("span", "", label(c.rpm)));
    // Maker logo: per card on the comparison page, the page's maker on a maker page
    var maker = LABELS ? c.rpm : DATA.maker;
    if (LOGOS[maker]) lab.appendChild(logo(maker));
    card.appendChild(lab);
    card.appendChild(h("div", "afr", c.afr.toFixed(2) + "%"));
    card.appendChild(h("div", "caption", "annualized failure rate"));
    card.appendChild(h("div", "detail",
      fmt(c.failures) + " failures · " + fmt(c.drive_years) + " drive-years · " +
      fmt(c.drives) + " drives"));
    // Model list, collapsed behind "N models ▾" until clicked
    var m = c.models;
    var box = h("details", "models");
    var sum = h("summary", "", m.length + (m.length === 1 ? " model" : " models"));
    sum.appendChild(h("span", "chev"));
    box.appendChild(sum);
    var list = h("ul", "model-list");
    // A model can carry a note (MODEL_NOTES in make_website.py), shown after its name
    var notes = c.model_notes || {};
    m.forEach(function (name) {
      var li = h("li", "", name);
      if (notes[name]) li.appendChild(h("span", "model-note", " (" + notes[name] + ")"));
      list.appendChild(li);
    });
    box.appendChild(list);
    card.appendChild(box);
    // Failure rate per drive-age interval (piecewise-constant rate model), collapsed like the model list
    var intervals = DATA.model && DATA.model[c.rpm] ? DATA.model[c.rpm].intervals : null;
    if (intervals) {
      var ages = h("details", "models");
      // On a model-check page the rates come from another sample (DATA.model_fit_file)
      var ageRatesTitle = DATA.model_fit_file
        ? "Model's failure rate by drive age (fitted to " + DATA.model_fit_file + ")"
        : "Failure rate by drive age";
      var asum = h("summary", "", ageRatesTitle);
      asum.appendChild(h("span", "chev"));
      ages.appendChild(asum);
      var tbl = h("table", "age-rates");
      var head = h("tr");
      ["Age", "Rate", "95% range", "Failures"].forEach(function (t) { head.appendChild(h("th", "", t)); });
      tbl.appendChild(head);
      intervals.forEach(function (b) {
        if (b.rate === null) return; // no drives that old in this class
        var tr = h("tr");
        tr.appendChild(h("td", "", b.to === null ? fmt(b.from) + "+ yr" : fmt(b.from) + "–" + fmt(b.to) + " yr"));
        tr.appendChild(h("td", "", b.rate.toFixed(2) + "%"));
        tr.appendChild(h("td", "", b.low.toFixed(2) + "–" + b.high.toFixed(2) + "%"));
        tr.appendChild(h("td", "", fmt(b.failures)));
        tbl.appendChild(tr);
      });
      ages.appendChild(tbl);
      card.appendChild(ages);
    }
    cards.appendChild(card);
  });

  /* Legend */
  var legend = $("legend");
  CLASSES.forEach(function (rpm) {
    var item = h("span");
    item.appendChild(h("span", "swatch rpm-" + rpm));
    item.appendChild(document.createTextNode(label(rpm)));
    legend.appendChild(item);
  });

  /* Chart geometry. The bottom margin leaves room for the x scroll bar between the year
     labels and the axis title; the right margin holds the y scroll bar. */
  var W = 900, H = 396;
  var M = { top: 16, right: 16, bottom: 60, left: 48 };
  var plotL = M.left, plotR = W - M.right, plotT = M.top, plotB = H - M.bottom;
  var plotW = plotR - plotL, plotH = plotB - plotT;
  var OFFSETS = [-4, 0, 4];
  var DOT_R = 4, DOT_R_ACTIVE = 6;

  var maxVal = 0;
  CLASSES.forEach(function (rpm) {
    CUM[rpm].forEach(function (v) { if (v > maxVal) maxVal = v; });
  });

  var STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  function niceScale(maxv) {
    // First pass: the smallest step giving 4-6 ticks (including 0).
    // Second pass: the smallest step giving at most 6 ticks, so the axis never gets crowded.
    var passes = [
      function (count) { return count >= 4 && count <= 6; },
      function (count) { return count <= 6; }
    ];
    for (var p = 0; p < passes.length; p++) {
      for (var k = 0; k < STEPS.length; k++) {
        var step = STEPS[k];
        var top = Math.max(1, Math.ceil(maxv / step)) * step;
        if (passes[p](top / step + 1)) return { step: step, top: top };
      }
    }
    throw new Error("no axis scale fits");
  }
  var scale = niceScale(maxVal);

  /**
   * Pick a y tick step for a zoomed-in range: the smallest step giving at most 6 ticks.
   *
   * @param {number} span - Height of the visible y range, in failures.
   * @returns {number} The gap between ticks, in failures.
   */
  function tickStep(span) {
    for (var stepIndex = 0; stepIndex < STEPS.length; stepIndex++) {
      var tickCount = Math.floor(span / STEPS[stepIndex]) + 1;
      if (tickCount <= 6) return STEPS[stepIndex];
    }
    return STEPS[STEPS.length - 1];
  }

  /**
   * Limit a number to a range.
   *
   * @param {number} value - The number to limit.
   * @param {number} low - The smallest allowed value.
   * @param {number} high - The largest allowed value.
   * @returns {number} value, moved into [low, high].
   */
  function clamp(value, low, high) {
    return Math.max(low, Math.min(value, high));
  }

  /**
   * The part of the data on screen, in data units.
   *
   * @typedef {Object} View
   * @property {number} x0 - First visible quarter slot (0 to N).
   * @property {number} x1 - End of the last visible quarter slot.
   * @property {number} y0 - Lowest visible failure count (0 to scale.top).
   * @property {number} y1 - Highest visible failure count.
   */

  /* Zoom. Fully zoomed out the view covers everything. Zooming shrinks it, down to
     1/MAX_ZOOM of each axis, but never below MIN_Y_SPAN failures so the y axis always
     has a few whole-number gridlines. */
  var MAX_ZOOM = 20;
  var MIN_Y_SPAN = 4;
  var KEY_ZOOM = 1.5;
  var WHEEL_SPEED = 0.002;
  var WHEEL_LINE_PX = 16;
  var MIN_X_SPAN = N / MAX_ZOOM;
  var MIN_Y_SPAN_ZOOMED = Math.min(scale.top, Math.max(scale.top / MAX_ZOOM, MIN_Y_SPAN));
  /** @type {View} */
  var view = { x0: 0, x1: N, y0: 0, y1: scale.top };

  /**
   * Number of quarter slots on screen.
   *
   * @returns {number} The width of the view, in quarters.
   */
  function xSpan() {
    return view.x1 - view.x0;
  }

  /**
   * Range of failure counts on screen.
   *
   * @returns {number} The height of the view, in failures.
   */
  function ySpan() {
    return view.y1 - view.y0;
  }

  /**
   * Check whether the chart shows all of the data, i.e. isn't zoomed in.
   *
   * @returns {boolean} True when both axes cover their full range.
   */
  function isFullView() {
    return xSpan() >= N && ySpan() >= scale.top;
  }

  /**
   * Check whether the chart can't zoom in any further.
   *
   * @returns {boolean} True when both axes are at their smallest span.
   */
  function isMaxZoom() {
    // Spans are recomputed as end - start, which can land a hair above the minimum
    var tolerance = 1 + 1e-9;
    return xSpan() <= MIN_X_SPAN * tolerance && ySpan() <= MIN_Y_SPAN_ZOOMED * tolerance;
  }

  /**
   * Slide a window so it stays inside [0, full].
   *
   * @param {number} start - The wanted start of the window.
   * @param {number} span - The window's width, at most full.
   * @param {number} full - The end of the whole axis.
   * @returns {number} The start, moved as little as possible to fit.
   */
  function clampStart(start, span, full) {
    return clamp(start, 0, full - span);
  }

  /**
   * Move and resize the view, keeping it inside the data and the zoom limits, then redraw.
   *
   * @param {number} x0 - First visible quarter slot.
   * @param {number} newXSpan - Number of quarter slots to show.
   * @param {number} y0 - Lowest visible failure count.
   * @param {number} newYSpan - Range of failure counts to show.
   */
  function setView(x0, newXSpan, y0, newYSpan) {
    var clampedXSpan = clamp(newXSpan, MIN_X_SPAN, N);
    var clampedYSpan = clamp(newYSpan, MIN_Y_SPAN_ZOOMED, scale.top);
    var newX0 = clampStart(x0, clampedXSpan, N);
    var newY0 = clampStart(y0, clampedYSpan, scale.top);
    view = { x0: newX0, x1: newX0 + clampedXSpan, y0: newY0, y1: newY0 + clampedYSpan };
    render();
  }

  /**
   * Zoom both axes by a factor, keeping one data point fixed on screen.
   *
   * @param {number} anchorX - Quarter slot that stays put.
   * @param {number} anchorY - Failure count that stays put.
   * @param {number} factor - Below 1 zooms in, above 1 zooms out.
   */
  function zoomAround(anchorX, anchorY, factor) {
    var oldXSpan = xSpan();
    var oldYSpan = ySpan();
    var newXSpan = clamp(oldXSpan * factor, MIN_X_SPAN, N);
    var newYSpan = clamp(oldYSpan * factor, MIN_Y_SPAN_ZOOMED, scale.top);
    var xFraction = (anchorX - view.x0) / oldXSpan;
    var yFraction = (anchorY - view.y0) / oldYSpan;
    setView(anchorX - xFraction * newXSpan, newXSpan, anchorY - yFraction * newYSpan, newYSpan);
  }

  /** Zoom all the way out. */
  function resetView() {
    setView(0, N, 0, scale.top);
  }

  /**
   * Pan the view, if needed, so a quarter and its dots are on screen. If the dots span
   * more than the view's height, the view centers on them.
   *
   * @param {number} i - Index of the quarter.
   */
  function keepQuarterInView(i) {
    var newX0 = view.x0;
    if (i < view.x0) newX0 = i;
    else if (i + 1 > view.x1) newX0 = i + 1 - xSpan();

    var lowestCount = Infinity, highestCount = -Infinity;
    for (var classIndex = 0; classIndex < CLASSES.length; classIndex++) {
      var failureCount = CUM[CLASSES[classIndex]][i];
      lowestCount = Math.min(lowestCount, failureCount);
      highestCount = Math.max(highestCount, failureCount);
    }
    var newY0 = view.y0;
    var doDotsFit = highestCount - lowestCount <= ySpan();
    if (!doDotsFit) newY0 = (lowestCount + highestCount) / 2 - ySpan() / 2;
    else if (lowestCount < view.y0) newY0 = lowestCount;
    else if (highestCount > view.y1) newY0 = highestCount - ySpan();

    if (newX0 !== view.x0 || newY0 !== view.y0) setView(newX0, xSpan(), newY0, ySpan());
  }

  /**
   * Convert a quarter slot to an x position for the current view.
   *
   * @param {number} slot - Position along the quarters (0 to N).
   * @returns {number} The x position, in SVG units.
   */
  function xPos(slot) {
    return plotL + (slot - view.x0) / xSpan() * plotW;
  }

  /**
   * The x position of a quarter's center, for the current view.
   *
   * @param {number} i - Index of the quarter.
   * @returns {number} The x position, in SVG units.
   */
  function xCenter(i) {
    return xPos(i + 0.5);
  }

  /**
   * Convert a failure count to a y position for the current view.
   *
   * @param {number} failureCount - The failure count.
   * @returns {number} The y position, in SVG units.
   */
  function yScale(failureCount) {
    return plotB - (failureCount - view.y0) / ySpan() * plotH;
  }

  /**
   * Convert an x position to a quarter slot for the current view.
   *
   * @param {number} svgX - The x position, in SVG units.
   * @returns {number} The quarter slot (fractional) at that position.
   */
  function slotAt(svgX) {
    return view.x0 + (svgX - plotL) / plotW * xSpan();
  }

  /**
   * Convert a y position to a failure count for the current view.
   *
   * @param {number} svgY - The y position, in SVG units.
   * @returns {number} The failure count (fractional) at that position.
   */
  function valueAt(svgY) {
    return view.y0 + (plotB - svgY) / plotH * ySpan();
  }

  /**
   * Find the quarter under a horizontal position in the plot.
   *
   * @param {number} svgX - The x position, in SVG units.
   * @returns {number} Index of the quarter, limited to the data.
   */
  function quarterAt(svgX) {
    var index = Math.floor(slotAt(svgX));
    return clamp(index, 0, N - 1);
  }

  var svg = $("chart-svg");
  var wrap = $("chart-wrap");
  var tip = $("tip");
  svg.setAttribute("viewBox", "0 0 " + W + " " + H);

  /**
   * Convert a mouse or pointer event's position to SVG units.
   *
   * @param {MouseEvent} evt - The event.
   * @returns {{x: number, y: number}} The position in the chart's viewBox.
   */
  function toSvgPoint(evt) {
    var svgRect = svg.getBoundingClientRect();
    var unitsPerPx = W / svgRect.width;
    return { x: (evt.clientX - svgRect.left) * unitsPerPx, y: (evt.clientY - svgRect.top) * unitsPerPx };
  }

  /**
   * Remove every child of an element.
   *
   * @param {Element} element - The element to empty.
   */
  function clearChildren(element) {
    while (element.firstChild) element.removeChild(element.firstChild);
  }

  var firstQ = QUARTERS[0], lastQ = QUARTERS[N - 1];
  svg.setAttribute("aria-label",
    "Dot chart of cumulative failures by quarter from " + firstQ + " to " + lastQ + ", one color per " + (LABELS ? NOUN : "RPM class") + " (" +
    CLASSES.map(label).join(", ") + "). Final totals " +
    SUMMARY.map(function (c) { return label(c.rpm) + " " + fmt(c.failures); }).join(", ") +
    ". Use the Left and Right arrow keys to move between quarters and Escape to hide the tooltip. " +
    "Plus and Minus zoom in and out, and 0 resets the zoom.");

  /* Clip paths. Lines and bands stop at the plot's edges. Dots get room to spare, so a
     highlighted dot on an edge isn't cut in half. */
  var defs = s("defs", {}, svg);
  var plotClip = s("clipPath", { id: "plot-clip" }, defs);
  s("rect", { x: plotL, y: plotT, width: plotW, height: plotH }, plotClip);
  var dotClip = s("clipPath", { id: "dot-clip" }, defs);
  s("rect", {
    x: plotL - DOT_R_ACTIVE, y: plotT - DOT_R_ACTIVE,
    width: plotW + 2 * DOT_R_ACTIVE, height: plotH + 2 * DOT_R_ACTIVE
  }, dotClip);

  /* Layers, back to front */
  var gridLayer = s("g", {}, svg);

  var yTitle = s("text", {
    class: "axis-title",
    x: 0, y: 0,
    "text-anchor": "middle",
    transform: "translate(14," + ((plotT + plotB) / 2) + ") rotate(-90)"
  }, svg);
  yTitle.textContent = "Total failures";

  s("line", { class: "baseline", x1: plotL, x2: plotR, y1: plotB, y2: plotB }, svg);
  var xTickLayer = s("g", {}, svg);
  s("text", {
    class: "axis-title",
    x: (plotL + plotR) / 2, y: H - 8,
    "text-anchor": "middle"
  }, svg).textContent = "Quarter";

  var modelLayer = s("g", { "clip-path": "url(#plot-clip)" }, svg);
  var dotLayer = s("g", { "clip-path": "url(#dot-clip)" }, svg);
  var crosshairLayer = s("g", { "clip-path": "url(#plot-clip)" }, svg);

  /* Dots, including zero counts. Positions are set by render(). */
  var dotsByIdx = [];
  for (var i = 0; i < N; i++) dotsByIdx.push([]);
  CLASSES.forEach(function (rpm, ci) {
    for (var i = 0; i < N; i++) {
      var c = s("circle", { class: "dot rpm-" + rpm, r: DOT_R }, dotLayer);
      dotsByIdx[i].push(c);
    }
  });

  /* Model M1b (failure rate by drive age): 95% range band + expected line, behind the dots.
     Color comes from the class's dot, so pages with their own series keys work too. */
  var MODEL = DATA.model || null;
  var modelShapes = [];

  /** Give each model band and line its class's dot color, which depends on the theme. */
  function colorModelShapes() {
    for (var shapeIndex = 0; shapeIndex < modelShapes.length; shapeIndex++) {
      var shape = modelShapes[shapeIndex];
      var classColor = getComputedStyle(dotsByIdx[0][shape.classIndex]).fill;
      shape.band.setAttribute("fill", classColor);
      shape.line.setAttribute("stroke", classColor);
    }
  }

  if (MODEL) {
    CLASSES.forEach(function (rpm, ci) {
      if (!MODEL[rpm]) return;
      var band = s("polygon", { class: "model-band" }, modelLayer);
      var line = s("polyline", { class: "model-line" }, modelLayer);
      modelShapes.push({ rpm: rpm, classIndex: ci, offset: OFFSETS[ci], band: band, line: line });
    });
    colorModelShapes();
    // The light/dark switch in the site nav changes the dot colors
    document.addEventListener("themechange", colorModelShapes);
    var key = h("span", "model-key");
    key.appendChild(h("span", "line-swatch"));
    key.appendChild(document.createTextNode("Model: failure rate by drive age (shaded: 95% range)"));
    legend.appendChild(key);
  }

  /* Crosshair */
  var crosshair = s("line", {
    class: "crosshair",
    x1: 0, x2: 0, y1: plotT, y2: plotB,
    visibility: "hidden"
  }, crosshairLayer);

  /* Hit target over the whole plot; the quarter comes from the mouse position */
  var hit = s("rect", { class: "hit", x: plotL, y: plotT, width: plotW, height: plotH }, svg);

  /* Scroll bars, shown only while zoomed in: x under the year labels, y right of the plot */
  var BAR_SIZE = 6;
  var X_BAR_Y = plotB + 28;
  var Y_BAR_X = plotR + 5;
  var xBar = s("g", { class: "scrollbar" }, svg);
  var xTrack = s("rect", {
    class: "scroll-track", x: plotL, y: X_BAR_Y, width: plotW, height: BAR_SIZE, rx: BAR_SIZE / 2
  }, xBar);
  var xThumb = s("rect", { class: "scroll-thumb", y: X_BAR_Y, height: BAR_SIZE, rx: BAR_SIZE / 2 }, xBar);
  var yBar = s("g", { class: "scrollbar" }, svg);
  var yTrack = s("rect", {
    class: "scroll-track", x: Y_BAR_X, y: plotT, width: BAR_SIZE, height: plotH, rx: BAR_SIZE / 2
  }, yBar);
  var yThumb = s("rect", { class: "scroll-thumb", x: Y_BAR_X, width: BAR_SIZE, rx: BAR_SIZE / 2 }, yBar);

  /* Quarters get their own labels ("2014 Q3") once each one is at least this wide */
  var MIN_QUARTER_LABEL_PX = 64;

  /**
   * Label for a quarter's x tick: every quarter when zoomed in far enough, otherwise
   * the year at each Q1 (and at the first quarter).
   *
   * @param {number} i - Index of the quarter.
   * @param {boolean} shouldLabelEveryQuarter - Whether there's room to name each quarter.
   * @returns {string|null} The label, or null for no tick.
   */
  function quarterLabel(i, shouldLabelEveryQuarter) {
    if (shouldLabelEveryQuarter) return QUARTERS[i];
    var q1Match = QUARTERS[i].match(/^(\d{4}) Q1$/);
    if (q1Match) return q1Match[1];
    if (i === 0) return QUARTERS[i].slice(0, 4);
    return null;
  }

  /** Draw the gridlines and y labels for the current view. */
  function renderYAxis() {
    clearChildren(gridLayer);
    var yStep = ySpan() >= scale.top ? scale.step : tickStep(ySpan());
    var firstTick = Math.ceil(view.y0 / yStep) * yStep;
    for (var tickValue = firstTick; tickValue <= view.y1; tickValue += yStep) {
      var tickY = yScale(tickValue);
      s("line", { class: "grid", x1: plotL, x2: plotR, y1: tickY, y2: tickY }, gridLayer);
      s("text", { class: "tick", x: plotL - 8, y: tickY + 4, "text-anchor": "end" }, gridLayer)
        .textContent = fmt(tickValue);
    }
  }

  /** Draw the x ticks and labels for the current view. */
  function renderXAxis() {
    clearChildren(xTickLayer);
    var slotPx = plotW / xSpan();
    var shouldLabelEveryQuarter = slotPx >= MIN_QUARTER_LABEL_PX;
    for (var i = 0; i < N; i++) {
      var tickX = xCenter(i);
      if (tickX < plotL || tickX > plotR) continue;
      var text = quarterLabel(i, shouldLabelEveryQuarter);
      if (text === null) continue;
      s("line", { class: "tick-line", x1: tickX, x2: tickX, y1: plotB, y2: plotB + 4 }, xTickLayer);
      s("text", { class: "tick", x: tickX, y: plotB + 18, "text-anchor": "middle" }, xTickLayer)
        .textContent = text;
    }
  }

  /** Move the dots and model shapes to their places in the current view. */
  function renderData() {
    CLASSES.forEach(function (rpm, ci) {
      for (var i = 0; i < N; i++) {
        var dot = dotsByIdx[i][ci];
        dot.setAttribute("cx", xCenter(i) + OFFSETS[ci]);
        dot.setAttribute("cy", yScale(CUM[rpm][i]));
      }
    });
    modelShapes.forEach(function (shape) {
      var classModel = MODEL[shape.rpm];
      var x = function (i) { return xCenter(i) + shape.offset; };
      var top = classModel.high.map(function (v, i) { return x(i) + "," + yScale(Math.min(v, scale.top)); });
      var bottom = classModel.low.map(function (v, i) { return x(i) + "," + yScale(v); }).reverse();
      shape.band.setAttribute("points", top.concat(bottom).join(" "));
      shape.line.setAttribute("points",
        classModel.expected.map(function (v, i) { return x(i) + "," + yScale(v); }).join(" "));
    });
  }

  /**
   * Size and place the scroll bar thumbs, and hide the bars when not zoomed. Also marks the
   * plot as draggable (grab cursor) while zoomed in.
   */
  function renderScrollbars() {
    var isZoomedIn = !isFullView();
    // The plot itself can be dragged only while zoomed in, so only then does it show a grab cursor
    hit.classList.toggle("can-pan", isZoomedIn);
    var barVisibility = isZoomedIn ? "visible" : "hidden";
    xBar.setAttribute("visibility", barVisibility);
    yBar.setAttribute("visibility", barVisibility);
    xThumb.setAttribute("x", plotL + view.x0 / N * plotW);
    xThumb.setAttribute("width", xSpan() / N * plotW);
    yThumb.setAttribute("y", plotT + (scale.top - view.y1) / scale.top * plotH);
    yThumb.setAttribute("height", ySpan() / scale.top * plotH);
  }

  /**
   * Redraw everything that depends on the view. A keyboard tooltip moves with its
   * quarter; a mouse tooltip switches to whichever quarter is now under the mouse.
   */
  function render() {
    renderYAxis();
    renderXAxis();
    renderData();
    renderScrollbars();
    if (hoverIdx === null) update();
    else hoverAt(lastHoverEvent);
  }

  /* Tooltip and highlight */
  var shown = null;
  var hoverIdx = null;
  // The latest mouse event over the plot. Set exactly when hoverIdx is set.
  var lastHoverEvent = null;
  var keyIdx = null;
  // The pointer dragging the plot and where it was last seen, or null when not dragging
  var panDrag = null;
  var keyFocus = false;

  // Writes "total (+new)" for class rpm in quarter i; the "(+new)" part is muted.
  function appendCount(parent, rpm, i) {
    parent.appendChild(document.createTextNode(fmt(CUM[rpm][i]) + " "));
    parent.appendChild(h("span", "new", "(+" + fmt(DATA.series[rpm][i]) + ")"));
  }

  function setRadius(i, r) {
    dotsByIdx[i].forEach(function (c) { c.setAttribute("r", r); });
  }

  /**
   * Put the crosshair on a quarter, or hide it if that quarter is off screen.
   *
   * @param {number} i - Index of the quarter.
   * @returns {boolean} Whether the quarter is on screen.
   */
  function moveCrosshair(i) {
    var crosshairX = xCenter(i);
    var isOnScreen = crosshairX >= plotL && crosshairX <= plotR;
    crosshair.setAttribute("x1", crosshairX);
    crosshair.setAttribute("x2", crosshairX);
    crosshair.setAttribute("visibility", isOnScreen ? "visible" : "hidden");
    return isOnScreen;
  }

  function fillTip(i) {
    clearChildren(tip);
    tip.appendChild(h("div", "q", QUARTERS[i]));
    CLASSES.forEach(function (rpm) {
      var row = h("div", "row");
      row.appendChild(h("span", "swatch rpm-" + rpm));
      row.appendChild(h("span", "", label(rpm)));
      var cnt = h("span", "cnt");
      appendCount(cnt, rpm, i);
      row.appendChild(cnt);
      tip.appendChild(row);
      if (MODEL && MODEL[rpm]) {
        var m = MODEL[rpm];
        tip.appendChild(h("div", "model-row",
          "model " + fmt(m.expected[i]) + " (" + fmt(m.low[i]) + "–" + fmt(m.high[i]) + ")"));
      }
    });
  }

  function placeTip(clientX, clientY) {
    var wr = wrap.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var sl = wrap.scrollLeft, st = wrap.scrollTop;
    var visR = sl + wrap.clientWidth;
    var x = clientX - wr.left + sl + 14;
    if (x + tw > visR - 4) x = clientX - wr.left + sl - tw - 14;
    x = Math.max(sl + 4, Math.min(x, visR - tw - 4));
    var y = clientY - wr.top + st + 14;
    y = Math.max(st + 4, Math.min(y, st + wrap.clientHeight - th - 4));
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }

  function update(evt) {
    var idx = null;
    if (hoverIdx !== null) idx = hoverIdx;
    else if (keyFocus && keyIdx !== null) idx = keyIdx;

    if (shown !== null && shown !== idx) setRadius(shown, DOT_R);
    shown = idx;

    if (idx === null) {
      crosshair.setAttribute("visibility", "hidden");
      tip.hidden = true;
      return;
    }

    setRadius(idx, DOT_R_ACTIVE);
    var isOnScreen = moveCrosshair(idx);
    if (!isOnScreen) {
      // Panned or zoomed away from the highlighted quarter
      tip.hidden = true;
      return;
    }
    fillTip(idx);
    tip.hidden = false;

    var svgRect = svg.getBoundingClientRect();
    var pxPerUnit = svgRect.width / W;
    if (evt && typeof evt.clientX === "number") {
      placeTip(evt.clientX, evt.clientY);
    } else {
      placeTip(svgRect.left + xCenter(idx) * pxPerUnit, svgRect.top + plotT * pxPerUnit);
    }
  }

  /**
   * Show the tooltip for the quarter under the mouse.
   *
   * @param {MouseEvent} e - A mouse event over the plot.
   */
  function hoverAt(e) {
    if (panDrag !== null) return; // no tooltip while dragging the plot
    lastHoverEvent = e;
    hoverIdx = quarterAt(toSvgPoint(e).x);
    update(e);
  }
  hit.addEventListener("mouseenter", hoverAt);
  hit.addEventListener("mousemove", hoverAt);
  hit.addEventListener("mouseleave", function () {
    hoverIdx = null;
    lastHoverEvent = null;
    update();
  });

  /* Scroll wheel zooms around the mouse. When there's nothing left to zoom (scrolling
     down fully zoomed out, or up fully zoomed in) and for sideways swipes, the event is
     left alone so the page and the chart's wrapper still scroll. */
  svg.addEventListener("wheel", function (e) {
    var isMostlySideways = Math.abs(e.deltaX) >= Math.abs(e.deltaY);
    if (isMostlySideways) return;
    var isZoomingOut = e.deltaY > 0;
    if (isZoomingOut && isFullView()) return;
    if (!isZoomingOut && isMaxZoom()) return;
    e.preventDefault();
    var deltaPx = e.deltaY;
    if (e.deltaMode === 1) deltaPx *= WHEEL_LINE_PX;
    else if (e.deltaMode === 2) deltaPx *= plotH;
    var point = toSvgPoint(e);
    var plotX = clamp(point.x, plotL, plotR);
    var plotY = clamp(point.y, plotT, plotB);
    if (hoverIdx !== null) lastHoverEvent = e;
    zoomAround(slotAt(plotX), valueAt(plotY), Math.exp(deltaPx * WHEEL_SPEED));
  }, { passive: false });

  /* Double-click resets the zoom, except on the scroll bars, where it's a fast drag or click */
  svg.addEventListener("dblclick", function (e) {
    var isOnScrollbar = e.target.closest(".scrollbar") !== null;
    if (isOnScrollbar) return;
    resetView();
  });

  /**
   * Let a scroll bar thumb be dragged.
   *
   * @param {SVGElement} thumb - The thumb to drag.
   * @param {function(number, number, View): void} onDrag - Called on each move with the
   *   distance dragged in SVG units (x, y) and the view when the drag started.
   */
  function makeDraggable(thumb, onDrag) {
    var dragStart = null;
    thumb.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      thumb.setPointerCapture(e.pointerId);
      dragStart = { point: toSvgPoint(e), view: view };
      thumb.classList.add("dragging");
    });
    thumb.addEventListener("pointermove", function (e) {
      if (dragStart === null) return;
      var point = toSvgPoint(e);
      onDrag(point.x - dragStart.point.x, point.y - dragStart.point.y, dragStart.view);
    });
    /** Stop dragging when the pointer is released or the drag is cancelled. */
    function endDrag() {
      dragStart = null;
      thumb.classList.remove("dragging");
    }
    thumb.addEventListener("pointerup", endDrag);
    thumb.addEventListener("pointercancel", endDrag);
  }

  makeDraggable(xThumb, function (dx, dy, startView) {
    var slotsMoved = dx / plotW * N;
    setView(startView.x0 + slotsMoved, xSpan(), view.y0, ySpan());
  });
  makeDraggable(yThumb, function (dx, dy, startView) {
    var failuresMoved = -dy / plotH * scale.top;
    setView(view.x0, xSpan(), startView.y0 + failuresMoved, ySpan());
  });

  /* Dragging the plot moves the view with the mouse, like grabbing a map. It only does
     something while zoomed in: fully zoomed out there's nowhere to move. Each move shifts
     the current view by that move's distance, so zooming with the wheel mid-drag doesn't
     make it jump. Only the first pointer drags; a second finger is ignored. */
  hit.addEventListener("pointerdown", function (e) {
    var isPrimaryButton = e.button === 0;
    var isAlreadyDragging = panDrag !== null;
    if (!isPrimaryButton || isAlreadyDragging || isFullView()) return;
    // Stops text selection, but also stops the click focusing the chart, so focus it here
    e.preventDefault();
    svg.focus({ preventScroll: true });
    hit.setPointerCapture(e.pointerId);
    panDrag = { pointerId: e.pointerId, lastPoint: toSvgPoint(e) };
    hit.classList.add("panning");
    hoverIdx = null;
    lastHoverEvent = null;
    update();
  });
  hit.addEventListener("pointermove", function (e) {
    var isDraggingPointer = panDrag !== null && e.pointerId === panDrag.pointerId;
    if (!isDraggingPointer) return;
    var point = toSvgPoint(e);
    var slotsMoved = (point.x - panDrag.lastPoint.x) / plotW * xSpan();
    var failuresMoved = (point.y - panDrag.lastPoint.y) / plotH * ySpan();
    panDrag.lastPoint = point;
    setView(view.x0 - slotsMoved, xSpan(), view.y0 + failuresMoved, ySpan());
  });

  /**
   * Stop dragging the plot, and show the tooltip again if the mouse is still over it.
   *
   * @param {PointerEvent} e - The pointer event that ended the drag.
   */
  function endPan(e) {
    var isDraggingPointer = panDrag !== null && e.pointerId === panDrag.pointerId;
    if (!isDraggingPointer) return;
    panDrag = null;
    hit.classList.remove("panning");
    var isRelease = e.type === "pointerup";
    var elementUnderPointer = document.elementFromPoint(e.clientX, e.clientY);
    if (isRelease && elementUnderPointer === hit) hoverAt(e);
  }
  hit.addEventListener("pointerup", endPan);
  hit.addEventListener("pointercancel", endPan);

  /* Clicking a scroll bar track centers the view on that spot */
  xTrack.addEventListener("pointerdown", function (e) {
    var centerSlot = (toSvgPoint(e).x - plotL) / plotW * N;
    setView(centerSlot - xSpan() / 2, xSpan(), view.y0, ySpan());
  });
  yTrack.addEventListener("pointerdown", function (e) {
    var centerValue = (plotB - toSvgPoint(e).y) / plotH * scale.top;
    setView(view.x0, xSpan(), centerValue - ySpan() / 2, ySpan());
  });

  svg.addEventListener("focus", function () {
    // A mouse click also focuses the chart; only keyboard focus should pin a tooltip,
    // otherwise it stays stuck after the mouse leaves.
    if (!svg.matches(":focus-visible")) return;
    keyFocus = true;
    if (keyIdx === null) keyIdx = N - 1;
    update();
  });
  svg.addEventListener("blur", function () {
    keyFocus = false;
    update();
  });
  svg.addEventListener("keydown", function (e) {
    keyFocus = true; // arrow keys after a mouse click still work
    var cur = keyIdx === null ? N - 1 : keyIdx;
    // Keyboard zoom centers on the selected quarter, or on the middle of the view if none is selected
    var zoomAnchorX = keyIdx === null ? (view.x0 + view.x1) / 2 : keyIdx + 0.5;
    if (e.key === "ArrowLeft") {
      keyIdx = Math.max(0, cur - 1);
      keepQuarterInView(keyIdx);
    } else if (e.key === "ArrowRight") {
      keyIdx = Math.min(N - 1, cur + 1);
      keepQuarterInView(keyIdx);
    } else if (e.key === "+" || e.key === "=") {
      zoomAround(zoomAnchorX, view.y0, 1 / KEY_ZOOM);
    } else if (e.key === "-") {
      zoomAround(zoomAnchorX, view.y0, KEY_ZOOM);
    } else if (e.key === "0") {
      resetView();
    } else if (e.key === "Escape") {
      keyIdx = null;
      update();
      return;
    } else {
      return;
    }
    e.preventDefault();
    update();
  });

  /* How to zoom, under the chart */
  wrap.insertAdjacentElement("afterend", h("p", "note",
    "Scroll on the chart to zoom in and out. Drag the chart or the scroll bars to move around, or double-click to zoom back out."));

  render();

  /* Footer */
  var footer = $("footer");
  footer.appendChild(h("p", "", "A drive’s failure date is the last day it reported. Backblaze marks failure = 1 on that day."));
  footer.appendChild(h("p", "", "AFR (annualized failure rate) = failures / drive-years, where drive-years = days observed / 365."));
  if (MODEL) {
    footer.appendChild(h("p", "", "Model line (piecewise-constant rate): drive age is split into one-year age intervals " +
      "(0–1, 1–2, … 8+ years), and each class gets its own failure rate in each interval, r = failures / drive-years " +
      "in that interval. A drive’s age is its power-on hours at its first report plus the time since. The expected " +
      "total by a quarter adds up, for every interval, r × drive-years spent in that interval up to that quarter. The " +
      "shaded band is the 95% Poisson range around it, quarter by quarter. Dots outside it mean the model misses there."));
    if (DATA.model_fit_file) {
      footer.appendChild(h("p", "", "Model check: the rates were fitted to " + DATA.model_fit_file +
        " and never saw these drives. They're applied unchanged to this sample's " +
        "drive-years, so the line is a prediction, not a fit."));
      var checkNotes = DATA.model_check_notes || [];
      for (var noteIndex = 0; noteIndex < checkNotes.length; noteIndex++) {
        footer.appendChild(h("p", "", checkNotes[noteIndex]));
      }
    }
  }
  footer.appendChild(h("p", "", "Source: Backblaze Hard Drive Data, sample file " + META.sample_file + "."));
  footer.appendChild(h("p", "", "Generated " + mdy(META.generated) + "."));
  if (isExcludingModel) {
    footer.appendChild(h("p", "", "With " + EXCLUDED_MODEL + " removed, the model is the same; its rates are " +
      "re-estimated from the remaining drives."));
  }
  if (SHOWS_LOGOS) {
    footer.appendChild(h("p", "", "Seagate, Western Digital (WD) and Toshiba logos are trademarks of their owners, " +
      "used only to identify each company. This is a student project and isn't affiliated with or endorsed by any of them."));
  }

  /* Back to where the reader was before switching the toggle. Waits for "load" because the
     site nav (nav.js draws it on DOMContentLoaded) and the fonts change the page height
     after this script runs. */
  var savedScrollY = sessionStorage.getItem(SCROLL_KEY);
  if (savedScrollY !== null) {
    sessionStorage.removeItem(SCROLL_KEY);
    window.addEventListener("load", function () {
      window.scrollTo(0, Number(savedScrollY));
    });
  }
})();
