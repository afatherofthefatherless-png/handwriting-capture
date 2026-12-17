/* Direct Google Drive upload for the handwriting capture page.
   Save sends every written letter's JSON and SVG straight to Robin's Drive folder
   "Apple Pencil handwriting clips" (id 12tNs80iYl88KE5DYpZOnebIK11Ag5jCY).
   No share sheet, no download onto the iPad, no folder is ever created.
   Reuses the King James recorder's Google client and its shared sign-in
   (localStorage "kjb1.google.token.v1"), so an existing sign-in on
   afatherofthefatherless-png.github.io is reused automatically. */
(function () {
  "use strict";

  var CLIENT_ID = "456053541349-mqe47qb198sts80j0oqkrqof1ep5gtb0.apps.googleusercontent.com";
  var APP_ID = "456053541349";
  var PICKER_API_KEY = "AIzaSyAJhoFJTyoEIMx00CmQRKVe7uOPD-lOhUQ";
  var FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  var METADATA_SCOPE = "https://www.googleapis.com/auth/drive.metadata.readonly";
  var SCOPE = FILE_SCOPE + " " + METADATA_SCOPE;
  var TOKEN_KEY = "kjb1.google.token.v1";            // same key as the recorder (KJB.google.TOKEN_KEY)
  var FOLDER_KEY = "handwriting-drive-folder-v1";    // remembered folder choice for this page
  var FOLDER_ID = "12tNs80iYl88KE5DYpZOnebIK11Ag5jCY";
  var FOLDER_NAME = "Apple Pencil handwriting clips";
  var API = "https://www.googleapis.com/drive/v3/";
  var UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
  var GIS_SRC = "https://accounts.google.com/gsi/client";
  var GAPI_SRC = "https://apis.google.com/js/api.js";

  var statusEl = document.getElementById("status");
  var saveBtn = document.getElementById("btn-save");
  var tokenClient = null, pickerReady = false, gisFailed = false, pickerFailed = false;
  var busy = false, signingIn = false, pickerOpen = false;
  var hooks = null; // set by capture.js: { todo: fn, files: fn }

  function show(msg, kind) {
    statusEl.textContent = msg;
    statusEl.hidden = false;
    statusEl.className = kind || "info";
    statusEl.setAttribute("role", kind === "err" ? "alert" : "status");
  }
  function problem(code, text, extra) {
    var e = new Error(text); e.code = code;
    if (extra) for (var k in extra) e[k] = extra[k];
    return e;
  }

  // ---------- remembered sign-in (shared with the recorder) ----------
  function readToken() {
    try {
      var raw = localStorage.getItem(TOKEN_KEY);
      if (!raw) return null;
      var t = JSON.parse(raw);
      if (t && typeof t.token === "string" && t.token && Number.isFinite(t.expiresAt) && Date.now() < t.expiresAt) return t.token;
    } catch (e) {}
    return null;
  }
  function clearToken() { try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function folderRemembered() {
    try { return localStorage.getItem(FOLDER_KEY) === FOLDER_ID; } catch (e) { return false; }
  }
  function rememberFolder() { try { localStorage.setItem(FOLDER_KEY, FOLDER_ID); } catch (e) {} }
  function forgetFolder() { try { localStorage.removeItem(FOLDER_KEY); } catch (e) {} }

  // ---------- loading Google's libraries (in the background, on page load) ----------
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { s.remove(); rej(new Error("Could not load " + src)); };
      document.head.appendChild(s);
    });
  }
  function initGis() {
    if (tokenClient) return;
    try {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE, include_granted_scopes: false,
        callback: onToken, error_callback: onTokenError
      });
      gisFailed = false;
    } catch (e) { tokenClient = null; gisFailed = true; }
  }
  function ensureGis() {
    if (window.google && google.accounts && google.accounts.oauth2) { initGis(); return; }
    loadScript(GIS_SRC).then(initGis, function () { gisFailed = true; });
  }
  function initPicker() {
    try {
      gapi.load("picker", {
        callback: function () { pickerReady = !!(window.google && google.picker); pickerFailed = !pickerReady; },
        onerror: function () { pickerFailed = true; }, timeout: 20000, ontimeout: function () { pickerFailed = true; }
      });
    } catch (e) { pickerFailed = true; }
  }
  function ensurePicker() {
    if (pickerReady) return;
    if (window.gapi && gapi.load) { initPicker(); return; }
    loadScript(GAPI_SRC).then(initPicker, function () { pickerFailed = true; });
  }

  // ---------- sign-in ----------
  // MUST be called synchronously from a tap, or iPad Safari blocks the Google popup.
  function startSignIn() {
    if (!tokenClient) {
      if (gisFailed) { gisFailed = false; ensureGis(); show("Google sign-in could not load. Check the internet connection, then tap Save again.", "err"); }
      else show("Google sign-in is still loading. Wait a moment, then tap Save again.", "info");
      return;
    }
    signingIn = true;
    show("Sign in to Google in the window that opens, and allow access.", "info");
    try { tokenClient.requestAccessToken({ prompt: "" }); }
    catch (e) { signingIn = false; show("Google sign-in could not open. Tap Save again and allow pop-ups for this site.", "err"); }
  }
  function onToken(r) {
    signingIn = false;
    if (!r || r.error || typeof r.access_token !== "string" || !r.access_token) {
      show("Google sign-in did not finish. Tap Save to sign in again.", "err"); return;
    }
    var ok = false;
    try { ok = google.accounts.oauth2.hasGrantedAllScopes(r, FILE_SCOPE, METADATA_SCOPE); } catch (e) {}
    if (!ok) {
      clearToken();
      show("Google Drive access was not fully allowed. Tap Save, sign in again, and tick both Drive permissions.", "err"); return;
    }
    var exp = Date.now() + Math.max(0, Number(r.expires_in) * 1000 - 30000);
    if (!Number.isFinite(exp) || Date.now() >= exp) { show("Google returned an expired sign-in. Tap Save to sign in again.", "err"); return; }
    try { localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, expiresAt: exp })); } catch (e) {}
    if (!folderRemembered()) {
      show("Signed in to Google. Tap Save once more to choose the \u201c" + FOLDER_NAME + "\u201d folder.", "ok");
      return;
    }
    runUpload();
  }
  function onTokenError() {
    signingIn = false;
    show("Google sign-in was closed or blocked. Tap Save to sign in again, and allow pop-ups for this site.", "err");
  }

  // ---------- folder choice ----------
  // Called synchronously from a tap where possible.
  function openPicker() {
    var tok = readToken();
    if (!tok) { startSignIn(); return; }
    if (!pickerReady || !window.google || !google.picker) {
      if (pickerFailed) { pickerFailed = false; ensurePicker(); show("The Google folder chooser could not load. Check the internet connection, then tap Save again.", "err"); }
      else show("The Google folder chooser is still loading. Wait a moment, then tap Save again.", "info");
      return;
    }
    try {
      var view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
        .setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes("application/vnd.google-apps.folder");
      pickerOpen = true;
      new google.picker.PickerBuilder().setAppId(APP_ID).setDeveloperKey(PICKER_API_KEY).setOAuthToken(tok)
        .setOrigin(location.origin).addView(view).setTitle("Choose the folder \u201c" + FOLDER_NAME + "\u201d")
        .setCallback(onPicked).build().setVisible(true);
      show("Choose the folder \u201c" + FOLDER_NAME + "\u201d.", "info");
    } catch (e) {
      pickerOpen = false;
      show("The Google folder chooser could not open. Tap Save to try again.", "err");
    }
  }
  function onPicked(d) {
    var A = google.picker.Action;
    if (d.action === A.CANCEL) { pickerOpen = false; show("No folder was chosen. Tap Save to choose \u201c" + FOLDER_NAME + "\u201d.", "info"); return; }
    if (d.action !== A.PICKED) return;
    pickerOpen = false;
    var doc = (d.docs && d.docs[0]) || {};
    if (doc.id !== FOLDER_ID) {
      forgetFolder();
      show("That is not the \u201c" + FOLDER_NAME + "\u201d folder. Tap Save and pick \u201c" + FOLDER_NAME + "\u201d.", "err");
      return;
    }
    rememberFolder();
    show("Folder \u201c" + FOLDER_NAME + "\u201d chosen and remembered.", "ok");
    runUpload();
  }

  // ---------- Drive requests ----------
  async function driveFetch(url, options) {
    var tok = readToken();
    if (!tok) throw problem("auth", "Your Google sign-in has run out. Tap Save to sign in again.");
    if (navigator.onLine === false) throw problem("offline", "The iPad seems to be offline. Connect to the internet, then tap Save again.");
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 60000) : null;
    var res;
    try {
      var headers = Object.assign({}, (options && options.headers) || {}, { Authorization: "Bearer " + tok });
      res = await fetch(url, Object.assign({}, options || {}, { headers: headers, signal: ctl ? ctl.signal : undefined }));
    } catch (e) {
      throw problem("offline", "Google Drive could not be reached. Check the internet connection, then tap Save again.");
    } finally { if (timer) clearTimeout(timer); }
    if (res.status === 401) {
      clearToken();
      throw problem("auth", "Your Google sign-in has run out. Tap Save to sign in again.");
    }
    return res;
  }
  async function errorText(res) {
    try { var j = await res.json(); return (j && j.error && j.error.message) || ""; } catch (e) { return ""; }
  }
  function q(v) { return "'" + String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'"; }

  async function checkFolder() {
    var params = new URLSearchParams({ fields: "id,name,mimeType,trashed,capabilities(canAddChildren)", supportsAllDrives: "true" });
    var res = await driveFetch(API + "files/" + encodeURIComponent(FOLDER_ID) + "?" + params);
    if (res.status === 403 || res.status === 404) {
      forgetFolder();
      throw problem("folder", "Google Drive would not open the \u201c" + FOLDER_NAME + "\u201d folder (error " + res.status + "). Tap Save and choose \u201c" + FOLDER_NAME + "\u201d again.");
    }
    if (!res.ok) throw problem("http", "Google Drive had a problem (error " + res.status + "). Tap Save to try again.");
    var d = await res.json();
    if (d.id !== FOLDER_ID || d.mimeType !== "application/vnd.google-apps.folder" || d.trashed) {
      forgetFolder();
      throw problem("folder", "The \u201c" + FOLDER_NAME + "\u201d folder is missing or in the Drive bin. Nothing was saved.");
    }
  }

  // Returns the id of the one non-trashed file with this exact name in the folder, or null.
  async function findExisting(name) {
    var query = q(FOLDER_ID) + " in parents and name = " + q(name) + " and trashed = false";
    var found = [], pageToken = "", guard = 0;
    do {
      var params = new URLSearchParams({ q: query, spaces: "drive", corpora: "user", pageSize: "100", fields: "files(id,name),nextPageToken,incompleteSearch", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
      if (pageToken) params.set("pageToken", pageToken);
      var res = await driveFetch(API + "files?" + params);
      if (res.status === 403) { forgetFolder(); throw problem("folder", "Google Drive refused to look inside \u201c" + FOLDER_NAME + "\u201d (error 403). Tap Save and choose \u201c" + FOLDER_NAME + "\u201d again."); }
      if (!res.ok) throw problem("http", "Google Drive could not check for \u201c" + name + "\u201d (error " + res.status + "). Nothing more was saved. Tap Save to try again.");
      var d = await res.json();
      if (d.incompleteSearch || !Array.isArray(d.files)) throw problem("visibility", "Google Drive could not give a complete list of files in \u201c" + FOLDER_NAME + "\u201d. Nothing more was saved.");
      found = found.concat(d.files);
      pageToken = d.nextPageToken || "";
    } while (pageToken && ++guard < 20);
    if (found.length > 1) throw problem("dup", "There is more than one file called \u201c" + name + "\u201d in \u201c" + FOLDER_NAME + "\u201d. Nothing was changed for it. Remove the extra copy in Drive, then tap Save again.");
    return found.length ? found[0].id : null;
  }

  function multipart(meta, text, mime) {
    var b = "hwdrive" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    var body = "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
      "\r\n--" + b + "\r\nContent-Type: " + mime + "\r\n\r\n" + text + "\r\n--" + b + "--";
    return { body: body, type: "multipart/related; boundary=" + b };
  }

  async function sendFile(file, existingId) {
    var mp, res;
    if (existingId) {
      mp = multipart({ name: file.name, mimeType: file.type }, file.text, file.type);
      res = await driveFetch(UPLOAD + "/" + encodeURIComponent(existingId) + "?uploadType=multipart&fields=id,name", {
        method: "PATCH", headers: { "Content-Type": mp.type }, body: mp.body
      });
      if (res.status === 403 || res.status === 404) {
        throw problem("locked", "Google Drive would not let this page replace \u201c" + file.name + "\u201d (error " + res.status + "). That file was probably added to Drive another way. Nothing was duplicated. Please ask for help before saving again.", { file: file.name });
      }
    } else {
      mp = multipart({ name: file.name, mimeType: file.type, parents: [FOLDER_ID] }, file.text, file.type);
      res = await driveFetch(UPLOAD + "?uploadType=multipart&fields=id,name", {
        method: "POST", headers: { "Content-Type": mp.type }, body: mp.body
      });
      if (res.status === 403 || res.status === 404) {
        forgetFolder();
        throw problem("folder", "Google Drive would not save \u201c" + file.name + "\u201d into \u201c" + FOLDER_NAME + "\u201d (error " + res.status + "). Tap Save and choose \u201c" + FOLDER_NAME + "\u201d again.");
      }
    }
    if (!res.ok) throw problem("http", "Google Drive had a problem saving \u201c" + file.name + "\u201d (error " + res.status + "). Tap Save to try again.");
    var d = await res.json();
    if (!d || !d.id || (existingId && d.id !== existingId)) throw problem("http", "Google Drive did not confirm \u201c" + file.name + "\u201d. Tap Save to try again.");
    return existingId ? "replaced" : "created";
  }

  // ---------- the save run ----------
  var letterWord = function (n) { return n === 1 ? " letter" : " letters"; };

  async function runUpload() {
    if (busy) return;
    var todo = hooks.todo();
    if (!todo.length) { show("Nothing written yet", "info"); return; }
    busy = true; saveBtn.disabled = true;
    var files = hooks.files(todo);
    var done = 0, replaced = 0;
    try {
      show("Checking the \u201c" + FOLDER_NAME + "\u201d folder on Google Drive\u2026", "info");
      await checkFolder();
      for (var k = 0; k < files.length; k++) {
        var f = files[k];
        show("Saving to \u201c" + FOLDER_NAME + "\u201d on Google Drive\u2026 " + (k + 1) + " of " + files.length + " files", "info");
        var id = await findExisting(f.name);
        var how = await sendFile(f, id);
        done++; if (how === "replaced") replaced++;
      }
      show("Saved " + todo.length + letterWord(todo.length) + " (" + done + " files) to \u201c" + FOLDER_NAME + "\u201d on Google Drive" +
        (replaced ? ", replacing " + replaced + " older file" + (replaced === 1 ? "" : "s") : "") + ". Nothing was saved on the iPad.", "ok");
    } catch (e) {
      var prefix = done ? "Stopped after " + done + " of " + files.length + " files. " : "";
      show(prefix + (e && e.message ? e.message : "Saving to Google Drive failed. Tap Save to try again."), "err");
    } finally {
      busy = false; saveBtn.disabled = false;
    }
  }

  // ---------- Save tap ----------
  // Everything up to requestAccessToken() / Picker runs synchronously in this handler.
  function onSave() {
    if (busy || signingIn || pickerOpen) return;
    hooks.before();
    var todo = hooks.todo();
    if (!todo.length) { show("Nothing written yet", "info"); return; }
    if (!readToken()) { startSignIn(); return; }
    if (!folderRemembered()) { openPicker(); return; }
    runUpload();
  }

  window.HandwritingDrive = {
    attach: function (h) {
      hooks = h;
      saveBtn.addEventListener("click", onSave);
      ensureGis();
      ensurePicker();
    },
    // exposed for local testing only
    _state: function () { return { busy: busy, signingIn: signingIn, gisReady: !!tokenClient, pickerReady: pickerReady, token: !!readToken(), folder: folderRemembered() }; },
    FOLDER_ID: FOLDER_ID
  };
})();
