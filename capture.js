/* Handwriting capture page. Local only: nothing is uploaded anywhere.
   Saves one JSON file per letter (plus an optional SVG preview). */
(function () {
  "use strict";

  // ---------- the 62 letters, in order ----------
  var LETTERS = [];
  var i;
  for (i = 0; i < 26; i++) LETTERS.push({ ch: String.fromCharCode(65 + i), kind: "capital", prefix: "cap", name: "Capital " + String.fromCharCode(65 + i) });
  for (i = 0; i < 26; i++) LETTERS.push({ ch: String.fromCharCode(97 + i), kind: "small", prefix: "low", name: "Small " + String.fromCharCode(97 + i) });
  for (i = 0; i < 10; i++) LETTERS.push({ ch: String(i), kind: "number", prefix: "num", name: "Number " + i });

  // Punctuation Robin gave Designer, in notebook order.
  // Italic, underlining and capital letter are left out: they have no symbol of their own.
  // The page shows the symbol and the name. No pictures.
  var PUNCT = [
    { ch: "\u2026", name: "Ellipsis", slug: "ellipsis" },
    { ch: "'", name: "Apostrophe", slug: "apostrophe" },
    { ch: "/", name: "Slash or stroke", slug: "slash-or-stroke" },
    { ch: "\u201c \u201d", name: "Speech marks", slug: "speech-marks" },
    { ch: "[ ]", name: "Square brackets", slug: "square-brackets" },
    { ch: "( )", name: "Brackets", slug: "brackets" },
    { ch: "-", name: "Hyphen", slug: "hyphen" },
    { ch: "\u2014", name: "Dash", slug: "dash" },
    { ch: ":", name: "Colon", slug: "colon" },
    { ch: ".", name: "Full stop", slug: "full-stop" },
    { ch: "?", name: "Question mark", slug: "question-mark" },
    { ch: "!", name: "Exclamation mark", slug: "exclamation-mark" },
    { ch: ",", name: "Comma", slug: "comma" }
  ];
  for (i = 0; i < PUNCT.length; i++) {
    LETTERS.push({ ch: PUNCT[i].ch, kind: "punctuation", prefix: "punct", name: PUNCT[i].name, slug: PUNCT[i].slug });
  }

  // ---------- layout, in design points (half the 2732x2048 still pixels) ----------
  var LAYOUTS = {
    landscape: { w: 1366, h: 1024, lines: [636, 736, 836, 936] },
    portrait:  { w: 1024, h: 1366, lines: [804, 956, 1108, 1260] }
  };

  var stage = document.getElementById("stage");
  var ink = document.getElementById("ink");
  var ctx = ink.getContext("2d");
  var nameEl = document.getElementById("hdr-name");
  var countEl = document.getElementById("hdr-count");
  var statusEl = document.getElementById("status");
  var guidesTop = document.getElementById("guides-top");

  var STORE_KEY = "handwriting-capture-v1";
  var index = 0;
  var letters = LETTERS.map(function () { return { strokes: [], letterStart: null, layout: null }; });
  var current = null;      // stroke being written
  var activeId = null;     // pointerId being tracked
  var layoutName = "landscape";
  var scale = 1;


  function layout() { return LAYOUTS[layoutName]; }

  function fit() {
    var vw = window.innerWidth, vh = window.innerHeight;
    layoutName = vh > vw ? "portrait" : "landscape";
    // A letter keeps the layout it was started in, so turning the iPad mid-letter
    // never mixes two coordinate systems in one saved file.
    var cur = letters[index];
    if (cur && cur.layout && (cur.strokes.length || current)) layoutName = cur.layout;
    var L = layout();
    stage.classList.toggle("portrait", layoutName === "portrait");
    if (layoutName === "portrait") {
      var gs = stage.querySelectorAll(".guide");
      Array.prototype.forEach.call(gs, function (g) {
        var k = g.getAttribute("data-line");
        var y = { "top": L.lines[0], "upper middle": L.lines[1], "lower middle": L.lines[2], "base": L.lines[3] }[k];
        g.style.top = y + "px";
      });
      var labels = [[".l-top", 0], [".l-um", 1], [".l-lm", 2], [".l-base", 3]];
      labels.forEach(function (p) {
        Array.prototype.forEach.call(stage.querySelectorAll(p[0]), function (el) {
          el.style.top = (L.lines[p[1]] - 23) + "px";
        });
      });
    } else {
      Array.prototype.forEach.call(stage.querySelectorAll(".guide, .glabel"), function (el) { el.style.top = ""; });
    }
    scale = Math.min(vw / L.w, vh / L.h);
    var ox = (vw - L.w * scale) / 2, oy = (vh - L.h * scale) / 2;
    stage.style.transform = "translate(" + ox + "px," + oy + "px) scale(" + scale + ")";
    resizeCanvas();
    redraw();
    fitHeader();
  }

  function resizeCanvas() {
    var L = layout();
    var dpr = window.devicePixelRatio || 1;
    var px = Math.max(1, Math.round(dpr * scale * 100) / 100);
    ink.width = Math.round(L.w * px);
    ink.height = Math.round(L.h * px);
    ctx.setTransform(ink.width / L.w, 0, 0, ink.height / L.h, 0, 0);
  }

  // ---------- drawing (display only; saved data is the raw samples) ----------
  var INK_WIDTH = 17; // design points, matches the chalk letters on the stills
  function drawStroke(st) {
    var pts = st.points;
    if (!pts.length) return;
    ctx.strokeStyle = "rgb(250,250,247)";
    ctx.fillStyle = "rgb(250,250,247)";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, widthFor(pts[0]) / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    for (var k = 1; k < pts.length; k++) {
      ctx.lineWidth = (widthFor(pts[k - 1]) + widthFor(pts[k])) / 2;
      ctx.beginPath();
      ctx.moveTo(pts[k - 1].x, pts[k - 1].y);
      ctx.lineTo(pts[k].x, pts[k].y);
      ctx.stroke();
    }
  }
  function widthFor(p) {
    // pen pressure gently changes the shown width; mouse stays at the normal width
    if (p.pointer === "pen" && p.pressure > 0) return INK_WIDTH * (0.55 + 0.9 * p.pressure);
    return INK_WIDTH;
  }
  function redraw() {
    var L = layout();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ink.width, ink.height);
    ctx.restore();
    letters[index].strokes.forEach(drawStroke);
    if (current) drawStroke(current);
  }

  // ---------- header ----------
  function showHeader() {
    var item = LETTERS[index];
    nameEl.textContent = "";
    nameEl.style.fontSize = "";
    nameEl.style.top = "";
    nameEl.classList.toggle("punct", item.kind === "punctuation");
    if (item.kind === "punctuation") {
      var sym = document.createElement("span");
      sym.className = "hdr-sym";
      sym.textContent = item.ch;
      var word = document.createElement("span");
      word.className = "hdr-word";
      word.textContent = item.name;
      nameEl.appendChild(sym);
      nameEl.appendChild(document.createTextNode("   "));
      nameEl.appendChild(word);
    } else {
      nameEl.textContent = item.name;
    }
    countEl.textContent = (index + 1) + " of " + LETTERS.length;
    document.getElementById("btn-next").disabled = index >= LETTERS.length - 1;
    document.getElementById("btn-prev").disabled = index <= 0;
    fitHeader();
  }

  function fitHeader() {
    nameEl.style.fontSize = "75px";
    var item = LETTERS[index];
    // Tall marks such as ? and ! reach up into "Write this letter" at the normal height.
    nameEl.style.top = item.kind === "punctuation" ? "282px" : "";
    var L = layout();
    var rightLimit = L.w - 60;
    if (layoutName === "landscape") {
      var cr = countEl.getBoundingClientRect();
      var sr = stage.getBoundingClientRect();
      if (scale) rightLimit = (cr.left - sr.left) / scale - 28;
    }
    var avail = rightLimit - 80;
    var size = 75;
    while (size > 34 && nameEl.scrollWidth > avail + 1) {
      size -= 1;
      nameEl.style.fontSize = size + "px";
    }
  }

  // ---------- persistence (this browser only) ----------
  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ index: index, letters: letters }));
    } catch (e) { /* storage unavailable: keep working in memory */ }
  }
  function loadLocal() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && Array.isArray(data.letters) && data.letters.length === LETTERS.length) {
        letters = data.letters;
        if (typeof data.index === "number" && data.index >= 0 && data.index < LETTERS.length) index = data.index;
      } else if (data && Array.isArray(data.letters) && data.letters.length === 62 && LETTERS.length > 62) {
        // Keep letters already written before the punctuation marks were added.
        for (var k = 0; k < 62; k++) letters[k] = data.letters[k];
        if (typeof data.index === "number" && data.index >= 0 && data.index < 62) index = data.index;
      }
    } catch (e) { /* ignore bad or unavailable storage */ }
  }

  // ---------- pointer capture ----------
  function isDrawingPointer(e) {
    if (e.pointerType === "pen") return true;
    if (e.pointerType === "mouse") return e.button === 0 || e.buttons === 1 || e.type !== "pointerdown";
    return false; // finger and palm ("touch") never draw
  }

  function toStage(e) {
    var r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }

  function round(v, n) { var m = Math.pow(10, n); return Math.round(v * m) / m; }

  function addSample(e) {
    var p = toStage(e);
    var L = letters[index];
    var pt = {
      x: round(p.x, 2),
      y: round(p.y, 2),
      t_ms: round(e.timeStamp - current.t0, 2),
      pressure: typeof e.pressure === "number" ? round(e.pressure, 4) : null,
      pointer: e.pointerType
    };
    if (typeof e.tiltX === "number") pt.tiltX = e.tiltX;
    if (typeof e.tiltY === "number") pt.tiltY = e.tiltY;
    if (typeof e.azimuthAngle === "number") pt.azimuth_deg = round(e.azimuthAngle * 180 / Math.PI, 2);
    else if (typeof e.tiltX === "number" && typeof e.tiltY === "number" && (e.tiltX !== 0 || e.tiltY !== 0)) {
      pt.azimuth_deg = round((Math.atan2(e.tiltY, e.tiltX) * 180 / Math.PI + 360) % 360, 2);
    }
    if (typeof e.altitudeAngle === "number") pt.altitude_deg = round(e.altitudeAngle * 180 / Math.PI, 2);
    if (L.letterStart === null) L.letterStart = current.t0;
    current.points.push(pt);
  }

  function onDown(e) {
    if (!isDrawingPointer(e)) return;
    if (activeId !== null) return; // already writing with another pointer
    if (e.target.closest && e.target.closest("button")) return;
    e.preventDefault();
    activeId = e.pointerId;
    try { ink.setPointerCapture(e.pointerId); } catch (err) {}
    var L = letters[index];
    if (!L.layout) L.layout = layoutName;
    current = { t0: e.timeStamp, points: [], pointer: e.pointerType };
    addSample(e);
    redraw();
  }

  function onMove(e) {
    if (current === null || e.pointerId !== activeId) return;
    e.preventDefault();
    var evs = (typeof e.getCoalescedEvents === "function") ? e.getCoalescedEvents() : null;
    if (evs && evs.length) {
      for (var k = 0; k < evs.length; k++) addSample(evs[k]);
    } else {
      addSample(e);
    }
    redraw();
  }

  function endStroke(e) {
    if (current === null || e.pointerId !== activeId) return;
    if (e.type === "pointerup") {
      // keep the lift position if it is a new place
      var last = current.points[current.points.length - 1];
      var p = toStage(e);
      if (!last || Math.abs(last.x - p.x) > 0.01 || Math.abs(last.y - p.y) > 0.01) addSample(e);
    }
    var L = letters[index];
    if (current.points.length) {
      L.strokes.push({
        start_ms: round(current.t0 - L.letterStart, 2),
        pointer: current.pointer,
        points: current.points
      });
    }
    current = null;
    activeId = null;
    redraw();
    saveLocal();
  }

  ink.addEventListener("pointerdown", onDown);
  ink.addEventListener("pointermove", onMove);
  ink.addEventListener("pointerup", endStroke);
  ink.addEventListener("pointercancel", endStroke);
  ink.addEventListener("lostpointercapture", function (e) { if (current && e.pointerId === activeId) endStroke(e); });
  // stop Safari gestures on the writing surface
  ["touchstart", "touchmove", "gesturestart"].forEach(function (n) {
    ink.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false });
  });

  // ---------- buttons ----------
  function finishCurrentIfAny() {
    if (current) {
      var L = letters[index];
      if (current.points.length) L.strokes.push({ start_ms: round(current.t0 - L.letterStart, 2), pointer: current.pointer, points: current.points });
      current = null; activeId = null;
    }
  }

  document.getElementById("btn-undo").addEventListener("click", function () {
    finishCurrentIfAny();
    var L = letters[index];
    if (L.strokes.length) L.strokes.pop();
    if (!L.strokes.length) { L.letterStart = null; L.layout = null; }
    fit();
    saveLocal();
  });

  document.getElementById("btn-prev").addEventListener("click", function () {
    finishCurrentIfAny();
    if (index > 0) index--;
    showHeader();
    fit();
    saveLocal();
    hideStatus();
  });

  document.getElementById("btn-next").addEventListener("click", function () {
    finishCurrentIfAny();
    if (index < LETTERS.length - 1) index++;
    showHeader();
    fit();
    saveLocal();
    hideStatus();
  });

  function hideStatus() { statusEl.hidden = true; }
  function showStatus(msg) { statusEl.textContent = msg; statusEl.hidden = false; }

  // ---------- export ----------
  function fileBase(n) {
    var item = LETTERS[n];
    return item.prefix + "_" + (item.slug || item.ch);
  }

  function letterJSON(n) {
    var L = letters[n];
    var lay = LAYOUTS[L.layout || layoutName];
    return {
      format: "handwriting-capture",
      format_version: 1,
      letter: LETTERS[n].ch,
      kind: LETTERS[n].kind,
      name: LETTERS[n].name,
      canvas: {
        width: lay.w,
        height: lay.h,
        units: "points (CSS pixels of the page, the design size; the 2732x2048 design stills are 2x this)",
        origin: "top-left",
        y_axis: "down",
        orientation: L.layout || layoutName
      },
      lines: {
        "top line": lay.lines[0],
        "upper middle line": lay.lines[1],
        "lower middle line": lay.lines[2],
        "base line": lay.lines[3]
      },
      timing: {
        start_ms: "milliseconds from the start of this letter (the first pen-down of its first kept stroke)",
        t_ms: "milliseconds from the start of that stroke"
      },
      pen: { width: INK_WIDTH, width_units: "points", colour: "rgb(250,250,247)" },
      strokes: L.strokes.map(function (s, k) {
        return {
          order: k + 1,
          start_ms: s.start_ms,
          pointer: s.pointer,
          points: s.points.map(function (p) {
            var o = { x: p.x, y: p.y, t_ms: p.t_ms, pressure: p.pressure };
            if (p.tiltX !== undefined) o.tiltX = p.tiltX;
            if (p.tiltY !== undefined) o.tiltY = p.tiltY;
            if (p.azimuth_deg !== undefined) o.azimuth_deg = p.azimuth_deg;
            if (p.altitude_deg !== undefined) o.altitude_deg = p.altitude_deg;
            return o;
          })
        };
      })
    };
  }

  function letterSVG(n) {
    var L = letters[n];
    var lay = LAYOUTS[L.layout || layoutName];
    var cols = ["rgb(255,0,0)", "rgb(255,160,0)", "rgb(0,200,0)", "rgb(0,80,255)"];
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + lay.w + '" height="' + lay.h + '" viewBox="0 0 ' + lay.w + " " + lay.h + '">',
      '<rect width="100%" height="100%" fill="#0b0c0c"/>'];
    var guideSVG = [];
    lay.lines.forEach(function (y, k) {
      guideSVG.push('<line x1="60" y1="' + y + '" x2="' + (lay.w - 60) + '" y2="' + y + '" stroke="' + cols[k] + '" stroke-width="3.5"/>');
    });
    L.strokes.forEach(function (s) {
      var d = s.points.map(function (p) { return p.x + "," + p.y; }).join(" ");
      if (s.points.length === 1) out.push('<circle cx="' + s.points[0].x + '" cy="' + s.points[0].y + '" r="' + INK_WIDTH / 2 + '" fill="rgb(250,250,247)"/>');
      else out.push('<polyline points="' + d + '" fill="none" stroke="rgb(250,250,247)" stroke-width="' + INK_WIDTH + '" stroke-linecap="round" stroke-linejoin="round"/>');
    });
    out = out.concat(guideSVG);
    out.push("</svg>");
    return out.join("\n");
  }

  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function writtenIndexes() {
    var todo = [];
    letters.forEach(function (L, n) { if (L.strokes.length) todo.push(n); });
    return todo;
  }

  function letterWord(count) {
    return count === 1 ? " letter" : " letters";
  }

  function filesForWritten(todo) {
    var files = [];
    for (var k = 0; k < todo.length; k++) {
      var n = todo[k];
      var base = fileBase(n);
      files.push(new File([JSON.stringify(letterJSON(n), null, 2)], base + ".json", { type: "application/json" }));
      files.push(new File([letterSVG(n)], base + ".svg", { type: "image/svg+xml" }));
    }
    return files;
  }

  function sharingAvailable(files) {
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
    try { return navigator.canShare({ files: files }); } catch (e) { return false; }
  }

  async function downloadWritten(todo) {
    for (var k = 0; k < todo.length; k++) {
      var n = todo[k];
      download(new Blob([JSON.stringify(letterJSON(n), null, 2)], { type: "application/json" }), fileBase(n) + ".json");
      await wait(350);
      download(new Blob([letterSVG(n)], { type: "image/svg+xml" }), fileBase(n) + ".svg");
      await wait(350);
    }
  }

  async function fallbackDownload(todo, reason) {
    showStatus(reason);
    await downloadWritten(todo);
  }

  document.getElementById("btn-save").addEventListener("click", function () {
    finishCurrentIfAny();
    saveLocal();
    var todo = writtenIndexes();
    if (!todo.length) { showStatus("Nothing written yet"); return; }
    var files = filesForWritten(todo);
    if (!sharingAvailable(files)) {
      fallbackDownload(todo, "Sharing isn't available. Downloading the files instead.");
      return;
    }
    // Called straight from the tap, so Safari still treats this as the user's action.
    navigator.share({ files: files }).then(function () {
      showStatus("Shared " + todo.length + letterWord(todo.length) + ". Choose Save to Files.");
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        showStatus("Save cancelled");
        return;
      }
      fallbackDownload(todo, "Sharing isn't available. Downloading the files instead.");
    });
  });

  // ---------- start ----------
  loadLocal();
  window.addEventListener("resize", fit);
  window.addEventListener("orientationchange", fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  fit();
  showHeader();

  // exposed for local testing only
  window.__capture = {
    letters: function () { return letters; },
    index: function () { return index; },
    json: letterJSON,
    svg: letterSVG,
    sequence: function () { return LETTERS.map(function (l) { return l.name; }); },
    reset: function () { letters = LETTERS.map(function () { return { strokes: [], letterStart: null, layout: null }; }); index = 0; try { localStorage.removeItem(STORE_KEY); } catch (e) {} showHeader(); fit(); }
  };
})();
