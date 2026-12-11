"use strict";

const SESSION_KEY = "myfailpro_supabase_session";
const PROFILE_KEY = "myfailpro_profile";
const REMEMBER_SESSION_KEY = "myfailpro_remember_session";
const defaults = {
  fungsi: ["400 Pengurusan Kewangan dan Perakaunan"],
  aktiviti: ["400-1 Tadbir Urus Kewangan/Akaun"],
  subAktiviti: ["400-1/1 Perwakilan Kewangan"],
  transaksi: ["400-1/1/1"],
  pegawai: [{ nama: "Ahmad Albab", sektor: "Unit Kewangan" }]
};
const classificationKeys = ["fungsi", "aktiviti", "subAktiviti", "transaksi"];
const classificationCollator = new Intl.Collator("ms", { numeric: true, sensitivity: "base" });
const avatarOptions = {
  initials: { label: "Inisial", symbol: "" },
  professional: { label: "Profesional", symbol: "🧑‍💼" },
  man: { label: "Lelaki", symbol: "👨‍💼" },
  woman: { label: "Wanita", symbol: "👩‍💼" },
  technology: { label: "Teknologi", symbol: "🧑‍💻" },
  educator: { label: "Pendidik", symbol: "🧑‍🏫" }
};

function avatarPresentation(key, name) {
  const resolvedKey = Object.hasOwn(avatarOptions, key) ? key : "initials";
  const option = avatarOptions[resolvedKey];
  const initials = String(name || "MP").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "MP";
  return { key: resolvedKey, label: option.label, symbol: option.symbol || initials, emoji: Boolean(option.symbol) };
}

function cropProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image(); image.onload = () => {
      const size = 280, canvas = create("canvas", { className: "profile-crop-canvas", width: size, height: size });
      const context = canvas.getContext("2d"); let zoom = 1, dx = 0, dy = 0, drag = null;
      const base = Math.max(size / image.naturalWidth, size / image.naturalHeight);
      const draw = () => { const scale = base * zoom, w = image.naturalWidth * scale, h = image.naturalHeight * scale; dx = Math.min(0, Math.max(size - w, dx)); dy = Math.min(0, Math.max(size - h, dy)); context.clearRect(0,0,size,size); context.save(); context.beginPath(); context.arc(size/2,size/2,size/2,0,Math.PI*2); context.clip(); context.drawImage(image,dx,dy,w,h); context.restore(); };
      const slider = create("input", { type: "range", min: "1", max: "3", step: "0.01", value: "1", "aria-label": "Zum gambar" });
      const dialog = create("div", { className: "profile-crop-backdrop", role: "presentation" });
      const panel = create("section", { className: "profile-crop-dialog", role: "dialog", "aria-modal": "true", "aria-label": "Laraskan gambar profil" }, [create("h2", { text: "Laraskan gambar profil" }), create("p", { text: "Seret gambar untuk mengubah posisi dan laraskan zum." }), canvas, slider, create("div", { className: "profile-crop-actions" }, [create("button", { type: "button", className: "button-secondary", text: "Batal", onclick: () => finish(null) }), create("button", { type: "button", className: "button-primary", text: "Gunakan gambar", onclick: () => canvas.toBlob(blob => finish(blob), "image/jpeg", .9) })])]);
      dialog.append(panel); document.body.append(dialog); draw();
      slider.addEventListener("input", () => { zoom = Number(slider.value); draw(); });
      canvas.addEventListener("pointerdown", e => { drag = { x:e.clientX, y:e.clientY, dx, dy }; canvas.setPointerCapture(e.pointerId); });
      canvas.addEventListener("pointermove", e => { if (!drag) return; dx=drag.dx+e.clientX-drag.x; dy=drag.dy+e.clientY-drag.y; draw(); });
      canvas.addEventListener("pointerup", () => { drag=null; });
      function finish(blob) { dialog.remove(); URL.revokeObjectURL(url); resolve(blob); }
    }; image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Gambar tidak dapat dibuka.")); }; image.src = url;
  });
}

function sortClassificationSettings(settings) {
  classificationKeys.forEach(key => settings[key].sort((first, second) => classificationCollator.compare(first, second)));
  return settings;
}

function enableMobileTableLabels() {
  document.querySelectorAll('body:not([data-page="login"]):not([data-page="ped"]) table').forEach(table => {
    const headerRow = table.tHead?.rows[table.tHead.rows.length - 1];
    if (!headerRow?.cells.length || table.dataset.mobileLabelsReady) return;
    table.dataset.mobileLabelsReady = "true";
    const applyLabels = () => {
      const labels = [...headerRow.cells].map(cell => cell.textContent.replace(/\s+/g, " ").trim());
      const selectedPrimary = labels.findIndex(label => /^(?:perkara|tajuk|nama(?:\s|$)|fail)$/i.test(label));
      const primaryIndex = selectedPrimary >= 0 ? selectedPrimary : 0;
      [...table.tBodies].forEach(section => [...section.rows].forEach(row => {
        row.dataset.mobilePrimaryIndex = String(primaryIndex);
        [...row.cells].forEach((cell, index) => {
          if (cell.tagName !== "TD" || cell.colSpan > 1 || !labels[index]) return;
          cell.dataset.label = labels[index];
          cell.dataset.mobilePrimary = String(index === primaryIndex);
        });
      }));
    };
    applyLabels();
    new MutationObserver(applyLabels).observe(table, { childList: true, subtree: true });
  });
}

let config;
let session;
let currentUser;
let rememberMeSession = false;
try { rememberMeSession = localStorage.getItem(REMEMBER_SESSION_KEY) === "true"; } catch { /* Persistent storage can be unavailable in private browsing. */ }
function clearRememberedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(REMEMBER_SESSION_KEY);
  } catch { /* Persistent storage can be unavailable in private browsing. */ }
}
const state = {
  files: [],
  pedFileLetterNumbers: new Map(),
  lastMovementDates: new Map(),
  agencies: [],
  staffUsers: [],
  recipientUsers: [],
  notifications: [],
  notificationsAvailable: true,
  staffUsageAvailable: true,
  staffAvatarsAvailable: true,
  staffPhotosAvailable: true,
  pedRecords: [],
  pedRecipientRows: [],
  settings: null
};
const workspaceOwnerId = () => currentUser?.ownerId || currentUser?.id;
const SVG_TAGS = new Set(["svg", "path", "circle", "rect", "line", "polyline", "polygon", "image"]);

function create(tag, options = {}, children = []) {
  const node = SVG_TAGS.has(tag)
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  Object.entries(options).forEach(([key, value]) => {
    if (key === "className") {
      if (SVG_TAGS.has(tag)) node.setAttribute("class", value);
      else node.className = value;
    }
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  });
  (Array.isArray(children) ? children : [children]).filter(Boolean).forEach(child => node.append(child));
  return node;
}

// Shared artwork for dynamic controls; each SVG keeps its existing layout hooks.
function createIcon(name, className = "") {
  return create("svg", {
    className: `icon-3d ${className}`, viewBox: "0 0 64 64",
    "aria-hidden": "true", focusable: "false", "data-icon": name
  }, create("image", { href: `assets/icons/${name}.svg?v=20261115-01`, width: "64", height: "64" }));
}

function toast(title, message, type = "success") {
  let region = document.querySelector(".toast-region");
  if (!region) {
    region = create("div", { className: "toast-region", "aria-live": "polite" });
    document.body.append(region);
  }
  const item = create("div", { className: `toast ${type}` }, [create("strong", { text: title }), create("span", { text: message })]);
  region.append(item);
  setTimeout(() => item.remove(), 5000);
}

function setBusy(button, busy, label = "Sila tunggu…") {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = label;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

async function responseError(response, fallback) {
  let body = {};
  try { body = await response.json(); } catch { /* Response was not JSON. */ }
  return new Error(body.error_description || body.msg || body.message || body.error || fallback);
}

async function loadConfig() {
  const publicConfig = globalThis.MYFAILPRO_CONFIG;
  if (!publicConfig?.url || !publicConfig?.publishableKey) {
    throw new Error("Konfigurasi awam Supabase belum lengkap dalam assets/runtime-config.js.");
  }
  config = {
    url: String(publicConfig.url).replace(/\/$/, ""),
    publishableKey: String(publicConfig.publishableKey)
  };
}

function saveSession(value, remember = rememberMeSession) {
  session = value;
  if (value) {
    const serialized = JSON.stringify(value);
    rememberMeSession = Boolean(remember);
    if (rememberMeSession) {
      try {
        localStorage.setItem(SESSION_KEY, serialized);
        localStorage.setItem(REMEMBER_SESSION_KEY, "true");
        sessionStorage.removeItem(SESSION_KEY);
        return;
      } catch {
        rememberMeSession = false;
        clearRememberedSession();
      }
    }
    sessionStorage.setItem(SESSION_KEY, serialized);
    clearRememberedSession();
  } else {
    rememberMeSession = false;
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(PROFILE_KEY);
    clearRememberedSession();
  }
}

function readSession() {
  try {
    const temporarySession = sessionStorage.getItem(SESSION_KEY);
    if (temporarySession) return JSON.parse(temporarySession);
  } catch {
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Session storage may be blocked. */ }
  }
  if (!rememberMeSession) return null;
  try {
    const persistentSession = localStorage.getItem(SESSION_KEY);
    if (persistentSession) return JSON.parse(persistentSession);
    localStorage.removeItem(REMEMBER_SESSION_KEY);
    rememberMeSession = false;
  } catch {
    clearRememberedSession();
    rememberMeSession = false;
  }
  return null;
}

async function authRequest(path, options = {}) {
  return fetch(`${config.url}/auth/v1/${path}`, {
    ...options,
    headers: { apikey: config.publishableKey, "content-type": "application/json", ...(options.headers || {}) }
  });
}

async function refreshSession() {
  if (!session?.refresh_token) return false;
  const response = await authRequest("token?grant_type=refresh_token", {
    method: "POST",
    body: JSON.stringify({ refresh_token: session.refresh_token })
  });
  if (!response.ok) { saveSession(null); return false; }
  saveSession(await response.json());
  return true;
}

async function supabaseFetch(path, options = {}, retry = true) {
  if (!session?.access_token) throw new Error("Sesi log masuk tidak ditemui.");
  const response = await fetch(`${config.url}${path}`, {
    ...options,
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${session.access_token}`,
      "content-type": "application/json",
      ...(options.headers || {})
    }
  });
  if (response.status === 401 && retry && await refreshSession()) return supabaseFetch(path, options, false);
  return response;
}

async function rest(table, query = "", options = {}) {
  const response = await supabaseFetch(`/rest/v1/${table}${query ? `?${query}` : ""}`, options);
  if (!response.ok) throw await responseError(response, "Operasi pangkalan data gagal.");
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function rpc(functionName, parameters) {
  const response = await supabaseFetch(`/rest/v1/rpc/${functionName}`, {
    method: "POST",
    body: JSON.stringify(parameters)
  });
  if (!response.ok) throw await responseError(response, "Operasi pangkalan data gagal.");
  return response.json();
}

async function recordLoginActivity() {
  try {
    await rpc("record_login_activity", {});
  } catch (error) {
    if (!missingRpc(error, "record_login_activity")) console.warn("Log penggunaan tidak dapat direkodkan.", error);
  }
}

function missingRpc(error, functionName) {
  const message = String(error?.message || "");
  return message.includes("PGRST202") || new RegExp(`Could not find the function public\\.${functionName}\\b`, "i").test(message);
}

async function registerFile(payload) {
  try {
    return await rpc("register_file", payload);
  } catch (error) {
    if (!missingRpc(error, "register_file")) throw error;

    const rows = await rest("files", "", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        owner_id: workspaceOwnerId(),
        function_name: payload.p_function_name,
        activity_name: payload.p_activity_name,
        sub_activity_name: payload.p_sub_activity_name,
        transaction_code: payload.p_transaction_code,
        volume: payload.p_volume,
        opened_on: payload.p_opened_on,
        closed_on: payload.p_closed_on,
        status: "Bilik Fail",
        current_holder: "Bilik Fail"
      })
    });
    const file = rows?.[0];
    if (!file?.id) throw new Error("Rekod fail telah dihantar tetapi pengesahan Supabase tidak diterima.");

    try {
      await rest("movements", "", {
        method: "POST",
        body: JSON.stringify({
          file_id: file.id,
          owner_id: workspaceOwnerId(),
          from_holder: "Sistem Pendaftaran",
          to_holder: "Bilik Fail",
          note: "Rekod asal dicipta"
        })
      });
    } catch (movementError) {
      try { await rest("files", `id=eq.${encodeURIComponent(file.id)}`, { method: "DELETE" }); }
      catch { /* Preserve the original movement error. */ }
      throw movementError;
    }

    return { file };
  }
}

async function moveFile(file, payload) {
  try {
    return await rpc("move_file", payload);
  } catch (error) {
    if (!missingRpc(error, "move_file")) throw error;

    const nextStatus = payload.p_to_holder.toLowerCase() === "bilik fail" ? "Bilik Fail" : "Sedang Beredar";
    const rows = await rest("files", `id=eq.${encodeURIComponent(file.id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ current_holder: payload.p_to_holder, status: nextStatus })
    });
    const updatedFile = rows?.[0];
    if (!updatedFile?.id) throw new Error("Pergerakan fail telah dihantar tetapi pengesahan Supabase tidak diterima.");

    try {
      await rest("movements", "", {
        method: "POST",
        body: JSON.stringify({
          file_id: file.id,
          owner_id: file.ownerId,
          moved_at: payload.p_moved_at,
          from_holder: file.pemegangTerkini,
          to_holder: payload.p_to_holder,
          note: payload.p_note || ""
        })
      });
    } catch (movementError) {
      try {
        await rest("files", `id=eq.${encodeURIComponent(file.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ current_holder: file.pemegangTerkini, status: file.status })
        });
      } catch { /* Preserve the original movement error. */ }
      throw movementError;
    }

    return { file: updatedFile };
  }
}

async function deleteFile(file) {
  await rest("files", `id=eq.${encodeURIComponent(file.id)}`, {
    method: "DELETE"
  });
}

async function correctMovement(record, values) {
  return rpc("correct_file_movement", {
    p_movement_id: record.id,
    p_from_holder: values.from,
    p_to_holder: values.to,
    p_moved_at: values.movedAt,
    p_note: values.note
  });
}

async function pedAssignmentReturnContext(file, previousRecipient = "") {
  const columns = "id,file_id,owner_id,moved_at,from_holder,to_holder,note";
  const rows = await rest("movements", `file_id=eq.${encodeURIComponent(file.id)}&select=${columns}&order=moved_at.desc,created_at.desc&limit=1000`);
  const history = rows.map(mapMovement);
  const isAssignment = movement => /^Penugasan melalui PeD\s*:/i.test(movement.catatan || "");
  const isReturn = movement => /^Pemulangan selepas penugasan PeD\s*:/i.test(movement.catatan || "");
  const matchesRecipient = movement => normalizeRecipientName(movement.kepada) === normalizeRecipientName(previousRecipient);
  const latestReturn = isReturn(history[0] || {}) ? history[0] : null;
  let assignmentMovement = null;

  if (latestReturn) {
    const earlierHistory = history.slice(1);
    assignmentMovement = earlierHistory.find(movement => isAssignment(movement) && (!previousRecipient || matchesRecipient(movement)))
      || earlierHistory.find(isAssignment)
      || earlierHistory[0]
      || null;
  } else if (previousRecipient) {
    assignmentMovement = history.find(movement => isAssignment(movement) && matchesRecipient(movement))
      || history.find(matchesRecipient)
      || null;
  } else {
    assignmentMovement = history.find(isAssignment) || null;
  }

  const previousHolder = String(assignmentMovement?.dari || "").trim();
  return {
    previousHolder,
    correctionMovement: latestReturn && previousHolder ? latestReturn : null
  };
}

async function deleteMovement(record) {
  return rpc("delete_file_movement", { p_movement_id: record.id });
}

async function loadProfile(userId) {
  let rows;
  try {
    rows = await rest("profiles", `id=eq.${encodeURIComponent(userId)}&select=id,email,name,agency_type,role,agency_id,avatar_key,avatar_url,ped_office_id`);
  } catch (error) {
    if (!/agency_id|avatar_key|avatar_url|ped_office_id/i.test(error.message)) throw error;
    try {
      rows = await rest("profiles", `id=eq.${encodeURIComponent(userId)}&select=id,email,name,agency_type,role,agency_id`);
    } catch (fallbackError) {
      if (!/agency_id/i.test(fallbackError.message)) throw fallbackError;
      rows = await rest("profiles", `id=eq.${encodeURIComponent(userId)}&select=id,email,name,agency_type,role`);
    }
  }
  if (!rows?.length) throw new Error("Profil pengguna tidak ditemui. Jalankan migrasi Supabase dan cipta semula pengguna ini.");
  const profile = rows[0];
  currentUser = {
    id: profile.id,
    ownerId: profile.agency_id || profile.id,
    agencyId: profile.agency_id || null,
    email: profile.email,
    role: profile.role,
    data: {
      nama: profile.name,
      jenis: profile.agency_type,
      avatarKey: profile.avatar_key || "initials",
      avatarUrl: profile.avatar_url || "",
      pedOfficeId: profile.ped_office_id || null
    }
  };
  sessionStorage.setItem(PROFILE_KEY, JSON.stringify(currentUser));
  return currentUser;
}

function renderShell(user) {
  if (!user) return;
  const topbarInner = document.querySelector(".topbar-inner");
  const shellUserBox = document.querySelector(".workspace-toolbar .user-box, .topbar-inner > .user-box");
  const shellNotificationButton = document.querySelector(".workspace-toolbar .notification-button, .topbar-inner .notification-button");
  const shellNavigation = topbarInner?.querySelector(".nav");
  const settingsNavigation = topbarInner?.querySelector(".nav-settings");
  if (shellNavigation && settingsNavigation?.parentElement !== shellNavigation) shellNavigation.append(settingsNavigation);
  const adminNavigation = shellNavigation?.querySelector('a[href="admin.html"]');
  if (adminNavigation) adminNavigation.classList.toggle("hidden", user.role !== "admin");
  let pedNavigation = shellNavigation?.querySelector('[data-ped-nav], a[href^="ped.html"]');
  if (shellNavigation && !pedNavigation) {
    pedNavigation = create("a", { href: "ped.html", "data-ped-nav": "" }, [
      create("span", { className: "nav-icon", "aria-hidden": "true" }, createIcon("download")),
      create("span", { text: "PeD" })
    ]);
    shellNavigation.insertBefore(pedNavigation, settingsNavigation || null);
  }
  // Keep the PeD entry point aligned with the current role-aware workflow.
  if (pedNavigation) pedNavigation.setAttribute("href", "ped.html?v=20261110-01");
  if (pedNavigation && document.body.dataset.page === "ped") pedNavigation.setAttribute("aria-current", "page");
  let downloadsNavigation = shellNavigation?.querySelector('[data-downloads-nav], a[href^="muat-turun.html"]');
  if (shellNavigation && !downloadsNavigation) {
    downloadsNavigation = create("a", { href: "muat-turun.html", "data-downloads-nav": "" }, [
      create("span", { className: "nav-icon", "aria-hidden": "true" }, createIcon("document")),
      create("span", { text: "Muat Turun" })
    ]);
    if (pedNavigation?.nextSibling) shellNavigation.insertBefore(downloadsNavigation, pedNavigation.nextSibling);
    else shellNavigation.insertBefore(downloadsNavigation, settingsNavigation || null);
  }
  if (downloadsNavigation && document.body.dataset.page === "downloads") downloadsNavigation.setAttribute("aria-current", "page");
  const canViewJabatanFloorPlan = canAccessJabatanFloorPlan(user);
  document.querySelectorAll("[data-floor-plan-dashboard]").forEach(link => link.classList.toggle("hidden", !canViewJabatanFloorPlan));
  if (topbarInner && shellNavigation) {
    let mobileNavigation = topbarInner.querySelector(".nav-mobile-switcher");
    if (!mobileNavigation) {
      mobileNavigation = create("label", { className: "nav-mobile-switcher" }, [
        create("span", { className: "sr-only", text: "Pilih halaman" }),
        create("select", { className: "nav-mobile-select", "aria-label": "Pilih halaman" })
      ]);
      topbarInner.insertBefore(mobileNavigation, shellNavigation);
      const mobileSelect = mobileNavigation.querySelector("select");
      const navigateFromMobileSelect = event => {
        const destination = event.currentTarget.value;
        if (!destination || mobileNavigation.dataset.navigationPending === destination) return;
        mobileNavigation.dataset.navigationPending = destination;
        window.location.assign(destination);
      };
      mobileSelect.addEventListener("input", navigateFromMobileSelect);
      mobileSelect.addEventListener("change", navigateFromMobileSelect);
    }
    const mobileSelect = mobileNavigation.querySelector("select");
    const navigationLinks = [...new Set([...shellNavigation.querySelectorAll(":scope > a"), ...(settingsNavigation ? [settingsNavigation] : [])])]
      .filter(link => !link.classList.contains("hidden"));
    mobileSelect.replaceChildren(...navigationLinks.map(link => {
      const option = create("option", { value: link.getAttribute("href"), text: link.innerText.trim() });
      const linkPage = (link.getAttribute("href") || "").split("?")[0].split("/").pop();
      if (link.getAttribute("aria-current") === "page" || linkPage === window.location.pathname.split("/").pop()) option.selected = true;
      return option;
    }));
  }
  if (topbarInner && shellUserBox) {
    shellUserBox.classList.add("topbar-user-box");
    if (shellUserBox.parentElement !== topbarInner) topbarInner.append(shellUserBox);
  }
  if (shellUserBox && shellNotificationButton) {
    shellNotificationButton.classList.add("topbar-notification-button");
    if (shellNotificationButton.parentElement !== shellUserBox) shellUserBox.insertBefore(shellNotificationButton, shellUserBox.firstChild);
  }
  document.querySelectorAll("[data-admin]").forEach(el => el.classList.toggle("hidden", user.role !== "admin"));
  const name = document.querySelector("[data-user-name]");
  const role = document.querySelector("[data-user-role]");
  const displayName = user.data?.nama || (user.role === "admin" ? "Pentadbir" : "Agensi");
  const roleLabel = user.role === "admin" ? "Admin PPD" : user.role === "staff" ? "Pegawai Agensi" : (user.data?.jenis || "Agensi");
  if (name) name.textContent = displayName;
  if (role) role.textContent = roleLabel;
  const selectedAvatar = avatarPresentation(user.data?.avatarKey, displayName);
  document.querySelectorAll("[data-user-avatar]").forEach(el => {
    el.textContent = selectedAvatar.symbol;
    el.style.backgroundImage = user.data?.avatarUrl ? `url("${user.data.avatarUrl.replaceAll('"', '%22')}")` : "";
    el.classList.toggle("has-profile-photo", Boolean(user.data?.avatarUrl));
    el.classList.toggle("avatar-emoji", selectedAvatar.emoji);
    el.dataset.avatar = selectedAvatar.key;
    el.dataset.userTooltip = `${displayName} · ${roleLabel}`;
    el.title = `${displayName} — ${roleLabel}`;
    el.tabIndex = 0;
    el.removeAttribute("aria-hidden");
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", `${displayName}, ${roleLabel}`);
    if (!el.dataset.profileUploadReady) {
      el.dataset.profileUploadReady = "true";
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", "Tukar gambar profil");
      el.title = "Tukar gambar profil";
      el.addEventListener("click", () => document.querySelector("#profile-photo-input")?.click());
      el.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); el.click(); } });
    }
  });
  if (!document.querySelector("#profile-photo-input")) {
    const input = create("input", { id: "profile-photo-input", type: "file", accept: "image/jpeg,image/png,image/webp", className: "hidden", "aria-label": "Pilih gambar profil" });
    input.addEventListener("change", async () => {
      const file = input.files?.[0]; if (!file) return;
      if (file.size > 5 * 1024 * 1024) { alert("Saiz gambar maksimum ialah 5 MB."); input.value = ""; return; }
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { alert("Pilih gambar JPG, PNG atau WebP."); input.value = ""; return; }
      try {
        const cropped = await cropProfilePhoto(file); if (!cropped) return;
        const path = `${user.id}/profile.jpg`;
        const response = await fetch(`${config.url}/storage/v1/object/profile-avatars/${path}`, { method: "POST", headers: { apikey: config.publishableKey, authorization: `Bearer ${session.access_token}`, "content-type": "image/jpeg", "x-upsert": "true" }, body: cropped });
        if (!response.ok) throw await responseError(response, "Gagal memuat naik gambar profil.");
        const url = `${config.url}/storage/v1/object/public/profile-avatars/${path}?v=${Date.now()}`;
        await rest("profiles", `id=eq.${encodeURIComponent(user.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ avatar_url: url }) });
        user.data.avatarUrl = url; sessionStorage.setItem(PROFILE_KEY, JSON.stringify(user)); renderShell(user);
      } catch (error) { alert(error.message); }
      finally { input.value = ""; }
    });
    document.body.append(input);
  }
  const date = document.querySelector("[data-current-date]");
  if (date) date.textContent = new Intl.DateTimeFormat("ms-MY", { dateStyle: "full" }).format(new Date());
}

function renderCachedShell() {
  try {
    const cachedSession = readSession();
    const cached = JSON.parse(sessionStorage.getItem(PROFILE_KEY));
    const sessionUserId = cachedSession?.user?.id;
    if (cached?.id && cached?.role && cachedSession?.access_token && sessionUserId === cached.id) {
      session = cachedSession;
      currentUser = cached;
      renderShell(cached);
    }
  } catch { sessionStorage.removeItem(PROFILE_KEY); }
}

async function restoreAuth() {
  session = readSession();
  if (!session?.access_token) return null;
  const userId = session.user?.id;
  if (!userId) { saveSession(null); return null; }
  try { return await loadProfile(userId); }
  catch (error) {
    if (!await refreshSession()) return null;
    return loadProfile(session.user?.id || userId);
  }
}

async function consumeAuthRedirect() {
  if (!location.hash) return null;
  const params = new URLSearchParams(location.hash.slice(1));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (!accessToken) return null;
  const response = await fetch(`${config.url}/auth/v1/user`, {
    headers: { apikey: config.publishableKey, authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) throw await responseError(response, "Sesi log masuk tidak dapat disahkan.");
  const user = await response.json();
  saveSession({
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: params.get("token_type") || "bearer",
    expires_in: Number(params.get("expires_in") || 3600),
    expires_at: Number(params.get("expires_at") || 0),
    user
  }, false);
  history.replaceState(null, "", location.pathname);
  return { type: params.get("type"), user };
}

async function requireAuth(adminOnly = false) {
  const user = currentUser || await restoreAuth();
  if (!user) {
    saveSession(null);
    location.replace("MyFailPro.html");
    return null;
  }
  if (adminOnly && user.role !== "admin") {
    location.replace("dashboard.html");
    return null;
  }
  return user;
}

async function initShell(adminOnly = false) {
  const user = await requireAuth(adminOnly);
  if (!user) return null;
  renderShell(user);
  document.querySelectorAll("[data-logout]").forEach(button => button.addEventListener("click", async () => {
    button.disabled = true;
    try { await authRequest("logout", { method: "POST", headers: { authorization: `Bearer ${session.access_token}` } }); }
    finally { saveSession(null); location.replace("MyFailPro.html"); }
  }));
  void initNotifications().catch(error => console.warn("Notifikasi tidak dapat dimulakan.", error));
  return user;
}

function fillSelect(select, values, prompt = "Pilih parameter…") {
  select.replaceChildren(create("option", { value: "", text: prompt }));
  values.forEach(value => select.append(create("option", { value, text: value })));
}

function formatPersonName(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("ms-MY")
    .replace(/(^|[\s@'’/-])(\p{L})/gu, (_match, prefix, letter) => `${prefix}${letter.toLocaleUpperCase("ms-MY")}`);
}

function normalizeRecipientName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ms");
}

function canAccessJabatanFloorPlan(user) {
  if (user?.role === "admin") return true;
  if (user?.role !== "agency") return false;
  return ["pejabat", "jabatan", "agensi"].includes(normalizeRecipientName(user.data?.jenis));
}

function splitPedOutgoingRecipients(value) {
  return String(value || "").split(/[;,\r\n]+/).map(name => name.trim()).filter(Boolean);
}

function uniqueRecipientNames(values) {
  const seen = new Set();
  return values.reduce((names, value) => {
    const cleanName = String(value || "").trim().replace(/\s+/g, " ");
    const normalizedName = normalizeRecipientName(cleanName);
    if (!normalizedName || seen.has(normalizedName)) return names;
    seen.add(normalizedName);
    names.push(cleanName);
    return names;
  }, []);
}

function formatDate(value, withTime = false) {
  if (!value) return "–";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return "–";
  return new Intl.DateTimeFormat("ms-MY", withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(date);
}

const validDateRange = (start, end) => !start || !end || end >= start;
const markReady = () => document.body.classList.add("auth-ready");

function initRevealAnimations() {
  const selector = [
    ".login-brand",
    ".login-intro",
    ".login-card",
    ".page-head",
    ".stats > .panel",
    "main > .panel",
    ".settings-grid > .panel",
    ".notice",
    "tbody tr",
    ".item-list > .item"
  ].join(",");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canObserve = "IntersectionObserver" in window && !reducedMotion;
  const loginPage = document.body.dataset.page === "login";
  const delayStep = loginPage ? 70 : 35;
  const delaySlots = loginPage ? 5 : 4;
  const observed = new WeakSet();
  let initialOrder = 0;

  const observer = canObserve ? new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -36px 0px" }) : null;

  function register(element, dynamic = false) {
    if (!(element instanceof Element) || observed.has(element)) return;
    // Translating table rows creates overflow inside the PeD table scroller.
    if (document.body.dataset.page === "ped" && element.matches("tbody tr")) return;
    observed.add(element);
    if (!canObserve) return;
    const siblingIndex = Array.from(element.parentElement?.children || []).indexOf(element);
    const order = dynamic ? Math.max(0, siblingIndex) : initialOrder++;
    element.style.setProperty("--reveal-delay", `${Math.min(order % delaySlots, delaySlots - 1) * delayStep}ms`);
    element.classList.add("reveal-item");
    observer.observe(element);
  }

  function scan(root, dynamic = false) {
    if (root instanceof Element && root.matches(selector)) register(root, dynamic);
    root.querySelectorAll?.(selector).forEach(element => register(element, dynamic));
  }

  if (canObserve) document.documentElement.classList.add("reveal-enabled");
  scan(document);

  const mutationObserver = new MutationObserver(mutations => {
    mutations.forEach(mutation => mutation.addedNodes.forEach(node => scan(node, true)));
  });
  mutationObserver.observe(document.body, { childList: true, subtree: true });
}

function mapSettings(row) {
  return sortClassificationSettings({
    fungsi: [...(row?.functions || defaults.fungsi)],
    aktiviti: [...(row?.activities || defaults.aktiviti)],
    subAktiviti: [...(row?.sub_activities || defaults.subAktiviti)],
    transaksi: [...(row?.transactions || defaults.transaksi)],
    pegawai: (row?.staff || defaults.pegawai).map(person => ({ ...person, nama: formatPersonName(person.nama) }))
  });
}

function settingsPayload(settings) {
  return {
    functions: settings.fungsi,
    activities: settings.aktiviti,
    sub_activities: settings.subAktiviti,
    transactions: settings.transaksi,
    staff: settings.pegawai
  };
}

async function loadSettings() {
  let rows = await rest("agency_settings", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}&select=owner_id,functions,activities,sub_activities,transactions,staff`);
  if (!rows.length) {
    rows = await rest("agency_settings", "", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ owner_id: workspaceOwnerId() })
    });
  }
  state.settings = mapSettings(rows[0]);
  return state.settings;
}

async function saveSettings() {
  await rest("agency_settings", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}`, {
    method: "PATCH",
    body: JSON.stringify(settingsPayload(state.settings))
  });
}

function mapFile(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    fungsi: row.function_name,
    aktiviti: row.activity_name,
    subAktiviti: row.sub_activity_name,
    transaksi: row.transaction_code,
    jilid: row.volume,
    tarikhBuka: row.opened_on,
    tarikhTutup: row.closed_on || "",
    status: row.status,
    pemegangTerkini: row.current_holder,
    tarikhDaftar: row.created_at
  };
}

function mapMovement(row) {
  return {
    id: row.id,
    idFail: row.file_id,
    ownerId: row.owner_id,
    tarikh: row.moved_at,
    dari: row.from_holder,
    kepada: row.to_holder,
    catatan: row.note,
    penggunaId: row.performed_by || null,
    penggunaNama: row.performed_by_name || "",
    penggunaEmel: row.performed_by_email || ""
  };
}

async function loadFiles() {
  const columns = "id,owner_id,function_name,activity_name,sub_activity_name,transaction_code,volume,opened_on,closed_on,status,current_holder,created_at";
  const rows = await rest("files", `select=${columns}&order=transaction_code.asc,volume.asc`);
  state.files = rows.map(mapFile);
}

function normalizePedFileReference(value) {
  const normalized = normalizeRecipientName(value);
  const volume = normalized.match(/\s*\(jilid\s+([^)]+)\)\s*$/i);
  if (!volume) return normalized;
  const reference = normalized.slice(0, volume.index).trim();
  const code = reference.match(/^\d+(?:[-/]\d+)+/);
  return `${code?.[0] || reference}|${volume[1].trim()}`;
}

async function loadLatestPedFileLetterNumbers() {
  const columns = "id,owner_id,school_id,category,reference_number,office_reference_file,office_reference_letter_number,registry_file_number,registry_file_letter_number,created_at";
  const legacyColumns = columns.replace("office_reference_letter_number,", "").replace("registry_file_letter_number,", "");
  const rows = [];
  let offset = 0;
  let selectedColumns = columns;
  const pageSize = 1000;
  while (true) {
    let page;
    try {
      page = await rest("ped_correspondence", `select=${selectedColumns}&order=created_at.desc,id.desc&limit=${pageSize}&offset=${offset}`);
    } catch (error) {
      if (selectedColumns !== columns || !/office_reference_letter_number|registry_file_letter_number/i.test(error.message || "")) throw error;
      selectedColumns = legacyColumns;
      page = await rest("ped_correspondence", `select=${selectedColumns}&order=created_at.desc,id.desc&limit=${pageSize}&offset=${offset}`);
    }
    if (!page?.length) break;
    rows.push(...page);
    if (page.length < pageSize) break;
    offset += page.length;
  }

  const latest = new Map();
  const add = (ownerId, reference, letterNumber) => {
    const fileReference = normalizePedFileReference(reference);
    const number = String(letterNumber || "").trim();
    if (!ownerId || !fileReference || !number) return;
    const key = `${ownerId}|${fileReference}`;
    if (!latest.has(key)) latest.set(key, number);
  };
  rows.forEach(row => {
    add(row.owner_id, row.registry_file_number, row.registry_file_letter_number);
    add(row.owner_id, row.office_reference_file, row.office_reference_letter_number);
    if (row.category === "outgoing" || (row.category === "school_in" && row.school_id === row.owner_id)) {
      const outgoingReference = splitPedOutgoingReference(row.reference_number);
      add(row.owner_id, outgoingReference.fileReference, outgoingReference.letterNumber);
    }
  });
  state.pedFileLetterNumbers = latest;
}

async function loadLastMovementDates() {
  const rows = await rest("movements", "select=file_id,moved_at&order=moved_at.desc,created_at.desc,id.desc");
  const dates = new Map();
  (rows || []).forEach(row => {
    if (row.file_id && row.moved_at && !dates.has(row.file_id)) dates.set(row.file_id, row.moved_at);
  });
  state.lastMovementDates = dates;
}

async function refreshLastMovementDate(fileId) {
  const rows = await rest("movements", `file_id=eq.${encodeURIComponent(fileId)}&select=file_id,moved_at&order=moved_at.desc,created_at.desc,id.desc&limit=1`);
  const latest = rows?.[0]?.moved_at || "";
  if (latest) state.lastMovementDates.set(fileId, latest);
  else state.lastMovementDates.delete(fileId);
  return latest;
}

async function loadAgencies() {
  if (currentUser.role !== "admin") { state.agencies = []; return; }
  const rows = await rest("profiles", "role=eq.agency&select=id,email,name,agency_type,parent_agency_id,ped_office_id,created_at&order=name.asc");
  state.agencies = rows.map(row => ({
    id: row.id, emel: row.email, nama: row.name, jenis: row.agency_type,
    parentAgencyId: row.parent_agency_id, pedOfficeId: row.ped_office_id,
    createdAt: row.created_at
  }));
}

function mapPedRecord(row) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category,
    schoolId: row.school_id || null,
    officeId: row.office_id || null,
    date: row.correspondence_date,
    schoolSentDate: row.school_sent_date || "",
    reference: row.reference_number,
    correspondent: row.correspondent,
    sender: row.sender || "",
    schoolName: row.school_name || "",
    recipient: row.recipient || "",
    recipientType: row.recipient_type || "",
    departmentSectors: row.department_sectors || [],
    assignedOfficers: row.assigned_officers || [],
    schoolSector: row.school_sector || "",
    assignedTo: row.assigned_to || "",
    officeReferenceFile: row.office_reference_file || "",
    officeReferenceLetterNumber: row.office_reference_letter_number || "",
    officePersonalFileNumber: row.office_personal_file_number || "",
    registryFileNumber: row.registry_file_number || "",
    registryFileLetterNumber: row.registry_file_letter_number || "",
    originSector: row.origin_sector || "",
    deliveryMethods: row.delivery_methods || [],
    deliveryTrackingNumbers: row.delivery_tracking_numbers || {},
    subject: row.subject,
    status: row.status,
    notes: row.notes || "",
    attachmentPath: row.attachment_path || "",
    createdAt: row.created_at
  };
}

function pedDeliveryTrackingText(record) {
  return Object.entries(record.deliveryTrackingNumbers || {})
    .map(([method, number]) => `${method === "POSLAJU" ? "Poslaju" : "Pos Biasa"} ${number}`)
    .join(" · ");
}

async function loadPedRecords() {
  const columns = "id,owner_id,school_id,office_id,category,correspondence_date,school_sent_date,reference_number,correspondent,sender,school_name,recipient,recipient_type,department_sectors,assigned_officers,school_sector,assigned_to,office_reference_file,office_reference_letter_number,office_personal_file_number,registry_file_number,registry_file_letter_number,origin_sector,delivery_methods,delivery_tracking_numbers,subject,status,notes,attachment_path,created_at";
  const legacyColumns = columns.replace("school_sent_date,", "").replace("recipient_type,", "").replace("office_personal_file_number,", "").replace("office_reference_letter_number,", "").replace("registry_file_letter_number,", "").replace("delivery_tracking_numbers,", "");
  const fetchSize = 1000;
  const rows = [];
  let offset = 0;
  let selectedColumns = columns;
  while (true) {
    let page;
    try {
      page = await rest("ped_correspondence", `select=${selectedColumns}&order=id.asc&limit=${fetchSize}&offset=${offset}`);
    } catch (error) {
      if (selectedColumns !== columns || !/school_sent_date|recipient_type|office_personal_file_number|office_reference_letter_number|registry_file_letter_number|delivery_tracking_numbers/i.test(error.message || "")) throw error;
      selectedColumns = legacyColumns;
      page = await rest("ped_correspondence", `select=${selectedColumns}&order=id.asc&limit=${fetchSize}&offset=${offset}`);
    }
    if (!page?.length) break;
    rows.push(...page);
    if (page.length < fetchSize) break;
    offset += page.length;
  }
  try {
    try {
      state.pedRecipientRows = await rest("ped_correspondence_school_recipients", "select=correspondence_id,office_id,office_name,school_id,school_name,status,received_at,updated_at,school_reference_file_number,school_reference_letter_number,school_edits");
    } catch (error) {
      if (/school_edits/i.test(error.message || "")) {
        state.pedRecipientRows = await rest("ped_correspondence_school_recipients", "select=correspondence_id,office_id,office_name,school_id,school_name,status,received_at,updated_at,school_reference_file_number,school_reference_letter_number");
      } else if (/school_reference_file_number|school_reference_letter_number/i.test(error.message || "")) {
        state.pedRecipientRows = await rest("ped_correspondence_school_recipients", "select=correspondence_id,office_id,office_name,school_id,school_name,status,received_at,updated_at");
      } else throw error;
    }
  } catch (error) {
    if (!/(could not find the table .*ped_correspondence_school_recipients.*schema cache|relation .*ped_correspondence_school_recipients.*does not exist)/i.test(error.message || "")) throw error;
    // Keep existing PeD usable while an administrator applies the migration.
    state.pedRecipientRows = [];
  }
  const recipientRowsByCorrespondence = new Map();
  state.pedRecipientRows.forEach(recipient => {
    const recipients = recipientRowsByCorrespondence.get(recipient.correspondence_id) || [];
    recipients.push(recipient);
    recipientRowsByCorrespondence.set(recipient.correspondence_id, recipients);
  });
  const recipientSchoolId = workspaceOwnerId();
  state.pedRecords = rows.map(row => {
    const record = mapPedRecord(row);
    record.schoolRecipients = recipientRowsByCorrespondence.get(record.id) || [];
    const ownRecipient = record.schoolRecipients.find(recipient => recipient.school_id === recipientSchoolId);
    record.schoolRecipientStatus = ownRecipient?.status || "";
    record.schoolRecipientReceivedAt = ownRecipient?.received_at || null;
    record.schoolOfficeName = ownRecipient?.office_name || "";
    record.schoolReferenceFileNumber = ownRecipient?.school_reference_file_number || "";
    record.schoolReferenceLetterNumber = ownRecipient?.school_reference_letter_number || "";
    record.schoolEdits = ownRecipient?.school_edits || {};
    const schoolEdits = record.schoolEdits;
    if (Object.hasOwn(schoolEdits, "correspondence_date")) record.date = schoolEdits.correspondence_date;
    if (Object.hasOwn(schoolEdits, "reference_number")) record.reference = schoolEdits.reference_number || "";
    else if (record.schoolReferenceFileNumber) {
      record.reference = `${record.schoolReferenceFileNumber}${record.schoolReferenceLetterNumber ? `${pedLetterNumberSeparator}${record.schoolReferenceLetterNumber}` : ""}`;
    }
    if (Object.hasOwn(schoolEdits, "correspondent")) record.correspondent = schoolEdits.correspondent;
    if (Object.hasOwn(schoolEdits, "subject")) record.subject = schoolEdits.subject;
    if (Object.hasOwn(schoolEdits, "origin_sector")) record.originSector = schoolEdits.origin_sector;
    if (Object.hasOwn(schoolEdits, "office_personal_file_number")) record.officePersonalFileNumber = schoolEdits.office_personal_file_number;
    if (Object.hasOwn(schoolEdits, "delivery_methods")) record.deliveryMethods = schoolEdits.delivery_methods;
    if (Object.hasOwn(schoolEdits, "notes")) record.notes = schoolEdits.notes;
    if (Object.hasOwn(schoolEdits, "attachment_path")) record.attachmentPath = schoolEdits.attachment_path || "";
    return record;
  });
}

async function pedStorageRequest(path, options = {}) {
  const response = await fetch(`${config.url}/storage/v1/${path}`, {
    ...options,
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${session.access_token}`,
      ...(options.headers || {})
    }
  });
  if (!response.ok) throw await responseError(response, "Lampiran PeD tidak dapat diproses.");
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

// Phone photos are several MB; delivery proof stays legible at 1600px JPEG.
// Formats the browser cannot decode (e.g. HEIC outside Safari) upload as-is.
const pedPhotoMaxDimension = 1600;
const pedPhotoQuality = 0.8;

// Decoding through an <img> applies the photo's EXIF rotation the same way in
// Chrome, Firefox and Safari (Safari also decodes iPhone HEIC this way).
async function shrinkPedPhoto(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || "")) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { return file; }
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) return file;
    const scale = Math.min(1, pedPhotoMaxDimension / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", pedPhotoQuality));
    if (!blob || (scale === 1 && blob.size >= file.size && file.type === "image/jpeg")) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } finally { URL.revokeObjectURL(url); }
}

// Turn a phone capture into a one-page A4 PDF before it is attached to a letter.
async function pedPhotoToPdf(file) {
  const photo = await shrinkPedPhoto(file);
  const url = URL.createObjectURL(photo);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error("Gambar ini tidak dapat dibaca. Cuba tangkap gambar semula dalam format JPG."); }
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) throw new Error("Gambar ini tidak mempunyai saiz yang sah.");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PDF tidak dapat disediakan pada peranti ini.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", pedPhotoQuality));
    if (!jpeg) throw new Error("Gambar tidak dapat ditukar kepada PDF.");

    const encoder = new TextEncoder();
    const ascii = value => encoder.encode(value);
    const join = parts => {
      const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of parts) { result.set(part, offset); offset += part.length; }
      return result;
    };
    const pageWidth = width >= height ? 841.89 : 595.28;
    const pageHeight = width >= height ? 595.28 : 841.89;
    const scale = Math.min(pageWidth / width, pageHeight / height);
    const drawWidth = width * scale;
    const drawHeight = height * scale;
    const drawX = (pageWidth - drawWidth) / 2;
    const drawY = (pageHeight - drawHeight) / 2;
    const content = `q\n${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const objects = [
      ascii("<< /Type /Catalog /Pages 2 0 R >>"),
      ascii("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
      ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
      join([ascii(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`), new Uint8Array(await jpeg.arrayBuffer()), ascii("\nendstream")]),
      join([ascii(`<< /Length ${ascii(content).length} >>\nstream\n`), ascii(content), ascii("endstream")])
    ];
    const chunks = [ascii("%PDF-1.4\n")];
    const offsets = [0];
    let position = chunks[0].length;
    objects.forEach((object, index) => {
      offsets.push(position);
      const chunk = join([ascii(`${index + 1} 0 obj\n`), object, ascii("\nendobj\n")]);
      chunks.push(chunk);
      position += chunk.length;
    });
    const xrefOffset = position;
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    chunks.push(ascii(xref));
    return new File([join(chunks)], file.name.replace(/\.[^.]+$/, "") + ".pdf", { type: "application/pdf" });
  } finally { URL.revokeObjectURL(url); }
}

// crypto.randomUUID needs Safari 15.4+ and a secure context; older browsers
// fall back to 16 random bytes in hex.
const pedRandomId = () => globalThis.crypto?.randomUUID?.()
  || [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("");

const pedAttachmentTypes = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png",
  "image/webp": "webp", "image/heic": "heic", "image/heif": "heif"
};
function pedAttachmentMime(file) {
  const type = String(file.type || "").toLowerCase();
  if (Object.hasOwn(pedAttachmentTypes, type)) return type;
  // Some mobile file pickers omit the MIME type; use a restricted extension list.
  if (type && type !== "application/octet-stream") return "";
  const extension = file.name.split(".").pop().toLowerCase();
  return Object.keys(pedAttachmentTypes).find(mime => pedAttachmentTypes[mime] === extension)
    || (extension === "jpeg" ? "image/jpeg" : "");
}
const validPedAttachment = file => file.size > 0 && file.size <= 20 * 1024 * 1024 && Boolean(pedAttachmentMime(file));

async function uploadPedAttachment(file) {
  if (!validPedAttachment(file)) throw new Error("Pilih fail PDF atau gambar yang tidak kosong dan tidak melebihi 20 MB.");
  const type = pedAttachmentMime(file);
  const source = file.type === type ? file : new File([file], file.name, { type });
  // PDFs retain their original bytes; only photos go through image compression.
  const upload = type === "application/pdf" ? source : await shrinkPedPhoto(source);
  const extension = pedAttachmentTypes[upload.type];
  const path = `${workspaceOwnerId()}/${pedRandomId()}.${extension}`;
  await pedStorageRequest(`object/ped-correspondence/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST",
    headers: { "content-type": upload.type || "application/octet-stream", "x-upsert": "false" },
    body: upload
  });
  return path;
}

async function deletePedAttachment(path) {
  if (!path) return;
  await pedStorageRequest("object/ped-correspondence", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prefixes: [path] })
  });
}

async function signedPedAttachmentUrl(path) {
  const result = await pedStorageRequest(`object/sign/ped-correspondence/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: 300 })
  });
  return `${config.url}/storage/v1${result.signedURL}`;
}

let pedPdfJsPromise = null;
function loadPedPdfJs() {
  if (!pedPdfJsPromise) {
    pedPdfJsPromise = import("https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.mjs").then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs";
      return pdfjs;
    }).catch(error => {
      pedPdfJsPromise = null;
      throw error;
    });
  }
  return pedPdfJsPromise;
}

const pedAttachmentPreview = { dialog: null, requestId: 0, opener: null, pdfState: null, downloadBlob: null, filename: "", mediaUrl: null };

function releasePedAttachmentPreview(content) {
  content.replaceChildren();
  content.classList.remove("ped-attachment-pdf-content");
  if (pedAttachmentPreview.mediaUrl) URL.revokeObjectURL(pedAttachmentPreview.mediaUrl);
  pedAttachmentPreview.mediaUrl = null;
  pedAttachmentPreview.downloadBlob = null;
  pedAttachmentPreview.filename = "";
  const state = pedAttachmentPreview.pdfState;
  pedAttachmentPreview.pdfState = null;
  if (state?.renderTask) state.renderTask.cancel();
  state?.loadingTask?.destroy().catch(() => {});
  state?.document?.destroy().catch(() => {});
}

async function renderPedPdf(url, filename, requestId, dialog, content, status) {
  const isCurrent = () => dialog.open && requestId === pedAttachmentPreview.requestId;
  const response = await fetch(url);
  if (!response.ok) throw await responseError(response, "PDF tidak dapat dimuat turun.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!isCurrent()) return;
  if (!bytes.length) throw new Error("Fail PDF kosong.");
  pedAttachmentPreview.downloadBlob = new Blob([bytes], { type: "application/pdf" });
  const downloadButton = dialog.querySelector("[data-download-attachment]");
  downloadButton.disabled = false;
  const header = new TextDecoder().decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) throw new Error("Fail yang diterima bukan dokumen PDF yang sah.");

  const pdfjs = await loadPedPdfJs();
  if (!isCurrent()) return;
  const loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false });
  const state = { loadingTask, document: null, renderTask: null, page: 1, scale: 0 };
  pedAttachmentPreview.pdfState = state;
  const pdf = await loadingTask.promise;
  if (!isCurrent() || pedAttachmentPreview.pdfState !== state) return;
  state.document = pdf;

  const toolbar = create("div", { className: "ped-pdf-toolbar" });
  const previous = create("button", { className: "button secondary small", type: "button", text: "‹", title: "Halaman sebelumnya", "aria-label": "Halaman sebelumnya" });
  const pageLabel = create("span", { className: "ped-pdf-page-label" });
  const next = create("button", { className: "button secondary small", type: "button", text: "›", title: "Halaman seterusnya", "aria-label": "Halaman seterusnya" });
  const zoomOut = create("button", { className: "button secondary small", type: "button", text: "−", "aria-label": "Kecilkan paparan" });
  const zoomLabel = create("span", { className: "ped-pdf-zoom-label", text: "Muat" });
  const zoomIn = create("button", { className: "button secondary small", type: "button", text: "+", "aria-label": "Besarkan paparan" });
  toolbar.append(previous, pageLabel, next, zoomOut, zoomLabel, zoomIn);
  const viewer = create("div", { className: "ped-pdf-viewer" }, [
    toolbar,
    create("div", { className: "ped-pdf-page-wrap" }, create("canvas", { className: "ped-pdf-canvas", "aria-label": filename }))
  ]);
  content.classList.add("ped-attachment-pdf-content");
  content.replaceChildren(viewer);
  const pageWrap = viewer.querySelector(".ped-pdf-page-wrap");
  const canvas = viewer.querySelector("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const renderPage = async () => {
    if (state.renderTask) {
      const oldRender = state.renderTask;
      oldRender.cancel();
      await oldRender.promise.catch(() => {});
      if (!isCurrent() || pedAttachmentPreview.pdfState !== state) return;
    }
    const page = await pdf.getPage(state.page);
    if (!isCurrent() || pedAttachmentPreview.pdfState !== state) return;
    const naturalViewport = page.getViewport({ scale: 1 });
    if (!state.scale) state.scale = Math.min(1.5, Math.max(0.5, (pageWrap.clientWidth - 32) / naturalViewport.width));
    const viewport = page.getViewport({ scale: state.scale });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(viewport.width * pixelRatio);
    canvas.height = Math.ceil(viewport.height * pixelRatio);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    const renderTask = page.render({ canvasContext: context, viewport, transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0] });
    state.renderTask = renderTask;
    await renderTask.promise;
    if (!isCurrent() || pedAttachmentPreview.pdfState !== state) return;
    state.renderTask = null;
    pageLabel.textContent = `Halaman ${state.page} / ${pdf.numPages}`;
    zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
    previous.disabled = state.page <= 1;
    next.disabled = state.page >= pdf.numPages;
    status.classList.add("hidden");
  };
  previous.addEventListener("click", () => {
    if (state.page <= 1) return;
    state.page--;
    renderPage().catch(error => showPedPdfRenderError(error, status, isCurrent));
  });
  next.addEventListener("click", () => {
    if (state.page >= pdf.numPages) return;
    state.page++;
    renderPage().catch(error => showPedPdfRenderError(error, status, isCurrent));
  });
  zoomOut.addEventListener("click", () => {
    state.scale = Math.max(0.5, state.scale / 1.2);
    renderPage().catch(error => showPedPdfRenderError(error, status, isCurrent));
  });
  zoomIn.addEventListener("click", () => {
    state.scale = Math.min(3, state.scale * 1.2);
    renderPage().catch(error => showPedPdfRenderError(error, status, isCurrent));
  });
  await renderPage();
}

function showPedPdfRenderError(error, status, isCurrent) {
  if (!isCurrent()) return;
  status.textContent = `PDF tidak dapat dipaparkan: ${error.message}`;
  status.classList.add("error");
  status.classList.remove("hidden");
}

async function openPedAttachment(path, button) {
  if (!path || button?.disabled) return;
  const dialog = document.querySelector("#pedAttachmentPreview");
  if (!dialog) return;
  const content = dialog.querySelector(".ped-attachment-preview-content");
  const status = dialog.querySelector(".ped-attachment-preview-status");
  const close = dialog.querySelector("[data-close-preview]");
  const downloadButton = dialog.querySelector("[data-download-attachment]");
  if (pedAttachmentPreview.dialog !== dialog) {
    pedAttachmentPreview.dialog = dialog;
    close.addEventListener("click", () => dialog.close());
    downloadButton.addEventListener("click", () => {
      const blob = pedAttachmentPreview.downloadBlob;
      if (!blob || !pedAttachmentPreview.filename) return;
      const url = URL.createObjectURL(blob);
      const link = create("a", { href: url, download: pedAttachmentPreview.filename, "aria-hidden": "true", tabindex: "-1" });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    dialog.addEventListener("close", () => {
      // Ignore any signed URL still arriving after the user closes the preview.
      pedAttachmentPreview.requestId++;
      releasePedAttachmentPreview(content);
      downloadButton.disabled = true;
      syncModalBodyScrollLock();
      if (pedAttachmentPreview.opener?.isConnected) pedAttachmentPreview.opener.focus({ preventScroll: true });
    });
    dialog.addEventListener("click", event => {
      const bounds = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right
        || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
    });
  }
  const requestId = ++pedAttachmentPreview.requestId;
  const isCurrent = () => dialog.open && requestId === pedAttachmentPreview.requestId;
  const filename = path.split("/").pop();
  downloadButton.disabled = true;
  dialog.querySelector("#pedAttachmentPreviewName").textContent = filename;
  releasePedAttachmentPreview(content);
  pedAttachmentPreview.filename = filename;
  status.textContent = "Memuatkan lampiran…";
  status.classList.remove("hidden", "error");
  if (!dialog.open) {
    pedAttachmentPreview.opener = button || document.activeElement;
    syncModalBodyScrollLock();
    dialog.showModal();
    close.focus();
  }
  if (button) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  try {
    const url = await signedPedAttachmentUrl(path);
    if (!isCurrent()) return;
    const pdf = /\.pdf$/i.test(path);
    if (pdf) {
      await renderPedPdf(url, filename, requestId, dialog, content, status);
      return;
    }
    const response = await fetch(url);
    if (!response.ok) throw await responseError(response, "Lampiran tidak dapat dimuat turun.");
    const blob = await response.blob();
    if (!isCurrent()) return;
    pedAttachmentPreview.downloadBlob = blob;
    downloadButton.disabled = false;
    const mediaUrl = URL.createObjectURL(blob);
    pedAttachmentPreview.mediaUrl = mediaUrl;
    const media = create("img", { alt: `Lampiran ${filename}`, src: mediaUrl });
    media.addEventListener("load", () => { if (isCurrent()) status.classList.add("hidden"); });
    media.addEventListener("error", () => {
      if (!isCurrent()) return;
      media.remove();
      status.textContent = "Lampiran tidak dapat dipaparkan. Tutup dan cuba buka semula.";
      status.classList.add("error");
      status.classList.remove("hidden");
    });
    content.replaceChildren(media);
  } catch (error) {
    if (isCurrent()) {
      status.textContent = `Lampiran tidak dapat dibuka: ${error.message}`;
      status.classList.add("error");
    }
  } finally {
    if (button) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }
}

async function loadRecipientUsers() {
  if (!currentUser || currentUser.role === "admin") { state.recipientUsers = []; return; }
  try {
    const rows = await rpc("workspace_staff_recipients", {});
    state.recipientUsers = (rows || []).map(row => ({ id: row.id, name: formatPersonName(row.name) })).filter(person => person.name);
  } catch (error) {
    if (!missingRpc(error, "workspace_staff_recipients")) console.warn("Senarai penerima akaun tidak dapat dimuatkan.", error);
    state.recipientUsers = [];
  }
}

function mapFileNotification(row) {
  return {
    id: row.id,
    fileId: row.file_id,
    actorName: row.actor_name,
    actorEmail: row.actor_email || "",
    transactionCode: row.transaction_code,
    volume: row.volume,
    fromHolder: row.from_holder,
    toHolder: row.to_holder,
    movedAt: row.moved_at,
    readAt: row.read_at || "",
    createdAt: row.created_at
  };
}

function ensureNotificationModal() {
  let modal = document.querySelector("#notificationModal");
  if (modal) return modal;
  modal = create("div", {
    className: "modal hidden notification-modal",
    id: "notificationModal",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "notificationTitle"
  }, create("section", { className: "modal-card notification-modal-card" }, [
    create("div", { className: "modal-head" }, [
      create("div", {}, [
        create("h2", { id: "notificationTitle", text: "Notifikasi Penerimaan Fail" }),
        create("p", { text: "Fail yang dipindahkan kepada akaun anda." })
      ]),
      create("button", { className: "icon-button", type: "button", "data-close": "", "aria-label": "Tutup", text: "×" })
    ]),
    create("div", { className: "notification-list", id: "notificationList" })
  ]));
  document.body.append(modal);
  wireModal(modal);
  return modal;
}

function ensureNotificationFileModal() {
  let modal = document.querySelector("#notificationFileModal");
  if (modal) return modal;
  modal = create("div", {
    className: "modal hidden notification-file-modal",
    id: "notificationFileModal",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "notificationFileTitle"
  }, create("section", { className: "modal-card notification-file-modal-card" }, [
    create("div", { className: "modal-head" }, [
      create("div", {}, [
        create("h2", { id: "notificationFileTitle", text: "Butiran Fail Diserahkan" }),
        create("p", { "data-file-reference": "", text: "Memuatkan rekod fail…" })
      ]),
      create("button", { className: "icon-button", type: "button", "data-close": "", "aria-label": "Tutup", text: "×" })
    ]),
    create("div", { className: "notification-file-content", id: "notificationFileContent" }),
    create("div", { className: "form-actions notification-file-actions" },
      create("button", { className: "button secondary", type: "button", "data-close": "", text: "Tutup" })
    )
  ]));
  document.body.append(modal);
  wireModal(modal);
  return modal;
}

function notificationFileField(label, value, className = "") {
  return create("div", { className: `notification-file-field${className ? ` ${className}` : ""}` }, [
    create("dt", { text: label }),
    typeof value === "string" ? create("dd", { text: value }) : create("dd", {}, value)
  ]);
}

async function openNotificationFile(item, notificationModal) {
  const modal = ensureNotificationFileModal();
  const reference = modal.querySelector("[data-file-reference]");
  const content = modal.querySelector("#notificationFileContent");
  reference.textContent = `${item.transactionCode} (Jilid ${item.volume})`;
  content.replaceChildren(create("div", { className: "notification-file-loading", text: "Memuatkan butiran fail…" }));
  closeModal(notificationModal);
  showModal("#notificationFileModal");

  try {
    const columns = "id,owner_id,function_name,activity_name,sub_activity_name,transaction_code,volume,opened_on,closed_on,status,current_holder,created_at";
    const rows = await rest("files", `id=eq.${encodeURIComponent(item.fileId)}&select=${columns}&limit=1`);
    if (!rows.length) throw new Error("Rekod fail ini tidak lagi ditemui atau akses telah ditarik balik.");
    const file = mapFile(rows[0]);
    const inFileRoom = normalizeRecipientName(file.pemegangTerkini) === normalizeRecipientName("Bilik Fail");
    reference.textContent = `${file.transaksi} (Jilid ${file.jilid})`;
    content.replaceChildren(
      create("section", { className: "notification-file-handoff" }, [
        create("span", { className: "notification-file-handoff-icon", "aria-hidden": "true", text: "→" }),
        create("div", {}, [
          create("strong", { text: `Diserahkan oleh ${item.actorName}` }),
          create("p", { text: `${item.fromHolder} → ${item.toHolder}` }),
          create("time", { datetime: item.movedAt, text: formatDate(item.movedAt, true) }),
          item.actorEmail ? create("small", { text: item.actorEmail }) : null
        ])
      ]),
      create("dl", { className: "notification-file-grid" }, [
        notificationFileField("Kod Transaksi", file.transaksi, "wide"),
        notificationFileField("Jilid", String(file.jilid)),
        notificationFileField("Keberadaan Semasa", create("span", { className: `badge ${inFileRoom ? "archive" : "moving"}`, text: file.pemegangTerkini })),
        notificationFileField("Tarikh Buka", formatDate(file.tarikhBuka)),
        notificationFileField("Tarikh Tutup", file.tarikhTutup ? formatDate(file.tarikhTutup) : "Belum ditutup"),
        notificationFileField("Fungsi", file.fungsi, "wide"),
        notificationFileField("Aktiviti", file.aktiviti, "wide"),
        notificationFileField("Sub-Aktiviti", file.subAktiviti, "wide")
      ])
    );
  } catch (error) {
    content.replaceChildren(create("div", { className: "notification-file-error" }, [
      create("strong", { text: "Fail tidak dapat dipaparkan" }),
      create("p", { text: error.message })
    ]));
  }
}

function updateNotificationBadge(button) {
  const unreadCount = state.notifications.filter(item => !item.readAt).length;
  const indicator = button.querySelector("span");
  if (indicator) {
    indicator.textContent = unreadCount > 99 ? "99+" : String(unreadCount || "");
    indicator.classList.toggle("hidden", unreadCount === 0);
  }
  button.setAttribute("aria-label", unreadCount ? `Pemberitahuan, ${unreadCount} belum dibaca` : "Pemberitahuan, tiada yang baharu");
}

function renderNotifications(modal) {
  const list = modal.querySelector("#notificationList");
  list.replaceChildren();
  if (!state.notifications.length) {
    list.append(create("div", { className: "notification-empty" }, [
      create("strong", { text: "Tiada notifikasi" }),
      create("p", { text: "Pindahan fail kepada anda akan dipaparkan di sini." })
    ]));
    return;
  }
  state.notifications.forEach(item => {
    list.append(create("button", {
      className: `notification-item${item.readAt ? "" : " unread"}`,
      type: "button",
      "aria-label": `Paparkan fail ${item.transactionCode}, Jilid ${item.volume}`,
      onclick: () => openNotificationFile(item, modal)
    }, [
      create("span", { className: "notification-item-icon", "aria-hidden": "true", text: "→" }),
      create("span", { className: "notification-item-copy" }, [
        create("strong", { text: `${item.transactionCode} · Jilid ${item.volume}` }),
        create("span", { text: `${item.actorName} memindahkan fail daripada ${item.fromHolder} kepada anda.` }),
        item.actorEmail ? create("small", { text: item.actorEmail }) : null,
        create("time", { datetime: item.movedAt, text: formatDate(item.movedAt, true) })
      ])
    ]));
  });
}

async function loadNotifications() {
  const columns = "id,file_id,actor_name,actor_email,transaction_code,volume,from_holder,to_holder,moved_at,read_at,created_at";
  const query = `recipient_id=eq.${encodeURIComponent(currentUser.id)}&select=${columns}&order=created_at.desc&limit=50`;
  state.notifications = (await rest("file_notifications", query)).map(mapFileNotification);
  return state.notifications;
}

async function initNotifications() {
  const button = document.querySelector(".notification-button");
  if (!button) return;
  const modal = ensureNotificationModal();
  let refreshing = false;
  const refresh = async () => {
    if (refreshing || !state.notificationsAvailable) return;
    refreshing = true;
    try {
      await loadNotifications();
      updateNotificationBadge(button);
      if (!modal.classList.contains("hidden")) renderNotifications(modal);
    } catch (error) {
      if (/file_notifications|schema cache/i.test(error.message)) {
        state.notificationsAvailable = false;
        state.notifications = [];
        updateNotificationBadge(button);
      }
      else console.warn("Notifikasi tidak dapat dimuatkan.", error);
    } finally { refreshing = false; }
  };
  await refresh();
  button.addEventListener("click", async () => {
    if (!state.notificationsAvailable) {
      toast("Notifikasi belum diaktifkan", "Jalankan migrasi Supabase 20260908030000_add_file_notifications.sql.", "error");
      return;
    }
    await refresh();
    renderNotifications(modal);
    showModal("#notificationModal");
    const unread = state.notifications.filter(item => !item.readAt);
    if (!unread.length) return;
    const readAt = new Date().toISOString();
    try {
      await rest("file_notifications", `recipient_id=eq.${encodeURIComponent(currentUser.id)}&read_at=is.null`, {
        method: "PATCH",
        body: JSON.stringify({ read_at: readAt })
      });
      state.notifications.forEach(item => { if (!item.readAt) item.readAt = readAt; });
      updateNotificationBadge(button);
      renderNotifications(modal);
    } catch (error) { console.warn("Status notifikasi tidak dapat dikemaskini.", error); }
  });
  if (state.notificationsAvailable) {
    window.addEventListener("focus", refresh);
    window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 45000);
  }
}

async function loadStaffUsers() {
  if (currentUser.role !== "agency") { state.staffUsers = []; return; }
  const baseQuery = `agency_id=eq.${encodeURIComponent(currentUser.id)}&role=eq.staff`;
  const baseColumns = "id,email,name,created_at";
  let rows;
  state.staffUsageAvailable = true;
  state.staffAvatarsAvailable = true;
  state.staffPhotosAvailable = true;
  try {
    rows = await rest("profiles", `${baseQuery}&select=${baseColumns},login_count,last_login_at,avatar_key,avatar_url&order=name.asc`);
  } catch (error) {
    if (!/login_count|last_login_at|avatar_key|avatar_url/i.test(error.message)) throw error;
    if (/login_count|last_login_at/i.test(error.message)) state.staffUsageAvailable = false;
    if (/avatar_key/i.test(error.message)) state.staffAvatarsAvailable = false;
    if (/avatar_url/i.test(error.message)) state.staffPhotosAvailable = false;
    const optionalColumns = [
      ...(state.staffUsageAvailable ? ["login_count", "last_login_at"] : []),
      ...(state.staffAvatarsAvailable ? ["avatar_key"] : []),
      ...(state.staffPhotosAvailable ? ["avatar_url"] : [])
    ];
    try {
      rows = await rest("profiles", `${baseQuery}&select=${[baseColumns, ...optionalColumns].join(",")}&order=name.asc`);
    } catch (fallbackError) {
      if (!/login_count|last_login_at|avatar_key|avatar_url/i.test(fallbackError.message)) throw fallbackError;
      if (/login_count|last_login_at/i.test(fallbackError.message)) state.staffUsageAvailable = false;
      if (/avatar_key/i.test(fallbackError.message)) state.staffAvatarsAvailable = false;
      if (/avatar_url/i.test(fallbackError.message)) state.staffPhotosAvailable = false;
      const finalColumns = [...(state.staffUsageAvailable ? ["login_count", "last_login_at"] : []), ...(state.staffAvatarsAvailable ? ["avatar_key"] : []), ...(state.staffPhotosAvailable ? ["avatar_url"] : [])];
      rows = await rest("profiles", `${baseQuery}&select=${[baseColumns, ...finalColumns].join(",")}&order=name.asc`);
    }
  }
  state.staffUsers = rows.map(row => ({
    id: row.id,
    email: row.email,
    name: formatPersonName(row.name),
    createdAt: row.created_at,
    loginCount: Number(row.login_count || 0),
    lastLoginAt: row.last_login_at || null,
    avatarKey: row.avatar_key || "initials",
    avatarUrl: row.avatar_url || ""
  }));
}

async function initLogin() {
  const authRedirect = await consumeAuthRedirect();
  const recoveryMode = authRedirect?.type === "recovery";
  if (authRedirect && !recoveryMode) {
    await loadProfile(authRedirect.user.id);
    await recordLoginActivity();
    location.replace("dashboard.html");
    return;
  }
  if (!authRedirect && await restoreAuth()) { location.replace("dashboard.html"); return; }
  void loadLoginAnnouncements();
  const form = document.querySelector("#formLogin");
  const emailField = document.querySelector("#loginEmail").closest(".field");
  const emailInput = document.querySelector("#loginEmail");
  const passwordInput = document.querySelector("#loginPassword");
  const passwordField = document.querySelector("#passwordField");
  const rememberMeField = document.querySelector("#rememberMeField");
  const rememberMeInput = document.querySelector("#loginRememberMe");
  const phoneViewport = matchMedia("(max-width: 640px)");
  const passwordToggle = document.querySelector("[data-password-toggle]");
  const submitButton = form.querySelector("button[type=submit]");
  const submitLabel = submitButton.querySelector("[data-login-button-label]");
  let passwordStep = recoveryMode;
  const syncRememberMeField = () => {
    const visible = phoneViewport.matches && passwordStep && !recoveryMode;
    rememberMeField.classList.toggle("hidden", !visible);
    if (!visible) rememberMeInput.checked = false;
  };
  syncRememberMeField();
  phoneViewport.addEventListener("change", syncRememberMeField);

  passwordToggle?.addEventListener("click", () => {
    const visible = passwordInput.type === "text";
    passwordInput.type = visible ? "password" : "text";
    passwordToggle.classList.toggle("is-visible", !visible);
    passwordToggle.setAttribute("aria-pressed", String(!visible));
    passwordToggle.setAttribute("aria-label", visible ? "Lihat kata laluan" : "Sembunyikan kata laluan");
    passwordInput.focus();
  });

  if (recoveryMode) {
    emailField.classList.add("hidden");
    passwordField.classList.remove("hidden");
    passwordInput.required = true;
    passwordInput.placeholder = "Kata laluan baharu";
    document.querySelector("#loginTitle").textContent = "Tetapkan Kata Laluan";
    document.querySelector(".login-card-head p").textContent = "Masukkan kata laluan baharu untuk akaun anda.";
    submitLabel.textContent = "Simpan Kata Laluan";
    passwordInput.focus();
  }

  document.querySelector("#forgotPassword")?.addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    if (!email || !emailInput.checkValidity()) {
      emailInput.reportValidity();
      emailInput.focus();
      return;
    }
    try {
      const response = await authRequest("recover", {
        method: "POST",
        body: JSON.stringify({ email, redirect_to: new URL("MyFailPro.html", location.href).href })
      });
      if (!response.ok) throw await responseError(response, "Permintaan tetapan semula gagal.");
      toast("E-mel dihantar", "Semak peti masuk anda untuk menetapkan semula kata laluan.");
    } catch (error) {
      toast("Tidak dapat menghantar e-mel", error.message, "error");
    }
  });

  document.querySelector("#requestAccount")?.addEventListener("click", () => {
    toast("Pendaftaran akaun", "Sila hubungi pentadbir PPD Limbang untuk mendapatkan akaun baharu.");
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!passwordStep) {
      if (!emailInput.checkValidity()) { emailInput.reportValidity(); return; }
      passwordStep = true;
      passwordField.classList.remove("hidden");
      syncRememberMeField();
      passwordInput.required = true;
      submitLabel.textContent = "Log Masuk";
      passwordInput.focus();
      return;
    }
    setBusy(submitButton, true, recoveryMode ? "Menyimpan…" : "Log masuk…");
    try {
      if (recoveryMode) {
        const response = await supabaseFetch("/auth/v1/user", {
          method: "PUT",
          body: JSON.stringify({ password: passwordInput.value })
        });
        if (!response.ok) throw await responseError(response, "Kata laluan baharu tidak dapat disimpan.");
        await loadProfile(session.user.id);
        location.assign("dashboard.html");
        return;
      }
      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      const response = await authRequest("token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) });
      if (!response.ok) throw await responseError(response, "Emel atau katalaluan salah.");
      saveSession(await response.json(), phoneViewport.matches && rememberMeInput.checked);
      await loadProfile(session.user.id);
      await recordLoginActivity();
      location.assign("dashboard.html");
    } catch (error) {
      if (!recoveryMode) saveSession(null);
      toast(recoveryMode ? "Kata laluan tidak dapat disimpan" : "Log masuk gagal", error.message, "error");
      setBusy(submitButton, false);
    }
  });
}

async function loadLoginAnnouncements() {
  const panel = document.querySelector("#loginAnnouncements");
  const list = document.querySelector("#loginAnnouncementsList");
  if (!panel || !list) return;
  try {
    const response = await fetch(`${config.url}/rest/v1/login_announcements?select=title,message&is_active=eq.true&order=updated_at.desc&limit=3`, {
      headers: { apikey: config.publishableKey, authorization: `Bearer ${config.publishableKey}` }
    });
    if (!response.ok) return;
    const announcements = await response.json();
    if (!announcements.length) return;
    list.replaceChildren(...announcements.map(item => create("article", { className: "login-announcement-item" }, [
      create("h3", { text: item.title }),
      create("p", { text: item.message })
    ])));
    panel.classList.remove("hidden");
  } catch (error) {
    console.warn("Pemakluman login tidak dapat dimuatkan.", error);
  }
}

function initLoginTraffic() {
  const panel = document.querySelector("#loginTraffic");
  if (!panel) return;
  const refresh = document.querySelector("#refreshTraffic");
  const updated = document.querySelector("#trafficUpdated");
  const message = document.querySelector("#trafficMessage");
  const numberFormat = new Intl.NumberFormat("ms-MY");
  const dateFormat = new Intl.DateTimeFormat("ms-MY", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur"
  });
  const metrics = [...panel.querySelectorAll("[data-traffic]")];
  let loading = false;
  let hasSnapshot = false;
  const load = async () => {
    if (loading) return;
    loading = true;
    refresh.disabled = true;
    refresh.setAttribute("aria-label", "Memuatkan jumlah log masuk");
    panel.setAttribute("aria-busy", "true");
    message.classList.add("hidden");
    try {
      const summary = await rpc("login_traffic_summary", {});
      const timestamp = new Date(summary?.generated_at);
      if (!summary || !Number.isFinite(timestamp.getTime()) || summary.timezone !== "Asia/Kuala_Lumpur"
        || metrics.some(metric => !Number.isSafeInteger(summary[metric.dataset.traffic]) || summary[metric.dataset.traffic] < 0)) {
        throw new Error("Ringkasan trafik tidak sah.");
      }
      metrics.forEach(metric => { metric.textContent = numberFormat.format(summary[metric.dataset.traffic]); });
      updated.textContent = `Dikemas kini ${dateFormat.format(timestamp)}`;
      panel.title = `Jumlah log masuk berjaya seluruh MyFailPro. ${updated.textContent} (waktu Malaysia).`;
      panel.dataset.state = "ready";
      message.textContent = "";
      hasSnapshot = true;
    } catch (error) {
      if (!hasSnapshot) updated.textContent = "Trafik belum tersedia";
      message.textContent = missingRpc(error, "login_traffic_summary")
        ? "Statistik trafik belum diaktifkan. Hubungi pentadbir sistem."
        : hasSnapshot
          ? "Trafik terkini tidak dapat dimuatkan. Angka terakhir dikekalkan. Cuba muat semula."
          : "Trafik pengguna tidak dapat dimuatkan. Cuba muat semula.";
      message.classList.remove("hidden");
      panel.title = message.textContent;
      panel.dataset.state = "error";
    } finally {
      loading = false;
      refresh.disabled = false;
      refresh.setAttribute("aria-label", "Muat semula jumlah log masuk");
      panel.setAttribute("aria-busy", "false");
    }
  };
  refresh.addEventListener("click", load);
  void load();
}

async function initDashboard() {
  if (!await initShell()) return;
  initLoginTraffic();
  await Promise.all([
    loadSettings(), loadFiles(), loadLastMovementDates(), loadAgencies(), loadRecipientUsers(),
    loadLatestPedFileLetterNumbers().catch(error => {
      state.pedFileLetterNumbers = new Map();
      console.warn("Nombor surat PeD untuk paparan fail tidak dapat dimuatkan.", error);
    })
  ]);
  const body = document.querySelector("#fileRows");
  const archiveBody = document.querySelector("#archiveRows");
  const search = document.querySelector("#searchFile");
  const archiveSearch = document.querySelector("#searchArchive");
  const filter = document.querySelector("#filterFungsi");
  const locationCards = document.querySelectorAll("[data-file-location]");
  const locationSummary = document.querySelector("#fileLocationSummary");
  let locationFilter = "all";
  const isInFileRoom = file => normalizeRecipientName(file.pemegangTerkini) === "bilik fail";
  const matchesLocation = file => locationFilter === "all" ||
    (locationFilter === "room" ? isInFileRoom(file) : !isInFileRoom(file));
  const pageSize = 6;
  let activePage = 1;
  let archivePage = 1;
  const pagination = {
    active: {
      root: document.querySelector("#filePagination"),
      info: document.querySelector("#filePageInfo"),
      previous: document.querySelector("#filePrevious"),
      next: document.querySelector("#fileNext")
    },
    archive: {
      root: document.querySelector("#archivePagination"),
      info: document.querySelector("#archivePageInfo"),
      previous: document.querySelector("#archivePrevious"),
      next: document.querySelector("#archiveNext")
    }
  };
  fillSelect(filter, state.settings.fungsi, "Semua fungsi");
  const compareByTransaction = (first, second) =>
    classificationCollator.compare(first.transaksi || "", second.transaksi || "") ||
    Number(first.jilid || 0) - Number(second.jilid || 0) ||
    String(first.tarikhBuka || "").localeCompare(String(second.tarikhBuka || ""));
  const matchesSearch = (file, term) => {
    const haystack = [file.transaksi, file.subAktiviti, file.pemegangTerkini].filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(term);
  };
  const pagedRecords = (records, requestedPage, controls) => {
    const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
    const page = Math.min(Math.max(requestedPage, 1), pageCount);
    const start = (page - 1) * pageSize;
    const end = Math.min(start + pageSize, records.length);
    controls.root.classList.toggle("hidden", records.length <= pageSize);
    controls.info.textContent = records.length ? `${start + 1}–${end} daripada ${records.length} rekod` : "0 rekod";
    controls.previous.disabled = page === 1;
    controls.next.disabled = page === pageCount;
    return { page, records: records.slice(start, end) };
  };
  const updateStats = () => {
    const total = state.files.length;
    const archive = state.files.filter(isInFileRoom).length;
    const moving = total - archive;
    const numberFormat = new Intl.NumberFormat("ms-MY");
    const percentFormat = new Intl.NumberFormat("ms-MY", { style: "percent", maximumFractionDigits: 1 });
    document.querySelector("#statTotal").textContent = numberFormat.format(total);
    document.querySelector("#statArchive").textContent = numberFormat.format(archive);
    document.querySelector("#statMoving").textContent = numberFormat.format(moving);
    const distribution = document.querySelector("#statDistribution");
    if (distribution) distribution.textContent = total
      ? `${numberFormat.format(archive)} di bilik fail · ${numberFormat.format(moving)} beredar`
      : "Belum ada rekod fail";
    [["archive", archive, "#statArchiveShare"], ["moving", moving, "#statMovingShare"]].forEach(([key, value, selector]) => {
      const share = total ? value / total : 0;
      const label = document.querySelector(selector);
      if (label) label.textContent = percentFormat.format(share);
      document.querySelectorAll(`[data-stat-share="${key}"]`).forEach(meter => {
        meter.style.width = `${share * 100}%`;
      });
    });
  };
  const deleteAction = (file, refresh) => create("button", {
    className: "icon-button delete-file-button",
    type: "button",
    title: "Padam fail",
    "aria-label": `Padam fail ${file.transaksi}, Jilid ${file.jilid}`,
    onclick: () => openDelete(file, refresh)
  }, createIcon("delete"));
  const render = () => {
    updateStats();
    const term = search.value.trim().toLowerCase();
    const archiveTerm = archiveSearch.value.trim().toLowerCase();
    const selected = filter.value;
    const totalArchived = state.files.filter(file => Boolean(file.tarikhTutup)).length;
    const activeFiles = state.files
      .filter(file => !file.tarikhTutup && matchesLocation(file) && matchesSearch(file, term) && (!selected || file.fungsi === selected))
      .sort(compareByTransaction);
    const archivedFiles = state.files
      .filter(file => Boolean(file.tarikhTutup) && matchesLocation(file) && matchesSearch(file, archiveTerm))
      .sort(compareByTransaction);
    const activeResult = pagedRecords(activeFiles, activePage, pagination.active);
    const archiveResult = pagedRecords(archivedFiles, archivePage, pagination.archive);
    activePage = activeResult.page;
    archivePage = archiveResult.page;
    body.replaceChildren();
    archiveBody.replaceChildren();
    document.querySelector("#emptyFiles").classList.toggle("hidden", activeFiles.length > 0);
    document.querySelector("#emptyArchive").classList.toggle("hidden", archivedFiles.length > 0);
    const activeCount = document.querySelector("#activeFileCount");
    if (activeCount) activeCount.textContent = term || selected || locationFilter !== "all"
      ? `${activeFiles.length} daripada ${state.files.length - totalArchived} rekod`
      : `${activeFiles.length} rekod`;
    document.querySelector("#archiveCount").textContent = archiveTerm || locationFilter !== "all"
      ? `${archivedFiles.length} daripada ${totalArchived} rekod`
      : `${totalArchived} rekod`;
    document.querySelector("#emptyArchiveTitle").textContent = archiveTerm || locationFilter !== "all" ? "Tiada arkib ditemui" : "Belum ada fail ditutup";
    document.querySelector("#emptyArchiveCopy").textContent = archiveTerm || locationFilter !== "all"
      ? "Ubah carian atau pilih kad Jumlah Fail untuk melihat rekod arkib lain."
      : "Fail akan dipindahkan ke arkib secara automatik apabila Tarikh Tutup diisi.";
    locationCards.forEach(card => card.setAttribute("aria-pressed", String(card.dataset.fileLocation === locationFilter)));
    document.querySelector("#fileLocationFilter").classList.toggle("hidden", locationFilter === "all");
    locationSummary.textContent = locationFilter === "all" ? "" :
      `${locationFilter === "room" ? "Di bilik fail" : "Sedang beredar"}: ${activeFiles.length} fail aktif · ${archivedFiles.length} fail ditutup`;
    const tableIcon = name => createIcon(name);
    const action = (file, label, icon, callback, primary = false) => create("button", {
      className: `button small${primary ? "" : " secondary"}`,
      type: "button",
      "aria-label": `${label} fail ${file.transaksi}, Jilid ${file.jilid}`,
      onclick: () => callback(file, render)
    }, [tableIcon(icon), create("span", { text: label })]);
    const renderFileRow = (file, closed) => {
      // Split the reference for display only; stored values and search stay unchanged.
      const reference = String(file.transaksi || "");
      const parts = reference.match(/^(\d+(?:[-/]\d+)+)\s*(.*)$/);
      const code = parts && parts[2] ? parts[1] : "";
      const title = code ? parts[2] : reference;
      const latestLetterNumber = state.pedFileLetterNumbers.get(
        `${file.ownerId}|${normalizePedFileReference(`${file.transaksi} (Jilid ${file.jilid})`)}`
      );
      const dateIcon = "calendar";
      const dateElement = date => create("div", { className: "file-date" }, [
        tableIcon(dateIcon),
        create("time", { datetime: date, text: formatDate(date) })
      ]);
      const dates = create("div", { className: "file-dates" }, dateElement(file.tarikhBuka));
      const lastMovementAt = state.lastMovementDates.get(file.id);
      const lastMovementDate = lastMovementAt
        ? create("div", { className: "file-last-movement" }, [
          tableIcon("history"),
          create("time", { datetime: lastMovementAt, text: formatDate(lastMovementAt, true) })
        ])
        : create("span", { className: "muted", text: "Tiada log" });
      const inFileRoom = isInFileRoom(file);
      const editButton = action(file, "Edit", "edit", openEdit);
      if (closed) editButton.title = "Ubah tarikh atau buka semula fail";
      const rowCells = [
        create("td", {}, [
          create("div", { className: "file-reference" }, [
            code ? create("span", { className: "file-code", text: code }) : null,
            create("span", { className: "file-volume", text: `Jilid ${file.jilid}` }),
            latestLetterNumber ? create("span", { className: "file-letter-number", text: `(No. Surat ${latestLetterNumber})` }) : null
          ]),
          create("div", { className: "record-title", text: title }),
          create("div", { className: "record-meta", text: file.subAktiviti })
        ]),
        create("td", {}, closed ? dateElement(file.tarikhBuka) : dates)
      ];
      if (closed) rowCells.push(create("td", {}, dateElement(file.tarikhTutup)));
      rowCells.push(
        create("td", {}, create("span", {
          className: `badge ${inFileRoom ? "archive" : "moving"}`, text: file.pemegangTerkini
        }))
      );
      if (!closed) rowCells.push(create("td", {}, lastMovementDate));
      rowCells.push(
        create("td", {}, create("div", { className: "actions" }, [
          !closed ? action(file, "Pindah", "movement", openMovement, true) : null,
          editButton,
          action(file, "Log", "history", openHistory),
          deleteAction(file, render)
        ]))
      );
      return create("tr", {}, rowCells);
    };
    activeResult.records.forEach(file => body.append(renderFileRow(file, false)));
    archiveResult.records.forEach(file => archiveBody.append(renderFileRow(file, true)));
  };
  const selectLocation = location => {
    locationFilter = location;
    search.value = "";
    archiveSearch.value = "";
    filter.value = "";
    activePage = 1;
    archivePage = 1;
    render();
  };
  locationCards.forEach(card => {
    card.addEventListener("click", () => selectLocation(card.dataset.fileLocation));
    card.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      selectLocation(card.dataset.fileLocation);
    });
  });
  document.querySelector("#clearFileLocation").addEventListener("click", () => {
    selectLocation("all");
    document.querySelector('[data-file-location="all"]').focus();
  });
  search.addEventListener("input", () => { activePage = 1; render(); });
  archiveSearch.addEventListener("input", () => { archivePage = 1; render(); });
  filter.addEventListener("change", () => { activePage = 1; render(); });
  pagination.active.previous.addEventListener("click", () => { activePage -= 1; render(); });
  pagination.active.next.addEventListener("click", () => { activePage += 1; render(); });
  pagination.archive.previous.addEventListener("click", () => { archivePage -= 1; render(); });
  pagination.archive.next.addEventListener("click", () => { archivePage += 1; render(); });
  render();
  markReady();
}

async function initJabatanFloorPlan() {
  const shellUser = await initShell();
  if (!shellUser) return;
  const user = await loadProfile(shellUser.id);
  renderShell(user);
  if (!canAccessJabatanFloorPlan(user)) {
    location.replace("dashboard.html");
    return;
  }
  initFloorPlanEditor();
  document.querySelector("#printFloorPlan")?.addEventListener("click", () => window.print());
  markReady();
}

const floorPlanZoneDefinitions = [
  { key: "top", selector: ".plan-top-rack", label: "rak atas", defaultClass: "personal-slot", defaultMark: "FP", defaultTitle: "Petak baharu" },
  { key: "middle", selector: ".plan-middle-rack", label: "rak tengah", defaultClass: "personal-slot", defaultMark: "FP", defaultTitle: "Petak baharu" },
  { key: "lower", selector: ".plan-lower-rack", label: "rak bawah", defaultClass: "main-file-slot", defaultMark: "FI", defaultTitle: "Fail Induk" }
];
const floorPlanAllowedSlotClasses = ["personal-slot", "school-slot", "office-slot", "bpk-slot", "main-file-slot", "note-slot"];
const floorPlanCopyTargets = {
  title: "#floorPlanTitle",
  description: "#floorPlanDescription",
  mapTitle: "#floorPlanMapHeading",
  mapDescription: "#floorPlanMapDescription",
  aisle: ".plan-aisle strong",
  desk: ".desk-top strong",
  deskCaption: ".desk-caption"
};

function floorPlanText(element) {
  return String(element?.innerText || element?.textContent || "").trim().slice(0, 300);
}

function floorPlanSlotData(slot) {
  return {
    classes: floorPlanAllowedSlotClasses.filter(className => slot.classList.contains(className)),
    mark: floorPlanText(slot.querySelector(".slot-mark")),
    title: floorPlanText(slot.querySelector("strong")),
    notes: floorPlanText(slot.querySelector("small"))
  };
}

function floorPlanLayoutData() {
  const copy = Object.fromEntries(Object.entries(floorPlanCopyTargets).map(([key, selector]) => [key, floorPlanText(document.querySelector(selector))]));
  const zones = Object.fromEntries(floorPlanZoneDefinitions.map(zone => [
    zone.key,
    [...document.querySelectorAll(`${zone.selector} > .plan-slot`)].slice(0, 80).map(floorPlanSlotData)
  ]));
  return { copy, zones };
}

function renderFloorPlanSlot(data) {
  const classes = floorPlanAllowedSlotClasses.filter(className => Array.isArray(data?.classes) && data.classes.includes(className));
  const slot = create("div", { className: `plan-slot ${classes.join(" ")}`.trim() });
  const mark = String(data?.mark || "").slice(0, 40);
  if (mark) slot.append(create("span", { className: "slot-mark", text: mark }));
  slot.append(create("strong", { text: String(data?.title || "").slice(0, 300) }));
  const notes = String(data?.notes || "").slice(0, 300);
  if (notes) slot.append(create("small", { text: notes }));
  return slot;
}

function applyFloorPlanLayout(layout) {
  if (!layout || typeof layout !== "object") return;
  Object.entries(floorPlanCopyTargets).forEach(([key, selector]) => {
    if (typeof layout.copy?.[key] === "string") {
      const element = document.querySelector(selector);
      if (element) element.textContent = layout.copy[key].slice(0, 300);
    }
  });
  floorPlanZoneDefinitions.forEach(zone => {
    const slots = layout.zones?.[zone.key];
    const container = document.querySelector(zone.selector);
    if (!container || !Array.isArray(slots)) return;
    container.replaceChildren(...slots.slice(0, 80).map(renderFloorPlanSlot));
  });
  updateFloorPlanSlotCount();
}

function updateFloorPlanSlotCount() {
  const count = document.querySelectorAll(".floorplan-room .plan-slot").length;
  const label = document.querySelector("[data-floorplan-slot-count]");
  if (label) label.textContent = `${count} petak fail`;
}

function initFloorPlanEditor() {
  const editButton = document.querySelector("#editFloorPlan");
  const saveButton = document.querySelector("#saveFloorPlan");
  const cancelButton = document.querySelector("#cancelFloorPlan");
  const editableSelectors = [...Object.values(floorPlanCopyTargets), ".plan-slot .slot-mark", ".plan-slot strong", ".plan-slot small"];
  editButton.disabled = true;
  let originalLayout = floorPlanLayoutData();

  const addButtons = floorPlanZoneDefinitions.map(zone => {
    const container = document.querySelector(zone.selector);
    if (!container) return null;
    const button = create("button", {
      type: "button",
      className: "button secondary floorplan-add-slot hidden",
      text: `+ Tambah petak ${zone.label}`,
      onclick: () => {
        if (container.querySelectorAll(":scope > .plan-slot").length >= 80) {
          toast("Had petak dicapai", "Satu rak boleh mengandungi maksimum 80 petak.", "error");
          return;
        }
        const slot = renderFloorPlanSlot({ classes: [zone.defaultClass], mark: zone.defaultMark, title: zone.defaultTitle });
        container.append(slot);
        attachSlotEditorControl(slot);
        setFloorPlanContentEditing(slot, true);
        updateFloorPlanSlotCount();
        slot.querySelector("strong")?.focus();
      }
    });
    const insertAfter = zone.key === "lower" ? document.querySelector(".plan-lower-zone") : container;
    insertAfter?.after(button);
    return button;
  }).filter(Boolean);

  function attachSlotEditorControl(slot) {
    if (slot.querySelector(".plan-slot-remove")) return;
    slot.append(create("button", {
      type: "button",
      className: "plan-slot-remove",
      text: "×",
      title: "Buang petak ini",
      "aria-label": "Buang petak ini",
      onclick: () => {
        slot.remove();
        updateFloorPlanSlotCount();
      }
    }));
  }

  function setFloorPlanContentEditing(root, enabled) {
    editableSelectors.forEach(selector => root.querySelectorAll(selector).forEach(element => {
      element.contentEditable = enabled ? "true" : "false";
      if (enabled) element.setAttribute("spellcheck", "true");
      else element.removeAttribute("spellcheck");
    }));
  }

  function setEditMode(enabled) {
    document.body.classList.toggle("floorplan-edit-mode", enabled);
    editButton.classList.toggle("hidden", enabled);
    saveButton.classList.toggle("hidden", !enabled);
    cancelButton.classList.toggle("hidden", !enabled);
    document.querySelector("#printFloorPlan")?.classList.toggle("hidden", enabled);
    addButtons.forEach(button => button.classList.toggle("hidden", !enabled));
    document.querySelectorAll(".plan-slot").forEach(slot => {
      if (enabled) attachSlotEditorControl(slot);
      else slot.querySelector(".plan-slot-remove")?.remove();
    });
    setFloorPlanContentEditing(document, enabled);
    if (!enabled) document.querySelectorAll("[contenteditable]").forEach(element => element.removeAttribute("contenteditable"));
  }

  editButton.addEventListener("click", () => {
    setEditMode(true);
    toast("Mod edit pelan", "Klik teks untuk mengubah label. Tambah petak dengan butang + atau buang dengan ×.");
  });
  cancelButton.addEventListener("click", () => {
    applyFloorPlanLayout(originalLayout);
    setEditMode(false);
  });
  saveButton.addEventListener("click", async () => {
    const layout = floorPlanLayoutData();
    saveButton.disabled = true;
    try {
      await rest("shared_floor_plan_layouts", "id=eq.myfailpro", {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ layout })
      });
      originalLayout = layout;
      applyFloorPlanLayout(layout);
      setEditMode(false);
      toast("Pelan disimpan", "Perubahan pelan lantai kini dikongsi dengan akaun admin yang dibenarkan.");
    } catch (error) {
      toast("Pelan tidak dapat disimpan", error.message || "Semak sambungan Supabase dan migrasi pelan lantai.", "error");
    } finally {
      saveButton.disabled = false;
    }
  });

  rest("shared_floor_plan_layouts", "id=eq.myfailpro&select=layout")
    .then(rows => {
      if (rows?.[0]?.layout) applyFloorPlanLayout(rows[0].layout);
      originalLayout = floorPlanLayoutData();
      updateFloorPlanSlotCount();
      editButton.disabled = false;
    })
    .catch(error => {
      console.error("Pelan lantai bersama tidak dapat dimuatkan.", error);
      editButton.disabled = true;
      toast("Pelan edit belum tersedia", "Pangkalan data pelan lantai belum dapat dicapai.", "error");
    });
}

async function initMovementLog() {
  if (!await initShell()) return;
  await Promise.all([
    loadFiles(), loadSettings(), loadRecipientUsers(), loadAgencies(),
    loadLatestPedFileLetterNumbers().catch(error => {
      state.pedFileLetterNumbers = new Map();
      console.warn("Nombor surat PeD untuk pergerakan fail tidak dapat dimuatkan.", error);
    })
  ]);
  const form = document.querySelector("#movementLogFilter");
  const searchInput = document.querySelector("#movementLogSearch");
  const dateInput = document.querySelector("#movementLogDate");
  const showLogButton = document.querySelector("#showMovementLog");
  const showAssignedButton = document.querySelector("#showAssignedFiles");
  const body = document.querySelector("#movementLogRows");
  const empty = document.querySelector("#emptyMovementLog");
  const emptyTitle = document.querySelector("#emptyMovementLogTitle");
  const emptyCopy = document.querySelector("#emptyMovementLogCopy");
  const count = document.querySelector("#movementLogCount");
  const subtitle = document.querySelector("#movementLogSubtitle");
  const listTitle = document.querySelector("#movementListTitle");
  const listCopy = document.querySelector("#movementListCopy");
  const caption = document.querySelector("#movementLogCaption");
  const userHeading = document.querySelector("#movementUserHeading");
  const pagination = document.querySelector("#movementLogPagination");
  const pageInfo = document.querySelector("#movementLogPageInfo");
  const previous = document.querySelector("#movementLogPrevious");
  const next = document.querySelector("#movementLogNext");
  const fileById = new Map(state.files.map(file => [file.id, file]));
  const pageSize = 12;
  let records = [];
  let currentPage = 1;
  let viewMode = "log";
  let searchTimer;
  let requestSequence = 0;

  const canViewAssignedFiles = ["agency", "staff"].includes(currentUser.role);
  showAssignedButton.classList.toggle("hidden", !canViewAssignedFiles);

  const malaysiaDateValue = () => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuching",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  };

  const updateView = (selectedLabel, searchTerm = "") => {
    const assignedView = viewMode === "assigned";
    const searchView = viewMode === "search";
    showLogButton.classList.toggle("secondary", assignedView || searchView);
    showAssignedButton.classList.toggle("secondary", !assignedView);
    showLogButton.setAttribute("aria-pressed", String(!assignedView && !searchView));
    showAssignedButton.setAttribute("aria-pressed", String(assignedView));
    dateInput.disabled = assignedView;
    searchInput.placeholder = assignedView ? "Cari fail diterima…" : "Cari semua tarikh…";
    listTitle.textContent = assignedView ? "Fail Diterima Saya" : searchView ? "Hasil Carian Pergerakan" : "Senarai Pergerakan";
    listCopy.textContent = assignedView
      ? "Fail yang diserahkan oleh pengguna lain dan masih dalam pegangan anda, tanpa had tarikh."
      : searchView
        ? `Carian “${searchTerm}” merangkumi semua tarikh log pergerakan.`
        : "Pilih tarikh untuk melihat Pindah Keberadaan terakhir dan pengguna yang melakukannya.";
    caption.textContent = assignedView
      ? "Fail yang sedang diserahkan kepada pengguna agensi"
      : searchView
        ? "Hasil carian log pergerakan bagi semua tarikh"
        : "Log pergerakan fail mengikut tarikh dan pengguna pindahan terakhir";
    userHeading.textContent = assignedView ? "Diserahkan Oleh" : "Pengguna Terakhir";
    userHeading.title = assignedView
      ? "Pengguna yang menyerahkan fail kepada anda"
      : "Pengguna yang membuat perubahan Pindah Keberadaan";
    emptyTitle.textContent = assignedView ? "Tiada fail dalam pegangan anda" : searchView ? "Tiada hasil carian" : "Tiada pindahan direkodkan";
    emptyCopy.textContent = assignedView
      ? "Fail akan dipaparkan di sini apabila pengguna lain memindahkannya kepada anda."
      : searchView
        ? "Cuba kata carian lain seperti nombor fail, nama pengguna, penerima atau catatan."
        : "Tiada tindakan Pindah Keberadaan pada tarikh yang dipilih.";
    subtitle.textContent = assignedView
      ? "Fail yang sedang diserahkan kepada akaun anda."
      : searchView
        ? `Hasil carian log pergerakan bagi “${searchTerm}” tanpa had tarikh.`
        : `Pindah Keberadaan terakhir setiap fail yang direkodkan pada ${selectedLabel}.`;
  };

  const refreshCurrentView = async () => {
    if (viewMode === "assigned") await loadAssignedFiles();
    else if (viewMode === "search") await searchMovements();
    else await loadMovements();
  };

  const render = () => {
    const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
    currentPage = Math.min(Math.max(currentPage, 1), pageCount);
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, records.length);
    const visibleRecords = records.slice(startIndex, endIndex);
    body.replaceChildren();
    visibleRecords.forEach(record => {
      const file = fileById.get(record.idFail);
      const latestLetterNumber = file && state.pedFileLetterNumbers.get(
        `${file.ownerId}|${normalizePedFileReference(`${file.transaksi} (Jilid ${file.jilid})`)}`
      );
      const fileReference = file
        ? `${file.transaksi} · Jilid ${file.jilid}${latestLetterNumber ? ` (No. Surat ${latestLetterNumber})` : ""}`
        : "Rekod fail";
      const fileDetail = file?.subAktiviti || "Maklumat fail tidak tersedia";
      const movementTime = new Intl.DateTimeFormat("ms-MY", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kuching"
      }).format(new Date(record.tarikh));
      body.append(create("tr", {}, [
        create("td", {}, create("time", { datetime: record.tarikh, text: movementTime })),
        create("td", {}, [create("div", { className: "record-title", text: fileReference }), create("div", { className: "record-meta", text: fileDetail })]),
        create("td", {}, create("div", { className: "movement-route" }, [
          create("span", { className: "movement-holder from", text: record.dari, title: record.dari }),
          create("span", { className: "movement-route-arrow", text: "→", "aria-hidden": "true" }),
          create("span", { className: "movement-holder to", text: record.kepada, title: record.kepada })
        ])),
        create("td", {}, create("div", { className: "movement-user" }, [
          create("span", { className: "movement-user-avatar", "aria-hidden": "true", text: avatarPresentation("initials", record.penggunaNama || "TD").symbol }),
          create("span", { className: "movement-user-copy" }, [
            create("strong", { text: record.penggunaNama || "Tidak direkodkan" }),
            record.penggunaEmel ? create("small", { text: record.penggunaEmel }) : create("small", { text: "Log terdahulu" })
          ])
        ])),
        create("td", { text: record.catatan || "Tiada catatan" }),
        create("td", {}, record.synthetic
          ? create("span", { className: "record-meta", text: "Log tidak tersedia" })
          : create("div", { className: "movement-log-actions" }, [
            create("button", { className: "button secondary small", type: "button", text: "Edit", "aria-label": `Edit log ${fileReference}`, onclick: () => openMovementLogEditor(record, file, async (_updatedRecord, updatedFile) => {
              if (file) Object.assign(file, updatedFile);
              await refreshCurrentView();
            }) }),
            create("button", { className: "button secondary small movement-log-delete-button", type: "button", text: "Padam", "aria-label": `Padam log ${fileReference}`, onclick: () => openMovementLogDelete(record, file, async updatedFile => {
              if (file) Object.assign(file, updatedFile);
              await refreshCurrentView();
            }) })
          ]))
      ]));
    });
    count.textContent = `${records.length} fail`;
    empty.classList.toggle("hidden", records.length > 0);
    pagination.classList.toggle("hidden", records.length <= pageSize);
    pageInfo.textContent = records.length ? `${startIndex + 1}–${endIndex} daripada ${records.length} rekod` : "0 rekod";
    previous.disabled = currentPage === 1;
    next.disabled = currentPage === pageCount;
  };

  async function movementRows(filters) {
    const baseColumns = "id,file_id,owner_id,moved_at,from_holder,to_holder,note";
    const actorColumns = `${baseColumns},performed_by,performed_by_name,performed_by_email`;
    try {
      return await rest("movements", `select=${actorColumns}&${filters}`);
    } catch (error) {
      if (!/performed_by|performed_by_name|performed_by_email/i.test(error.message)) throw error;
      return rest("movements", `select=${baseColumns}&${filters}`);
    }
  }

  async function loadMovements() {
    dateInput.disabled = false;
    const requestId = ++requestSequence;
    const selectedDate = dateInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      toast("Tarikh diperlukan", "Pilih tarikh log pergerakan yang ingin dipaparkan.", "error");
      return;
    }
    viewMode = "log";
    const start = new Date(`${selectedDate}T00:00:00+08:00`);
    const selectedLabel = new Intl.DateTimeFormat("ms-MY", { dateStyle: "full", timeZone: "Asia/Kuching" }).format(start);
    updateView(selectedLabel);
    setBusy(showLogButton, true, "Memuatkan…");
    try {
      const end = new Date(start.getTime() + 86400000);
      const filters = `moved_at=gte.${encodeURIComponent(start.toISOString())}&moved_at=lt.${encodeURIComponent(end.toISOString())}&order=moved_at.desc`;
      const rows = await movementRows(filters);
      if (requestId !== requestSequence) return;
      const latestByFile = new Map();
      rows.map(mapMovement)
        .filter(record => record.dari.toLocaleLowerCase("ms") !== "sistem pendaftaran")
        .forEach(record => {
          if (!latestByFile.has(record.idFail)) latestByFile.set(record.idFail, record);
        });
      records = [...latestByFile.values()];
      currentPage = 1;
      render();
    } catch (error) {
      if (requestId !== requestSequence) return;
      records = [];
      render();
      toast("Log tidak dapat dimuatkan", error.message, "error");
    } finally { setBusy(showLogButton, false); }
  }

  function movementSearchValue(record) {
    const file = fileById.get(record.idFail);
    const latestLetterNumber = file && state.pedFileLetterNumbers.get(
      `${file.ownerId}|${normalizePedFileReference(`${file.transaksi} (Jilid ${file.jilid})`)}`
    );
    return [
      file?.transaksi,
      file?.subAktiviti,
      file?.aktiviti,
      file?.fungsi,
      file?.jilid ? `jilid ${file.jilid}` : "",
      latestLetterNumber ? `no. surat ${latestLetterNumber}` : "",
      record.dari,
      record.kepada,
      record.penggunaNama,
      record.penggunaEmel,
      record.catatan,
      formatDate(record.tarikh, true)
    ].filter(Boolean).join(" ").toLocaleLowerCase("ms");
  }

  async function searchMovements() {
    const term = searchInput.value.trim();
    if (!term) {
      await loadMovements();
      return;
    }
    const requestId = ++requestSequence;
    viewMode = "search";
    updateView("", term);
    searchInput.setAttribute("aria-busy", "true");
    try {
      const rows = await movementRows("order=moved_at.desc");
      if (requestId !== requestSequence) return;
      const normalizedTerm = term.toLocaleLowerCase("ms");
      records = rows.map(mapMovement)
        .filter(record => record.dari.toLocaleLowerCase("ms") !== "sistem pendaftaran")
        .filter(record => movementSearchValue(record).includes(normalizedTerm));
      currentPage = 1;
      render();
    } catch (error) {
      if (requestId !== requestSequence) return;
      records = [];
      render();
      toast("Carian tidak dapat dimuatkan", error.message, "error");
    } finally {
      if (requestId === requestSequence) searchInput.removeAttribute("aria-busy");
    }
  }

  async function loadAssignedFiles() {
    if (!canViewAssignedFiles) return;
    const requestId = ++requestSequence;
    viewMode = "assigned";
    updateView("");
    setBusy(showAssignedButton, true, "Memuatkan…");
    try {
      await loadFiles();
      if (requestId !== requestSequence) return;
      fileById.clear();
      state.files.forEach(file => fileById.set(file.id, file));
      const userName = normalizeRecipientName(currentUser.data?.nama);
      const assignedFiles = state.files.filter(file => userName && normalizeRecipientName(file.pemegangTerkini) === userName);
      const latestMovementByFile = new Map();
      if (!assignedFiles.length) {
        records = [];
        currentPage = 1;
        render();
        return;
      }
      // Small batches keep URLs bounded; pagination includes older handovers too.
      for (let index = 0; index < assignedFiles.length; index += 50) {
        const fileIds = assignedFiles.slice(index, index + 50).map(file => file.id).join(",");
        let offset = 0;
        while (true) {
          const rows = await movementRows(`file_id=in.(${fileIds})&order=moved_at.desc,id.desc&limit=500&offset=${offset}`);
          if (requestId !== requestSequence) return;
          rows.map(mapMovement).forEach(record => {
            if (!latestMovementByFile.has(record.idFail)) latestMovementByFile.set(record.idFail, record);
          });
          if (rows.length < 500) break;
          offset += rows.length;
        }
      }
      const term = searchInput.value.trim().toLocaleLowerCase("ms");
      records = [...latestMovementByFile.values()].filter(record =>
        normalizeRecipientName(record.kepada) === userName &&
        normalizeRecipientName(record.dari) !== "sistem pendaftaran" &&
        record.penggunaId && record.penggunaId !== currentUser.id &&
        (!term || movementSearchValue(record).includes(term))
      ).sort((first, second) => new Date(second.tarikh) - new Date(first.tarikh));
      currentPage = 1;
      render();
    } catch (error) {
      if (requestId !== requestSequence) return;
      records = [];
      render();
      toast("Fail diterima tidak dapat dimuatkan", error.message, "error");
    } finally {
      setBusy(showAssignedButton, false);
    }
  }

  const requestedDate = new URLSearchParams(location.search).get("date");
  dateInput.value = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate || "") ? requestedDate : malaysiaDateValue();
  form.addEventListener("submit", event => {
    event.preventDefault();
    clearTimeout(searchTimer);
    searchInput.value = "";
    loadMovements();
  });
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => viewMode === "assigned" ? loadAssignedFiles() : searchMovements(), 280);
  });
  searchInput.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    clearTimeout(searchTimer);
    if (viewMode === "assigned") loadAssignedFiles();
    else searchMovements();
  });
  showAssignedButton.addEventListener("click", () => {
    clearTimeout(searchTimer);
    searchInput.value = "";
    loadAssignedFiles();
  });
  previous.addEventListener("click", () => { currentPage -= 1; render(); });
  next.addEventListener("click", () => { currentPage += 1; render(); });
  await loadMovements();
  markReady();
}

function syncModalBodyScrollLock() {
  document.body.style.overflow = document.querySelector(".modal:not(.hidden)") ? "hidden" : "";
}
function showModal(id) { document.querySelector(id).classList.remove("hidden"); syncModalBodyScrollLock(); }
function closeModal(modal) {
  modal.classList.add("hidden");
  syncModalBodyScrollLock();
}
function wireModal(modal) {
  modal.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", () => closeModal(modal)));
  modal.addEventListener("click", event => { if (event.target === modal) closeModal(modal); });
}

function openMovement(file, refresh) {
  const modal = document.querySelector("#movementModal");
  modal.querySelector("[data-file-reference]").textContent = `${file.transaksi} (Jilid ${file.jilid})`;
  const recipient = modal.querySelector("#recipient");
  const recipients = [
    "Bilik Fail",
    file.pemegangTerkini,
    ...state.settings.pegawai.map(p => p.nama),
    ...state.recipientUsers.map(person => person.name),
    ...state.agencies.map(a => a.nama)
  ];
  const uniqueRecipients = uniqueRecipientNames(recipients);
  fillSelect(recipient, uniqueRecipients, "Pilih keberadaan…");
  recipient.value = uniqueRecipients.find(name => normalizeRecipientName(name) === normalizeRecipientName(file.pemegangTerkini)) || "";
  modal.querySelector("#movementDate").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  modal.querySelector("#movementNote").value = "";
  modal.onsubmit = async event => {
    event.preventDefault();
    const button = modal.querySelector("button[type=submit]");
    const to = recipient.value;
    const movedAt = modal.querySelector("#movementDate").value;
    const note = modal.querySelector("#movementNote").value.trim();
    const from = file.pemegangTerkini;
    if (normalizeRecipientName(from) === normalizeRecipientName(to) && !note) { toast("Tiada perubahan", "Pilih penerima baharu atau masukkan catatan.", "error"); return; }
    setBusy(button, true, "Menyimpan…");
    try {
      const movedAtIso = new Date(movedAt).toISOString();
      const result = await moveFile(file, {
        p_file_id: file.id,
        p_to_holder: to,
        p_moved_at: movedAtIso,
        p_note: note
      });
      Object.assign(file, mapFile(result.file));
      state.lastMovementDates.set(file.id, result.movement?.moved_at || movedAtIso);
      closeModal(modal);
      refresh();
      toast("Berjaya", `Fail kini bersama ${to}.`);
    } catch (error) { toast("Tidak berjaya", error.message, "error"); }
    finally { setBusy(button, false); }
  };
  showModal("#movementModal");
  recipient.focus();
}

function openEdit(file, refresh) {
  const modal = document.querySelector("#editModal");
  modal.querySelector("[data-file-reference]").textContent = `${file.transaksi} (Jilid ${file.jilid})`;
  const start = modal.querySelector("#editOpenDate");
  const end = modal.querySelector("#editCloseDate");
  start.value = file.tarikhBuka;
  end.value = file.tarikhTutup;
  modal.onsubmit = async event => {
    event.preventDefault();
    if (!validDateRange(start.value, end.value)) { toast("Tarikh tidak sah", "Tarikh tutup tidak boleh mendahului tarikh buka.", "error"); return; }
    const button = modal.querySelector("button[type=submit]");
    setBusy(button, true, "Menyimpan…");
    try {
      await rest("files", `id=eq.${encodeURIComponent(file.id)}`, { method: "PATCH", body: JSON.stringify({ opened_on: start.value, closed_on: end.value || null }) });
      file.tarikhBuka = start.value;
      file.tarikhTutup = end.value;
      closeModal(modal);
      refresh();
      toast("Berjaya", "Tarikh fail dikemaskini.");
    } catch (error) { toast("Tidak berjaya", error.message, "error"); }
    finally { setBusy(button, false); }
  };
  showModal("#editModal");
  start.focus();
}

function movementDateTimeInput(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function movementHolderSuggestions(record) {
  return uniqueRecipientNames([
    "Bilik Fail",
    "Sistem Pendaftaran",
    record.dari,
    record.kepada,
    ...(state.settings?.pegawai || []).map(person => person.nama),
    ...state.recipientUsers.map(person => person.name),
    ...state.agencies.map(agency => agency.nama)
  ]);
}

function ensureMovementLogEditor() {
  let modal = document.querySelector("#movementLogEditModal");
  if (modal) return modal;
  modal = create("form", { className: "modal hidden", id: "movementLogEditModal", role: "dialog", "aria-modal": "true", "aria-labelledby": "movementLogEditTitle" },
    create("section", { className: "modal-card movement-log-edit-card" }, [
      create("div", { className: "modal-head" }, [
        create("div", {}, [create("h2", { id: "movementLogEditTitle", text: "Edit Log Pergerakan" }), create("p", { "data-file-reference": "" })]),
        create("button", { className: "icon-button", type: "button", "data-close": "", "aria-label": "Tutup", text: "×" })
      ]),
      create("div", { className: "movement-log-edit-grid" }, [
        create("div", { className: "field" }, [create("label", { for: "movementLogFrom", text: "Daripada" }), create("select", { className: "input", id: "movementLogFrom", name: "from", required: "" })]),
        create("div", { className: "field" }, [create("label", { for: "movementLogTo", text: "Kepada" }), create("select", { className: "input", id: "movementLogTo", name: "to", required: "" })])
      ]),
      create("div", { className: "field" }, [create("label", { for: "movementLogTime", text: "Tarikh dan masa" }), create("input", { className: "input", id: "movementLogTime", name: "movedAt", type: "datetime-local", required: "" })]),
      create("div", { className: "field" }, [create("label", { for: "movementLogNote", text: "Catatan" }), create("textarea", { className: "input", id: "movementLogNote", name: "note", rows: "3", placeholder: "Masukkan catatan jika perlu" })]),
      create("div", { className: "form-actions" }, [
        create("button", { className: "button secondary", type: "button", "data-close": "", text: "Batal" }),
        create("button", { className: "button", type: "submit", text: "Simpan Perubahan" })
      ])
    ])
  );
  document.body.append(modal);
  wireModal(modal);
  return modal;
}

function ensureMovementLogDeleteModal() {
  let modal = document.querySelector("#movementLogDeleteModal");
  if (modal) return modal;
  modal = create("div", { className: "modal hidden", id: "movementLogDeleteModal", role: "dialog", "aria-modal": "true", "aria-labelledby": "movementLogDeleteTitle" },
    create("section", { className: "modal-card delete-modal-card" }, [
      create("div", { className: "modal-head" }, [
        create("div", {}, [create("h2", { id: "movementLogDeleteTitle", text: "Padam Log Pergerakan?" }), create("p", { "data-file-reference": "" })]),
        create("button", { className: "icon-button", type: "button", "data-close": "", "aria-label": "Tutup", text: "×" })
      ]),
      create("p", { className: "delete-warning", text: "Log ini akan dipadam secara kekal. Keberadaan semasa fail akan dikira semula menggunakan log terakhir yang masih ada." }),
      create("div", { className: "form-actions" }, [
        create("button", { className: "button secondary", type: "button", "data-close": "", text: "Batal" }),
        create("button", { className: "button danger delete-confirm-button", type: "button", "data-confirm-delete-movement": "", text: "Ya, Padam Log" })
      ])
    ])
  );
  document.body.append(modal);
  wireModal(modal);
  return modal;
}

function movementMutationError(error, functionName) {
  return missingRpc(error, functionName)
    ? "Jalankan migrasi Supabase 20260908070000_manage_file_movement_logs.sql terlebih dahulu."
    : error.message;
}

function openMovementLogEditor(record, file, onSaved) {
  const modal = ensureMovementLogEditor();
  const holders = movementHolderSuggestions(record);
  fillSelect(modal.elements.from, holders, "Pilih keberadaan asal…");
  fillSelect(modal.elements.to, holders, "Pilih keberadaan baharu…");
  modal.querySelector("[data-file-reference]").textContent = `${file?.transaksi || "Rekod fail"}${file ? ` (Jilid ${file.jilid})` : ""}`;
  modal.elements.from.value = record.dari;
  modal.elements.to.value = record.kepada;
  modal.elements.movedAt.value = movementDateTimeInput(record.tarikh);
  modal.elements.note.value = record.catatan || "";
  modal.onsubmit = async event => {
    event.preventDefault();
    const button = modal.querySelector("button[type=submit]");
    const from = modal.elements.from.value.trim().replace(/\s+/g, " ");
    const to = modal.elements.to.value.trim().replace(/\s+/g, " ");
    const movedAt = modal.elements.movedAt.value;
    if (!from || !to || !movedAt) {
      toast("Maklumat diperlukan", "Lengkapkan Daripada, Kepada serta tarikh dan masa.", "error");
      return;
    }
    setBusy(button, true, "Menyimpan…");
    try {
      const result = await correctMovement(record, {
        from,
        to,
        movedAt: new Date(movedAt).toISOString(),
        note: modal.elements.note.value.trim()
      });
      closeModal(modal);
      await onSaved?.(mapMovement(result.movement), mapFile(result.file));
      toast("Log dikemas kini", "Pembetulan log dan keberadaan fail telah disimpan.");
    } catch (error) {
      toast("Log tidak dapat dikemas kini", movementMutationError(error, "correct_file_movement"), "error");
    } finally { setBusy(button, false); }
  };
  showModal("#movementLogEditModal");
  modal.elements.from.focus();
}

function openMovementLogDelete(record, file, onDeleted) {
  const modal = ensureMovementLogDeleteModal();
  const confirmButton = modal.querySelector("[data-confirm-delete-movement]");
  modal.querySelector("[data-file-reference]").textContent = `${file?.transaksi || "Rekod fail"}${file ? ` (Jilid ${file.jilid})` : ""} · ${record.dari} → ${record.kepada}`;
  confirmButton.onclick = async () => {
    setBusy(confirmButton, true, "Memadam…");
    try {
      const result = await deleteMovement(record);
      closeModal(modal);
      await onDeleted?.(mapFile(result.file));
      toast("Log dipadam", "Log telah dipadam dan keberadaan fail dikira semula.");
    } catch (error) {
      toast("Log tidak dapat dipadam", movementMutationError(error, "delete_file_movement"), "error");
    } finally { setBusy(confirmButton, false); }
  };
  showModal("#movementLogDeleteModal");
  confirmButton.focus();
}

async function openHistory(file, refresh = () => {}) {
  const modal = document.querySelector("#historyModal");
  const list = modal.querySelector("#historyList");
  modal.querySelector("[data-file-reference]").textContent = `${file.transaksi} (Jilid ${file.jilid})`;
  showModal("#historyModal");
  const reload = async () => {
    list.replaceChildren(create("li", { text: "Memuatkan sejarah…" }));
    try {
      const columns = "id,file_id,owner_id,moved_at,from_holder,to_holder,note";
      const rows = await rest("movements", `file_id=eq.${encodeURIComponent(file.id)}&select=${columns}&order=moved_at.desc`);
      const records = rows.map(mapMovement);
      list.replaceChildren();
      if (!records.length) list.append(create("li", { text: "Tiada rekod pergerakan." }));
      records.forEach(record => {
        const actionCallback = async updatedFile => {
          Object.assign(file, updatedFile);
          await refreshLastMovementDate(file.id);
          refresh();
          await reload();
        };
        list.append(create("li", {}, [
          create("div", { className: "history-entry-copy" }, [
            create("strong", { text: `${record.dari} → ${record.kepada}` }),
            record.catatan ? create("div", { text: record.catatan }) : null,
            create("time", { text: formatDate(record.tarikh, true) })
          ]),
          create("div", { className: "history-entry-actions" }, [
            create("button", { className: "button secondary small", type: "button", text: "Edit", "aria-label": `Edit log ${record.dari} kepada ${record.kepada}`, onclick: () => openMovementLogEditor(record, file, async (_updatedRecord, updatedFile) => actionCallback(updatedFile)) }),
            create("button", { className: "button secondary small movement-log-delete-button", type: "button", text: "Padam", "aria-label": `Padam log ${record.dari} kepada ${record.kepada}`, onclick: () => openMovementLogDelete(record, file, actionCallback) })
          ])
        ]));
      });
    } catch (error) {
      list.replaceChildren(create("li", { text: `Sejarah tidak dapat dimuatkan: ${error.message}` }));
    }
  };
  await reload();
}

function openDelete(file, refresh) {
  const modal = document.querySelector("#deleteModal");
  const confirmButton = modal.querySelector("[data-confirm-delete]");
  modal.querySelector("[data-file-reference]").textContent = `${file.transaksi} (Jilid ${file.jilid})`;
  confirmButton.onclick = async () => {
    confirmButton.disabled = true;
    confirmButton.textContent = "Memadam…";
    try {
      await deleteFile(file);
      state.files = state.files.filter(item => item.id !== file.id);
      closeModal(modal);
      refresh();
      toast("Fail dipadam", `${file.transaksi}, Jilid ${file.jilid} telah dipadam bersama log pergerakannya.`);
    } catch (error) {
      toast("Fail tidak dapat dipadam", error.message, "error");
    } finally {
      confirmButton.disabled = false;
      confirmButton.textContent = "Ya, Padam Fail";
    }
  };
  showModal("#deleteModal");
  confirmButton.focus();
}

async function initRegister() {
  if (!await initShell()) return;
  await Promise.all([loadSettings(), loadFiles()]);
  const settings = state.settings;
  const form = document.querySelector("#registerFile");
  const duplicateStatus = document.querySelector("#duplicateStatus");
  const ids = ["fungsi", "aktiviti", "subAktiviti", "transaksi"];
  // Tolerate en dashes, spaces around separators and leading zeros ("600 – 12 / 01").
  const classificationCode = value => (String(value || "").trim()
    .replace(/[‐-―−]/g, "-")
    .replace(/\s*([-/])\s*/g, "$1")
    .match(/^(\d+(?:[-/]\d+)*)/)?.[1] || "")
    .replace(/\d+/g, digits => String(Number(digits)));
  const hasChildCode = (value, parentCode) => {
    const code = classificationCode(value);
    return Boolean(parentCode && (code === parentCode || code.startsWith(`${parentCode}-`) || code.startsWith(`${parentCode}/`)));
  };
  const selectValue = (select, value) => {
    select.value = value || "";
    if (value && select.value !== value) select.append(create("option", { value, text: value }));
    select.value = value || "";
  };
  const fillFilteredSelect = (key, parentValue, select = form.elements[key]) => {
    const parentCode = classificationCode(parentValue);
    const values = parentCode ? (settings[key] || []).filter(value => hasChildCode(value, parentCode)) : [];
    fillSelect(select, values);
    return values;
  };
  const findDuplicate = data => {
    const transaction = String(data.transaksi || "").trim().toLowerCase();
    const volume = Number(data.jilid);
    if (!transaction || !Number.isInteger(volume) || volume < 1) return null;
    return state.files.find(file => file.ownerId === workspaceOwnerId() && file.transaksi.trim().toLowerCase() === transaction && Number(file.jilid) === volume) || null;
  };
  const updateDuplicateStatus = () => {
    const data = Object.fromEntries(new FormData(form));
    const duplicate = findDuplicate(data);
    const ready = data.transaksi && Number(data.jilid) > 0;
    duplicateStatus.className = `duplicate-status ${duplicate ? "is-duplicate" : ready ? "is-available" : "is-idle"}`;
    duplicateStatus.textContent = duplicate
      ? `Rekod sama telah wujud: ${duplicate.transaksi}, Jilid ${duplicate.jilid}. Sila semak Senarai Fail atau gunakan nombor jilid lain.`
      : ready
        ? "Tiada rekod sama ditemui. Kod transaksi dan nombor jilid ini boleh digunakan."
        : "Pilih Transaksi Fail dan Nombor Jilid untuk menyemak rekod pendua.";
    return duplicate;
  };
  // The closest parent by code, e.g. "600-12/1/3" -> "600-12/1 …" (or "600-12 …" when the
  // sub-activity is not listed in Tetapan, so the levels above are still filled).
  const findParent = (key, value) => (settings[key] || [])
    .filter(parent => hasChildCode(value, classificationCode(parent)))
    .sort((a, b) => classificationCode(b).length - classificationCode(a).length)[0] || "";
  // Picking any level fills the levels above it, keeps the levels below that still belong,
  // and fills a lower level automatically when only one choice remains.
  const syncClassification = changedKey => {
    const changedIndex = ids.indexOf(changedKey);
    const chosen = ids.map(id => form.elements[id].value);
    const changedValue = chosen[changedIndex];
    for (let index = 0; index < changedIndex; index += 1) {
      if (changedValue) chosen[index] = findParent(ids[index], changedValue);
    }
    ids.forEach((id, index) => {
      const ancestor = chosen.slice(0, index).reverse().find(Boolean);
      const values = index && ancestor ? fillFilteredSelect(id, ancestor) : (fillSelect(form.elements[id], settings[id] || []), settings[id] || []);
      if (index > changedIndex && !changedValue) chosen[index] = "";
      else if (index > changedIndex) {
        if (chosen[index] && !values.includes(chosen[index])) chosen[index] = "";
        if (!chosen[index] && values.length === 1) chosen[index] = values[0];
      }
      selectValue(form.elements[id], chosen[index]);
    });
    updateDuplicateStatus();
  };
  ids.forEach(id => fillSelect(form.elements[id], settings[id] || []));
  ids.forEach(id => form.elements[id].addEventListener("change", () => syncClassification(id)));
  form.elements.jilid.addEventListener("input", updateDuplicateStatus);
  form.addEventListener("reset", () => setTimeout(() => { ids.forEach(id => fillSelect(form.elements[id], settings[id] || [])); form.elements.jilid.value = 1; updateDuplicateStatus(); }, 0));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!validDateRange(data.tarikhBuka, data.tarikhTutup)) { toast("Tarikh tidak sah", "Tarikh tutup tidak boleh mendahului tarikh buka.", "error"); return; }
    if (findDuplicate(data)) {
      updateDuplicateStatus();
      toast("Rekod telah wujud", `Fail ${data.transaksi}, Jilid ${data.jilid} telah didaftarkan.`, "error");
      return;
    }
    const button = form.querySelector("button[type=submit]");
    setBusy(button, true, "Menyimpan…");
    try {
      await registerFile({
        p_function_name: data.fungsi,
        p_activity_name: data.aktiviti,
        p_sub_activity_name: data.subAktiviti,
        p_transaction_code: data.transaksi,
        p_volume: Number(data.jilid),
        p_opened_on: data.tarikhBuka,
        p_closed_on: data.tarikhTutup || null
      });
      await loadFiles();
      form.reset();
      toast("Pendaftaran berjaya", "Fail baharu telah disimpan ke Supabase.");
    } catch (error) {
      const duplicate = /duplicate|unique_agency_file_volume/i.test(error.message);
      if (duplicate) {
        await loadFiles().catch(() => {});
        updateDuplicateStatus();
      }
      toast(duplicate ? "Rekod telah wujud" : "Pendaftaran gagal", duplicate ? `Fail ${data.transaksi}, Jilid ${data.jilid} telah didaftarkan.` : error.message, "error");
    } finally { setBusy(button, false); }
  });
  updateDuplicateStatus();
  markReady();
}

const labels = { fungsi: "Fungsi", aktiviti: "Aktiviti", subAktiviti: "Sub-Aktiviti", transaksi: "Transaksi Fail" };

async function initSettings() {
  const shellUser = await initShell();
  if (!shellUser) return;
  // Recheck account permissions instead of trusting the cached shell profile.
  const user = await loadProfile(shellUser.id);
  renderShell(user);
  await loadSettings();
  const announcementPanel = document.querySelector("#loginAnnouncementPanel");
  const announcementForm = document.querySelector("#loginAnnouncementForm");
  const announcementStatus = document.querySelector("#loginAnnouncementStatus");
  let workspaceType = user.data?.jenis || "";
  if (user.role === "staff") {
    try { workspaceType = (await rpc("ped_workspace_profile", {}))?.agency_type || ""; }
    catch (error) { console.warn("Jenis ruang kerja pemakluman tidak dapat disahkan.", error); }
  }
  const canManageLoginAnnouncement = (user.role === "agency" || user.role === "staff")
    && String(workspaceType).trim().toLocaleLowerCase("ms") === "pejabat";
  if (announcementPanel && announcementForm && canManageLoginAnnouncement) {
    announcementPanel.classList.remove("hidden");
    try {
      const rows = await rest("login_announcements", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}&select=owner_id,title,message,is_active`);
      const row = rows[0];
      if (row) {
        announcementForm.elements.title.value = row.title || "";
        announcementForm.elements.message.value = row.message || "";
        announcementForm.elements.is_active.checked = Boolean(row.is_active);
      }
    } catch (error) {
      announcementStatus.textContent = `Pemakluman tidak dapat dimuatkan: ${error.message}`;
      announcementStatus.classList.remove("hidden");
    }
    announcementForm.addEventListener("submit", async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(announcementForm));
      const button = announcementForm.querySelector("button[type=submit]");
      setBusy(button, true, "Menyimpan…");
      announcementStatus.classList.add("hidden");
      try {
        const payload = {
          owner_id: workspaceOwnerId(),
          title: String(data.title || "").trim(),
          message: String(data.message || "").trim(),
          is_active: announcementForm.elements.is_active.checked,
          updated_by: user.id
        };
        const existing = await rest("login_announcements", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}&select=owner_id`);
        if (existing.length) {
          await rest("login_announcements", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}`, { method: "PATCH", body: JSON.stringify(payload) });
        } else {
          await rest("login_announcements", "", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(payload) });
        }
        toast("Pemakluman disimpan", payload.is_active ? "Pemakluman akan dipaparkan pada halaman log masuk." : "Pemakluman disimpan dan tidak dipaparkan buat masa ini.");
      } catch (error) {
        announcementStatus.textContent = `Pemakluman tidak dapat disimpan: ${error.message}`;
        announcementStatus.classList.remove("hidden");
      } finally { setBusy(button, false); }
    });
  }
  const settings = state.settings;
  const normalizeSettingValue = value => String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ms");
  const isAgencyOwner = user.role === "agency";
  const isAgencyMember = isAgencyOwner || user.role === "staff";
  const officeSchoolAccountsPanel = document.querySelector("#officeSchoolAccountsPanel");
  const canViewSchoolAccounts = user.role === "admin" || (isAgencyOwner
    && String(user.data?.jenis || "").trim().toLocaleLowerCase("ms") === "pejabat");
  let officePanelVisible = false;
  if (officeSchoolAccountsPanel && canViewSchoolAccounts) {
    try {
      if (user.role === "admin") {
        officeSchoolAccountsPanel.querySelector(".panel-title p").textContent = "Senarai semua akaun sekolah yang didaftarkan dalam sistem.";
        officeSchoolAccountsPanel.querySelector("caption").textContent = "Semua akaun pengguna sekolah";
      }
      officeSchoolAccountsPanel.classList.remove("hidden");
      officePanelVisible = true;
      const accountRows = document.querySelector("#officeSchoolAccountRows");
      const editSchoolModal = document.querySelector("#officeSchoolAccountEditModal");
      let officeSchools = [];
      let officeSchoolUsageAvailable = true;
      const renderOfficeSchools = () => {
        accountRows.replaceChildren();
        if (!officeSchools.length) {
          accountRows.append(create("tr", {}, create("td", { colspan: "5", className: "empty-row", text: user.role === "admin" ? "Tiada akaun sekolah didaftarkan." : "Tiada akaun sekolah didaftarkan di bawah pejabat ini." })));
          return;
        }
        officeSchools.forEach(school => accountRows.append(create("tr", {}, [
          create("td", { text: school.name || "Nama sekolah tidak dinyatakan" }),
          create("td", { text: school.email || "E-mel tidak tersedia" }),
          create("td", {}, create("span", { className: "badge archive", text: "Aktif" })),
          create("td", {}, create("div", { className: "staff-usage-log" }, [
            create("strong", { text: officeSchoolUsageAvailable ? `${school.loginCount} kali log masuk` : "Belum tersedia" }),
            create("span", { text: officeSchoolUsageAvailable && school.lastLoginAt ? `Terakhir: ${formatDate(school.lastLoginAt, true)}` : "Tiada rekod penggunaan" })
          ])),
          create("td", { className: "staff-account-actions" }, create("button", { className: "button secondary small staff-account-edit", type: "button", text: "Edit", "aria-label": `Edit akaun ${school.name}`, onclick: () => {
            editSchoolModal.querySelector("[data-school-account-reference]").textContent = "Kemas kini nama sekolah, e-mel log masuk atau kata laluan.";
            editSchoolModal.elements.nama.value = school.name;
            editSchoolModal.elements.emel.value = school.email;
            editSchoolModal.elements.password.value = "";
            editSchoolModal.onsubmit = async event => {
              event.preventDefault();
              const data = Object.fromEntries(new FormData(editSchoolModal));
              const button = editSchoolModal.querySelector("button[type=submit]");
              setBusy(button, true, "Menyimpan…");
              try {
                const updated = await callAdminFunction("office-update-school-account", {
                  id: school.id,
                  name: data.nama,
                  email: data.emel,
                  password: data.password
                });
                school.name = updated.name;
                school.email = updated.email;
                closeModal(editSchoolModal);
                renderOfficeSchools();
                toast("Akaun sekolah dikemas kini", data.password ? "Nama, e-mel dan kata laluan akaun sekolah telah dikemas kini." : "Nama dan e-mel akaun sekolah telah dikemas kini.");
              } catch (error) {
                toast("Akaun sekolah tidak dapat dikemas kini", error.message, "error");
              } finally { setBusy(button, false); }
            };
            showModal("#officeSchoolAccountEditModal");
            editSchoolModal.elements.nama.focus();
          } }))
        ])));
      };
      const loadOfficeSchools = async () => {
        const baseQuery = "role=eq.agency&agency_type=ilike.sekolah"
          + (user.role === "admin" ? "" : `&ped_office_id=eq.${encodeURIComponent(user.id)}`);
        let rows;
        officeSchoolUsageAvailable = true;
        try {
          rows = await rest("profiles", `${baseQuery}&select=id,name,email,login_count,last_login_at&order=name.asc`);
        } catch (error) {
          if (!/login_count|last_login_at/i.test(error.message)) throw error;
          officeSchoolUsageAvailable = false;
          rows = await rest("profiles", `${baseQuery}&select=id,name,email&order=name.asc`);
        }
        officeSchools = rows.map(row => ({
          id: row.id,
          name: String(row.name || "").trim(),
          email: row.email || "",
          loginCount: Number(row.login_count || 0),
          lastLoginAt: row.last_login_at || null
        }));
        renderOfficeSchools();
      };
      await loadOfficeSchools();
    } catch (error) {
      if (officePanelVisible) {
        officeSchoolAccountsPanel.classList.remove("hidden");
        const status = document.querySelector("#officeSchoolAccountsStatus");
        status.classList.remove("hidden");
        status.textContent = `Senarai akaun sekolah tidak dapat dimuatkan: ${error.message}`;
      }
    }
  }
  let staffUsersError = null;
  if (isAgencyOwner) {
    try { await loadStaffUsers(); }
    catch (error) { staffUsersError = error; }
  }
  const linkedAccountFor = person => state.staffUsers.find(account =>
    (person.user_id && account.id === person.user_id)
    || normalizeSettingValue(account.name) === normalizeSettingValue(person.nama)
  );
  const withDirectoryAccountLink = person => {
    if (!isAgencyOwner || staffUsersError) return person;
    const account = linkedAccountFor(person);
    if (!account) {
      const { user_id, email, avatar_key, ...unlinkedPerson } = person;
      return unlinkedPerson;
    }
    return { ...person, user_id: account.id, email: account.email, avatar_key: account.avatarKey };
  };
  if (isAgencyMember) {
    document.querySelector("#settingsTitle").textContent = "Tetapan Agensi";
    document.querySelector("#settingsSubtitle").textContent = `Konfigurasi khusus untuk ${user.data.nama || user.email}`;
    document.querySelector("#settingsScope").textContent = "Semua perubahan di halaman ini hanya digunakan oleh agensi anda dan tidak mengubah data agensi lain.";
  } else {
    document.querySelector("#settingsScope").textContent = "Tetapan ini dimiliki oleh akaun pentadbir dan diasingkan daripada tetapan setiap agensi.";
  }
  const grid = document.querySelector("#settingsGrid");
  const bulkPanel = document.querySelector("#bulkSettingsPanel");
  if (isAgencyOwner && bulkPanel) {
    bulkPanel.classList.remove("hidden");
    const bulkForm = document.querySelector("#bulkSettingsForm");
    bulkForm.addEventListener("submit", async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(bulkForm));
      const category = String(data.category || "");
      const values = String(data.values || "").split(/\r?\n/).map(value => value.trim()).filter(Boolean);
      if (!values.length) {
        toast("Data diperlukan", "Masukkan sekurang-kurangnya satu rekod pada baris baharu.", "error");
        bulkForm.elements.values.focus();
        return;
      }
      if (values.length > 500) {
        toast("Terlalu banyak rekod", "Maksimum 500 rekod dibenarkan bagi setiap pengisian.", "error");
        return;
      }
      const button = bulkForm.querySelector("button[type=submit]");
      setBusy(button, true, "Menyimpan…");
      try {
        const result = await rpc("bulk_add_agency_settings", { p_category: category, p_values: values });
        const addedValues = Array.isArray(result?.added_values) ? result.added_values : [];
        settings[category].push(...addedValues);
        settings[category].sort((first, second) => classificationCollator.compare(first, second));
        bulkForm.elements.values.value = "";
        render();
        if (result.added_count) {
          toast("Data pukal berjaya", `${result.added_count} rekod ${labels[category]} ditambah${result.skipped_count ? `; ${result.skipped_count} rekod pendua dilangkau` : ""}.`);
        } else {
          toast("Tiada data baharu", "Semua rekod yang dimasukkan telah wujud.", "error");
        }
      } catch (error) {
        const message = missingRpc(error, "bulk_add_agency_settings")
          ? "Jalankan migrasi Supabase 20260908010000_add_agency_bulk_settings.sql terlebih dahulu."
          : error.message;
        toast("Data pukal tidak dapat disimpan", message, "error");
      } finally { setBusy(button, false); }
    });
  }
  const fileColumns = {
    fungsi: "function_name",
    aktiviti: "activity_name",
    subAktiviti: "sub_activity_name",
    transaksi: "transaction_code"
  };
  const updateFileReferences = async (column, oldValue, newValue) => {
    if (!column || oldValue === newValue) return;
    await rest("files", `owner_id=eq.${encodeURIComponent(workspaceOwnerId())}&${column}=eq.${encodeURIComponent(oldValue)}`, {
      method: "PATCH",
      body: JSON.stringify({ [column]: newValue })
    });
  };
  const saveCategoryEdit = async (category, index, value) => {
    const previousValues = [...settings[category]];
    const previous = settings[category][index];
    settings[category][index] = value;
    settings[category].sort((first, second) => classificationCollator.compare(first, second));
    let referencesUpdated = false;
    try {
      await updateFileReferences(fileColumns[category], previous, value);
      referencesUpdated = previous !== value;
      await saveSettings();
    } catch (error) {
      settings[category] = previousValues;
      if (referencesUpdated) {
        try { await updateFileReferences(fileColumns[category], value, previous); }
        catch { /* Preserve the original save error. */ }
      }
      throw error;
    }
  };
  const saveStaffEdit = async (index, person) => {
    const previous = { ...settings.pegawai[index] };
    settings.pegawai[index] = withDirectoryAccountLink(person);
    let holdersUpdated = false;
    try {
      await updateFileReferences("current_holder", previous.nama, person.nama);
      holdersUpdated = previous.nama !== person.nama;
      await saveSettings();
    } catch (error) {
      settings.pegawai[index] = previous;
      if (holdersUpdated) {
        try { await updateFileReferences("current_holder", person.nama, previous.nama); }
        catch { /* Preserve the original save error. */ }
      }
      throw error;
    }
  };
  const render = () => {
    grid.replaceChildren();
    Object.keys(labels).forEach(category => {
      const input = create("input", { className: "input", placeholder: "Tambah pilihan…", "aria-label": `Tambah ${labels[category]}` });
      const add = create("button", { className: "button", type: "submit", text: "Tambah" });
      const form = create("form", { className: "inline-form" }, [input, add]);
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const value = input.value.trim();
        if (!value) {
          toast("Nilai diperlukan", `${labels[category]} tidak boleh kosong.`, "error");
          input.focus();
          return;
        }
        const duplicate = settings[category].some(entry => normalizeSettingValue(entry) === normalizeSettingValue(value));
        if (duplicate) {
          toast("Data telah wujud", `${labels[category]} “${value}” sudah disenaraikan.`, "error");
          input.focus();
          input.select();
          return;
        }
        const previousValues = [...settings[category]];
        settings[category].push(value);
        settings[category].sort((first, second) => classificationCollator.compare(first, second));
        setBusy(add, true, "Menyimpan…");
        try { await saveSettings(); render(); toast("Berjaya", `${labels[category]} telah ditambah.`); }
        catch (error) { settings[category] = previousValues; toast("Tidak berjaya", error.message, "error"); }
        finally { setBusy(add, false); }
      });
      const totalRecords = settings[category].length;
      const count = create("span", { className: "settings-count", text: `${totalRecords} rekod`, "aria-live": "polite" });
      const cardHead = create("div", { className: "settings-card-head" }, [create("h2", { text: labels[category] }), count]);
      const search = create("input", {
        className: "input settings-search",
        type: "search",
        placeholder: `Cari ${labels[category].toLocaleLowerCase("ms")}…`,
        "aria-label": `Cari ${labels[category]}`
      });
      const list = create("ul", { className: "item-list" });
      const emptySearch = create("p", { className: "settings-empty", text: totalRecords ? "Tiada data sepadan dengan carian." : "Belum ada data dalam kategori ini." });
      emptySearch.hidden = totalRecords > 0;
      list.hidden = totalRecords === 0;
      settings[category].forEach((value, index) => {
        const item = create("li", { className: "item", "data-search": normalizeSettingValue(value) });
        const edit = create("button", { type: "button", text: "Edit", "aria-label": `Edit ${value}`, onclick: () => {
          const editInput = create("input", { className: "input item-edit-input", value, "aria-label": `Nilai baharu untuk ${labels[category]}` });
          const save = create("button", { className: "item-save", type: "submit", text: "Simpan" });
          const cancel = create("button", { className: "item-cancel", type: "button", text: "Batal", onclick: render });
          const editForm = create("form", { className: "item-edit-form" }, [
            editInput,
            create("div", { className: "item-edit-actions" }, [save, cancel])
          ]);
          editForm.addEventListener("submit", async event => {
            event.preventDefault();
            const nextValue = editInput.value.trim();
            const duplicate = settings[category].some((entry, entryIndex) => entryIndex !== index && normalizeSettingValue(entry) === normalizeSettingValue(nextValue));
            if (!nextValue) { toast("Nilai diperlukan", `${labels[category]} tidak boleh kosong.`, "error"); editInput.focus(); return; }
            if (duplicate) { toast("Data telah wujud", `${labels[category]} yang sama sudah disenaraikan.`, "error"); editInput.focus(); editInput.select(); return; }
            setBusy(save, true, "Menyimpan…");
            try {
              await saveCategoryEdit(category, index, nextValue);
              render();
              toast("Perubahan disimpan", `${labels[category]} telah dikemas kini.`);
            } catch (error) {
              toast("Tidak berjaya", error.message, "error");
              setBusy(save, false);
            }
          });
          item.replaceChildren(editForm);
          editInput.focus();
          editInput.select();
        } });
        const remove = create("button", { type: "button", text: "Padam", "aria-label": `Padam ${value}`, onclick: async () => {
          const removed = settings[category].splice(index, 1)[0];
          remove.disabled = true;
          try { await saveSettings(); render(); }
          catch (error) { settings[category].splice(index, 0, removed); remove.disabled = false; toast("Tidak berjaya", error.message, "error"); }
        } });
        item.append(create("span", { text: value, title: value }), create("div", { className: "item-actions" }, [edit, remove]));
        list.append(item);
      });
      search.addEventListener("input", () => {
        const query = normalizeSettingValue(search.value);
        let visibleRecords = 0;
        Array.from(list.children).forEach(item => {
          const matches = !query || item.dataset.search.includes(query);
          item.hidden = !matches;
          if (matches) visibleRecords += 1;
        });
        count.textContent = query ? `${visibleRecords} daripada ${totalRecords}` : `${totalRecords} rekod`;
        list.hidden = visibleRecords === 0;
        emptySearch.hidden = visibleRecords > 0;
      });
      grid.append(create("section", { className: "panel panel-body settings-card" }, [cardHead, form, search, emptySearch, list]));
    });
  };
  const staffForm = document.querySelector("#staffForm");
  const staffList = document.querySelector("#staffList");
  const renderStaff = () => {
    staffList.replaceChildren();
    settings.pegawai.forEach((person, index) => {
      const item = create("li", { className: "item staff-item" });
      const linkedAccount = linkedAccountFor(person);
      const isLinked = Boolean(person.user_id || linkedAccount);
      const edit = create("button", { type: "button", text: "Edit", "aria-label": `Edit ${person.nama}`, onclick: () => {
        const nameInput = create("input", { className: "input", value: person.nama, placeholder: "Nama penuh", "aria-label": "Nama penuh" });
        const sectorInput = create("input", { className: "input", value: person.sektor, placeholder: "Sektor atau unit", "aria-label": "Sektor atau unit" });
        const save = create("button", { className: "item-save", type: "submit", text: "Simpan" });
        const cancel = create("button", { className: "item-cancel", type: "button", text: "Batal", onclick: renderStaff });
        const editForm = create("form", { className: "item-edit-form staff-edit-form" }, [
          create("div", { className: "staff-edit-fields" }, [nameInput, sectorInput]),
          create("div", { className: "item-edit-actions" }, [save, cancel])
        ]);
        editForm.addEventListener("submit", async event => {
          event.preventDefault();
          const nextPerson = { nama: formatPersonName(nameInput.value), sektor: sectorInput.value.trim() };
          if (!nextPerson.nama || !nextPerson.sektor) { toast("Maklumat diperlukan", "Nama dan sektor pegawai perlu diisi.", "error"); return; }
          const duplicate = settings.pegawai.some((entry, entryIndex) => entryIndex !== index
            && normalizeSettingValue(entry.nama) === normalizeSettingValue(nextPerson.nama)
            && normalizeSettingValue(entry.sektor) === normalizeSettingValue(nextPerson.sektor));
          if (duplicate) {
            toast("Data telah wujud", `${nextPerson.nama} bagi ${nextPerson.sektor} sudah disenaraikan.`, "error");
            nameInput.focus();
            nameInput.select();
            return;
          }
          setBusy(save, true, "Menyimpan…");
          try {
            await saveStaffEdit(index, nextPerson);
            renderStaff();
            toast("Perubahan disimpan", "Maklumat pegawai telah dikemas kini.");
          } catch (error) {
            toast("Tidak berjaya", error.message, "error");
            setBusy(save, false);
          }
        });
        item.replaceChildren(editForm);
        nameInput.focus();
        nameInput.select();
      } });
      const remove = create("button", { type: "button", text: "Padam", onclick: async () => {
        const removed = settings.pegawai.splice(index, 1)[0];
        remove.disabled = true;
        try { await saveSettings(); renderStaff(); }
        catch (error) { settings.pegawai.splice(index, 0, removed); remove.disabled = false; toast("Tidak berjaya", error.message, "error"); }
      } });
      const identity = create("div", { className: "staff-directory-identity" }, [
        create("span", { text: `${person.nama} — ${person.sektor}` }),
        isLinked ? create("span", {
          className: "staff-sync-badge",
          text: "Diselaraskan",
          title: linkedAccount?.email ? `Dipautkan kepada ${linkedAccount.email}` : "Dipautkan kepada akaun pengguna pegawai"
        }) : null
      ]);
      item.append(identity, create("div", { className: "item-actions" }, [edit, remove]));
      staffList.append(item);
    });
  };
  staffForm.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(staffForm));
    const person = withDirectoryAccountLink({ nama: formatPersonName(data.nama), sektor: data.sektor.trim() });
    const button = staffForm.querySelector("button[type=submit]");
    if (!person.nama || !person.sektor) {
      toast("Maklumat diperlukan", "Nama dan sektor pegawai perlu diisi.", "error");
      return;
    }
    const duplicate = settings.pegawai.some(entry => normalizeSettingValue(entry.nama) === normalizeSettingValue(person.nama)
      && normalizeSettingValue(entry.sektor) === normalizeSettingValue(person.sektor));
    if (duplicate) {
      toast("Data telah wujud", `${person.nama} bagi ${person.sektor} sudah disenaraikan.`, "error");
      staffForm.elements.nama.focus();
      staffForm.elements.nama.select();
      return;
    }
    settings.pegawai.push(person);
    setBusy(button, true, "Menyimpan…");
    try { await saveSettings(); staffForm.reset(); renderStaff(); toast("Berjaya", "Pegawai telah ditambah."); }
    catch (error) { settings.pegawai.pop(); toast("Tidak berjaya", error.message, "error"); }
    finally { setBusy(button, false); }
  });
  const staffUsersPanel = document.querySelector("#staffUsersPanel");
  if (isAgencyOwner && staffUsersPanel) {
    staffUsersPanel.classList.remove("hidden");
    const accountForm = document.querySelector("#staffUserForm");
    const accountRows = document.querySelector("#staffUserRows");
    const accountStatus = document.querySelector("#staffUserStatus");
    const accountNameInput = accountForm.elements.nama;
    const directoryNames = document.querySelector("#staffDirectoryNames");
    settings.pegawai.forEach(person => directoryNames.append(create("option", { value: person.nama })));
    const avatarPreviews = accountForm.querySelectorAll("[data-avatar-preview]");
    const updateAvatarPreviews = () => avatarPreviews.forEach(preview => {
      const avatar = avatarPresentation(preview.dataset.avatarPreview, accountNameInput.value);
      preview.textContent = avatar.symbol;
    });
    accountNameInput.addEventListener("input", updateAvatarPreviews);
    updateAvatarPreviews();
    const editAccountModal = document.querySelector("#staffAccountEditModal");
    const openStaffAccountEditor = person => {
      const reference = editAccountModal.querySelector("[data-staff-reference]");
      const nameInput = editAccountModal.elements.nama;
      const emailInput = editAccountModal.elements.emel;
      const passwordInput = editAccountModal.elements.password;
      const selectedAvatar = editAccountModal.querySelector(`input[name=avatar][value="${person.avatarKey}"]`)
        || editAccountModal.querySelector("input[name=avatar][value=initials]");
      const initialsPreview = editAccountModal.querySelector("input[name=avatar][value=initials] + .avatar-choice");
      const updateEditInitials = () => { initialsPreview.textContent = avatarPresentation("initials", nameInput.value).symbol; };
      reference.textContent = "Kemas kini identiti, akses dan avatar pengguna ini.";
      nameInput.value = person.name;
      emailInput.value = person.email;
      passwordInput.value = "";
      selectedAvatar.checked = true;
      nameInput.oninput = updateEditInitials;
      updateEditInitials();
      editAccountModal.onsubmit = async event => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(editAccountModal));
        const button = editAccountModal.querySelector("button[type=submit]");
        setBusy(button, true, "Menyimpan…");
        try {
          const updatedAccount = await callAdminFunction("agency-update-staff", {
            id: person.id,
            name: formatPersonName(data.nama),
            email: data.emel.trim().toLowerCase(),
            password: data.password,
            avatar: data.avatar
          });
          const linkedDirectoryEntry = settings.pegawai.find(entry => entry.user_id === person.id)
            || settings.pegawai.find(entry => normalizeSettingValue(entry.nama) === normalizeSettingValue(person.name));
          if (linkedDirectoryEntry) {
            linkedDirectoryEntry.nama = updatedAccount.name;
            linkedDirectoryEntry.email = updatedAccount.email;
            linkedDirectoryEntry.avatar_key = updatedAccount.avatar;
            linkedDirectoryEntry.user_id = person.id;
          }
          await loadStaffUsers();
          closeModal(editAccountModal);
          renderStaffUsers();
          renderStaff();
          toast("Akaun dikemas kini", data.password ? "Nama, e-mel, avatar dan kata laluan pegawai telah dikemas kini." : "Nama, e-mel dan avatar pegawai telah dikemas kini.");
        } catch (error) {
          toast("Akaun tidak dapat dikemas kini", error.message, "error");
        } finally { setBusy(button, false); }
      };
      showModal("#staffAccountEditModal");
      selectedAvatar.focus();
    };
    const renderStaffUsers = () => {
      accountRows.replaceChildren();
      if (!state.staffUsers.length) {
        accountRows.append(create("tr", {}, create("td", { colspan: "5", className: "empty-row", text: "Belum ada akaun pengguna pegawai." })));
        return;
      }
      state.staffUsers.forEach(person => {
        const avatar = avatarPresentation(person.avatarKey, person.name);
        accountRows.append(create("tr", {}, [
        create("td", {}, create("div", { className: "staff-user-identity" }, [
          (() => {
            const node = create("span", { className: `staff-avatar${avatar.emoji ? " avatar-emoji" : ""}${person.avatarUrl ? " has-profile-photo" : ""}`, text: person.avatarUrl ? "" : avatar.symbol, title: avatar.label, "aria-hidden": "true" });
            if (person.avatarUrl) {
              const photo = create("img", { src: person.avatarUrl, alt: "", loading: "lazy" });
              photo.addEventListener("error", () => { node.classList.remove("has-profile-photo"); node.textContent = avatar.symbol; });
              node.append(photo);
            }
            return node;
          })(),
          create("span", { text: person.name })
        ])),
        create("td", { text: person.email }),
        create("td", {}, create("span", { className: "badge archive", text: "Aktif" })),
        create("td", {}, create("div", { className: "staff-usage-log" }, [
          create("strong", { text: state.staffUsageAvailable ? `${person.loginCount} kali log masuk` : "Belum tersedia" }),
          create("span", { text: state.staffUsageAvailable && person.lastLoginAt ? `Terakhir: ${formatDate(person.lastLoginAt, true)}` : "Tiada rekod penggunaan" })
        ])),
        create("td", { className: "staff-account-actions" }, create("button", { className: "button secondary small staff-account-edit", type: "button", text: "Edit", "aria-label": `Edit akaun ${person.name}`, onclick: () => openStaffAccountEditor(person) }))
        ]));
      });
    };
    if (staffUsersError) {
      accountStatus.classList.remove("hidden");
      accountStatus.textContent = /agency_id/i.test(staffUsersError.message)
        ? "Modul pengguna pegawai memerlukan migrasi Supabase 20260907030000_add_agency_staff_users.sql."
        : `Akaun pegawai tidak dapat dimuatkan: ${staffUsersError.message}`;
      Array.from(accountForm.elements).forEach(element => { element.disabled = true; });
    } else {
      const unavailableFeatures = [];
      if (!state.staffUsageAvailable) {
        unavailableFeatures.push("log penggunaan: 20260907050000_add_staff_login_activity.sql");
      }
      if (!state.staffAvatarsAvailable) {
        unavailableFeatures.push("pilihan avatar: 20260907060000_add_staff_avatar.sql");
      }
      if (unavailableFeatures.length) {
        accountStatus.classList.remove("hidden");
        accountStatus.textContent = `Ciri tambahan memerlukan migrasi Supabase (${unavailableFeatures.join("; ")}).`;
      }
      accountForm.addEventListener("submit", async event => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(accountForm));
        const button = accountForm.querySelector("button[type=submit]");
        setBusy(button, true, "Mencipta…");
        try {
          const directoryPerson = settings.pegawai.find(person => normalizeSettingValue(person.nama) === normalizeSettingValue(data.nama));
          const accountName = formatPersonName(directoryPerson?.nama || data.nama);
          const createdAccount = await callAdminFunction("agency-create-staff", {
            name: accountName,
            email: data.emel.trim().toLowerCase(),
            password: data.password,
            avatar: data.avatar
          });
          if (directoryPerson) {
            directoryPerson.user_id = createdAccount.id;
            directoryPerson.email = createdAccount.email;
            directoryPerson.avatar_key = createdAccount.avatar || data.avatar;
          }
          await loadStaffUsers();
          accountForm.reset();
          updateAvatarPreviews();
          renderStaffUsers();
          renderStaff();
          toast(
            "Akaun berjaya dicipta",
            directoryPerson
              ? "Akaun telah diselaraskan dengan Direktori Pegawai Penerima dan sedia menerima notifikasi fail."
              : "Pegawai kini boleh log masuk menggunakan e-mel dan kata laluan yang didaftarkan."
          );
        } catch (error) {
          toast("Akaun tidak dapat dicipta", error.message, "error");
        } finally { setBusy(button, false); }
      });
      renderStaffUsers();
    }
  }
  render();
  renderStaff();
  markReady();
}

async function callAdminFunction(name, payload, retry = true) {
  const response = await fetch(`${config.url}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${session.access_token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (response.status === 401 && retry && await refreshSession()) return callAdminFunction(name, payload, false);
  if (!response.ok) throw await responseError(response, "Operasi pentadbir gagal.");
  return response.json();
}

const pedLetterNumberSeparator = " · No. Surat ";

function splitPedOutgoingReference(reference) {
  const value = String(reference || "");
  const separatorIndex = value.lastIndexOf(pedLetterNumberSeparator);
  if (separatorIndex < 0) return { fileReference: value, letterNumber: "" };
  const letterNumber = value.slice(separatorIndex + pedLetterNumberSeparator.length);
  if (!/^[0-9]+$/.test(letterNumber)) return { fileReference: value, letterNumber: "" };
  return { fileReference: value.slice(0, separatorIndex), letterNumber };
}

const pedCategoryMeta = {
  agency_in: {
    title: "Surat Masuk Jabatan dan Agensi", party: "Daripada", date: "Tarikh Terima",
    referenceLabel: "No. Fail Rujukan & Tarikh", statuses: ["Belum diminit", "Dalam proses", "Sudah diminit", "Selesai"], defaultStatus: "Belum diminit"
  },
  school_in: {
    title: "Surat Masuk Sekolah", party: "Nama Sekolah", date: "Tarikh Terima",
    referenceLabel: "No. Fail Rujukan & Tarikh", statuses: ["Belum diminit", "Dalam proses", "Sudah diminit", "Dihantar", "Diterima", "Selesai", "Dikembalikan", "Dihantar Semula"], defaultStatus: "Belum diminit"
  },
  school_received: {
    title: "Surat Masuk", party: "Daripada", date: "Tarikh Terima",
    referenceLabel: "No. Fail Rujukan & Tarikh", statuses: ["Belum diminit", "Dalam proses", "Sudah diminit", "Selesai"], defaultStatus: "Belum diminit"
  },
  outgoing: {
    title: "Surat Keluar", party: "Kepada", date: "Tarikh Surat",
    referenceLabel: "No. Fail Rujukan", statuses: ["Dihantar", "Diterima", "Dalam proses", "Selesai"], defaultStatus: "Dihantar"
  }
};

const pedOtherDeliveryMethod = "Lain-lain";
const pedOtherDeliveryPrefix = `${pedOtherDeliveryMethod}: `;
const pedDeliveryFilterValue = method => method.startsWith(pedOtherDeliveryPrefix) ? pedOtherDeliveryMethod : method;

const pedFormOptions = {
  schools: [
    "SK BUKIT LUBA", "SK KUBONG", "SK BATU EMPAT", "SK KAMPUNG PAHLAWAN", "SK LIMPAKU PINANG",
    "SK TEDUNGAN (BAMBANGAN)", "SK MELAYU PUSAT", "SK GADONG", "SK BATU DANAU", "SK LIMPAKI",
    "SK TELAHAK", "SK SUNGAI POYAN", "SK KUALA AWANG", "SK PENGKALAN JAWA", "SK MERAMBUT",
    "SK TIGA KAMPUNG", "SK TANJONG", "SK LUBOK TEKUROK", "SK MERITAM", "SK BANDAR", "SK LIMBANG",
    "SK UKONG", "SK NANGA MEDAMIT", "SK MENUANG", "SK KUALA PENGANAN", "SK LONG NAPIR",
    "SK NANGA MERIT", "SK KUALA MEDALAM", "SK ULU LUBAI", "SK MELABAN", "SK BUKIT BATU",
    "SK ST EDMUND", "SK RC KUBONG", "SJK (C) CHUNG HWA", "SJK (C) YUK HIN", "SMK SERI PATIAMBUN",
    "SMK KUBONG", "SMK MEDAMIT", "SMK LIMBANG", "SMK AGAMA LIMBANG"
  ],
  sectors: [
    "SEKTOR PEMBANGUNAN MURID", "SEKTOR PEMBELAJARAN", "SEKTOR PENGURUSAN SEKOLAH", "SEKTOR PENGURUSAN",
    "SEKTOR PERANCANGAN", "PPD", "PASUKAN TEKNIKAL ICT SEKOLAH", "SEKTOR PENTAKSIRAN & PEPERIKSAAN",
    "SEKTOR KAUNSELING", "SEKTOR PSIKOLOGI & KAUNSELING", "UNIT SUMBER MANUSIA, ICT & PENTADBIRAN AM",
    "UNIT KEWANGAN, INFRASTRUKTUR & PEROLEHAN"
  ],
  schoolSectors: [
    "SEKTOR PEMBANGUNAN MURID", "SEKTOR PEMBELAJARAN", "SEKTOR PENGURUSAN SEKOLAH", "SEKTOR PENGURUSAN",
    "SEKTOR PERANCANGAN", "PPD", "SEKTOR PENTAKSIRAN & PEPERIKSAAN", "SEKTOR KAUNSELING",
    "PASUKAN TEKNIKAL ICT SEKOLAH"
  ],
  deliveryMethods: ["POSLAJU", "POS BIASA", "SERAHAN TANGAN", "E-MEL", "PETI SURAT SEKOLAH", pedOtherDeliveryMethod]
};

// PeD printouts follow the office's paper log sheets: crest, boxed title,
// Bil/Perkara/No. Rujukan/Daripada-Kepada/Tarikh table and a signature
// block. The browser's print dialog saves them as PDF ("Save as PDF").
// Empty @page margin boxes stop Chrome adding its own date/title/URL lines.
function escapePrintText(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

const pedPrintStyles = `
@page { size: A4; margin: 16mm 14mm 18mm; @top-left { content: ""; } @top-center { content: ""; } @top-right { content: ""; } @bottom-left { content: ""; } @bottom-center { content: ""; } @bottom-right { content: ""; } }
* { box-sizing: border-box; }
body { margin: 0; color: #000; font: 400 10pt/1.5 Poppins, Inter, "Segoe UI", Arial, sans-serif; background: #fff; }
.sheet + .sheet { break-before: page; }
.letterhead { display: grid; grid-template-columns: 34mm 1fr 34mm; align-items: center; gap: 4mm; margin-bottom: 7mm; }
.letterhead img { width: 34mm; height: auto; }
.title-box { justify-self: center; width: min(100%, 112mm); padding: 3.4mm 5mm; border: 1.5pt solid #000; text-align: center; font-size: 11.5pt; font-weight: 700; letter-spacing: .02em; line-height: 1.35; }
.context { margin: 0 0 4mm; font-size: 10.5pt; font-weight: 700; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { padding: 2.2mm 2mm; border: .6pt solid #000; color: #000; background: #fff; font-size: 9pt; font-weight: 700; text-align: left; }
td { padding: 2.2mm 2mm; border: .6pt solid #000; vertical-align: top; font-size: 9pt; overflow-wrap: anywhere; }
.col-bil { width: 10mm; text-align: center; }
.col-ref { width: 42mm; }
.col-party { width: 38mm; }
.col-date { width: 22mm; text-align: center; white-space: nowrap; }
.signature { margin-top: 12mm; break-inside: avoid; font-size: 10pt; }
.signature .line { margin: 11mm 0 2mm; width: 70mm; border-bottom: .8pt solid #000; }
.empty { padding: 8mm; border: .6pt solid #000; text-align: center; }
.detail-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3mm; margin: 0 0 5mm; }
.detail-category { font-size: 9pt; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.detail-status { padding: 1mm 3mm; border: .6pt solid #000; font-size: 8.5pt; font-weight: 700; }
.detail-subject { margin: 0 0 6mm; font-size: 14pt; font-weight: 700; line-height: 1.35; }
.detail th { width: 52mm; font-weight: 700; }
.detail td { font-size: 10pt; }
`;

function pedLetterheadHtml(title) {
  const crest = new URL("assets/ped-letterhead.png", location.href).href;
  return `<header class="letterhead"><img src="${escapePrintText(crest)}" alt="Logo Korporat KPM"><div class="title-box">${escapePrintText(title)}</div><span></span></header>`;
}

function pedLogSheetHtml(section) {
  const rows = section.rows.map((row, index) => `<tr><td class="col-bil">${index + 1}</td><td>${escapePrintText(row.subject || "-")}</td><td class="col-ref">${escapePrintText(row.reference || "-")}</td><td class="col-party">${escapePrintText(row.counterpart || "-")}</td><td class="col-date">${escapePrintText(row.date ? new Intl.DateTimeFormat("ms-MY", { day: "numeric", month: "numeric", year: "numeric" }).format(new Date(`${row.date}T00:00:00`)) : "-")}</td></tr>`).join("");
  return `<section class="sheet">${pedLetterheadHtml(section.title)}`
    + (section.contextValue ? `<p class="context">${escapePrintText(section.contextValue)}</p>` : "")
    + (section.rows.length
      ? `<table><thead><tr><th class="col-bil">Bil</th><th>Perkara</th><th class="col-ref">No. Fail Rujukan</th><th class="col-party">${escapePrintText(section.counterpartLabel)}</th><th class="col-date">Tarikh</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="empty">Tiada rekod surat bagi tapisan ini.</p>`)
    + `<div class="signature"><div>Disahkan Oleh:</div><div class="line"></div><div>(${"&nbsp;".repeat(64)})</div></div></section>`;
}

function pedDetailSheetHtml(detail) {
  const rows = detail.fields.map(([label, value]) => `<tr><th scope="row">${escapePrintText(label)}</th><td>${escapePrintText(value || "-")}</td></tr>`).join("");
  return `<section class="sheet">${pedLetterheadHtml("BUTIRAN SURAT")}<div class="detail-meta"><span class="detail-category">${escapePrintText(detail.category)}</span><span class="detail-status">${escapePrintText(detail.status || "-")}</span></div><h1 class="detail-subject">${escapePrintText(detail.subject || "-")}</h1><table class="detail"><tbody>${rows}</tbody></table></section>`;
}

// Safari (desktop and every iOS browser) and phone browsers print the parent
// page, or nothing, from a hidden iframe, so they print from a new tab instead.
function pedPrintsInNewTab() {
  const agent = navigator.userAgent;
  const appleTouch = /iP(hone|ad|od)/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  const desktopSafari = /Safari\//.test(agent) && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|OPX|SamsungBrowser|Android)\//.test(agent);
  return appleTouch || desktopSafari || /Android/.test(agent) || matchMedia("(pointer: coarse)").matches;
}

async function waitForPrintAssets(printDocument) {
  const images = [...printDocument.images].map(image => image.complete ? null : new Promise(resolve => { image.onload = image.onerror = resolve; }));
  await Promise.race([Promise.all([printDocument.fonts?.ready, ...images]), new Promise(resolve => setTimeout(resolve, 4000))]);
}

async function printPedDocument(documentTitle, sheetsHtml) {
  const html = `<!doctype html><html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapePrintText(documentTitle)}</title>`
    + `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap">`
    + `<style>${pedPrintStyles}</style></head>`
    + `<body>${sheetsHtml}</body></html>`;
  // Opened before the first await so the browser treats it as part of the click.
  const tab = pedPrintsInNewTab() ? window.open("", "_blank") : null;
  if (tab) {
    tab.document.open();
    tab.document.write(html);
    tab.document.close();
    if (tab.document.readyState !== "complete") await new Promise(resolve => tab.addEventListener("load", resolve, { once: true }));
    await waitForPrintAssets(tab.document);
    tab.focus();
    tab.print();
    return;
  }
  document.querySelector("#pedPrintFrame")?.remove();
  const frame = create("iframe", { id: "pedPrintFrame", title: "Cetakan PeD", "aria-hidden": "true", tabindex: "-1" });
  // A page-sized frame off screen: some browsers lay out a 0×0 frame's print at that size.
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;opacity:0;pointer-events:none";
  // Wait for the srcdoc page itself, not an initial about:blank load.
  const loaded = new Promise(resolve => frame.addEventListener("load", function ready() {
    if (!frame.contentDocument?.querySelector(".sheet")) return;
    frame.removeEventListener("load", ready);
    resolve();
  }));
  frame.srcdoc = html;
  document.body.append(frame);
  await loaded;
  await waitForPrintAssets(frame.contentDocument);
  frame.contentWindow.addEventListener("afterprint", () => setTimeout(() => frame.remove(), 1000), { once: true });
  frame.contentWindow.focus();
  frame.contentWindow.print();
}

async function initPed() {
  const shellUser = await initShell();
  if (!shellUser) return;
  // The shell may have been rendered from sessionStorage before this page loads.
  // Refresh the authorization profile so changed agency types and roles take effect.
  const [user, hasPedAccess] = await Promise.all([
    loadProfile(shellUser.id),
    rpc("can_access_ped", {})
  ]);
  renderShell(user);
  if (!hasPedAccess) {
    document.querySelector("#pedComingSoon").classList.remove("hidden");
    document.querySelector("#pedIntro").textContent = "Ruang baharu untuk pengurusan surat anda.";
    markReady();
    return;
  }

  const workspaceProfile = user.role === "staff"
    ? await rpc("ped_workspace_profile", {})
    : {
      id: user.id,
      name: user.data?.nama || "",
      agency_type: user.data?.jenis || "",
      ped_office_id: user.data?.pedOfficeId || null
    };
  if (!workspaceProfile || workspaceProfile.id !== user.ownerId) {
    throw new Error("Profil ruang kerja PeD tidak dapat disahkan. Hubungi pentadbir sistem.");
  }

  document.querySelector("#pedComingSoon").classList.add("hidden");
  document.querySelector("#pedWorkspace").classList.remove("hidden");
  const pedOwnerId = workspaceProfile.id;
  const workspaceAgencyType = String(workspaceProfile.agency_type || "").trim().toLocaleLowerCase("ms-MY");
  const schoolAccount = user.role !== "admin" && workspaceAgencyType === "sekolah";
  const officeAccount = user.role !== "admin" && workspaceAgencyType === "pejabat";
  const attachmentAction = record => {
    if (!record.attachmentPath) return null;
    const button = create("button", {
      className: "button secondary small ped-view-attachment", type: "button",
      title: "Lihat lampiran", "aria-label": `Lihat lampiran ${record.reference || record.subject || "surat"}`,
      "aria-haspopup": "dialog", "aria-controls": "pedAttachmentPreview"
    }, createIcon("eye"));
    button.addEventListener("click", () => openPedAttachment(record.attachmentPath, button));
    return button;
  };
  const canDeletePedRecord = record => {
    if (!record) return false;
    if (user.role === "admin") return record.category !== "school_received";
    if (record.ownerId === pedOwnerId) return true;
    return officeAccount && record.category === "school_in" && record.officeId === pedOwnerId;
  };
  // Row Level Security refuses a delete silently (204, no rows), so ask for the
  // deleted row back and treat "nothing deleted" as a failure.
  const deletePedRecord = async record => {
    const removed = await rest("ped_correspondence", `id=eq.${encodeURIComponent(record.id)}&select=id`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" }
    });
    if (!removed?.length) {
      throw new Error("Surat ini tidak dipadam kerana pangkalan data menolak akses atau surat telah tiada. Muat semula halaman PeD dan cuba lagi.");
    }
  };
  const activeCategories = schoolAccount ? ["school_received", "school_in", "outgoing"] : ["agency_in", "school_in", "outgoing"];
  const tableCategories = schoolAccount ? ["school_received", "school_in"] : activeCategories;
  document.querySelectorAll("[data-ped-section]").forEach(section => {
    section.classList.toggle("hidden", !tableCategories.includes(section.dataset.pedSection));
  });
  if (schoolAccount) {
    document.querySelector(".ped-stats").classList.add("ped-stats-school");
    document.querySelector(".ped-table-stack").classList.add("ped-table-stack-school");
    document.querySelector("#pedIntro").textContent = "Urus Surat Masuk sekolah, termasuk surat daripada Pejabat, dan Surat Keluar kepada Pejabat Pendidikan atau jabatan/agensi lain.";
    document.querySelector('[data-ped-title="school_in"]').textContent = "Surat Keluar";
    document.querySelector('[data-ped-section="school_in"] .ped-stat-value > span').textContent = "surat dihantar";
    document.querySelector("#pedSchoolTitle").textContent = "Surat Keluar";
    document.querySelector("#pedSchoolDescription").textContent = "Surat kepada Pejabat Pendidikan dipaparkan sebagai Surat Masuk di Pejabat; surat kepada jabatan/agensi lain kekal dalam daftar sekolah.";
    document.querySelector('[data-ped-section="school_received"] .panel-title p').textContent = "Surat yang didaftarkan sekolah serta surat yang dihantar oleh Pejabat.";
    document.querySelector('[data-ped-section="school_received"] .table-wrap').setAttribute("aria-label", "Jadual surat masuk PeD sekolah");
    document.querySelector('[data-ped-section="school_in"] .table-wrap').setAttribute("aria-label", "Jadual surat keluar sekolah");
    document.querySelector('[data-ped-pagination="school_in"]').setAttribute("aria-label", "Halaman surat keluar sekolah");
  }
  // Show the authorized workspace immediately. Data tables keep their loading
  // rows until the parallel Supabase requests below have completed.
  markReady();
  const pedLoadWarnings = [];
  let assignedOffice = null;
  let assignedSchools = [];
  let registeredSchools = [];
  const registeredSchoolsRequest = user.role === "admin"
    ? rest("profiles", "role=eq.agency&select=id,name,agency_type&order=name.asc")
      .then(rows => rows
        .filter(row => String(row.agency_type || "").trim().toLocaleLowerCase("ms-MY") === "sekolah")
        .map(row => ({ id: row.id, name: row.name })))
    : Promise.resolve([]);
  const [recordsResult, settingsResult, filesResult, officeResult, schoolsResult, registeredSchoolsResult] = await Promise.allSettled([
    loadPedRecords(), loadSettings(), loadFiles(),
    schoolAccount ? (async () => {
      const officeId = workspaceProfile.ped_office_id;
      if (!officeId) return [];
      const office = (await rest("profiles", `id=eq.${encodeURIComponent(officeId)}&select=id,name`))?.[0];
      return [{ ped_office_id: officeId, office_name: office?.name || "Pejabat" }];
    })() : Promise.resolve([]),
    officeAccount ? rpc("ped_assigned_schools", {}).catch(error => {
      // Keep correspondence usable while the new names-only RPC is deployed.
      // Never request account details or bypass an authorization failure.
      if (!/could not find the function.*ped_assigned_schools|function.*ped_assigned_schools.*does not exist/i.test(error.message)) throw error;
      return rest("profiles", `ped_office_id=eq.${encodeURIComponent(pedOwnerId)}&role=eq.agency&select=id,name&order=name.asc`);
    }) : Promise.resolve([]),
    registeredSchoolsRequest
  ]);
  if (recordsResult.status === "rejected") {
    state.pedRecords = [];
    pedLoadWarnings.push(`Rekod surat: ${recordsResult.reason?.message || "tidak dapat dimuatkan"}`);
    console.error("Rekod PeD tidak dapat dimuatkan.", recordsResult.reason);
  }
  if (settingsResult.status === "rejected") {
    state.settings = { pegawai: [] };
    pedLoadWarnings.push(`Direktori pegawai: ${settingsResult.reason?.message || "tidak dapat dimuatkan"}`);
    console.error("Direktori pegawai untuk PeD tidak dapat dimuatkan.", settingsResult.reason);
  }
  if (filesResult.status === "rejected") {
    state.files = [];
    pedLoadWarnings.push(`Senarai fail berdaftar: ${filesResult.reason?.message || "tidak dapat dimuatkan"}`);
    console.error("Fail rujukan PeD tidak dapat dimuatkan.", filesResult.reason);
  }
  if (officeResult.status === "fulfilled") {
    const profile = officeResult.value?.[0];
    assignedOffice = profile?.ped_office_id ? { id: profile.ped_office_id, name: profile.office_name } : null;
  } else if (schoolAccount) {
    pedLoadWarnings.push(`Pejabat sekolah: ${officeResult.reason?.message || "tidak dapat dimuatkan"}`);
  }
  if (schoolsResult.status === "fulfilled") assignedSchools = schoolsResult.value || [];
  else if (officeAccount) pedLoadWarnings.push(`Senarai sekolah: ${schoolsResult.reason?.message || "tidak dapat dimuatkan"}`);
  if (user.role === "admin" && registeredSchoolsResult.status === "fulfilled") registeredSchools = registeredSchoolsResult.value || [];
  else if (officeAccount) registeredSchools = assignedSchools;
  else if (user.role === "admin") console.warn("Senarai akaun sekolah untuk ikon pengesahan tidak dapat dimuatkan.", registeredSchoolsResult.reason);
  if (officeAccount && !assignedSchools.length) {
    document.querySelector("#pedSchoolDescription").textContent = "Tiada sekolah dalam senarai pilihan. Anda masih boleh taip nama sekolah semasa merekod surat.";
  }
  if (schoolAccount && !assignedOffice) {
    document.querySelector("#pedWorkspace").prepend(create("p", {
      className: "notice",
      text: "Pejabat Pendidikan belum ditetapkan. Anda masih boleh merekod Surat Keluar kepada jabatan atau agensi lain; hubungi admin untuk mengaktifkan pilihan Pejabat Pendidikan."
    }));
  }

  const search = document.querySelector("#pedSearch");
  const statusFilter = document.querySelector("#pedStatusFilter");
  const dateFrom = document.querySelector("#pedDateFrom");
  const dateTo = document.querySelector("#pedDateTo");
  const phoneTableMedia = matchMedia("(max-width: 760px)");
  let pageSize = phoneTableMedia.matches ? 5 : 10;
  const tableState = Object.fromEntries(tableCategories.map(category => [category, { page: 0, dateAscending: false }]));
  const form = document.querySelector("#pedForm");
  const modal = document.querySelector("#pedModal");
  const modalTitle = document.querySelector("#pedModalTitle");
  const scanField = document.querySelector("#pedScanField");
  const scanButton = document.querySelector("#pedScanButton");
  const scanInput = document.querySelector("#pedScanInput");
  const scanStatus = document.querySelector("#pedScanStatus");
  const partyLabel = document.querySelector("#pedCorrespondentLabel");
  const dateLabel = document.querySelector("#pedDateLabel");
  const submitButton = form.querySelector('button[type="submit"]');
  const deleteRecordButton = document.querySelector("#pedDeleteRecord");
  const printRecordButton = document.querySelector("#pedPrintRecord");
  const partyTextField = document.querySelector("#pedPartyTextField");
  const partyInput = document.querySelector("#pedCorrespondent");
  const schoolOutgoingDestinationField = document.querySelector("#pedSchoolOutgoingDestinationField");
  const schoolOutgoingDestinationSelect = document.querySelector("#pedSchoolOutgoingDestination");
  const schoolSentDateField = document.querySelector("#pedSchoolSentDateField");
  const schoolSentDateInput = document.querySelector("#pedSchoolSentDate");
  const outgoingRecipientTypeField = document.querySelector("#pedOutgoingRecipientTypeField");
  const outgoingRecipientTypeSelect = document.querySelector("#pedOutgoingRecipientType");
  const outgoingSchoolField = document.querySelector("#pedOutgoingSchoolField");
  const outgoingSchoolSelect = document.querySelector("#pedOutgoingSchool");
  const outgoingOtherSchoolsField = document.querySelector("#pedOutgoingOtherSchoolsField");
  const outgoingOtherSchoolsInput = document.querySelector("#pedOutgoingOtherSchools");
  const outgoingSchoolSelectAllButton = document.querySelector("#pedOutgoingSchoolSelectAll");
  const outgoingSchoolClearButton = document.querySelector("#pedOutgoingSchoolClear");
  const schoolNameSelect = document.querySelector("#pedSchoolName");
  const schoolNameManualInput = document.querySelector("#pedSchoolNameManual");
  const referenceTextField = document.querySelector("#pedReferenceTextField");
  const referenceInput = document.querySelector("#pedReference");
  const referenceLabel = document.querySelector("#pedReferenceLabel");
  const outgoingReferenceField = document.querySelector("#pedOutgoingReferenceField");
  const outgoingReferenceSelect = document.querySelector("#pedOutgoingReference");
  const registeredReferenceControl = document.querySelector("#pedRegisteredReferenceControl");
  const manualReferenceControl = document.querySelector("#pedManualReferenceControl");
  const manualReferenceInput = document.querySelector("#pedManualReference");
  const outgoingReferenceHelp = document.querySelector("#pedOutgoingReferenceHelp");
  const schoolReferenceModes = document.querySelector("#pedSchoolReferenceModes");
  const referenceModeInputs = [...schoolReferenceModes.querySelectorAll('input[name="ped_reference_mode"]')];
  const letterNumberField = document.querySelector("#pedLetterNumberField");
  const letterNumberInput = document.querySelector("#pedLetterNumber");
  const letterNumberHint = letterNumberField.querySelector(".field-hint");
  const statusSelect = document.querySelector("#pedStatus");
  const deliveryMethodsSelect = document.querySelector("#pedDeliveryMethods");
  const otherDeliveryMethodField = document.querySelector("#pedOtherDeliveryMethodField");
  const otherDeliveryMethodInput = document.querySelector("#pedOtherDeliveryMethod");
  const attachmentInput = document.querySelector("#pedAttachment");
  const attachmentCameraInput = document.querySelector("#pedAttachmentCamera");
  const attachmentCameraButton = document.querySelector("#pedAttachmentCameraButton");
  const attachmentName = document.querySelector("#pedAttachmentName");
  const viewAttachmentButton = document.querySelector("#pedViewAttachment");
  const clearAttachmentButton = document.querySelector("#pedClearAttachment");
  let selectedAttachment = null;
  let clearExistingAttachment = false;
  const refreshAttachmentName = () => {
    attachmentName.textContent = selectedAttachment?.name || (clearExistingAttachment
      ? "Lampiran semasa akan dibuang apabila rekod disimpan."
      : viewAttachmentButton.dataset.path ? "Lampiran telah disimpan." : "Tiada fail dipilih.");
  };

  const recipientDirectoryNames = [...new Set((state.settings?.pegawai || []).map(person => formatPersonName(person.nama)).filter(Boolean))];
  const officeReferenceFileSelect = document.querySelector("#pedOfficeReferenceFile");
  const officePersonalFileNumberInput = document.querySelector("#pedOfficePersonalFileNumber");
  const schoolIncomingPersonalFileNumberInput = document.querySelector("#pedSchoolIncomingPersonalFileNumber");
  const schoolOutgoingPersonalFileNumberInput = document.querySelector("#pedSchoolOutgoingPersonalFileNumber");
  const schoolReceivedPersonalFileNumberInput = document.querySelector("#pedSchoolReceivedPersonalFileNumber");
  const outgoingPersonalFileNumberInput = document.querySelector("#pedOutgoingPersonalFileNumber");
  const officeReferenceLetterNumberField = document.querySelector("#pedOfficeReferenceLetterNumberField");
  const officeReferenceLetterNumberInput = document.querySelector("#pedOfficeReferenceLetterNumber");
  const registryFileNumberSelect = document.querySelector("#pedRegistryFileNumber");
  const registryLetterNumberField = document.querySelector("#pedRegistryLetterNumberField");
  const registryLetterNumberInput = document.querySelector("#pedRegistryLetterNumber");
  const registeredFileOptions = state.files.map(file => `${file.transaksi} (Jilid ${file.jilid})`);
  fillSelect(officeReferenceFileSelect, registeredFileOptions, "Pilih fail yang telah didaftarkan");
  fillSelect(registryFileNumberSelect, registeredFileOptions, "Pilih fail yang telah didaftarkan");
  fillSelect(outgoingReferenceSelect, registeredFileOptions, "Pilih fail yang telah didaftarkan");
  let pedScanWorker = null;
  let pedScanScriptPromise = null;
  const setScanStatus = message => { scanStatus.textContent = message; };
  const loadPedOcrLibrary = () => {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (pedScanScriptPromise) return pedScanScriptPromise;
    pedScanScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      script.async = true;
      script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error("Pustaka imbasan tidak dapat dimuatkan."));
      script.onerror = () => reject(new Error("Pustaka imbasan tidak dapat dimuatkan. Semak sambungan internet dan cuba lagi."));
      document.head.append(script);
    }).catch(error => { pedScanScriptPromise = null; throw error; });
    return pedScanScriptPromise;
  };
  const preparePedScanImage = file => new Promise((resolve, reject) => {
    const imageUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) { URL.revokeObjectURL(imageUrl); reject(new Error("Gambar surat tidak dapat diproses.")); return; }
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(imageUrl);
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Gambar surat tidak dapat diproses.")), "image/jpeg", .9);
    };
    image.onerror = () => { URL.revokeObjectURL(imageUrl); reject(new Error("Format gambar ini tidak dapat dibaca. Ambil gambar dalam format JPEG atau PNG.")); };
    image.src = imageUrl;
  });
  const parsePedLetterScan = text => {
    const lines = String(text || "").split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    const valueAfter = expression => {
      for (let index = 0; index < lines.length; index += 1) {
        const match = lines[index].match(expression);
        if (!match) continue;
        const value = (match[1] || "").replace(/^[\s:：#–—-]+/, "").trim();
        if (value) return value;
        if (lines[index + 1] && !/^(?:tarikh|perkara|no\.?\s*(?:surat|fail))/i.test(lines[index + 1])) return lines[index + 1];
      }
      return "";
    };
    const explicitFileNumber = valueAfter(/^\s*(?:no\.?\s*(?:nombor\s*)?(?:fail|file)(?:\s*(?:rujukan|sekolah))?|fail\s*rujukan)\s*(?:[:：#–—-]\s*)?(.*)$/i);
    const rujKamiReference = valueAfter(/^\s*ruj\.?\s*kami\b\s*(?:[:：#–—-]\s*)?(.*)$/i);
    const trailingLetterNumber = rujKamiReference.match(/\s*\((\d{1,6})\)\s*$/)?.[1] || "";
    const fileNumber = (explicitFileNumber || (trailingLetterNumber
      ? rujKamiReference.replace(/\s*\(\d{1,6}\)\s*$/, "").trim() : rujKamiReference)).toLocaleUpperCase("ms-MY");
    const letterNumber = valueAfter(/^\s*(?:no\.?\s*(?:nombor\s*)?(?:surat|rujukan\s*surat)|nombor\s*surat)\s*(?:[:：#–—-]\s*)?(.*)$/i)
      || trailingLetterNumber;
    let subject = valueAfter(/^\s*(?:perkara|tajuk)\s*(?:[:：#–—-]\s*)?(.*)$/i);
    if (subject && lines.includes(subject)) subject = "";
    const subjectIndex = lines.findIndex(line => /^\s*(?:perkara|tajuk)\b/i.test(line));
    if (subjectIndex >= 0) {
      const sameLine = lines[subjectIndex].replace(/^\s*(?:perkara|tajuk)\s*(?:[:：#–—-]\s*)?/i, "").trim();
      subject = sameLine || lines.slice(subjectIndex + 1).find(line => !/^(?:tarikh|no\.?\s*(?:surat|fail|rujukan)|ruj\.?\s*(?:kami|tuan))\b/i.test(line)) || "";
    }
    if (!subject) {
      const isUpperHeading = line => {
        const letters = line.match(/[A-Za-z]/g) || [];
        const uppercase = line.match(/[A-Z]/g) || [];
        return letters.length >= 8 && uppercase.length / letters.length >= .72;
      };
      const bodyIndex = lines.findIndex(line => /^(?:dengan\s+(?:segala\s+)?hormat|saya\s+diarah|saya\s+merujuk|merujuk\b|sehubungan\b|sukacita\b|dimaklumkan\b|adalah\b|\d{1,2}[.)]\s)/i.test(line));
      if (bodyIndex > 0) {
        const heading = [];
        for (let index = bodyIndex - 1; index >= 0 && heading.length < 3 && isUpperHeading(lines[index]); index -= 1) heading.unshift(lines[index]);
        subject = heading.join(" ");
      }
      if (!subject) {
        const salutationIndex = lines.findIndex(line => /^(?:ybrs|yb|tuan|puan)\b/i.test(line));
        if (salutationIndex >= 0) {
          const heading = [];
          for (let index = salutationIndex + 1; index < lines.length && heading.length < 3; index += 1) {
            if (!isUpperHeading(lines[index])) { if (heading.length) break; continue; }
            heading.push(lines[index]);
          }
          subject = heading.join(" ");
        }
      }
    }
    let date = "";
    const dateText = lines.join(" ");
    const monthNames = { januari: 1, jan: 1, februari: 2, feb: 2, mac: 3, march: 3, april: 4, apr: 4, mei: 5, may: 5, jun: 6, june: 6, julai: 7, jul: 7, ogos: 8, aug: 8, september: 9, sep: 9, oktober: 10, okt: 10, oct: 10, november: 11, nov: 11, disember: 12, dis: 12, december: 12, dec: 12 };
    const namedDate = dateText.match(/\b(\d{1,2})\s+(januari|jan|februari|feb|mac|march|april|apr|mei|may|jun|june|julai|jul|ogos|aug|september|sep|oktober|okt|oct|november|nov|disember|dis|december|dec)\s+(20\d{2})\b/i);
    const isoDate = dateText.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    const numericDate = dateText.match(/\b([0-3]?\d)[/.-]([01]?\d)[/.-](20\d{2})\b/);
    if (namedDate) {
      const month = monthNames[namedDate[2].toLocaleLowerCase("ms-MY")];
      date = `${namedDate[3]}-${String(month).padStart(2, "0")}-${namedDate[1].padStart(2, "0")}`;
    } else if (isoDate) date = `${isoDate[1]}-${String(isoDate[2]).padStart(2, "0")}-${String(isoDate[3]).padStart(2, "0")}`;
    else if (numericDate) date = `${numericDate[3]}-${String(numericDate[2]).padStart(2, "0")}-${String(numericDate[1]).padStart(2, "0")}`;
    return { fileNumber, letterNumber, subject: subject.slice(0, 300), date };
  };
  const applyPedLetterScan = fields => {
    let filled = 0;
    const category = form.elements.category.value;
    const outgoingForm = category === "outgoing" || (schoolAccount && category === "school_in");
    const put = (input, value) => {
      if (!input || !value || input.disabled || input.readOnly || input.closest(".hidden")) return false;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      filled += 1;
      return true;
    };
    if (fields.date && /^\d{4}-\d{2}-\d{2}$/.test(fields.date)) put(form.elements.correspondence_date, fields.date);
    if (fields.subject) put(form.elements.subject, fields.subject);

    const normalizedFileNumber = normalizeRecipientName(fields.fileNumber || "").replace(/[^a-z0-9]/gi, "");
    const fileCode = String(fields.fileNumber || "").match(/\b\d+(?:[-/]\d+)+\b/)?.[0]?.replace(/[^\d]/g, "") || "";
    const matchRegisteredFile = select => {
      if (!fields.fileNumber || !select || select.disabled) return false;
      const option = [...select.options].find(item => {
        if (!item.value) return false;
        const optionCode = item.textContent.match(/\b\d+(?:[-/]\d+)+\b/)?.[0]?.replace(/[^\d]/g, "") || "";
        const normalizedOption = normalizeRecipientName(item.textContent).replace(/[^a-z0-9]/gi, "");
        return fileCode && optionCode === fileCode
          || normalizedFileNumber.length >= 6 && (normalizedOption.includes(normalizedFileNumber) || normalizedFileNumber.includes(normalizedOption));
      });
      if (!option) return false;
      select.value = option.value;
      if (select === outgoingReferenceSelect) syncLetterNumberField();
      else if (select === officeReferenceFileSelect) syncReferenceLetterNumber("agency_in", select, officeReferenceLetterNumberField, officeReferenceLetterNumberInput);
      else if (select === registryFileNumberSelect) syncReferenceLetterNumber("school_in", select, registryLetterNumberField, registryLetterNumberInput);
      refreshPedPicker(select);
      filled += 1;
      return true;
    };
    const matchedOutgoingFile = outgoingForm && matchRegisteredFile(outgoingReferenceSelect);
    if (outgoingForm && fields.fileNumber && !matchedOutgoingFile && schoolAccount) {
      const manualMode = referenceModeInputs.find(input => input.value === "manual");
      if (manualMode && !manualMode.checked) {
        manualMode.checked = true;
        syncReferenceMode();
      }
      if (manualMode?.checked) put(manualReferenceInput, fields.fileNumber);
    }
    if (category === "agency_in" && fields.fileNumber) matchRegisteredFile(officeReferenceFileSelect);
    if (category === "school_in" && !schoolAccount && fields.fileNumber) matchRegisteredFile(registryFileNumberSelect);
    if (category === "school_received" && fields.fileNumber) put(document.querySelector("#pedSchoolReceivedFile"), fields.fileNumber);

    const numberOnly = /^\d+$/.test(fields.letterNumber) ? fields.letterNumber : "";
    if (numberOnly) {
      if (outgoingForm && (matchedOutgoingFile || manualReferenceInput.value.trim())) {
        syncLetterNumberField();
        put(letterNumberInput, numberOnly);
      } else if (category === "agency_in" && officeReferenceFileSelect.value) {
        syncReferenceLetterNumber(category, officeReferenceFileSelect, officeReferenceLetterNumberField, officeReferenceLetterNumberInput);
        put(officeReferenceLetterNumberInput, numberOnly);
      } else if (category === "school_in" && !schoolAccount && registryFileNumberSelect.value) {
        syncReferenceLetterNumber(category, registryFileNumberSelect, registryLetterNumberField, registryLetterNumberInput);
        put(registryLetterNumberInput, numberOnly);
      }
    }

    if (fields.fileNumber || fields.letterNumber) {
      const combinedReference = [fields.fileNumber, fields.letterNumber ? `${pedLetterNumberSeparator}${fields.letterNumber}` : ""].filter(Boolean).join("");
      if (!outgoingForm) put(referenceInput, combinedReference);
    }
    return filled;
  };
  scanButton.addEventListener("click", () => scanInput.click());
  scanInput.addEventListener("change", async () => {
    const photo = scanInput.files?.[0];
    scanInput.value = "";
    if (!photo) return;
    scanButton.disabled = true;
    try {
      setScanStatus("Menyediakan imbasan surat...");
      const tesseract = await loadPedOcrLibrary();
      if (!pedScanWorker) {
        pedScanWorker = await tesseract.createWorker(["msa", "eng"], 1, {
          langPath: "https://tessdata.projectnaptha.com/4.0.0",
          logger: message => {
            if (message.status === "loading tesseract core") setScanStatus("Memuatkan enjin imbasan...");
            else if (message.status === "loading language traineddata") setScanStatus("Memuat turun data bahasa Melayu dan Inggeris...");
            else if (message.status === "recognizing text") setScanStatus(`Membaca surat: ${Math.round((message.progress || 0) * 100)}%`);
          }
        });
      }
      setScanStatus("Menyediakan gambar surat...");
      const image = await preparePedScanImage(photo);
      const result = await pedScanWorker.recognize(image);
      const fields = parsePedLetterScan(result.data.text);
      const filled = applyPedLetterScan(fields);
      setScanStatus(filled
        ? `${filled} medan diisi daripada imbasan. Semak dan betulkan No. Fail, No. Surat, Perkara dan Tarikh sebelum simpan.`
        : "Maklumat tidak dapat dikenal pasti dengan jelas. Cuba ambil gambar tegak, terang dan dekat dengan teks surat.");
    } catch (error) {
      setScanStatus(error.message || "Imbasan tidak berjaya. Cuba ambil gambar surat sekali lagi.");
    } finally {
      scanButton.disabled = false;
      if (pedScanWorker) {
        try { await pedScanWorker.terminate(); } catch { /* Release worker resources after each phone scan. */ }
        pedScanWorker = null;
      }
    }
  });
  if (officeAccount) {
    schoolNameSelect.replaceChildren(
      create("option", { value: "", text: "Pilih sekolah" }),
      ...assignedSchools.map(school => create("option", { value: school.id, text: school.name }))
    );
  } else fillSelect(schoolNameSelect, pedFormOptions.schools, "Pilih sekolah");
  outgoingSchoolSelect.replaceChildren(...assignedSchools.map(school => create("option", { value: school.id, text: school.name })));
  schoolOutgoingDestinationSelect.options[0].textContent = assignedOffice?.name || "Pejabat Pendidikan yang ditetapkan";
  schoolOutgoingDestinationSelect.options[0].disabled = !assignedOffice;
  fillSelect(document.querySelector("#pedSchoolSector"), pedFormOptions.schoolSectors, "Pilih sektor");
  fillSelect(document.querySelector("#pedOriginSector"), pedFormOptions.sectors, "Pilih sektor");
  fillSelect(document.querySelector("#pedAssignedTo"), recipientDirectoryNames, "Pilih pegawai");
  fillSelect(document.querySelector("#pedSchoolReceivedOfficer"), recipientDirectoryNames, "Pilih pegawai");
  [
    ["#pedDepartmentSectors", pedFormOptions.sectors],
    ["#pedAssignedOfficers", recipientDirectoryNames],
    ["#pedDeliveryMethods", pedFormOptions.deliveryMethods]
  ].forEach(([selector, values]) => {
    document.querySelector(selector).replaceChildren(...values.map(value => create("option", { value, text: value })));
  });
  // Only statuses that can occur in this account's own tables are offered.
  const allStatuses = [...new Set(activeCategories.flatMap(category => pedCategoryMeta[category].statuses)
    .concat(schoolAccount ? ["Dihantar", "Belum diminit", "Dalam proses", "Sudah diminit", "Selesai"] : []))];
  fillSelect(statusFilter, allStatuses, "Semua status");

  const pedStatusVisuals = {
    baru: { tone: "new", icon: "document" },
    "belum diminit": { tone: "pending", icon: "pending" },
    "dalam proses": { tone: "processing", icon: "movement" },
    "dalam tindakan": { tone: "action", icon: "users" },
    "sudah diminit": { tone: "reviewed", icon: "shield" },
    dihantar: { tone: "sent", icon: "sent" },
    "dihantar semula": { tone: "resent", icon: "movement" },
    diterima: { tone: "received", icon: "received" },
    dikembalikan: { tone: "returned", icon: "returned" },
    selesai: { tone: "complete", icon: "complete" }
  };
  const pedStatusVisual = status => {
    const key = String(status || "").trim().toLocaleLowerCase("ms-MY");
    return pedStatusVisuals[key] || pedStatusVisuals.baru;
  };
  const pedStatusIcon = status => createIcon(pedStatusVisual(status).icon, "ped-status-icon");
  const recordStatus = record => schoolAccount && record.category === "outgoing"
    ? record.schoolRecipientStatus || "Dihantar" : record.status;
  const statusChoices = (category, record = null) => {
    if (schoolAccount && category === "outgoing") {
      return recordStatus(record) === "Dihantar"
        ? ["Dihantar"]
        : ["Belum diminit", "Dalam proses", "Sudah diminit", "Selesai"];
    }
    if (schoolAccount && category === "school_in") {
      return [record && ["Dikembalikan", "Dihantar Semula"].includes(record.status) ? "Dihantar Semula" : "Dihantar"];
    }
    return pedCategoryMeta[category].statuses.filter(status =>
      !(officeAccount && category === "school_in" && status === "Dihantar Semula"));
  };
  const canChangeStatus = record => schoolAccount && record.category === "outgoing"
    ? Boolean(record.schoolRecipientStatus)
    : canDeletePedRecord(record)
      && (!schoolAccount || record.category === "school_received"
        || (record.category === "school_in" && assignedOffice && record.ownerId === pedOwnerId
          && ["Dihantar", "Dihantar Semula", "Dikembalikan"].includes(record.status)));
  const pendingStatusUpdates = new Set();
  const syncStatusBusy = id => {
    document.querySelectorAll("[data-ped-status-record]").forEach(control => {
      if (control.dataset.pedStatusRecord !== id) return;
      control.disabled = pendingStatusUpdates.has(id);
      control.setAttribute("aria-busy", String(control.disabled));
    });
  };
  const saveInlineStatus = async (record, status) => {
    if (pendingStatusUpdates.has(record.id)) return false;
    const currentStatus = recordStatus(record);
    const acknowledgingOfficeLetter = schoolAccount && record.category === "outgoing"
      && currentStatus === "Dihantar" && status === "Belum diminit";
    if (!canChangeStatus(record) || (!statusChoices(record.category, record).includes(status) && !acknowledgingOfficeLetter)) {
      throw new Error("Status ini tidak boleh ditetapkan oleh akaun anda.");
    }
    if (status === currentStatus) return false;
    pendingStatusUpdates.add(record.id);
    syncStatusBusy(record.id);
    try {
      if (schoolAccount && record.category === "outgoing") {
        const savedRecipient = await rpc("ped_school_update_outgoing_recipient_status", {
          p_correspondence_id: record.id,
          p_status: status
        });
        if (!savedRecipient?.correspondence_id || savedRecipient.correspondence_id !== record.id || savedRecipient.status !== status) {
          throw new Error("Status penerimaan tidak disimpan. Muat semula halaman dan cuba lagi.");
        }
        state.pedRecipientRows = state.pedRecipientRows.map(item => item.correspondence_id === record.id
          && item.school_id === workspaceOwnerId() ? savedRecipient : item);
        state.pedRecords = state.pedRecords.map(item => item.id === record.id
          ? { ...item, schoolRecipientStatus: savedRecipient.status, schoolRecipientReceivedAt: savedRecipient.received_at,
            schoolRecipients: item.schoolRecipients.map(recipient => recipient.school_id === workspaceOwnerId() ? savedRecipient : recipient) }
          : item);
      } else {
        // Match the last known status too, so another user's update is not overwritten.
        const rows = await rest("ped_correspondence", `id=eq.${encodeURIComponent(record.id)}&status=eq.${encodeURIComponent(record.status)}`, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status })
        });
        if (!rows?.[0] || rows[0].id !== record.id || rows[0].status !== status) {
          throw new Error("Status tidak disimpan. Rekod mungkin telah berubah atau akses ditolak. Muat semula halaman dan cuba lagi.");
        }
        const saved = mapPedRecord(rows[0]);
        state.pedRecords = state.pedRecords.map(item => item.id === saved.id ? saved : item);
      }
      return true;
    } finally {
      pendingStatusUpdates.delete(record.id);
      syncStatusBusy(record.id);
    }
  };
  const inlineStatus = record => {
    const choices = statusChoices(record.category, record);
    const currentStatus = recordStatus(record);
    const editable = canChangeStatus(record) && choices.some(status => status !== currentStatus);
    const badge = create("span", { className: `ped-status ped-tone-${pedStatusVisual(currentStatus).tone}` }, pedStatusIcon(currentStatus));
    if (!editable) {
      badge.append(create("span", { text: currentStatus }));
      badge.title = "Status ini dikawal oleh aliran kerja atau kebenaran akaun.";
      return badge;
    }
    badge.classList.add("ped-inline-status");
    const select = create("select", {
      className: "ped-inline-status-select", "data-ped-status-record": record.id,
      "aria-label": `Ubah status ${record.reference || record.subject || "surat"}`,
      title: `${record.status} — pilih status untuk simpan terus`
    }, [...new Set([currentStatus, ...choices])].map(status => create("option", { value: status, text: status })));
    select.value = currentStatus;
    select.disabled = pendingStatusUpdates.has(record.id);
    select.setAttribute("aria-busy", String(select.disabled));
    select.addEventListener("change", async () => {
      const nextStatus = select.value;
      if (pendingStatusUpdates.has(record.id) || nextStatus === currentStatus) return;
      const tableBody = select.closest("tbody");
      try {
        if (await saveInlineStatus(record, nextStatus)) {
          render();
          toast("Status dikemas kini", `${record.reference || "Surat"}: ${nextStatus}.`);
        }
      } catch (error) {
        render();
        toast("Status tidak dapat dikemas kini", error.message, "error");
      } finally {
        // Preserve keyboard position when the row still matches the active filters.
        [...(tableBody?.querySelectorAll(".ped-inline-status-select") || [])]
          .find(control => control.dataset.pedStatusRecord === record.id)?.focus({ preventScroll: true });
      }
    });
    badge.append(select);
    return badge;
  };
  const pedPickerStates = new Map();
  const refreshPedPicker = select => {
    const picker = pedPickerStates.get(select);
    if (!picker) return;
    const selectedOptions = [...select.options].filter(option => option.selected && option.value);
    picker.selected.replaceChildren();
    if (picker.multiple) {
      selectedOptions.forEach(option => {
        const chip = create("span", { className: "ped-picker-chip" }, [
          create("span", { text: option.textContent }),
          create("button", { type: "button", text: "×", "aria-label": `Buang ${option.textContent}` })
        ]);
        chip.querySelector("button").addEventListener("click", () => {
          option.selected = false;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        picker.selected.append(chip);
      });
      if (document.activeElement !== picker.input) picker.input.value = "";
    } else if (document.activeElement !== picker.input) {
      picker.input.value = picker.status && !picker.inlineValue ? "" : selectedOptions[0]?.textContent || "";
    }
    if (picker.status && !picker.inlineValue && selectedOptions[0]) {
      const visual = pedStatusVisual(selectedOptions[0].value);
      picker.selected.append(create("span", { className: `ped-status-preview ped-tone-${visual.tone}` }, [
        pedStatusIcon(selectedOptions[0].value),
        create("span", { text: selectedOptions[0].textContent })
      ]));
    }
    picker.input.setCustomValidity(picker.required && !select.value ? "Sila pilih satu pilihan daripada senarai." : "");
    if (picker.open) picker.renderMenu();
  };
  const mountPedPicker = select => {
    const multiple = select.multiple;
    const required = select.required;
    select.required = false;
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    select.classList.add("ped-picker-source");
    const wrapper = create("div", { className: "ped-picker" });
    const input = create("input", {
      className: "input ped-picker-search",
      id: `${select.id}PickerSearch`,
      type: "search",
      role: "combobox",
      // A wrapping <label> also contains the option texts, so prefer its caption span.
      "aria-label": select.closest("label")?.querySelector(":scope > span")?.textContent.trim() || select.labels?.[0]?.textContent.trim() || "Pilihan",
      "aria-autocomplete": "list",
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      autocomplete: "off",
      placeholder: multiple ? "Taip untuk mencari dan memilih…" : "Taip untuk mencari pilihan…"
    });
    if (select.labels?.[0]) select.labels[0].htmlFor = input.id;
    const selected = create("div", { className: "ped-picker-selected", "aria-live": "polite" });
    const menu = create("div", { className: "ped-picker-menu hidden", role: "listbox", id: `${select.id}PickerOptions` });
    if (multiple) menu.setAttribute("aria-multiselectable", "true");
    input.setAttribute("aria-controls", menu.id);
    wrapper.append(input, selected, menu);
    select.insertAdjacentElement("afterend", wrapper);

    const picker = {
      input, selected, menu, multiple, required,
      status: select.id === "pedStatus" || select.id === "pedStatusFilter",
      // Status dropdowns show the chosen status inside the field, like a native select.
      inlineValue: select.id === "pedStatus" || select.id === "pedStatusFilter",
      open: false,
      query: "",
      renderMenu() {
        const query = this.query.trim().toLocaleLowerCase("ms-MY");
        const choices = [...select.options].filter(option => option.value && option.textContent.toLocaleLowerCase("ms-MY").includes(query));
        menu.replaceChildren();
        if (!multiple && select.value) {
          const clear = create("button", { type: "button", className: "ped-picker-option ped-picker-clear", role: "option", text: "Buang pilihan" });
          clear.addEventListener("mousedown", event => event.preventDefault());
          clear.addEventListener("click", () => {
            select.value = "";
            this.query = "";
            select.dispatchEvent(new Event("change", { bubbles: true }));
            this.close();
            input.value = "";
          });
          menu.append(clear);
        }
        choices.forEach(option => {
          const visual = this.status ? pedStatusVisual(option.value) : null;
          const button = create("button", {
            type: "button",
            className: `ped-picker-option${option.selected ? " selected" : ""}${visual ? ` ped-picker-status ped-tone-${visual.tone}` : ""}`,
            role: "option",
            "aria-selected": String(option.selected)
          }, visual ? [pedStatusIcon(option.value), create("span", { text: option.textContent })] : create("span", { text: option.textContent }));
          button.addEventListener("mousedown", event => event.preventDefault());
          button.addEventListener("click", () => {
            if (multiple) {
              option.selected = !option.selected;
              this.query = input.value;
              select.dispatchEvent(new Event("change", { bubbles: true }));
              input.focus();
            } else {
              select.value = option.value;
              this.query = "";
              this.close();
              input.value = this.status && !this.inlineValue ? "" : option.textContent;
              select.dispatchEvent(new Event("change", { bubbles: true }));
            }
          });
          menu.append(button);
        });
        if (!choices.length) menu.append(create("div", { className: "ped-picker-empty", text: "Tiada pilihan yang sepadan." }));
      },
      show() {
        this.open = true;
        wrapper.classList.add("is-open");
        menu.classList.remove("hidden");
        input.setAttribute("aria-expanded", "true");
        this.renderMenu();
      },
      close() {
        this.open = false;
        this.query = "";
        wrapper.classList.remove("is-open");
        menu.classList.add("hidden");
        input.setAttribute("aria-expanded", "false");
        if (document.activeElement === input) input.blur();
        refreshPedPicker(select);
      }
    };
    pedPickerStates.set(select, picker);
    // Status is a fixed list: a plain dropdown with no typing and no phone keyboard.
    if (picker.status) {
      wrapper.classList.add("ped-picker-dropdown");
      input.type = "text";
      input.setAttribute("inputmode", "none");
      input.setAttribute("aria-autocomplete", "none");
      ["beforeinput", "paste", "drop"].forEach(type => input.addEventListener(type, event => event.preventDefault()));
      input.addEventListener("click", () => { if (!picker.open) picker.show(); });
    }
    input.addEventListener("focus", () => {
      picker.query = "";
      input.value = "";
      picker.show();
    });
    input.addEventListener("input", () => {
      picker.query = input.value;
      if (!multiple) {
        const exact = [...select.options].find(option => option.value && option.textContent.toLocaleLowerCase("ms-MY") === input.value.trim().toLocaleLowerCase("ms-MY"));
        select.value = exact?.value || "";
      }
      refreshPedPicker(select);
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") { event.preventDefault(); picker.close(); input.blur(); }
      if (event.key === "ArrowDown") { event.preventDefault(); menu.querySelector(".ped-picker-option:not(.ped-picker-clear)")?.focus(); }
      if (event.key === "Enter" && picker.open) {
        event.preventDefault();
        menu.querySelector(".ped-picker-option:not(.ped-picker-clear)")?.click();
      }
    });
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") { event.preventDefault(); picker.close(); input.focus(); return; }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const options = [...menu.querySelectorAll(".ped-picker-option")];
        const current = options.indexOf(document.activeElement);
        const next = event.key === "ArrowDown" ? Math.min(options.length - 1, current + 1) : Math.max(0, current - 1);
        options[next]?.focus();
      }
    });
    select.addEventListener("change", () => refreshPedPicker(select));
    refreshPedPicker(select);
  };
  const setPedPickerRequired = (select, required) => {
    const picker = pedPickerStates.get(select);
    if (!picker) { select.required = required; return; }
    picker.required = required;
    refreshPedPicker(select);
  };
  // Tapisan lanjut choices come from this account's own records plus the form lists.
  const visiblePedRecords = () => state.pedRecords.filter(record => activeCategories.includes(record.category));
  const recordSectors = record => [...record.departmentSectors, record.schoolSector, record.originSector].filter(Boolean);
  const recordOfficers = record => [...record.assignedOfficers, record.assignedTo].filter(Boolean);
  const sortedChoices = values => uniqueRecipientNames(values).sort((first, second) => first.localeCompare(second, "ms"));
  const fillFilterChoices = (selector, values) => {
    const select = document.querySelector(selector);
    const selected = new Set([...select.selectedOptions].map(option => normalizeRecipientName(option.value)));
    select.replaceChildren(...sortedChoices(values).map(value => create("option", {
      value, text: value, ...(selected.has(normalizeRecipientName(value)) ? { selected: "selected" } : {})
    })));
    refreshPedPicker(select);
  };
  const refreshAdvancedChoices = () => {
    const records = visiblePedRecords();
    fillFilterChoices("#pedFilterSectors", [...(schoolAccount ? [] : [...pedFormOptions.sectors, ...pedFormOptions.schoolSectors]), ...records.flatMap(recordSectors)]);
    fillFilterChoices("#pedFilterOfficers", [...recipientDirectoryNames, ...records.flatMap(recordOfficers)]);
    fillFilterChoices("#pedFilterSchools", [
      ...(officeAccount ? assignedSchools.map(school => school.name) : pedFormOptions.schools),
      ...records.filter(record => record.category === "school_in").map(record => record.schoolName || record.correspondent),
      ...records.filter(record => record.category === "outgoing" && record.recipientType === "school")
        .flatMap(record => splitPedOutgoingRecipients(record.recipient || record.correspondent))
    ]);
    fillFilterChoices("#pedFilterDeliveryMethods", [...pedFormOptions.deliveryMethods, ...records.flatMap(record => record.deliveryMethods.map(pedDeliveryFilterValue))]);
  };
  refreshAdvancedChoices();
  document.querySelectorAll('[data-ped-filter-scope="office"]').forEach(field => field.classList.toggle("hidden", schoolAccount));
  document.querySelectorAll("#pedStatusFilter, #pedSchoolName, #pedSchoolSector, #pedAssignedTo, #pedSchoolReceivedOfficer, #pedOriginSector, #pedDepartmentSectors, #pedAssignedOfficers, #pedOfficeReferenceFile, #pedRegistryFileNumber, #pedOutgoingReference, #pedOutgoingSchool, #pedDeliveryMethods, #pedStatus, #pedFilterSectors, #pedFilterOfficers, #pedFilterSchools, #pedFilterDeliveryMethods").forEach(mountPedPicker);
  schoolNameSelect.addEventListener("change", () => {
    if (schoolNameSelect.value) schoolNameManualInput.value = "";
  });
  schoolNameManualInput.addEventListener("input", () => {
    if (!schoolNameManualInput.value.trim() || !schoolNameSelect.value) return;
    schoolNameSelect.value = "";
    refreshPedPicker(schoolNameSelect);
  });
  outgoingSchoolSelectAllButton.addEventListener("click", () => {
    [...outgoingSchoolSelect.options].forEach(option => { option.selected = true; });
    refreshPedPicker(outgoingSchoolSelect);
  });
  outgoingSchoolClearButton.addEventListener("click", () => {
    [...outgoingSchoolSelect.options].forEach(option => { option.selected = false; });
    refreshPedPicker(outgoingSchoolSelect);
  });
  const syncOtherDeliveryMethod = () => {
    const visible = form.elements.category.value === "outgoing"
      && [...deliveryMethodsSelect.selectedOptions].some(option => option.value === pedOtherDeliveryMethod);
    otherDeliveryMethodField.classList.toggle("hidden", !visible);
    otherDeliveryMethodInput.disabled = !visible;
    otherDeliveryMethodInput.required = visible;
  };
  deliveryMethodsSelect.addEventListener("change", syncOtherDeliveryMethod);
  pedPickerStates.get(statusFilter).input.placeholder = "Semua status";
  let referenceViewOnly = false;
  const schoolUsesManualReference = () => schoolAccount && (form.elements.category.value === "outgoing" && Boolean(form.elements.id.value)
    || form.elements.category.value === "school_in" && referenceModeInputs.find(input => input.checked)?.value === "manual");
  const syncLetterNumberField = () => {
    const selected = !outgoingReferenceField.classList.contains("hidden")
      && Boolean(schoolUsesManualReference() ? manualReferenceInput.value.trim() : outgoingReferenceSelect.value);
    letterNumberField.classList.toggle("hidden", !selected);
    letterNumberInput.disabled = !selected || referenceViewOnly;
    letterNumberInput.required = !letterNumberInput.disabled;
  };
  const syncReferenceMode = () => {
    const manual = schoolUsesManualReference();
    const outgoing = !outgoingReferenceField.classList.contains("hidden");
    const category = form.elements.category.value;
    const hasPersonalFileNumber = category === "outgoing"
      ? Boolean(outgoingPersonalFileNumberInput.value.trim())
      : schoolAccount && category === "school_in" && Boolean(schoolOutgoingPersonalFileNumberInput.value.trim());
    // Class twin of label:has(input:checked) for browsers without :has().
    referenceModeInputs.forEach(input => input.closest("label").classList.toggle("is-checked", input.checked));
    registeredReferenceControl.classList.toggle("hidden", manual);
    manualReferenceControl.classList.toggle("hidden", !manual);
    outgoingReferenceField.querySelector("label").htmlFor = manual
      ? manualReferenceInput.id : pedPickerStates.get(outgoingReferenceSelect).input.id;
    outgoingReferenceSelect.disabled = !outgoing || manual || referenceViewOnly;
    pedPickerStates.get(outgoingReferenceSelect).input.disabled = outgoingReferenceSelect.disabled;
    setPedPickerRequired(outgoingReferenceSelect, outgoing && !manual && !referenceViewOnly && !hasPersonalFileNumber);
    manualReferenceInput.disabled = !outgoing || !manual || referenceViewOnly;
    manualReferenceInput.required = !manualReferenceInput.disabled
      && !hasPersonalFileNumber;
    outgoingReferenceHelp.textContent = hasPersonalFileNumber
      ? "No. Fail Rujukan boleh dikosongkan kerana No. Fail Peribadi telah diisi."
      : outgoing
        ? "Isi No. Fail Rujukan dan Nombor Surat, atau isi No. Fail Peribadi jika surat direkod dalam fail peribadi."
        : "Pilihan diambil daripada fail yang tersedia dalam Daftar Fail MyFailPro.";
    letterNumberHint.textContent = manual
      ? "Masukkan nombor surat selepas menaip No. Fail Rujukan."
      : "Masukkan nombor surat selepas memilih No. Fail Rujukan.";
    syncLetterNumberField();
  };
  referenceModeInputs.forEach(input => input.addEventListener("change", () => {
    letterNumberInput.value = "";
    syncReferenceMode();
    (schoolUsesManualReference() ? manualReferenceInput : pedPickerStates.get(outgoingReferenceSelect).input).focus();
  }));
  outgoingReferenceSelect.addEventListener("change", () => {
    letterNumberInput.value = "";
    syncLetterNumberField();
    if (!letterNumberInput.disabled) letterNumberInput.focus();
  });
  pedPickerStates.get(outgoingReferenceSelect).input.addEventListener("input", () => {
    letterNumberInput.value = "";
    syncLetterNumberField();
  });
  manualReferenceInput.addEventListener("input", () => {
    letterNumberInput.value = "";
    syncLetterNumberField();
  });
  schoolOutgoingPersonalFileNumberInput.addEventListener("input", syncReferenceMode);
  outgoingPersonalFileNumberInput.addEventListener("input", syncReferenceMode);
  document.addEventListener("pointerdown", event => {
    pedPickerStates.forEach(picker => { if (picker.open && !picker.input.closest(".ped-picker").contains(event.target)) picker.close(); });
  });
  tableCategories.forEach(category => {
    const meta = pedCategoryMeta[category];
    const table = document.querySelector(`[data-ped-rows="${category}"]`).closest("table");
    table.querySelectorAll("thead th").forEach(header => header.setAttribute("scope", "col"));
    table.querySelector("thead th:nth-child(2)").textContent = "No. Fail Rujukan";
    table.querySelector("thead th:nth-child(3)").textContent = schoolAccount && category === "school_in" ? "Kepada"
      : schoolAccount && category === "outgoing" ? "Daripada" : meta.party;
  });

  const advancedFileInput = document.querySelector("#pedFilterFileNumber");
  const advancedNotesInput = document.querySelector("#pedFilterNotes");
  const advancedFilters = () => ({
    sectors: schoolAccount ? [] : selectedValues("#pedFilterSectors").map(normalizeRecipientName),
    officers: selectedValues("#pedFilterOfficers").map(normalizeRecipientName),
    schools: schoolAccount ? [] : selectedValues("#pedFilterSchools").map(normalizeRecipientName),
    deliveryMethods: schoolAccount ? [] : selectedValues("#pedFilterDeliveryMethods").map(normalizeRecipientName),
    fileNumber: normalizeRecipientName(advancedFileInput.value),
    notes: normalizeRecipientName(advancedNotesInput.value)
  });
  const advancedFilterCount = filters => [filters.sectors.length, filters.officers.length, filters.schools.length,
    filters.deliveryMethods.length, filters.fileNumber, filters.notes].filter(Boolean).length;
  const pedFiltersActive = () => Boolean(String(search.value || "").trim() || statusFilter.value || dateFrom.value || dateTo.value
    || advancedFilterCount(advancedFilters()));
  const anyMatches = (values, wanted) => !wanted.length || values.map(normalizeRecipientName).some(value => wanted.includes(value));
  // Lower-cased search text is built once per record object; saved records are
  // replaced by new objects, so the cache never serves stale text.
  const pedSearchText = new WeakMap();
  const recordSearchText = record => {
    let text = pedSearchText.get(record);
    if (text === undefined) {
      text = [record.reference, record.officeReferenceFile, record.officeReferenceLetterNumber,
        record.officePersonalFileNumber, record.registryFileNumber, record.registryFileLetterNumber,
        ...Object.values(record.deliveryTrackingNumbers || {}),
        record.correspondent, record.sender, record.recipient, record.schoolName, record.subject,
        record.schoolSector, record.assignedTo, record.notes, recordStatus(record), record.date, record.schoolOfficeName]
        .map(value => String(value || "").toLocaleLowerCase("ms-MY")).join("\u0000");
      pedSearchText.set(record, text);
    }
    return text;
  };
  // Reads every filter control once, then tests records against that snapshot;
  // reading the controls per record made each keystroke scale with the record count.
  const pedRecordMatcher = () => {
    const term = String(search.value || "").trim().toLocaleLowerCase("ms-MY");
    const status = statusFilter.value;
    const from = dateFrom.value;
    const to = dateTo.value;
    const filters = advancedFilters();
    return record => (!term || recordSearchText(record).includes(term))
      && (!status || recordStatus(record) === status)
      && (!from || record.date >= from)
      && (!to || record.date <= to)
      && anyMatches(recordSectors(record), filters.sectors)
      && anyMatches(recordOfficers(record), filters.officers)
      && anyMatches(record.category === "school_in" ? [record.schoolName || record.correspondent]
        : record.category === "outgoing" ? splitPedOutgoingRecipients(record.recipient || record.correspondent) : [], filters.schools)
      && anyMatches(record.deliveryMethods.map(pedDeliveryFilterValue), filters.deliveryMethods)
      && (!filters.fileNumber || [record.officeReferenceFile, record.registryFileNumber]
        .some(value => normalizeRecipientName(value).includes(filters.fileNumber)))
      && (!filters.notes || normalizeRecipientName(record.notes).includes(filters.notes));
  };
  const tableSearchTerm = key => String(document.querySelector(`[data-ped-table-search="${key}"]`)?.value || "")
    .trim().toLocaleLowerCase("ms-MY");
  const tableRecordMatcher = key => {
    const term = tableSearchTerm(key);
    return record => !term || recordSearchText(record).includes(term);
  };

  const render = () => {
    const pedRecordMatches = pedRecordMatcher();
    const totalLetters = state.pedRecords.filter(record => activeCategories.includes(record.category)).length;
    const shareFormat = new Intl.NumberFormat("ms-MY", { style: "percent", maximumFractionDigits: 1 });
    tableCategories.forEach(category => {
      const body = document.querySelector(`[data-ped-rows="${category}"]`);
      const count = document.querySelector(`[data-ped-count="${category}"]`);
      const categoryRecords = state.pedRecords.filter(record => record.category === category
        || (schoolAccount && category === "school_received" && record.category === "outgoing"));
      const statCount = document.querySelector(`[data-ped-stat-count="${category}"]`);
      if (statCount) statCount.textContent = String(categoryRecords.length);
      const share = totalLetters ? categoryRecords.length / totalLetters : 0;
      const statShare = document.querySelector(`[data-ped-stat-share="${category}"]`);
      const statMeter = document.querySelector(`[data-ped-stat-meter="${category}"]`);
      if (statShare) statShare.textContent = shareFormat.format(share);
      if (statMeter) statMeter.style.width = `${share * 100}%`;
      const stateForTable = tableState[category];
      const tableMatches = tableRecordMatcher(category);
      const records = categoryRecords.filter(record => pedRecordMatches(record) && tableMatches(record)).sort((a, b) => {
        const compared = String(a.date || "").localeCompare(String(b.date || ""))
          || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
        return stateForTable.dateAscending ? compared : -compared;
      });

      const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
      stateForTable.page = Math.min(stateForTable.page, totalPages - 1);
      const start = stateForTable.page * pageSize;
      const pageRecords = records.slice(start, start + pageSize);
      const pageInfo = document.querySelector(`[data-ped-page-info="${category}"]`);
      const pagination = document.querySelector(`[data-ped-pagination="${category}"]`);
      const previous = pagination.querySelector('[data-direction="previous"]');
      const next = pagination.querySelector('[data-direction="next"]');
      const sortButton = document.querySelector(`[data-ped-sort="${category}"]`);

      count.textContent = String(records.length);
      pageInfo.textContent = records.length
        ? `Paparan ${start + 1}–${Math.min(start + pageSize, records.length)} daripada ${records.length} · halaman ${stateForTable.page + 1}/${totalPages}`
        : `${records.length} rekod`;
      previous.disabled = stateForTable.page === 0;
      next.disabled = stateForTable.page >= totalPages - 1;
      pagination.classList.remove("hidden");
      previous.parentElement.classList.toggle("hidden", totalPages <= 1);
      const tableDateLabel = schoolAccount && category === "school_received" ? "Tarikh Surat"
        : schoolAccount && category === "school_in" ? "Tarikh Surat" : pedCategoryMeta[category].date;
      const tablePartyLabel = schoolAccount && category === "school_in" ? "Kepada" : pedCategoryMeta[category].party;
      sortButton.textContent = `${tableDateLabel} ${stateForTable.dateAscending ? "↑" : "↓"}`;
      sortButton.closest("th").setAttribute("aria-sort", stateForTable.dateAscending ? "ascending" : "descending");
      body.replaceChildren();
      body.closest("table").classList.remove("ped-table-has-receive");
      body.closest("table").classList.remove("ped-table-has-attachment");
      if (!records.length) {
        const filtered = pedFiltersActive() || Boolean(tableSearchTerm(category));
        body.append(create("tr", { className: "ped-empty-row" }, create("td", { colspan: "6" },
          create("div", { className: "ped-empty-state" }, [
            createIcon("document"),
            create("strong", { text: filtered ? "Tiada padanan ditemui" : "Belum ada rekod surat" }),
            create("span", { text: filtered ? "Cuba carian lain atau kosongkan tapisan." : "Gunakan Tambah Rekod untuk mendaftarkan surat dalam kategori ini." })
          ])
        )));
        return;
      }

      pageRecords.forEach(record => {
        const schoolInboxOutgoing = schoolAccount && record.category === "outgoing";
        const schoolLetterLocked = schoolAccount && !schoolInboxOutgoing && (record.category === "outgoing" || (record.category === "school_in"
          && (record.ownerId !== pedOwnerId || !["Dihantar", "Dihantar Semula", "Dikembalikan"].includes(record.status))));
        const schoolOutgoingLetter = schoolAccount && record.category === "outgoing";
        const edit = create("button", { className: "button secondary small", type: "button",
          "aria-label": `${schoolOutgoingLetter ? "Kemas kini surat masuk" : schoolLetterLocked ? "Lihat" : "Kemas kini"} ${record.reference || "surat"}`,
          text: schoolOutgoingLetter ? "Kemas kini" : schoolLetterLocked ? "Lihat" : "Kemas kini" });
        edit.addEventListener("click", () => openEditor(record.category, record));
        const referenceText = record.reference || "surat tanpa nombor rujukan";
        const canMarkReceived = (officeAccount && category === "school_in"
          && record.ownerId !== pedOwnerId && record.officeId === pedOwnerId
          && ["Dihantar", "Dihantar Semula"].includes(record.status))
          || (schoolAccount && record.category === "outgoing" && recordStatus(record) === "Dihantar");
        const receive = canMarkReceived ? create("button", {
          className: "button small ped-receive-button",
          type: "button",
          "data-ped-status-record": record.id,
          "aria-label": `Tandakan ${referenceText} sebagai sudah diterima`,
          text: "Sudah Terima"
        }) : null;
        if (receive) receive.disabled = pendingStatusUpdates.has(record.id);
        receive?.addEventListener("click", async () => {
          if (pendingStatusUpdates.has(record.id)) return;
          setBusy(receive, true, "Menyimpan…");
          try {
            if (!await saveInlineStatus(record, "Belum diminit")) return;
            render();
            toast("Surat diterima", `${referenceText} telah ditandakan sebagai diterima.`);
          } catch (error) {
            toast("Status tidak dapat dikemas kini", error.message, "error");
            setBusy(receive, false);
          }
        });
        const remove = create("button", { className: "button danger small ped-delete", type: "button", "aria-label": `Padam ${referenceText}`, title: "Padam rekod" },
          createIcon("delete"));
        remove.addEventListener("click", async () => {
          const removeFromSchoolInbox = schoolAccount && record.category === "outgoing";
          const confirmation = removeFromSchoolInbox
            ? `Buang ${referenceText} daripada Peti Masuk sekolah? Surat asal Pejabat tidak akan dipadam.`
            : `Padam rekod ${referenceText}?`;
          if (!confirm(confirmation)) return;
          remove.disabled = true;
          remove.setAttribute("aria-busy", "true");
          try {
            if (removeFromSchoolInbox) {
              await rpc("ped_school_remove_outgoing_recipient", { p_correspondence_id: record.id });
              state.pedRecipientRows = state.pedRecipientRows.filter(item => item.correspondence_id !== record.id
                || item.school_id !== workspaceOwnerId());
            } else {
              await deletePedRecord(record);
            }
            state.pedRecords = state.pedRecords.filter(item => item.id !== record.id);
            if (record.attachmentPath && !removeFromSchoolInbox) {
              await deletePedAttachment(record.attachmentPath).catch(error => console.warn("Lampiran rekod PeD tidak dapat dipadam.", error));
            }
            render();
            toast(removeFromSchoolInbox ? "Surat dibuang daripada peti masuk" : "Rekod dipadam",
              removeFromSchoolInbox ? "Surat asal di Pejabat dan peti masuk sekolah lain tidak berubah." : "Rekod surat telah dikeluarkan daripada PeD.");
          } catch (error) {
            toast("Tidak berjaya", error.message, "error");
            remove.disabled = false;
            remove.removeAttribute("aria-busy");
          }
        });
        const canDelete = canDeletePedRecord(record);
        const canRemoveFromSchoolInbox = schoolAccount && record.category === "outgoing" && Boolean(record.schoolRecipientStatus);
        const party = schoolAccount && record.category === "school_in"
          ? record.recipientType === "external" ? record.recipient || "Jabatan/agensi luar"
            : record.officeId === assignedOffice?.id ? assignedOffice.name : "Pejabat terdahulu"
          : schoolAccount && record.category === "outgoing" ? record.schoolEdits?.correspondent ?? record.schoolOfficeName ?? assignedOffice?.name ?? "Pejabat" : record.correspondent;
        const officeSchoolOutgoing = !schoolAccount && record.category === "outgoing" && record.recipientType === "school";
        const outgoingSchoolNames = officeSchoolOutgoing
          ? splitPedOutgoingRecipients(record.recipient || record.correspondent) : [];
        const linkedSchoolRecipient = name => record.schoolRecipients.find(recipient =>
          normalizeRecipientName(recipient.school_name) === normalizeRecipientName(name));
        const recipientDetails = officeSchoolOutgoing && outgoingSchoolNames.length
          ? create("details", { className: "ped-recipient-details" }, [
            create("summary", { text: "Lihat nama dan status" }),
            create("ul", { className: "ped-recipient-list" }, outgoingSchoolNames.map(name => {
              const recipient = linkedSchoolRecipient(name);
              return create("li", {}, [
                create("span", { text: name }),
                create("small", { text: recipient?.status || "Tiada akaun berdaftar" })
              ]);
            }))
          ]) : null;
        const referenceParts = splitPedOutgoingReference(record.reference);
        const referenceDisplay = referenceParts.letterNumber
          ? `${referenceParts.fileReference} (${referenceParts.letterNumber})`
          : referenceParts.fileReference || "—";
        const schoolReferenceDisplay = record.schoolReferenceFileNumber
          ? `${record.schoolReferenceFileNumber}${record.schoolReferenceLetterNumber ? ` (${record.schoolReferenceLetterNumber})` : ""}`
          : referenceDisplay;
        const trackingText = pedDeliveryTrackingText(record);
        body.append(create("tr", { className: trackingText ? "ped-row-has-tracking" : "" }, [
          create("td", { className: "ped-cell-date", "data-label": tableDateLabel }, create("time", { datetime: record.date, text: formatDate(record.date) })),
          create("td", { className: "ped-cell-reference", "data-label": "No. Fail Rujukan" },
            create("strong", { className: "ped-reference", text: schoolAccount && category === "school_received" ? schoolReferenceDisplay : referenceDisplay })),
          create("td", { className: "ped-cell-party", "data-label": tablePartyLabel }, [
            create("span", { className: "ped-party", text: officeSchoolOutgoing ? `${outgoingSchoolNames.length} sekolah penerima` : party || "—" }),
            recipientDetails
          ]),
          create("td", { className: "ped-cell-subject", "data-label": "Perkara" }, create("span", { className: "ped-subject", text: record.subject })),
          create("td", { className: "ped-cell-status", "data-label": "Status" }, inlineStatus(record)),
          create("td", { className: "ped-cell-actions", "data-label": "Tindakan" }, [
            ...(trackingText ? [create("small", { className: "ped-action-tracking", text: `No. Tracking: ${trackingText}` })] : []),
            create("div", { className: "actions ped-row-actions" }, [
              ...(receive ? [receive] : []), edit, attachmentAction(record), ...(canDelete || canRemoveFromSchoolInbox ? [remove] : [])
            ])
          ])
        ]));
      });
      // Class twin of table:has(.ped-receive-button) for browsers without :has().
      body.closest("table").classList.toggle("ped-table-has-receive", Boolean(body.querySelector(".ped-receive-button")));
      body.closest("table").classList.toggle("ped-table-has-attachment", Boolean(body.querySelector(".ped-view-attachment")));
    });
    renderPedExtraViews();
  };

  const setSelectValue = (select, value) => {
    if (value && ![...select.options].some(option => option.value === value)) {
      select.append(create("option", { value, text: value }));
    }
    select.value = value || "";
  };
  const syncReferenceLetterNumber = (category, select, field, input) => {
    const isSchoolOutgoing = schoolAccount && category === "school_in";
    const visible = form.elements.category.value === category && !isSchoolOutgoing && Boolean(select.value);
    field.classList.toggle("hidden", !visible);
    input.disabled = !visible;
    input.required = visible;
  };
  officeReferenceFileSelect.addEventListener("change", () => {
    officeReferenceLetterNumberInput.value = "";
    syncReferenceLetterNumber("agency_in", officeReferenceFileSelect, officeReferenceLetterNumberField, officeReferenceLetterNumberInput);
  });
  registryFileNumberSelect.addEventListener("change", () => {
    registryLetterNumberInput.value = "";
    syncReferenceLetterNumber("school_in", registryFileNumberSelect, registryLetterNumberField, registryLetterNumberInput);
  });
  const setMultiValues = (select, values = []) => {
    const selected = new Set(values.map(value => String(value).toLocaleUpperCase("ms-MY")));
    select.querySelectorAll("option").forEach(option => { option.selected = selected.has(option.value.toLocaleUpperCase("ms-MY")); });
    values.filter(value => ![...select.options].some(option => option.value.toLocaleUpperCase("ms-MY") === String(value).toLocaleUpperCase("ms-MY")))
      .forEach(value => select.append(create("option", { value, text: value, selected: "selected" })));
  };
  const selectedValues = selector => [...document.querySelector(selector).selectedOptions].map(option => option.value);
  const syncOutgoingRecipient = () => {
    const isOfficeOutgoing = officeAccount && form.elements.category.value === "outgoing";
    const isSchoolRecipient = isOfficeOutgoing && outgoingRecipientTypeSelect.value === "school";
    outgoingRecipientTypeField.classList.toggle("hidden", !isOfficeOutgoing);
    outgoingRecipientTypeSelect.disabled = !isOfficeOutgoing;
    outgoingRecipientTypeSelect.required = isOfficeOutgoing;
    outgoingSchoolField.classList.toggle("hidden", !isSchoolRecipient);
    outgoingSchoolSelect.disabled = !isSchoolRecipient;
    outgoingOtherSchoolsField.classList.toggle("hidden", !isSchoolRecipient);
    outgoingOtherSchoolsInput.disabled = !isSchoolRecipient;
    outgoingSchoolSelectAllButton.disabled = !isSchoolRecipient || !outgoingSchoolSelect.options.length;
    outgoingSchoolClearButton.disabled = !isSchoolRecipient;
    partyTextField.classList.toggle("hidden", isSchoolRecipient || (form.elements.category.value === "school_in" && !schoolAccount));
    if (isOfficeOutgoing) {
      partyInput.disabled = isSchoolRecipient;
      partyInput.required = !isSchoolRecipient;
    }
  };
  outgoingRecipientTypeSelect.addEventListener("change", syncOutgoingRecipient);
  schoolOutgoingDestinationSelect.addEventListener("change", () => {
    const external = schoolOutgoingDestinationSelect.value === "external";
    partyInput.value = external ? "" : assignedOffice?.name || "Pejabat";
    partyInput.readOnly = !external;
    partyInput.required = external;
    partyInput.placeholder = external ? "Taip nama jabatan atau agensi" : "Nama Pejabat Pendidikan";
    if (external) partyInput.focus();
  });

  const openEditor = (category, record = null) => {
    const meta = pedCategoryMeta[category];
    const schoolOutgoing = schoolAccount && category === "school_in";
    const schoolInboxEdit = schoolAccount && category === "outgoing" && Boolean(record);
    if (schoolInboxEdit) {
      const edits = record.schoolEdits || {};
      const localReference = Object.hasOwn(edits, "reference_number")
        ? edits.reference_number || ""
        : record.schoolReferenceFileNumber
          ? `${record.schoolReferenceFileNumber}${record.schoolReferenceLetterNumber ? `${pedLetterNumberSeparator}${record.schoolReferenceLetterNumber}` : ""}`
          : record.reference;
      record = {
        ...record,
        date: edits.correspondence_date ?? record.date,
        reference: localReference,
        subject: edits.subject ?? record.subject,
        originSector: edits.origin_sector ?? record.originSector,
        officePersonalFileNumber: edits.office_personal_file_number ?? record.officePersonalFileNumber,
        deliveryMethods: edits.delivery_methods ?? record.deliveryMethods,
        notes: edits.notes ?? record.notes,
        attachmentPath: Object.hasOwn(edits, "attachment_path") ? edits.attachment_path || "" : record.attachmentPath
      };
    }
    const outgoingForm = category === "outgoing" || schoolOutgoing;
    const officeProcessingSchoolLetter = officeAccount && category === "school_in" && record && record.ownerId !== pedOwnerId;
    const viewOnly = (schoolAccount && category === "outgoing" && !schoolInboxEdit) || (schoolOutgoing && record
      && (record.ownerId !== pedOwnerId || !["Dihantar", "Dihantar Semula", "Dikembalikan"].includes(record.status)));
    referenceViewOnly = Boolean(viewOnly);
    form.reset();
    form.elements.id.value = record?.id || "";
    form.elements.category.value = category;
    outgoingRecipientTypeSelect.value = category === "outgoing" ? record?.recipientType || (record ? "external" : "") : "";
    const outgoingSchoolNames = category === "outgoing"
      ? splitPedOutgoingRecipients(record?.recipient || record?.correspondent)
      : [];
    const knownOutgoingSchoolNames = new Set(assignedSchools.map(school => normalizeRecipientName(school.name)));
    outgoingSchoolSelect.querySelectorAll("option").forEach(option => {
      option.selected = outgoingSchoolNames.some(name => normalizeRecipientName(name) === normalizeRecipientName(option.textContent));
    });
    outgoingOtherSchoolsInput.value = outgoingSchoolNames
      .filter(name => !knownOutgoingSchoolNames.has(normalizeRecipientName(name))).join("\n");
    form.elements.correspondence_date.value = record?.date || new Date().toISOString().slice(0, 10);
    schoolSentDateField.classList.toggle("hidden", !schoolOutgoing);
    schoolSentDateInput.value = schoolOutgoing ? record?.schoolSentDate || "" : "";
    schoolSentDateInput.disabled = !schoolOutgoing || Boolean(viewOnly);
    referenceInput.value = outgoingForm ? "" : record?.reference || "";
    const outgoingReference = splitPedOutgoingReference(record?.reference);
    const manualMode = schoolInboxEdit || schoolOutgoing && (record
      ? !registeredFileOptions.includes(outgoingReference.fileReference)
      : !registeredFileOptions.length);
    schoolReferenceModes.classList.toggle("hidden", !schoolOutgoing);
    referenceModeInputs.forEach(input => {
      input.disabled = Boolean(viewOnly) || (input.value === "registered" && schoolOutgoing && !registeredFileOptions.length);
    });
    referenceModeInputs.find(input => input.value === (manualMode ? "manual" : "registered")).checked = true;
    fillSelect(outgoingReferenceSelect, registeredFileOptions, "Pilih fail yang telah didaftarkan");
    setSelectValue(outgoingReferenceSelect, outgoingForm && !manualMode ? outgoingReference.fileReference : "");
    manualReferenceInput.value = manualMode ? outgoingReference.fileReference : "";
    letterNumberInput.value = outgoingForm ? outgoingReference.letterNumber : "";
    referenceTextField.classList.toggle("hidden", outgoingForm);
    outgoingReferenceField.classList.toggle("hidden", !outgoingForm);
    referenceInput.disabled = outgoingForm;
    schoolOutgoingDestinationField.classList.toggle("hidden", !schoolOutgoing);
    schoolOutgoingDestinationSelect.value = record?.recipientType === "external" || !assignedOffice ? "external" : "office";
    schoolOutgoingDestinationSelect.disabled = Boolean(viewOnly || record);
    partyInput.value = schoolOutgoing
      ? schoolOutgoingDestinationSelect.value === "external" ? record?.recipient || "" : assignedOffice?.name || "Pejabat"
      : schoolAccount && category === "outgoing" ? record?.schoolEdits?.correspondent ?? assignedOffice?.name ?? "Pejabat" : record?.correspondent || "";
    partyInput.readOnly = Boolean((schoolOutgoing && schoolOutgoingDestinationSelect.value !== "external") || officeProcessingSchoolLetter || viewOnly);
    schoolNameSelect.disabled = category !== "school_in" || schoolOutgoing || officeProcessingSchoolLetter;
    const storedSchoolName = record?.schoolName || record?.correspondent || "";
    const assignedSchool = officeAccount
      ? assignedSchools.find(school => school.id === record?.schoolId
        || normalizeRecipientName(school.name) === normalizeRecipientName(storedSchoolName))
      : null;
    const typedSchoolName = officeAccount && category === "school_in" && record && !assignedSchool;
    schoolNameManualInput.value = typedSchoolName ? storedSchoolName : "";
    schoolNameManualInput.disabled = !officeAccount || category !== "school_in" || schoolOutgoing || officeProcessingSchoolLetter;
    setPedPickerRequired(schoolNameSelect, category === "school_in" && !schoolOutgoing && !officeProcessingSchoolLetter && !officeAccount);
    pedPickerStates.get(schoolNameSelect).input.disabled = schoolNameSelect.disabled;
    setSelectValue(schoolNameSelect, officeAccount ? assignedSchool?.id || "" : record?.schoolName || "");
    partyTextField.classList.toggle("hidden", category === "school_in" && !schoolOutgoing);
    partyInput.disabled = category === "school_in" && !schoolOutgoing;
    partyInput.required = category !== "school_in" || schoolOutgoingDestinationSelect.value === "external";
    syncOutgoingRecipient();
    refreshPedPicker(outgoingSchoolSelect);
    form.elements.correspondence_date.readOnly = Boolean(viewOnly);
    referenceInput.readOnly = Boolean(officeProcessingSchoolLetter);
    syncReferenceMode();
    form.elements.subject.readOnly = Boolean(officeProcessingSchoolLetter || viewOnly);
    form.elements.subject.value = record?.subject || "";
    const statuses = statusChoices(category, record);
    if (record?.status && !statuses.includes(record.status) && category !== "outgoing" && (!schoolOutgoing || viewOnly)) statuses.push(record.status);
    statusSelect.replaceChildren(
      ...(schoolOutgoing && !record ? [create("option", { value: "", text: "Pilih status sebelum hantar" })] : []),
      ...statuses.map(status => create("option", { value: status, text: status }))
    );
    statusSelect.value = schoolOutgoing && record?.status === "Dikembalikan"
      ? "Dihantar Semula" : schoolAccount && category === "outgoing" ? record?.schoolRecipientStatus || "Dihantar" : record?.status || "";
    const recipientStatusOnly = schoolAccount && category === "outgoing" && Boolean(record);
    statusSelect.disabled = Boolean(viewOnly && !recipientStatusOnly);
    refreshPedPicker(statusSelect);
    pedPickerStates.get(statusSelect).input.disabled = Boolean(viewOnly && !recipientStatusOnly);
    setPedPickerRequired(statusSelect, true);
    if (schoolOutgoing && !record) {
      statusSelect.selectedIndex = 0;
      statusSelect.value = "";
      pedPickerStates.get(statusSelect).query = "";
      refreshPedPicker(statusSelect);
    }
    pedPickerStates.get(statusSelect).input.placeholder = schoolOutgoing && !record
      ? "Pilih status sebelum hantar" : "Pilih status surat";

    document.querySelectorAll("[data-ped-category-fields]").forEach(field => {
      field.classList.toggle("hidden", field.dataset.pedCategoryFields !== category || schoolOutgoing);
    });
    document.querySelector("#pedSchoolRecipientEditHint").classList.toggle("hidden", !schoolInboxEdit);
    document.querySelectorAll("[data-school-recipient-reference]").forEach(field => field.classList.add("hidden"));
    document.querySelector("#pedSchoolOfficeReferenceFile").value = schoolInboxEdit ? record.schoolReferenceFileNumber || "" : "";
    document.querySelector("#pedSchoolOfficeLetterNumber").value = schoolInboxEdit ? record.schoolReferenceLetterNumber || "" : "";
    const schoolOutgoingPersonalFileField = document.querySelector("[data-ped-school-outgoing-personal-file]");
    schoolOutgoingPersonalFileField.classList.toggle("hidden", !schoolOutgoing);
    schoolOutgoingPersonalFileNumberInput.disabled = !schoolOutgoing || Boolean(viewOnly);
    setMultiValues(document.querySelector("#pedDepartmentSectors"), record?.departmentSectors || []);
    setMultiValues(document.querySelector("#pedAssignedOfficers"), record?.assignedOfficers || []);
    setSelectValue(document.querySelector("#pedSchoolSector"), record?.schoolSector || "");
    document.querySelector("#pedAssignedTo").value = record?.assignedTo || "";
    setSelectValue(officeReferenceFileSelect, record?.officeReferenceFile || "");
    officePersonalFileNumberInput.value = record?.officePersonalFileNumber || "";
    schoolIncomingPersonalFileNumberInput.value = record?.officePersonalFileNumber || "";
    schoolOutgoingPersonalFileNumberInput.value = record?.officePersonalFileNumber || "";
    schoolReceivedPersonalFileNumberInput.value = record?.officePersonalFileNumber || "";
    outgoingPersonalFileNumberInput.value = record?.officePersonalFileNumber || "";
    setSelectValue(registryFileNumberSelect, record?.registryFileNumber || "");
    officeReferenceLetterNumberInput.value = record?.officeReferenceLetterNumber || "";
    registryLetterNumberInput.value = record?.registryFileLetterNumber || "";
    syncReferenceLetterNumber("agency_in", officeReferenceFileSelect, officeReferenceLetterNumberField, officeReferenceLetterNumberInput);
    syncReferenceLetterNumber("school_in", registryFileNumberSelect, registryLetterNumberField, registryLetterNumberInput);
    document.querySelector("#pedAgencyNotes").value = category === "agency_in" ? record?.notes || "" : "";
    document.querySelector("#pedSchoolNotes").value = category === "school_in" ? record?.notes || "" : "";
    setSelectValue(document.querySelector("#pedOriginSector"), record?.originSector || "");
    const otherDeliveryMethod = record?.deliveryMethods.find(method => method.startsWith(pedOtherDeliveryPrefix));
    setMultiValues(deliveryMethodsSelect, (record?.deliveryMethods || []).map(pedDeliveryFilterValue));
    otherDeliveryMethodInput.value = otherDeliveryMethod?.slice(pedOtherDeliveryPrefix.length) || "";
    syncOtherDeliveryMethod();
    document.querySelector("#pedOutgoingNotes").value = category === "outgoing" ? record?.notes || "" : "";
    document.querySelector("#pedSchoolReceivedNotes").value = category === "school_received" ? record?.notes || "" : "";
    setSelectValue(document.querySelector("#pedSchoolReceivedOfficer"), category === "school_received" ? record?.assignedTo || "" : "");
    document.querySelector("#pedSchoolReceivedFile").value = category === "school_received" ? record?.registryFileNumber || "" : "";
    pedPickerStates.forEach((picker, select) => refreshPedPicker(select));

    selectedAttachment = null;
    clearExistingAttachment = false;
    attachmentInput.value = "";
    document.querySelector("#pedAttachmentField").classList.toggle("hidden", !outgoingForm && !record?.attachmentPath);
    attachmentInput.disabled = !outgoingForm || Boolean(viewOnly);
    attachmentCameraButton.disabled = attachmentInput.disabled;
    viewAttachmentButton.classList.toggle("hidden", !record?.attachmentPath);
    clearAttachmentButton.classList.toggle("hidden", !record?.attachmentPath || attachmentInput.disabled);
    clearAttachmentButton.disabled = attachmentInput.disabled;
    viewAttachmentButton.dataset.path = record?.attachmentPath || "";
    clearAttachmentButton.dataset.path = record?.attachmentPath || "";
    refreshAttachmentName();

    const title = schoolOutgoing ? "Surat Keluar" : meta.title;
    modalTitle.textContent = schoolInboxEdit ? "Kemas Kini Surat Masuk"
      : recipientStatusOnly ? "Kemas Kini Status Surat"
      : viewOnly ? `Lihat ${title}` : record ? `Kemas Kini ${title}` : `Tambah ${title}`;
    const scanAvailable = phoneTableMedia.matches && !record && !viewOnly;
    scanField.classList.toggle("hidden", !scanAvailable);
    scanInput.value = "";
    scanButton.disabled = false;
    setScanStatus("Imbas untuk mengisi No. Fail, No. Surat, Perkara dan Tarikh. Tajuk huruf besar sebelum isi surat turut dikesan sebagai Perkara. Gambar tidak disimpan sebagai lampiran.");
    referenceLabel.textContent = meta.referenceLabel;
    partyLabel.textContent = schoolAccount && category === "outgoing" ? "Daripada" : category === "outgoing" || schoolOutgoing ? "Kepada" : "Daripada";
    partyInput.placeholder = schoolOutgoingDestinationSelect.value === "external" ? "Taip nama jabatan atau agensi"
      : schoolOutgoing ? "Nama Pejabat Pendidikan" : schoolInboxEdit ? "Nama pengirim" : category === "outgoing" ? "Nama penerima" : "Nama pengirim";
    dateLabel.textContent = outgoingForm ? "Tarikh Surat" : meta.date;
    submitButton.textContent = schoolInboxEdit ? "Simpan Maklumat Sekolah" : recipientStatusOnly ? "Simpan Status" : record ? "Simpan Perubahan" : "Simpan Rekod";
    submitButton.classList.toggle("hidden", Boolean(viewOnly && !recipientStatusOnly));
    deleteRecordButton.classList.toggle("hidden", !canDeletePedRecord(record));
    printRecordButton.classList.toggle("hidden", !record);
    showModal("#pedModal");
  };

  deleteRecordButton.addEventListener("click", async () => {
    const record = state.pedRecords.find(item => item.id === form.elements.id.value);
    if (!record) return;
    const referenceText = record.reference || "surat tanpa nombor rujukan";
    if (!confirm(`Padam rekod ${referenceText}?`)) return;
    setBusy(deleteRecordButton, true, "Memadam…");
    deleteRecordButton.setAttribute("aria-busy", "true");
    try {
      await deletePedRecord(record);
      state.pedRecords = state.pedRecords.filter(item => item.id !== record.id);
      if (record.attachmentPath) {
        await deletePedAttachment(record.attachmentPath).catch(error => console.warn("Lampiran rekod PeD tidak dapat dipadam.", error));
      }
      closeModal(modal);
      render();
      toast("Surat dipadam", `${referenceText} telah dikeluarkan daripada PeD.`);
    } catch (error) {
      toast("Tidak berjaya", error.message, "error");
    } finally {
      setBusy(deleteRecordButton, false);
      deleteRecordButton.removeAttribute("aria-busy");
    }
  });

  document.querySelectorAll("[data-add-ped]").forEach(button => {
    button.addEventListener("click", () => {
      try { openEditor(button.dataset.addPed); }
      catch (error) {
        console.error("Borang PeD tidak dapat dibuka.", error);
        toast("Borang tidak dapat dibuka", error.message || "Sila muat semula halaman PeD.", "error");
      }
    });
  });
  attachmentInput.addEventListener("change", () => {
    const file = attachmentInput.files?.[0] || null;
    if (file && !validPedAttachment(file)) {
      attachmentInput.value = "";
      selectedAttachment = null;
      refreshAttachmentName();
      clearAttachmentButton.classList.toggle("hidden", !viewAttachmentButton.dataset.path || clearExistingAttachment);
      toast("Lampiran tidak sah", "Pilih fail PDF atau gambar yang tidak kosong dan tidak melebihi 20 MB.", "error");
      return;
    }
    selectedAttachment = file;
    if (file) clearExistingAttachment = false;
    refreshAttachmentName();
    clearAttachmentButton.classList.toggle("hidden", !file && (!viewAttachmentButton.dataset.path || clearExistingAttachment));
  });
  attachmentCameraButton.addEventListener("click", () => attachmentCameraInput.click());
  attachmentCameraInput.addEventListener("change", async () => {
    const photo = attachmentCameraInput.files?.[0] || null;
    attachmentCameraInput.value = "";
    if (!photo) return;
    attachmentCameraButton.disabled = true;
    attachmentName.textContent = "Menukar gambar kepada PDF…";
    try {
      const pdf = await pedPhotoToPdf(photo);
      if (!validPedAttachment(pdf)) throw new Error("PDF yang dihasilkan melebihi had 20 MB. Cuba tangkap gambar dengan resolusi lebih rendah.");
      selectedAttachment = pdf;
      clearExistingAttachment = false;
      attachmentInput.value = "";
      refreshAttachmentName();
      clearAttachmentButton.classList.remove("hidden");
    } catch (error) {
      refreshAttachmentName();
      toast("Gambar tidak dapat dijadikan PDF", error.message || "Sila cuba tangkap gambar semula.", "error");
    } finally {
      attachmentCameraButton.disabled = attachmentInput.disabled;
    }
  });
  clearAttachmentButton.addEventListener("click", () => {
    clearExistingAttachment = Boolean(viewAttachmentButton.dataset.path);
    selectedAttachment = null;
    attachmentInput.value = "";
    attachmentCameraInput.value = "";
    refreshAttachmentName();
    viewAttachmentButton.classList.add("hidden");
    clearAttachmentButton.classList.add("hidden");
  });
  viewAttachmentButton.addEventListener("click", () => openPedAttachment(viewAttachmentButton.dataset.path, viewAttachmentButton));
  const resetPages = () => {
    Object.values(tableState).forEach(table => { table.page = 0; });
    extraViewState.historyPage = 0;
    extraViewState.schoolPage = 0;
  };
  phoneTableMedia.addEventListener("change", event => {
    pageSize = event.matches ? 5 : 10;
    resetPages();
    render();
  });
  document.querySelectorAll("[data-ped-table-search]").forEach(input => input.addEventListener("input", () => {
    const key = input.dataset.pedTableSearch;
    if (tableState[key]) tableState[key].page = 0;
    if (key === "history") extraViewState.historyPage = 0;
    if (key === "school_detail") extraViewState.schoolPage = 0;
    render();
  }));
  search.addEventListener("input", () => { resetPages(); render(); });
  [statusFilter, dateFrom, dateTo].forEach(control => control.addEventListener("change", () => { resetPages(); render(); }));
  document.querySelector("#pedClearFilters").addEventListener("click", () => {
    search.value = "";
    statusFilter.value = "";
    dateFrom.value = "";
    dateTo.value = "";
    ["#pedFilterSectors", "#pedFilterOfficers", "#pedFilterSchools", "#pedFilterDeliveryMethods"].forEach(selector => {
      document.querySelectorAll(`${selector} option`).forEach(option => { option.selected = false; });
    });
    advancedFileInput.value = "";
    advancedNotesInput.value = "";
    pedPickerStates.forEach((picker, select) => refreshPedPicker(select));
    updateAdvancedCount();
    resetPages();
    render();
  });
  document.querySelectorAll("[data-ped-sort]").forEach(button => button.addEventListener("click", () => {
    const table = tableState[button.dataset.pedSort];
    table.dateAscending = !table.dateAscending;
    table.page = 0;
    render();
  }));
  document.querySelectorAll("[data-ped-page]").forEach(button => button.addEventListener("click", () => {
    const table = tableState[button.dataset.pedPage];
    table.page += button.dataset.direction === "next" ? 1 : -1;
    render();
  }));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitButton.disabled) return;
    if (schoolAccount && form.elements.category.value === "outgoing" && form.elements.id.value) {
      const record = state.pedRecords.find(item => item.id === form.elements.id.value);
      if (!record) return;
      const referenceFile = manualReferenceInput.value.trim();
      const referenceLetter = letterNumberInput.value.trim();
      if (referenceFile && !/^[0-9]+$/.test(referenceLetter)) {
        toast("Lengkapkan rujukan surat", "Masukkan No. Surat menggunakan digit selepas No. Fail Rujukan.", "error");
        letterNumberInput.focus();
        return;
      }
      if (!referenceFile && referenceLetter) {
        toast("Pilih No. Fail Rujukan", "No. Surat memerlukan No. Fail Rujukan sekolah.", "error");
        manualReferenceInput.focus();
        return;
      }
      setBusy(submitButton, true, "Menyimpan...");
      let schoolAttachmentPath = "";
      let schoolAttachmentSaved = false;
      try {
        const deliveryMethods = selectedValues("#pedDeliveryMethods").map(method =>
          method === pedOtherDeliveryMethod ? `${pedOtherDeliveryPrefix}${otherDeliveryMethodInput.value.trim()}` : method);
        const schoolEdits = {
          correspondence_date: form.elements.correspondence_date.value,
          reference_number: referenceFile ? `${referenceFile}${pedLetterNumberSeparator}${referenceLetter}` : null,
          correspondent: partyInput.value.trim(),
          subject: document.querySelector("#pedSubject").value.trim().toUpperCase(),
          origin_sector: document.querySelector("#pedOriginSector").value,
          office_personal_file_number: outgoingPersonalFileNumberInput.value.trim(),
          delivery_methods: deliveryMethods,
          notes: document.querySelector("#pedOutgoingNotes").value.trim()
        };
        if (selectedAttachment) {
          schoolAttachmentPath = await uploadPedAttachment(selectedAttachment);
          schoolEdits.attachment_path = schoolAttachmentPath;
        } else if (clearExistingAttachment) {
          schoolEdits.attachment_path = null;
        } else if (Object.hasOwn(record.schoolEdits || {}, "attachment_path")) {
          schoolEdits.attachment_path = record.schoolEdits.attachment_path;
        }
        const savedRecipient = await rpc("ped_school_update_outgoing_recipient_content", {
          p_correspondence_id: record.id,
          p_reference_file_number: referenceFile,
          p_reference_letter_number: referenceLetter,
          p_school_edits: schoolEdits,
          p_status: statusSelect.value
        });
        if (!savedRecipient?.correspondence_id || savedRecipient.correspondence_id !== record.id
          || savedRecipient.school_id !== workspaceOwnerId()) {
          throw new Error("Maklumat sekolah tidak dapat disahkan selepas disimpan. Muat semula halaman dan cuba lagi.");
        }
        schoolAttachmentSaved = Boolean(schoolAttachmentPath);
        state.pedRecipientRows = state.pedRecipientRows.map(item => item.correspondence_id === record.id
          && item.school_id === workspaceOwnerId() ? savedRecipient : item);
        const savedEdits = savedRecipient.school_edits || schoolEdits;
        const savedReference = Object.hasOwn(savedEdits, "reference_number")
          ? savedEdits.reference_number || ""
          : savedRecipient.school_reference_file_number
            ? `${savedRecipient.school_reference_file_number}${savedRecipient.school_reference_letter_number ? `${pedLetterNumberSeparator}${savedRecipient.school_reference_letter_number}` : ""}`
            : record.reference;
        const previousSchoolAttachment = record.schoolEdits?.attachment_path || "";
        state.pedRecords = state.pedRecords.map(item => item.id === record.id ? {
          ...item,
          schoolEdits: savedEdits,
          schoolReferenceFileNumber: savedRecipient.school_reference_file_number || "",
          schoolReferenceLetterNumber: savedRecipient.school_reference_letter_number || "",
          schoolRecipientStatus: savedRecipient.status,
          schoolRecipientReceivedAt: savedRecipient.received_at,
          date: savedEdits.correspondence_date || item.date,
          reference: savedReference,
          correspondent: savedEdits.correspondent ?? item.correspondent,
          subject: savedEdits.subject ?? item.subject,
          originSector: savedEdits.origin_sector ?? item.originSector,
          officePersonalFileNumber: savedEdits.office_personal_file_number ?? item.officePersonalFileNumber,
          deliveryMethods: savedEdits.delivery_methods ?? item.deliveryMethods,
          notes: savedEdits.notes ?? item.notes,
          attachmentPath: Object.hasOwn(savedEdits, "attachment_path") ? savedEdits.attachment_path || "" : item.attachmentPath,
          schoolRecipients: item.schoolRecipients.map(recipient => recipient.school_id === workspaceOwnerId() ? savedRecipient : recipient)
        } : item);
        if (previousSchoolAttachment && previousSchoolAttachment !== savedRecipient.school_edits?.attachment_path) {
          await deletePedAttachment(previousSchoolAttachment).catch(error => console.warn("Lampiran sekolah lama tidak dapat dipadam.", error));
        }
        closeModal(modal);
        render();
        toast("Surat masuk dikemas kini", "Semua pengisian sekolah telah disimpan pada salinan sekolah ini.");
      } catch (error) {
        if (schoolAttachmentPath && !schoolAttachmentSaved) await deletePedAttachment(schoolAttachmentPath).catch(() => {});
        if (/ped_school_update_outgoing_recipient_content|school_edits/i.test(error.message || "")) {
          toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261130120000_allow_school_edit_received_letter_fields.sql sebelum menyimpan semua pengisian surat sekolah.", "error");
        } else toast("Surat tidak dapat dikemas kini", error.message, "error");
      } finally {
        setBusy(submitButton, false);
      }
      return;
    }
    if (referenceViewOnly) return;
    const data = Object.fromEntries(new FormData(form));
    const recordId = data.id;
    const category = data.category;
    const outgoingForm = category === "outgoing" || (schoolAccount && category === "school_in");
    const schoolExternalRecipient = schoolAccount && category === "school_in"
      && schoolOutgoingDestinationSelect.value === "external";
    const manualMode = schoolAccount && category === "school_in" && schoolUsesManualReference();
    const referenceFile = manualMode ? manualReferenceInput.value.trim() : outgoingReferenceSelect.value;
    const outgoingRecipientType = officeAccount && category === "outgoing" ? outgoingRecipientTypeSelect.value : "";
    const outgoingSchoolRecipientNames = officeAccount && category === "outgoing" && outgoingRecipientType === "school"
      ? uniqueRecipientNames([
        ...[...outgoingSchoolSelect.selectedOptions].map(option => option.textContent),
        ...splitPedOutgoingRecipients(outgoingOtherSchoolsInput.value)
      ])
      : [];
    const outgoingSchoolRecipientIds = officeAccount && category === "outgoing" && outgoingRecipientType === "school"
      ? [...outgoingSchoolSelect.selectedOptions].map(option => option.value)
      : [];
    if (officeAccount && category === "outgoing" && !outgoingRecipientType) {
      toast("Pilih jenis penerima", "Pilih Sekolah atau Agensi/Jabatan Luar.", "error");
      outgoingRecipientTypeSelect.focus();
      return;
    }
    if (officeAccount && category === "outgoing" && outgoingRecipientType === "school" && !outgoingSchoolRecipientNames.length) {
      toast("Pilih sekolah", "Pilih sekolah penerima surat.", "error");
      pedPickerStates.get(outgoingSchoolSelect).input.focus();
      return;
    }
    if (officeAccount && category === "school_in" && !schoolNameSelect.value && !schoolNameManualInput.value.trim()) {
      toast("Masukkan nama sekolah", "Pilih sekolah daripada senarai atau taip nama sekolah secara manual.", "error");
      schoolNameManualInput.focus();
      return;
    }
    const correspondent = category === "school_in"
      ? schoolAccount ? workspaceProfile.name : officeAccount
        ? schoolNameManualInput.value.trim() || schoolNameSelect.selectedOptions[0]?.textContent.trim() || ""
        : schoolNameSelect.value
      : officeAccount && category === "outgoing" && outgoingRecipientType === "school"
        ? outgoingSchoolRecipientNames.join("; ")
        : partyInput.value.trim();
    const existingRecord = recordId ? state.pedRecords.find(record => record.id === recordId) : null;
    const schoolInboxEdit = Boolean(schoolAccount && category === "outgoing" && existingRecord);
    const schoolOwnReferenceFileNumber = document.querySelector("#pedSchoolOfficeReferenceFile").value.trim();
    const schoolOwnLetterNumber = document.querySelector("#pedSchoolOfficeLetterNumber").value.trim();
    if (schoolInboxEdit && schoolOwnLetterNumber && !/^[0-9]+$/.test(schoolOwnLetterNumber)) {
      toast("Semak No. Surat", "No. Surat sekolah hendaklah menggunakan digit sahaja.", "error");
      document.querySelector("#pedSchoolOfficeLetterNumber").focus();
      return;
    }
    const deliveryMethods = category === "outgoing" ? selectedValues("#pedDeliveryMethods").map(method =>
      method === pedOtherDeliveryMethod ? `${pedOtherDeliveryPrefix}${otherDeliveryMethodInput.value.trim()}` : method) : [];
    if (category === "outgoing" && deliveryMethods.some(method => method === pedOtherDeliveryPrefix)) {
      toast("Nyatakan kaedah penghantaran", "Isi kaedah penghantaran surat bagi pilihan Lain-lain.", "error");
      otherDeliveryMethodInput.focus();
      return;
    }
    const officeProcessingSchoolLetter = Boolean(officeAccount && category === "school_in" && existingRecord && existingRecord.ownerId !== pedOwnerId);
    if (schoolAccount && category === "school_in" && !statusSelect.value) {
      toast("Pilih status surat", "Pilih status surat sebelum menghantar Surat Keluar.", "error");
      pedPickerStates.get(statusSelect).input.focus();
      return;
    }
    if (schoolExternalRecipient && !partyInput.value.trim()) {
      toast("Masukkan jabatan atau agensi", "Taip nama penerima surat sebelum menyimpan rekod.", "error");
      partyInput.focus();
      return;
    }
    const hasPersonalFileNumber = category === "outgoing"
      ? Boolean(outgoingPersonalFileNumberInput.value.trim())
      : schoolAccount && category === "school_in" && Boolean(schoolOutgoingPersonalFileNumberInput.value.trim());
    const outgoingReferenceSkipped = outgoingForm && !referenceFile && hasPersonalFileNumber;
    if (outgoingForm && !outgoingReferenceSkipped && (!referenceFile || !/^[0-9]+$/.test(letterNumberInput.value.trim()))) {
      toast("Lengkapkan rujukan surat", "Isi No. Fail Rujukan dan masukkan Nombor Surat menggunakan digit.", "error");
      (!referenceFile ? manualMode ? manualReferenceInput : pedPickerStates.get(outgoingReferenceSelect).input : letterNumberInput).focus();
      return;
    }
    const referenceLetterNumber = category === "agency_in" && officeReferenceFileSelect.value
      ? officeReferenceLetterNumberInput
      : category === "school_in" && !schoolAccount && registryFileNumberSelect.value
        ? registryLetterNumberInput : null;
    if (referenceLetterNumber && !/^[0-9]+$/.test(referenceLetterNumber.value.trim())) {
      toast("Masukkan No. Surat", "Isi nombor surat selepas memilih nombor fail rujukan.", "error");
      referenceLetterNumber.focus();
      return;
    }
    const referenceNumber = outgoingReferenceSkipped ? null : outgoingForm
      ? `${referenceFile}${pedLetterNumberSeparator}${letterNumberInput.value.trim()}`
      : referenceInput.value.trim() || null;
    if (outgoingForm && referenceNumber && state.pedRecords.some(record =>
      record.id !== recordId && record.ownerId === workspaceOwnerId() && record.category === category
      && record.reference?.toLocaleLowerCase("ms-MY") === referenceNumber.toLocaleLowerCase("ms-MY"))) {
      toast("Nombor surat telah digunakan", "Pilih nombor surat lain untuk fail rujukan ini.", "error");
      letterNumberInput.focus();
      return;
    }
    let uploadedAttachmentPath = "";
    let attachmentCommitted = false;
    let attachmentPath = clearExistingAttachment ? null : existingRecord?.attachmentPath || null;
    const payload = {
      category,
      school_id: category === "school_in"
        ? schoolAccount ? pedOwnerId : officeAccount
          ? schoolNameManualInput.value.trim() ? null : assignedSchools.find(school => school.id === schoolNameSelect.value)?.id || existingRecord?.schoolId || null
          : null
        : category === "school_received" ? pedOwnerId : null,
      office_id: category === "school_in" ? schoolAccount ? schoolExternalRecipient ? null : assignedOffice?.id || null : officeAccount ? pedOwnerId : null
        : officeAccount && category === "outgoing" && outgoingRecipientType === "school" ? pedOwnerId : null,
      correspondence_date: data.correspondence_date,
      ...(schoolAccount && category === "school_in" ? { school_sent_date: schoolSentDateInput.value || null } : {}),
      reference_number: referenceNumber,
      correspondent,
      sender: category === "agency_in" || category === "school_received" ? correspondent : "",
      school_name: category === "school_in" ? correspondent : "",
      recipient: category === "outgoing" ? correspondent : schoolExternalRecipient ? partyInput.value.trim() : "",
      recipient_type: category === "outgoing" ? (officeAccount ? outgoingRecipientType : existingRecord?.recipientType || null)
        : schoolExternalRecipient ? "external" : null,
      ...(schoolExternalRecipient ? { school_external_outgoing: true } : {}),
      department_sectors: category === "agency_in" ? selectedValues("#pedDepartmentSectors") : [],
      assigned_officers: category === "agency_in" ? selectedValues("#pedAssignedOfficers") : [],
      school_sector: category === "school_in" && !schoolAccount ? document.querySelector("#pedSchoolSector").value
        : category === "school_received" ? existingRecord?.schoolSector || "" : "",
      assigned_to: category === "school_in" && !schoolAccount ? document.querySelector("#pedAssignedTo").value.trim()
        : category === "school_received" ? document.querySelector("#pedSchoolReceivedOfficer").value : "",
      office_reference_file: category === "agency_in" ? officeReferenceFileSelect.value : "",
      office_reference_letter_number: category === "agency_in" && officeReferenceFileSelect.value ? officeReferenceLetterNumberInput.value.trim() : "",
      office_personal_file_number: category === "agency_in" ? officePersonalFileNumberInput.value.trim()
        : category === "school_in" ? (schoolAccount ? schoolOutgoingPersonalFileNumberInput.value.trim() : schoolIncomingPersonalFileNumberInput.value.trim())
          : schoolAccount && category === "school_received" ? schoolReceivedPersonalFileNumberInput.value.trim()
            : category === "outgoing" ? outgoingPersonalFileNumberInput.value.trim() : undefined,
      registry_file_number: category === "school_in" && !schoolAccount ? registryFileNumberSelect.value
        : category === "school_received" ? document.querySelector("#pedSchoolReceivedFile").value.trim() : "",
      registry_file_letter_number: category === "school_in" && !schoolAccount && registryFileNumberSelect.value ? registryLetterNumberInput.value.trim() : "",
      origin_sector: category === "outgoing" ? document.querySelector("#pedOriginSector").value : "",
      delivery_methods: deliveryMethods,
      subject: document.querySelector("#pedSubject").value.trim().toUpperCase(),
      status: statusSelect.value,
      notes: category === "agency_in"
        ? document.querySelector("#pedAgencyNotes").value.trim()
        : category === "school_in" && !schoolAccount
          ? document.querySelector("#pedSchoolNotes").value.trim()
          : category === "school_received"
            ? document.querySelector("#pedSchoolReceivedNotes").value.trim()
            : category === "outgoing" ? document.querySelector("#pedOutgoingNotes").value.trim() : "",
      attachment_path: null
    };
    if (!payload.office_reference_letter_number) delete payload.office_reference_letter_number;
    if (!payload.office_personal_file_number) delete payload.office_personal_file_number;
    if (!payload.registry_file_letter_number) delete payload.registry_file_letter_number;
    const managesFileMovement = category === "agency_in" || (officeAccount && category === "school_in");
    const movementRecipient = managesFileMovement
      ? category === "agency_in" ? payload.assigned_officers[0] || "" : payload.assigned_to
      : "";
    const movementReference = managesFileMovement
      ? category === "agency_in" ? payload.office_reference_file : payload.registry_file_number
      : "";
    const previousMovementRecipient = managesFileMovement
      ? category === "agency_in" ? existingRecord?.assignedOfficers?.[0] || "" : existingRecord?.assignedTo || ""
      : "";
    const previousMovementReference = managesFileMovement
      ? category === "agency_in" ? existingRecord?.officeReferenceFile || "" : existingRecord?.registryFileNumber || ""
      : "";
    const movementAssignmentSelected = Boolean(movementRecipient);
    const movementFileReference = existingRecord && !movementAssignmentSelected
      ? previousMovementReference || movementReference
      : movementReference;
    const movementAssignmentChanged = movementAssignmentSelected
      && (!existingRecord || previousMovementRecipient !== movementRecipient
        || previousMovementReference !== movementReference);
    const normalizeFileReference = value => String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("ms-MY");
    const referencedMovementFile = movementFileReference
      ? state.files.find(file => normalizeFileReference(`${file.transaksi} (Jilid ${file.jilid})`) === normalizeFileReference(movementFileReference))
      : null;
    let movementReturnContext = null;
    if (existingRecord && !movementAssignmentSelected && referencedMovementFile) {
      try {
        movementReturnContext = await pedAssignmentReturnContext(referencedMovementFile, previousMovementRecipient);
      } catch (error) {
        toast("Log pergerakan tidak dapat dibaca", error.message, "error");
        return;
      }
    }
    const movementAssignmentCleared = Boolean(existingRecord && !movementAssignmentSelected
      && (previousMovementRecipient || movementReturnContext?.previousHolder));
    const assignedMovementFile = (movementAssignmentSelected || movementAssignmentCleared)
      ? referencedMovementFile
      : null;
    const movementTarget = movementAssignmentCleared ? movementReturnContext?.previousHolder || "" : movementRecipient;
    const movementReturnRequired = Boolean(movementAssignmentCleared && assignedMovementFile && movementTarget
      && normalizeRecipientName(assignedMovementFile.pemegangTerkini) !== normalizeRecipientName(movementTarget));
    if ((movementAssignmentChanged || movementAssignmentCleared) && !movementFileReference) {
      const referenceMessage = movementAssignmentCleared
        ? "No. Fail Rujukan diperlukan supaya fail boleh dipulangkan kepada pemegang sebelum ini."
        : "Pilih No. Fail Rujukan supaya pergerakan fail dapat direkodkan kepada pegawai.";
      toast("Pilih No. Fail Rujukan", referenceMessage, "error");
      pedPickerStates.get(category === "agency_in" ? officeReferenceFileSelect : registryFileNumberSelect).input.focus();
      return;
    }
    if (movementAssignmentCleared && !movementTarget) {
      toast("Pemegang sebelum ini tidak ditemui", "Log pergerakan asal tiada, jadi nama pegawai sebelumnya tidak dapat dipastikan. Rekod belum disimpan.", "error");
      return;
    }
    if ((movementAssignmentSelected || movementAssignmentCleared) && movementFileReference && !assignedMovementFile) {
      toast("Fail tidak ditemui", "Fail yang dipilih tidak sepadan dengan Daftar Fail Pejabat. Pilih semula No. Fail Rujukan.", "error");
      pedPickerStates.get(category === "agency_in" ? officeReferenceFileSelect : registryFileNumberSelect).input.focus();
      return;
    }
    setBusy(submitButton, true, "Menyimpan...");
    attachmentInput.disabled = true;
    clearAttachmentButton.disabled = true;
    try {
      if (schoolInboxEdit) {
        const savedRecipient = await rpc("ped_school_update_outgoing_recipient_reference", {
          p_correspondence_id: existingRecord.id,
          p_reference_file_number: schoolOwnReferenceFileNumber,
          p_reference_letter_number: schoolOwnLetterNumber,
          p_status: statusSelect.value
        });
        if (!savedRecipient?.correspondence_id || savedRecipient.correspondence_id !== existingRecord.id
          || savedRecipient.school_id !== workspaceOwnerId()) {
          throw new Error("Maklumat sekolah tidak dapat disahkan selepas disimpan. Muat semula halaman dan cuba lagi.");
        }
        state.pedRecipientRows = state.pedRecipientRows.map(item => item.correspondence_id === existingRecord.id
          && item.school_id === workspaceOwnerId() ? savedRecipient : item);
        state.pedRecords = state.pedRecords.map(item => item.id === existingRecord.id ? {
          ...item,
          schoolReferenceFileNumber: savedRecipient.school_reference_file_number || "",
          schoolReferenceLetterNumber: savedRecipient.school_reference_letter_number || "",
          schoolRecipientStatus: savedRecipient.status,
          schoolRecipientReceivedAt: savedRecipient.received_at,
          schoolRecipients: item.schoolRecipients.map(recipient => recipient.school_id === workspaceOwnerId() ? savedRecipient : recipient)
        } : item);
        closeModal(modal);
        render();
        toast("Maklumat sekolah disimpan", "No. Fail Rujukan sekolah, No. Surat dan status penerimaan telah dikemas kini.");
        return;
      }
      if (outgoingForm && selectedAttachment) {
        uploadedAttachmentPath = await uploadPedAttachment(selectedAttachment);
        attachmentPath = uploadedAttachmentPath;
      }
      payload.attachment_path = attachmentPath;
      const updatePayload = officeProcessingSchoolLetter
        ? {
          correspondence_date: payload.correspondence_date,
          status: payload.status, school_sector: payload.school_sector,
          assigned_to: payload.assigned_to, registry_file_number: payload.registry_file_number,
          ...(payload.registry_file_letter_number ? { registry_file_letter_number: payload.registry_file_letter_number } : {}),
          notes: payload.notes
        }
        : schoolAccount && category === "school_in" && recordId
          ? {
            correspondence_date: payload.correspondence_date, school_sent_date: payload.school_sent_date,
            reference_number: payload.reference_number,
            correspondent: payload.correspondent, school_name: payload.school_name,
            ...(schoolExternalRecipient ? { recipient: payload.recipient, recipient_type: payload.recipient_type, school_external_outgoing: true } : {}),
            subject: payload.subject, status: payload.status, attachment_path: payload.attachment_path
          }
          : payload;
      const rows = recordId
        ? await rest("ped_correspondence", "id=eq." + encodeURIComponent(recordId), {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(updatePayload)
        })
        : await rest("ped_correspondence", "", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ ...payload, owner_id: workspaceOwnerId() })
        });
      if (!rows?.[0]?.id) throw new Error("Rekod tidak disimpan. Akses mungkin ditolak atau rekod telah tiada.");
      const saved = mapPedRecord(rows[0]);
      if (uploadedAttachmentPath && saved.attachmentPath !== uploadedAttachmentPath) {
        throw new Error("Lampiran tidak disahkan oleh pelayan. Sila cuba lagi.");
      }
      attachmentCommitted = true;
      let recipientSyncError = null;
      let savedSchoolRecipients = existingRecord?.schoolRecipients || [];
      if (officeAccount && category === "outgoing") {
        try {
          savedSchoolRecipients = await rpc("sync_ped_outgoing_school_recipients", {
            p_correspondence_id: saved.id,
            p_school_ids: outgoingSchoolRecipientIds,
            p_recipient_names: outgoingSchoolRecipientNames
          });
          if (!Array.isArray(savedSchoolRecipients)) savedSchoolRecipients = [];
          state.pedRecipientRows = state.pedRecipientRows.filter(recipient => recipient.correspondence_id !== saved.id)
            .concat(savedSchoolRecipients);
        } catch (error) {
          recipientSyncError = error;
        }
      }
      const savedWithRecipients = { ...saved, schoolRecipients: savedSchoolRecipients };
      if (existingRecord?.attachmentPath && existingRecord.attachmentPath !== saved.attachmentPath) {
        await deletePedAttachment(existingRecord.attachmentPath).catch(error => console.warn("Lampiran lama PeD tidak dapat dipadam.", error));
      }
      state.pedRecords = recordId
        ? state.pedRecords.map(record => record.id === saved.id ? savedWithRecipients : record)
        : [savedWithRecipients, ...state.pedRecords];
      let movementError = null;
      let assignmentMovementRecorded = false;
      if (assignedMovementFile && (movementReturnRequired || (movementAssignmentSelected && (
        movementAssignmentChanged
        || normalizeRecipientName(assignedMovementFile.pemegangTerkini) !== normalizeRecipientName(movementRecipient)
      )))) {
        const movedAtIso = new Date().toISOString();
        try {
          const movementNote = `${movementAssignmentCleared ? "Pemulangan selepas penugasan PeD" : "Penugasan melalui PeD"}: ${saved.reference || saved.subject || "Surat PeD"}`;
          const movement = movementAssignmentCleared && movementReturnContext?.correctionMovement
            ? await correctMovement(movementReturnContext.correctionMovement, {
              from: movementReturnContext.correctionMovement.dari,
              to: movementTarget,
              movedAt: movementReturnContext.correctionMovement.tarikh,
              note: movementNote
            })
            : await moveFile(assignedMovementFile, {
              p_file_id: assignedMovementFile.id,
              p_to_holder: movementTarget,
              p_moved_at: movedAtIso,
              p_note: movementNote
            });
          Object.assign(assignedMovementFile, mapFile(movement.file));
          state.lastMovementDates.set(assignedMovementFile.id, movement.movement?.moved_at || movedAtIso);
          assignmentMovementRecorded = true;
        } catch (error) {
          movementError = error;
        }
      }
      closeModal(modal);
      render();
      if (recipientSyncError) {
        if (/column reference ["']office_id["'] is ambiguous/i.test(recipientSyncError.message || "")) {
          toast("Migrasi Supabase diperlukan", "Rekod surat telah disimpan. Jalankan migrasi 20261124100000_fix_ped_recipient_office_id_ambiguity.sql supaya pautan sekolah dapat dikemas kini.", "error");
        } else {
          toast("Surat disimpan, perkongsian sekolah gagal", `Rekod surat telah disimpan tetapi belum muncul kepada sekolah. Cuba kemas kini surat sekali lagi. ${recipientSyncError.message}`, "error");
        }
      } else if (movementError) {
        const failureMessage = movementAssignmentCleared
          ? `Surat telah disimpan tetapi fail belum dapat dipulangkan kepada ${movementTarget}. ${movementError.message}`
          : `Surat telah disimpan tetapi fail belum bergerak kepada ${movementRecipient}. ${movementError.message}`;
        toast("Rekod PeD disimpan, pergerakan gagal", failureMessage, "error");
      } else {
        const movementMessage = assignmentMovementRecorded
          ? movementAssignmentCleared
            ? ` Fail rujukan dipulangkan kepada ${movementTarget} dan log dikemas kini.`
            : ` Fail rujukan dipindahkan kepada ${movementRecipient}.`
          : movementAssignmentSelected && !movementReference
            ? " Pergerakan belum direkodkan kerana No. Fail Rujukan belum dipilih."
            : "";
        const trackingMessage = pedDeliveryTrackingText(saved) ? ` No. Tracking PeD: ${pedDeliveryTrackingText(saved)}.` : "";
        toast(recordId ? "Rekod dikemas kini" : "Rekod ditambah", (saved.reference || "Rekod tanpa nombor rujukan") + " telah disimpan dalam PeD." + movementMessage + trackingMessage);
      }
    } catch (error) {
      if (uploadedAttachmentPath && !attachmentCommitted) await deletePedAttachment(uploadedAttachmentPath).catch(() => {});
      if (/school_external_outgoing|ped_correspondence_insert/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261201090000_allow_school_external_outgoing_recipient.sql sebelum menghantar Surat Keluar kepada jabatan atau agensi lain.", "error");
      } else if (/(recipient_type.*(column|schema cache|does not exist)|(column|schema cache).*recipient_type|ped_correspondence_school_recipients.*(relation|table|schema cache|does not exist)|(relation|table|schema cache).*ped_correspondence_school_recipients|sync_ped_outgoing_school_recipients.*(function|schema cache|does not exist)|(function|schema cache).*sync_ped_outgoing_school_recipients)/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261123000000_add_ped_outgoing_recipient_type.sql, 20261123100000_add_ped_office_to_school_delivery.sql dan 20261123110000_repair_ped_school_delivery_links.sql mengikut turutan sebelum menyimpan Surat Keluar Pejabat.", "error");
      } else if (/ped_school_update_outgoing_recipient_reference|school_reference_file_number|school_reference_letter_number/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261130100000_add_school_incoming_reference_numbers.sql sebelum mengemas kini No. Fail Rujukan dan No. Surat sekolah.", "error");
      } else if (/office_personal_file_number/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261113030000_allow_office_personal_file_numbers.sql sebelum menyimpan No. Fail Peribadi.", "error");
      } else if (/office_reference_letter_number|registry_file_letter_number/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261105020000_add_ped_reference_letter_numbers.sql sebelum menyimpan nombor surat bagi fail rujukan.", "error");
      } else if (/school_sent_date/i.test(error.message || "")) {
        toast("Migrasi Supabase diperlukan", "Jalankan migrasi 20261207100000_add_school_outgoing_sent_date.sql sebelum menyimpan Tarikh Hantar Surat.", "error");
      } else if (/ped_correspondence_owner_category_reference_idx/i.test(error.message || "")) {
        toast("Surat ini telah direkodkan", "Surat dengan rujukan, No. Fail Rujukan dan No. Surat yang sama telah wujud. Semak No. Surat atau cari surat tersebut dalam senarai.", "error");
      } else {
        toast("Tidak berjaya", error.message, "error");
      }
    } finally {
      setBusy(submitButton, false);
      attachmentInput.disabled = !outgoingForm || referenceViewOnly;
      clearAttachmentButton.disabled = attachmentInput.disabled;
    }
  });

  // Tapisan lanjut: a collapsible panel under the main filter bar.
  const advancedToggle = document.querySelector("#pedAdvancedToggle");
  const advancedPanel = document.querySelector("#pedAdvancedFilters");
  const advancedCount = document.querySelector("#pedAdvancedCount");
  const updateAdvancedCount = () => {
    const active = advancedFilterCount(advancedFilters());
    advancedCount.textContent = String(active);
    advancedCount.classList.toggle("hidden", !active);
    advancedToggle.setAttribute("aria-label", active ? `Tapisan lanjut, ${active} tapisan aktif` : "Tapisan lanjut");
  };
  advancedToggle.addEventListener("click", () => {
    const open = advancedPanel.classList.contains("hidden");
    advancedPanel.classList.toggle("hidden", !open);
    advancedToggle.setAttribute("aria-expanded", String(open));
  });
  const applyAdvancedFilters = () => { updateAdvancedCount(); resetPages(); render(); };
  ["#pedFilterSectors", "#pedFilterOfficers", "#pedFilterSchools", "#pedFilterDeliveryMethods"].forEach(selector => {
    document.querySelector(selector).addEventListener("change", applyAdvancedFilters);
  });
  [advancedFileInput, advancedNotesInput].forEach(input => input.addEventListener("input", applyAdvancedFilters));

  // Shared presentation for the Sejarah and Surat Sekolah tables.
  const extraViewState = { view: "list", historyPage: 0, historyAscending: false, schoolPage: 0, schoolAscending: false, school: null, choicesSource: null };
  const isOutgoingCategory = category => category === "outgoing" || (schoolAccount && category === "school_in");
  const pedCategoryLabel = category => schoolAccount && category === "school_in" ? "Surat Keluar"
    : schoolAccount && category === "outgoing" ? "Surat daripada Pejabat"
      : category === "school_received" ? "Surat Masuk" : pedCategoryMeta[category].title;
  const pedPartyLabel = category => schoolAccount && category === "outgoing" ? "Daripada"
    : isOutgoingCategory(category) ? "Kepada" : category === "school_in" ? "Nama Sekolah" : "Daripada";
  const pedPartyName = record => schoolAccount && (record.category === "school_in" || record.category === "outgoing")
    ? record.category === "outgoing" ? record.schoolEdits?.correspondent ?? record.schoolOfficeName ?? assignedOffice?.name ?? "Pejabat"
      : record.recipientType === "external" ? record.recipient || "Jabatan/agensi luar"
        : record.officeId === assignedOffice?.id ? assignedOffice?.name || "Pejabat" : "Pejabat terdahulu"
    : record.correspondent;
  const pedReferenceText = record => {
    const parts = splitPedOutgoingReference(record.reference);
    return parts.letterNumber ? `${parts.fileReference} (${parts.letterNumber})` : parts.fileReference;
  };
  const byPedDate = ascending => (a, b) => {
    const compared = String(a.date || "").localeCompare(String(b.date || ""))
      || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    return ascending ? compared : -compared;
  };
  const pedEmptyRow = (title, message, colspan = 6) => create("tr", { className: "ped-empty-row" }, create("td", { colspan: String(colspan) },
    create("div", { className: "ped-empty-state" }, [
      createIcon("document"),
      create("strong", { text: title }),
      create("span", { text: message })
    ])
  ));
  const pedOverviewRow = (record, creatorName = null) => {
    const locked = schoolAccount && (record.category === "outgoing" || (record.category === "school_in"
      && (record.ownerId !== pedOwnerId || !["Dihantar", "Dihantar Semula", "Dikembalikan"].includes(record.status))));
    const reference = pedReferenceText(record);
    const trackingText = pedDeliveryTrackingText(record);
    const open = create("button", { className: "button secondary small", type: "button", "aria-label": `${locked ? "Lihat" : "Kemas kini"} ${reference || "surat"}`, text: locked ? "Lihat" : "Kemas kini" });
    open.addEventListener("click", () => openEditor(record.category, record));
    return create("tr", { className: trackingText ? "ped-row-has-tracking" : "" }, [
      create("td", { className: "ped-cell-date", "data-label": isOutgoingCategory(record.category) ? "Tarikh Surat" : "Tarikh Terima" }, [
        create("time", { datetime: record.date, text: formatDate(record.date) }),
        create("span", { className: `ped-category-chip ped-category-${record.category}`, text: pedCategoryLabel(record.category) })
      ]),
      create("td", { className: "ped-cell-reference", "data-label": "No. Fail Rujukan" }, create("strong", { className: "ped-reference", text: reference || "—" })),
      create("td", { className: "ped-cell-party", "data-label": pedPartyLabel(record.category) }, create("span", { className: "ped-party", text: pedPartyName(record) || "—" })),
      create("td", { className: "ped-cell-subject", "data-label": "Perkara" }, create("span", { className: "ped-subject", text: record.subject })),
      ...(creatorName !== null ? [create("td", { className: "ped-cell-creator", "data-label": "Ditambah oleh" }, create("span", { text: creatorName || "" }))] : []),
      create("td", { className: "ped-cell-status", "data-label": "Status" }, inlineStatus(record)),
      create("td", { className: "ped-cell-actions", "data-label": "Tindakan" }, [
        ...(trackingText ? [create("small", { className: "ped-action-tracking", text: `No. Tracking: ${trackingText}` })] : []),
        create("div", { className: "actions ped-row-actions" }, [open, attachmentAction(record)])
      ])
    ]);
  };
  const renderPagedRecords = ({ body, info, pager, records, page, emptyTitle, emptyMessage, localSearchActive = false, rowRenderer = pedOverviewRow, emptyColspan = 6 }) => {
    const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
    const current = Math.min(Math.max(page, 0), totalPages - 1);
    const start = current * pageSize;
    body.replaceChildren(...(records.length
      ? records.slice(start, start + pageSize).map(rowRenderer)
      : [pedFiltersActive() || localSearchActive ? pedEmptyRow("Tiada padanan ditemui", "Cuba carian lain atau kosongkan tapisan.", emptyColspan) : pedEmptyRow(emptyTitle, emptyMessage, emptyColspan)]));
    info.textContent = records.length
      ? `Paparan ${start + 1}–${Math.min(start + pageSize, records.length)} daripada ${records.length} · halaman ${current + 1}/${totalPages}`
      : "0 rekod";
    const [previous, next] = pager.querySelectorAll("button");
    previous.disabled = current === 0;
    next.disabled = current >= totalPages - 1;
    previous.parentElement.classList.toggle("hidden", totalPages <= 1);
    return current;
  };
  const setSortButton = (button, label, ascending) => {
    button.textContent = `${label} ${ascending ? "↑" : "↓"}`;
    button.closest("th").setAttribute("aria-sort", ascending ? "ascending" : "descending");
  };

  // Sejarah: every visible letter type in one date-ordered list.
  const historyRows = document.querySelector("#pedHistoryRows");
  const historySort = document.querySelector("#pedHistorySort");
  const historyCreatorHeading = document.querySelector("#pedHistoryCreatorHeading");
  const historyCreatorNames = new Map();
  const historyCreatorIds = new Set();
  let historyCreatorsLoading = false;
  historySort.closest("table").querySelectorAll("thead th").forEach(header => header.setAttribute("scope", "col"));
  historyCreatorHeading.classList.toggle("hidden", schoolAccount);
  if (schoolAccount) historyRows.querySelector("td")?.setAttribute("colspan", "6");
  if (schoolAccount) document.querySelector("#pedHistoryDescription").textContent = "Surat Masuk sekolah dan Surat Keluar kepada Pejabat dalam satu senarai mengikut tarikh.";
  const historyRecords = () => visiblePedRecords().filter(pedRecordMatcher()).filter(tableRecordMatcher("history")).sort(byPedDate(extraViewState.historyAscending));
  const renderHistory = () => {
    const records = historyRecords();
    document.querySelector("#pedHistoryCount").textContent = String(records.length);
    setSortButton(historySort, "Tarikh", extraViewState.historyAscending);
    extraViewState.historyPage = renderPagedRecords({
      body: historyRows, info: document.querySelector("#pedHistoryPageInfo"),
      pager: historyRows.closest(".ped-panel").querySelector(".ped-pagination"), records, page: extraViewState.historyPage,
      emptyTitle: "Belum ada rekod surat", emptyMessage: "Surat yang didaftarkan akan dipaparkan di sini.",
      localSearchActive: Boolean(tableSearchTerm("history")),
      emptyColspan: schoolAccount ? 6 : 7,
      rowRenderer: record => pedOverviewRow(record, schoolAccount ? null : historyCreatorNames.get(record.id) || "")
    });
    const missingCreatorIds = schoolAccount ? [] : records.map(record => record.id).filter(id => !historyCreatorIds.has(id));
    if (missingCreatorIds.length && !historyCreatorsLoading) {
      historyCreatorsLoading = true;
      Promise.all(Array.from({ length: Math.ceil(missingCreatorIds.length / 500) }, (_, index) =>
        rpc("ped_correspondence_creators", { p_correspondence_ids: missingCreatorIds.slice(index * 500, (index + 1) * 500) })
      )).then(results => results.flat().forEach(row => historyCreatorNames.set(row.correspondence_id, row.creator_name)))
        .catch(error => console.warn("Nama akaun pencipta surat tidak dapat dimuatkan.", error))
        .finally(() => { missingCreatorIds.forEach(id => historyCreatorIds.add(id)); historyCreatorsLoading = false; renderHistory(); });
    }
  };
  historySort.addEventListener("click", () => {
    extraViewState.historyAscending = !extraViewState.historyAscending;
    extraViewState.historyPage = 0;
    renderHistory();
  });
  document.querySelectorAll("[data-ped-history-page]").forEach(button => button.addEventListener("click", () => {
    extraViewState.historyPage += button.dataset.pedHistoryPage === "next" ? 1 : -1;
    renderHistory();
  }));

  // Surat Sekolah: a folder per school, opening every letter from or to it.
  const schoolGrid = document.querySelector("#pedSchoolGrid");
  const schoolDirectory = document.querySelector("#pedSchoolDirectory");
  const schoolDetail = document.querySelector("#pedSchoolDetail");
  const schoolRows = document.querySelector("#pedSchoolRows");
  const schoolSort = document.querySelector("#pedSchoolSort");
  const registeredSchoolIds = new Set(registeredSchools.map(school => school.id).filter(Boolean));
  const registeredSchoolNames = new Set(registeredSchools.map(school => normalizeRecipientName(school.name)).filter(Boolean));
  schoolSort.closest("table").querySelectorAll("thead th").forEach(header => header.setAttribute("scope", "col"));
  const schoolEntries = () => {
    const entries = new Map();
    const add = (name, id = null) => {
      const key = normalizeRecipientName(name);
      if (!key) return;
      const entry = entries.get(key);
      if (entry) entry.id ||= id;
      else entries.set(key, { id, name: String(name).trim().replace(/\s+/g, " ") });
    };
    if (officeAccount) assignedSchools.forEach(school => add(school.name, school.id));
    else pedFormOptions.schools.forEach(name => add(name));
    state.pedRecords.filter(record => record.category === "school_in").forEach(record => add(record.schoolName || record.correspondent, record.schoolId));
    state.pedRecords.filter(record => record.category === "outgoing" && record.recipientType === "school").forEach(record =>
      splitPedOutgoingRecipients(record.recipient || record.correspondent).forEach(name => add(name)));
    return [...entries.values()].sort((first, second) => first.name.localeCompare(second.name, "ms"));
  };
  const recordBelongsToSchool = (record, school) => record.category === "school_in"
    ? Boolean(school.id && record.schoolId === school.id) || normalizeRecipientName(record.schoolName || record.correspondent) === normalizeRecipientName(school.name)
    : record.category === "outgoing" && splitPedOutgoingRecipients(record.recipient || record.correspondent)
      .some(name => normalizeRecipientName(name) === normalizeRecipientName(school.name));
  const recordsForSchool = school => visiblePedRecords().filter(record => recordBelongsToSchool(record, school));
  const schoolCard = ({ school, matching, filtered }) => {
    const awaiting = matching.filter(record => record.category === "school_in" && ["Dihantar", "Dihantar Semula"].includes(record.status)).length;
    const verified = Boolean(school.id && registeredSchoolIds.has(school.id)) || registeredSchoolNames.has(normalizeRecipientName(school.name));
    const card = create("button", { className: "ped-school-card", type: "button", "aria-label": `${school.name}${verified ? ", sekolah berdaftar dalam MyFailPro" : ""}, ${matching.length} surat${awaiting ? `, ${awaiting} belum diterima` : ""}` }, [
      create("span", { className: "ped-school-card-icon", "aria-hidden": "true" }, createIcon("folder")),
      create("span", { className: "ped-school-card-copy" }, [
        create("span", { className: "ped-school-card-name" }, [
          create("strong", { text: school.name }),
          verified ? create("span", { className: "ped-school-verified", title: "Sekolah berdaftar dalam MyFailPro", "aria-label": "Sekolah berdaftar dalam MyFailPro" }, create("svg", { viewBox: "0 0 20 20", focusable: "false", "aria-hidden": "true" }, [
            create("circle", { cx: "10", cy: "10", r: "9", fill: "currentColor" }),
            create("path", { d: "m5.8 10.2 2.7 2.6 5.7-5.6", fill: "none", stroke: "white", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })
          ])) : null
        ]),
        create("span", { text: `${matching.length} surat${filtered ? " sepadan" : ""}` })
      ]),
      awaiting ? create("span", { className: "ped-school-card-badge", text: `${awaiting} belum diterima` }) : null
    ]);
    card.addEventListener("click", () => {
      extraViewState.school = school;
      extraViewState.schoolPage = 0;
      renderSchools();
      document.querySelector("#pedSchoolBack").focus();
    });
    return card;
  };
  const renderSchools = () => {
    const filtered = pedFiltersActive();
    const selected = extraViewState.school;
    schoolDirectory.classList.toggle("hidden", Boolean(selected));
    schoolDetail.classList.toggle("hidden", !selected);
    if (selected) {
      const schoolRecords = recordsForSchool(selected);
      if (user.role === "admin" && !schoolRecords.length) {
        extraViewState.school = null;
        renderSchools();
        return;
      }
      const records = schoolRecords.filter(pedRecordMatcher()).filter(tableRecordMatcher("school_detail")).sort(byPedDate(extraViewState.schoolAscending));
      document.querySelector("#pedSchoolDetailTitle").textContent = selected.name;
      document.querySelector("#pedSchoolDetailCount").textContent = String(records.length);
      setSortButton(schoolSort, "Tarikh", extraViewState.schoolAscending);
      extraViewState.schoolPage = renderPagedRecords({
        body: schoolRows, info: document.querySelector("#pedSchoolPageInfo"),
        pager: schoolDetail.querySelector(".ped-pagination"), records, page: extraViewState.schoolPage,
        emptyTitle: "Belum ada surat untuk sekolah ini", emptyMessage: "Surat masuk daripada sekolah dan surat keluar kepadanya akan dipaparkan di sini.",
        localSearchActive: Boolean(tableSearchTerm("school_detail"))
      });
      return;
    }
    const pedRecordMatches = pedRecordMatcher();
    const cards = schoolEntries()
      .map(school => ({ school, matching: recordsForSchool(school).filter(pedRecordMatches), filtered }))
      .filter(item => item.matching.length > 0 || (!filtered && user.role !== "admin"));
    document.querySelector("#pedSchoolDirectoryCount").textContent = String(cards.length);
    schoolGrid.replaceChildren(...(cards.length ? cards.map(schoolCard) : [create("div", { className: "ped-empty-state ped-school-empty" }, [
      create("strong", { text: filtered ? "Tiada sekolah sepadan" : "Belum ada sekolah" }),
      create("span", { text: filtered ? "Cuba carian lain atau kosongkan tapisan." : officeAccount ? "Admin sistem perlu menetapkan sekolah kepada Pejabat ini." : "Surat sekolah yang didaftarkan akan dipaparkan di sini." })
    ])]));
  };
  document.querySelector("#pedSchoolBack").addEventListener("click", () => {
    const previous = extraViewState.school;
    extraViewState.school = null;
    renderSchools();
    [...schoolGrid.querySelectorAll(".ped-school-card")].find(card => card.querySelector("strong")?.textContent === previous?.name)?.focus();
  });
  schoolSort.addEventListener("click", () => {
    extraViewState.schoolAscending = !extraViewState.schoolAscending;
    extraViewState.schoolPage = 0;
    renderSchools();
  });
  document.querySelectorAll("[data-ped-school-page]").forEach(button => button.addEventListener("click", () => {
    extraViewState.schoolPage += button.dataset.pedSchoolPage === "next" ? 1 : -1;
    renderSchools();
  }));

  // View tabs: Senarai Surat (the original tables), Sejarah and Surat Sekolah.
  const viewTabs = [...document.querySelectorAll("[data-ped-view]")];
  const viewPanels = { list: document.querySelector("#pedListView"), history: document.querySelector("#pedHistoryView"), schools: document.querySelector("#pedSchoolsView") };
  document.querySelector("#pedViewTabSchools").classList.toggle("hidden", schoolAccount);
  const mobileViewPicker = create("label", { className: "ped-mobile-view-picker" }, [
    create("span", { className: "sr-only", text: "Pilih paparan rekod" }),
    create("select", { className: "input", "aria-label": "Pilih paparan rekod" })
  ]);
  const mobileViewSelect = mobileViewPicker.querySelector("select");
  mobileViewSelect.replaceChildren(...viewTabs.filter(tab => !tab.classList.contains("hidden")).map(tab =>
    create("option", { value: tab.dataset.pedView, text: tab.textContent.trim() })
  ));
  document.querySelector(".ped-view-tabs")?.after(mobileViewPicker);
  const setPedView = (view, focusTab = false) => {
    extraViewState.view = view;
    mobileViewSelect.value = view;
    viewTabs.forEach(tab => {
      const selected = tab.dataset.pedView === view;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    });
    Object.entries(viewPanels).forEach(([name, panel]) => panel.classList.toggle("hidden", name !== view));
    renderPedExtraViews();
  };
  mobileViewSelect.addEventListener("change", () => setPedView(mobileViewSelect.value));
  viewTabs.forEach(tab => {
    tab.addEventListener("click", () => setPedView(tab.dataset.pedView));
    tab.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = viewTabs.filter(item => !item.classList.contains("hidden"));
      const index = tabs.indexOf(tab);
      const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      setPedView(tabs[nextIndex].dataset.pedView, true);
    });
  });
  function renderPedExtraViews() {
    if (extraViewState.choicesSource !== state.pedRecords) {
      extraViewState.choicesSource = state.pedRecords;
      refreshAdvancedChoices();
    }
    if (extraViewState.view === "history") renderHistory();
    if (extraViewState.view === "schools") renderSchools();
  }

  // Cetak PDF: log sheets for lists, a detail sheet for one letter.
  const ownName = user.role === "admin" ? "" : String(workspaceProfile.name || "").toLocaleUpperCase("ms-MY");
  const pedLogSection = (category, records, context = null) => {
    const title = category === "agency_in" ? "REKOD SURAT MASUK JABATAN DAN AGENSI"
      : category === "school_in"
        ? schoolAccount ? "REKOD SURAT KELUAR SEKOLAH" : "REKOD SURAT MASUK SEKOLAH"
        : category === "outgoing" ? "REKOD SURAT KELUAR" : "REKOD SURAT MASUK SEKOLAH";
    let section = { contextValue: ownName };
    if (category === "school_in" && !schoolAccount) {
      const schools = uniqueRecipientNames(records.map(record => record.schoolName || record.correspondent));
      if (schools.length === 1) section = { contextValue: schools[0].toLocaleUpperCase("ms-MY") };
    }
    return {
      ...section, ...(context || {}), title,
      counterpartLabel: isOutgoingCategory(category) ? "Kepada" : "Daripada",
      rows: records.map(record => ({ subject: record.subject, reference: pedReferenceText(record), counterpart: pedPartyName(record), date: record.date }))
    };
  };
  const printFileStamp = () => {
    const now = new Date();
    const pad = value => String(value).padStart(2, "0");
    return `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear()}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  };
  const runPrint = async (button, documentTitle, sheetsHtml) => {
    setBusy(button, true, "Menyediakan…");
    try { await printPedDocument(`${documentTitle} - ${printFileStamp()}`, sheetsHtml); }
    catch (error) { toast("PDF tidak dapat disediakan", error.message, "error"); }
    finally { setBusy(button, false); }
  };
  const printLogSections = (button, documentTitle, sections) => {
    const filledSections = sections.filter(section => section.rows.length);
    if (!filledSections.length) {
      toast("Tiada rekod untuk dicetak", "Tiada surat yang sepadan dengan carian dan tapisan semasa.", "error");
      return;
    }
    return runPrint(button, documentTitle, filledSections.map(pedLogSheetHtml).join(""));
  };
  document.querySelectorAll("[data-print-ped]").forEach(button => button.addEventListener("click", () => {
    const category = button.dataset.printPed;
    if (!activeCategories.includes(category)) return;
    const records = state.pedRecords.filter(record => record.category === category
      || (schoolAccount && category === "school_received" && record.category === "outgoing")).filter(pedRecordMatcher())
      .sort(byPedDate(tableState[category].dateAscending));
    printLogSections(button, `Rekod ${pedCategoryLabel(category)}`, [pedLogSection(category, records)]);
  }));
  document.querySelector("#pedHistoryPrint").addEventListener("click", event => {
    const records = historyRecords();
    printLogSections(event.currentTarget, "Rekod Sejarah Surat", activeCategories.map(category =>
      pedLogSection(category, records.filter(record => record.category === category))));
  });
  document.querySelector("#pedSchoolPrint").addEventListener("click", event => {
    const school = extraViewState.school;
    if (!school) return;
    const records = recordsForSchool(school).filter(pedRecordMatcher()).sort(byPedDate(extraViewState.schoolAscending));
    const context = { contextValue: school.name.toLocaleUpperCase("ms-MY") };
    printLogSections(event.currentTarget, `Rekod Surat ${school.name}`, ["school_in", "outgoing"].map(category =>
      pedLogSection(category, records.filter(record => record.category === category), context)));
  });
  const pedDetailFields = record => {
    const category = record.category;
    const fields = [
      ["Jenis Surat", pedCategoryLabel(category)],
      [isOutgoingCategory(category) ? "Tarikh Surat" : "Tarikh Terima", formatDate(record.date)],
      [isOutgoingCategory(category) ? "No. Fail Rujukan" : pedCategoryMeta[category].referenceLabel, pedReferenceText(record)],
      [pedPartyLabel(category), pedPartyName(record)]
    ];
    // Labels follow the letter form, including the No. Surat beside each reference file.
    if (category === "agency_in") fields.push(["Sektor", record.departmentSectors.join(", ")], ["Untuk Tindakan Pegawai", record.assignedOfficers.join(", ")],
      ["No. Fail Rujukan", record.officeReferenceFile], ["No. Fail Peribadi", record.officePersonalFileNumber],
      ["No. Surat", record.officeReferenceLetterNumber], ["Catatan PPD", record.notes]);
    if (category === "school_in" && schoolAccount) fields.push(["Nama Sekolah", record.schoolName || workspaceProfile.name],
      ["No. Fail Peribadi", record.officePersonalFileNumber]);
    if (category === "school_in" && !schoolAccount) fields.push(["Sektor", record.schoolSector], ["Untuk Tindakan / Nama Pegawai", record.assignedTo],
      ["No. Fail Rujukan", record.registryFileNumber], ["No. Fail Peribadi", record.officePersonalFileNumber],
      ["No. Surat", record.registryFileLetterNumber], ["Catatan PPD", record.notes]);
    if (category === "outgoing" && schoolAccount) fields.push(["No. Fail Rujukan Sekolah", record.schoolReferenceFileNumber],
      ["No. Surat Sekolah", record.schoolReferenceLetterNumber]);
    if (category === "outgoing") fields.push(["Jenis Penerima", record.recipientType === "school" ? "Sekolah" : record.recipientType === "external" ? "Agensi/Jabatan Luar" : ""],
      ...(!schoolAccount && record.schoolRecipients.length ? [["Penerimaan Sekolah", record.schoolRecipients.map(recipient => `${recipient.school_name}: ${recipient.status}`).join("; ")]] : []),
      ["Daripada Sektor", record.originSector], ["Kaedah Penghantaran Surat", record.deliveryMethods.join(", ")],
      ...(pedDeliveryTrackingText(record) ? [["No. Tracking PeD", pedDeliveryTrackingText(record)]] : []),
      ["No. Fail Peribadi", record.officePersonalFileNumber], ["Catatan", record.notes],
      ["Lampiran PDF / Gambar", record.attachmentPath ? "Dilampirkan dalam MyFailPro" : "Tiada"]);
    if (category === "school_in") fields.push(["Lampiran PDF / Gambar", record.attachmentPath ? "Dilampirkan dalam MyFailPro" : "Tiada"]);
    if (category === "school_received") fields.push(["Untuk Tindakan / Nama Pegawai", record.assignedTo],
      ["No. Fail Rujukan", record.registryFileNumber], ["No. Fail Peribadi", record.officePersonalFileNumber],
      ["Catatan Guru Besar/Pengetua", record.notes]);
    fields.push(["Tarikh Didaftarkan", formatDate(record.createdAt, true)]);
    return fields;
  };
  printRecordButton.addEventListener("click", () => {
    const record = state.pedRecords.find(item => item.id === form.elements.id.value);
    if (!record) return;
    runPrint(printRecordButton, `Butiran Surat ${pedReferenceText(record) || record.subject}`, pedDetailSheetHtml({
      category: pedCategoryLabel(record.category), status: recordStatus(record), subject: record.subject, fields: pedDetailFields(record)
    }));
  });

  render();
  if (pedLoadWarnings.length) {
    toast("Data PeD belum lengkap", pedLoadWarnings.join("; "), "error");
  }
}

async function initAdmin() {
  if (!await initShell(true)) return;
  markReady();
  await loadAgencies();
  const globalPasswordForm = document.querySelector("#globalPasswordResetForm");
  const globalPasswordUser = document.querySelector("#globalPasswordUser");
  const allUsers = await rest("profiles", "select=id,email,name,role,agency_type&order=name.asc");
  globalPasswordUser.replaceChildren(
    create("option", { value: "", text: "Pilih pengguna..." }),
    ...allUsers.map(user => {
      const role = user.role === "admin" ? "Admin utama" : `${user.agency_type || "Pengguna"}`;
      return create("option", {
        value: user.id,
        text: `${user.name || "Tanpa nama"} — ${user.email || "Tiada emel"} (${role})`,
        ...(user.id === currentUser.id ? { selected: "selected" } : {})
      });
    })
  );
  globalPasswordForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = globalPasswordForm.querySelector("button[type=submit]");
    const userId = globalPasswordForm.elements.user_id.value;
    const password = globalPasswordForm.elements.password.value;
    const selectedUser = allUsers.find(user => user.id === userId);
    if (!selectedUser) return toast("Pilih pengguna", "Pilih akaun yang kata laluannya hendak ditukar.", "error");
    if (userId === currentUser.id && !confirm("Anda akan menukar kata laluan akaun admin yang sedang digunakan. Teruskan?")) return;
    setBusy(submit, true, "Menukar...");
    try {
      await callAdminFunction("admin-reset-user-password", { id: userId, password });
      globalPasswordForm.reset();
      globalPasswordUser.value = currentUser.id;
      toast("Kata laluan ditukar", `Kata laluan ${selectedUser.name || selectedUser.email} telah ditukar.`);
    } catch (error) {
      toast("Tidak berjaya", error.message, "error");
    } finally { setBusy(submit, false); }
  });
  const form = document.querySelector("#agencyForm");
  const body = document.querySelector("#agencyRows");
  const agencyType = document.querySelector("#agencyType");
  const educationOfficeField = document.querySelector("#educationOfficeField");
  const educationOffice = document.querySelector("#educationOffice");
  const passwordModal = document.querySelector("#agencyPasswordResetModal");
  const schoolEmailModal = document.querySelector("#agencyEmailEditModal");
  const officeAccounts = () => state.agencies.filter(agency => String(agency.jenis).trim().toLocaleLowerCase("ms-MY") === "pejabat");
  const officeOptions = selectedId => [
    create("option", { value: "", text: "Pilih Pejabat" }),
    ...officeAccounts().map(office => create("option", { value: office.id, text: office.nama, ...(office.id === selectedId ? { selected: "selected" } : {}) }))
  ];
  const refreshEducationOffices = () => {
    const offices = officeAccounts();
    educationOffice.replaceChildren(create("option", { value: "", text: offices.length ? "Pilih Pejabat Pendidikan…" : "Tiada akaun Pejabat didaftarkan" }));
    offices.forEach(item => educationOffice.append(create("option", { value: item.id, text: item.nama })));
    const isSchool = agencyType.value === "Sekolah";
    educationOfficeField.classList.toggle("hidden", !isSchool);
    educationOffice.required = isSchool;
    if (!isSchool) educationOffice.value = "";
  };
  agencyType.addEventListener("change", refreshEducationOffices);
  const render = () => {
    body.replaceChildren();
    state.agencies.forEach(agency => {
      const isSchool = String(agency.jenis).trim().toLocaleLowerCase("ms-MY") === "sekolah";
      const assignedOfficeSelect = isSchool ? create("select", { className: "input", "aria-label": `Pejabat Pendidikan bagi ${agency.nama}` }, officeOptions(agency.pedOfficeId || agency.parentAgencyId)) : null;
      assignedOfficeSelect?.addEventListener("change", async () => {
        const selected = assignedOfficeSelect.value || null;
        assignedOfficeSelect.disabled = true;
        try {
          await rest("profiles", `id=eq.${encodeURIComponent(agency.id)}`, {
            method: "PATCH", body: JSON.stringify({ parent_agency_id: selected, ped_office_id: selected })
          });
          agency.pedOfficeId = selected;
          agency.parentAgencyId = selected;
          toast("Pejabat dikemas kini", `${agency.nama} dipautkan kepada ${officeAccounts().find(office => office.id === selected)?.nama || "tiada Pejabat"}.`);
        } catch (error) {
          assignedOfficeSelect.value = agency.pedOfficeId || agency.parentAgencyId || "";
          toast("Tidak berjaya", error.message, "error");
        } finally { assignedOfficeSelect.disabled = false; }
      });
      const remove = create("button", { className: "button danger small", type: "button", text: "Padam", onclick: async () => {
        if (!confirm(`Padam akaun ${agency.nama}?`)) return;
        setBusy(remove, true, "Memadam…");
        try {
          await callAdminFunction("admin-delete-user", { id: agency.id });
          state.agencies = state.agencies.filter(item => item.id !== agency.id);
          render();
          toast("Berjaya", "Akaun agensi telah dipadam.");
        } catch (error) {
          const linkedPedRecord = /ped_correspondence/i.test(error.message || "")
            && /foreign key|violates/i.test(error.message || "");
          toast("Tidak berjaya", linkedPedRecord
            ? "Akaun ini masih dipautkan kepada rekod PeD. Akaun dan rekod surat kekal. Semak rekod PeD sekolah yang berkaitan; padam rekod hanya jika memang tidak perlu disimpan, kemudian cuba lagi."
            : `${error.message} Pastikan agensi tidak mempunyai rekod fail.`, "error");
          setBusy(remove, false);
        }
      } });
      const resetPassword = create("button", { className: "button secondary small", type: "button", text: "Reset Kata Laluan", "aria-label": `Reset kata laluan ${agency.nama}`, onclick: () => {
        passwordModal.querySelector("#agencyPasswordResetDescription").textContent = `Tetapkan kata laluan baharu untuk ${agency.nama} (${agency.emel}).`;
        passwordModal.elements.password.value = "";
        passwordModal.onsubmit = async event => {
          event.preventDefault();
          const submit = passwordModal.querySelector("button[type=submit]");
          const password = passwordModal.elements.password.value;
          setBusy(submit, true, "Mereset…");
          try {
            await callAdminFunction("admin-reset-agency-password", { id: agency.id, password });
            closeModal(passwordModal);
            toast("Kata laluan direset", `Kata laluan akaun ${agency.nama} telah ditukar.`);
          } catch (error) { toast("Reset tidak berjaya", error.message, "error"); }
          finally { setBusy(submit, false); }
        };
        showModal("#agencyPasswordResetModal");
        passwordModal.elements.password.focus();
      } });
      const editSchoolEmail = isSchool ? create("button", { className: "button secondary small", type: "button", text: "Edit Emel", "aria-label": `Edit emel sekolah ${agency.nama}`, onclick: () => {
        schoolEmailModal.querySelector("#agencyEmailEditDescription").textContent = `Betulkan emel log masuk untuk ${agency.nama}.`;
        schoolEmailModal.elements.emel.value = agency.emel;
        schoolEmailModal.onsubmit = async event => {
          event.preventDefault();
          const submit = schoolEmailModal.querySelector("button[type=submit]");
          const email = schoolEmailModal.elements.emel.value.trim().toLowerCase();
          setBusy(submit, true, "Menyimpan…");
          try {
            const updated = await callAdminFunction("office-update-school-account", {
              id: agency.id, name: agency.nama, email
            });
            agency.emel = updated.email;
            closeModal(schoolEmailModal);
            render();
            toast("Emel dikemas kini", `Emel log masuk ${agency.nama} telah dikemas kini.`);
          } catch (error) {
            toast("Emel tidak dapat dikemas kini", error.message, "error");
          } finally { setBusy(submit, false); }
        };
        showModal("#agencyEmailEditModal");
        schoolEmailModal.elements.emel.focus();
      } }) : null;
      body.append(create("tr", {}, [
        create("td", { text: agency.emel }),
        create("td", { text: agency.jenis }),
        create("td", { text: agency.nama }),
        create("td", {}, assignedOfficeSelect || create("span", { text: "—" })),
        create("td", { text: "Supabase Auth" }),
        create("td", {}, create("div", { className: "agency-account-actions" }, [editSchoolEmail, resetPassword, remove].filter(Boolean)))
      ]));
    });
  };
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector("button[type=submit]");
    setBusy(button, true, "Mencipta…");
    try {
      await callAdminFunction("admin-create-user", { email: data.emel.trim().toLowerCase(), password: data.password, name: data.nama.trim(), agencyType: data.jenis, parentAgencyId: data.pejabat_pendidikan || null });
      await loadAgencies();
      form.reset();
      render();
      toast("Berjaya", "Pengguna agensi telah ditambah ke Supabase.");
    } catch (error) { toast("Tidak berjaya", error.message, "error"); }
    finally { setBusy(button, false); }
  });
  refreshEducationOffices();
  render();
}

function showFatal(error) {
  console.error(error);
  if (document.body.dataset.page === "jabatan-floor-plan") {
    document.body.classList.add("auth-ready");
    document.body.replaceChildren(create("main", { className: "floorplan-access-error", role: "alert" }, [
      create("span", { className: "eyebrow", text: "Akses Jabatan" }),
      create("strong", { text: "Pelan lantai tidak dapat disahkan" }),
      create("span", { text: "Muat semula halaman atau hubungi pentadbir sistem." })
    ]));
    return;
  }
  markReady();
  if (document.body.dataset.page === "login") toast("Supabase belum bersambung", error.message, "error");
  else {
    const main = document.querySelector("main");
    if (main) main.prepend(create("p", { className: "notice error", text: `Sistem tidak dapat memuatkan data: ${error.message}` }));
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  renderCachedShell();
  enableMobileTableLabels();
  initRevealAnimations();
  document.querySelectorAll(".modal").forEach(wireModal);
  try {
    await loadConfig();
    const page = document.body.dataset.page;
    await ({ login: initLogin, dashboard: initDashboard, "movement-log": initMovementLog, register: initRegister, settings: initSettings, ped: initPed, admin: initAdmin, "jabatan-floor-plan": initJabatanFloorPlan }[page] || (async () => {}))();
  } catch (error) { showFatal(error); }
});
