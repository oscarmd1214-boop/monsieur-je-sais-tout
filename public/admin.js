// Page d'administration — Monsieur Je sais tout
const $ = (id) => document.getElementById(id);
const DAY = 86400000;

let me = null;
let episodes = [];
let episodeTitles = new Map();
let users = [];
let episodeFavorites = new Map();
let settings = {};
const loaded = new Set();

/* ---------- Outils ---------- */

async function api(path, options = {}) {
  let response;

  try {
    response = await fetch("/api" + path, {
      credentials: "same-origin",
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers }
    });
  } catch {
    throw new Error("Impossible de contacter le serveur.");
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    throw new Error(`Réponse serveur invalide (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const error = new Error(data.error || `Erreur HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }

  return data;
}

const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[c]);
}

const nf = new Intl.NumberFormat("fr-FR");
const num = (n) => nf.format(n || 0);

function date(ts, withTime = false) {
  if (!ts) return "—";
  const d = new Date(typeof ts === "number" ? ts : ts);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", withTime
    ? { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short", year: "numeric" });
}

function ago(ts) {
  if (!ts) return "jamais";
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 31) return `il y a ${d} j`;
  return date(ts);
}

const title = (id) => episodeTitles.get(id) || "Épisode retiré du flux";

let toastTimer;
function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.className = "toast" + (isError ? " error" : "");
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

function confirmBox(titleText, text, yesLabel = "Confirmer", danger = false) {
  return new Promise((resolve) => {
    const dialog = $("confirmDialog");
    $("confirmTitle").textContent = titleText;
    $("confirmText").textContent = text;
    $("confirmYes").textContent = yesLabel;
    $("confirmYes").style.background = danger ? "var(--danger)" : "";
    dialog.returnValue = "no";
    dialog.showModal();
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
  });
}

function promptBox({ heading, label, type = "text", value = "", min = 0, validate }) {
  return new Promise((resolve) => {
    const dialog = $("promptDialog");
    const input = $("promptInput");
    $("promptTitle").textContent = heading;
    $("promptLabel").textContent = label;
    $("promptError").textContent = "";
    input.type = type;
    input.value = value;
    input.minLength = min;
    let result = null;

    const submit = (event) => {
      event.preventDefault();
      const error = validate ? validate(input.value) : "";
      if (error) {
        $("promptError").textContent = error;
        return;
      }
      result = input.value;
      dialog.close();
    };

    $("promptForm").onsubmit = submit;
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
    input.focus();
  });
}

document.querySelectorAll("[data-close]").forEach((button) =>
  button.addEventListener("click", () => button.closest("dialog").close())
);

async function run(button, action, success) {
  if (button) button.disabled = true;
  try {
    const result = await action();
    if (success) toast(typeof success === "function" ? success(result) : success);
    return result;
  } catch (error) {
    toast(error.message, true);
    return null;
  } finally {
    if (button) button.disabled = false;
  }
}

/* ---------- Accès ---------- */

async function checkAccess() {
  try {
    const data = await api("/me");
    me = data.user;
  } catch {
    me = null;
  }

  if (!me) return showGate("Connecte-toi avec un compte administrateur.");
  if (!me.isAdmin) return showGate(`Le compte « ${me.username} » n'est pas administrateur.`);

  $("gate").hidden = true;
  $("app").hidden = false;
  $("adminName").textContent = `Connecté : ${me.username}`;
  $("logoutButton").hidden = false;

  await loadEpisodes();
  openTab(location.hash.slice(1) || "dashboard");
}

function showGate(message) {
  $("app").hidden = true;
  $("gate").hidden = false;
  $("gateMessage").textContent = message;
  $("logoutButton").hidden = !me;
  $("adminName").textContent = me ? `Connecté : ${me.username}` : "";
}

$("gateForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("gateError").textContent = "";
  const button = event.submitter;
  button.disabled = true;

  try {
    await post("/auth/login", {
      username: $("gateUser").value.trim(),
      password: $("gatePass").value
    });
    $("gatePass").value = "";
    await checkAccess();
  } catch (error) {
    $("gateError").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$("logoutButton").addEventListener("click", async () => {
  try { await post("/auth/logout", {}); } catch { /* ignore */ }
  me = null;
  loaded.clear();
  showGate("Tu es déconnecté.");
});

function handleAuthError(error) {
  if (error.status === 401 || error.status === 403) {
    me = null;
    showGate(error.message);
    return true;
  }
  return false;
}

/* ---------- Onglets ---------- */

const loaders = {
  dashboard: loadDashboard,
  users: loadUsers,
  episodes: loadEpisodePanel,
  settings: loadSettings,
  log: loadLog
};

function openTab(name, force = false) {
  if (!loaders[name]) name = "dashboard";

  document.querySelectorAll("[role=tab]").forEach((tab) =>
    tab.setAttribute("aria-selected", String(tab.dataset.tab === name))
  );
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });

  history.replaceState(null, "", "#" + name);

  if (force || !loaded.has(name)) {
    loaded.add(name);
    loaders[name]().catch((error) => {
      loaded.delete(name);
      if (!handleAuthError(error)) toast(error.message, true);
    });
  }
}

document.querySelectorAll("[role=tab]").forEach((tab) =>
  tab.addEventListener("click", () => openTab(tab.dataset.tab, true))
);

window.addEventListener("hashchange", () => {
  if (me && me.isAdmin) openTab(location.hash.slice(1));
});

/* ---------- Épisodes (flux RSS) ---------- */

async function loadEpisodes() {
  try {
    const data = await api("/episodes");
    episodes = data.episodes || [];
  } catch (error) {
    episodes = [];
    toast("Flux RSS indisponible : " + error.message, true);
  }
  episodeTitles = new Map(episodes.map((episode) => [episode.id, episode.title]));
}

/* ---------- Tableau de bord ---------- */

async function loadDashboard() {
  const data = await api("/admin/stats");
  const t = data.totals;

  const kpis = [
    [t.users, "Comptes", `+${num(t.newUsers7)} cette semaine · +${num(t.newUsers30)} en 30 j`],
    [t.connectedUsers, "Membres connectés", "session active en ce moment"],
    [t.activeListeners7, "Auditeurs actifs", "membres ayant écouté en 7 j"],
    [t.plays, "Écoutes lancées", "tous visiteurs confondus"],
    [t.favorites, "Favoris", "tous comptes confondus"],
    [episodes.length, "Épisodes", "dans le flux RSS"],
    [t.admins, "Administrateurs", ""],
    [t.banned, "Comptes suspendus", ""]
  ];

  $("kpis").innerHTML = kpis.map(([value, label, sub]) => `
    <div class="kpi">
      <span class="value">${num(value)}</span>
      <span class="label">${esc(label)}</span>
      ${sub ? `<span class="sub">${esc(sub)}</span>` : ""}
    </div>`).join("");

  $("usersCountTab").textContent = num(t.users);

  drawDailyChart($("signupChart"), data.signupsByDay, "nouveau compte", "nouveaux comptes");
  drawDailyChart($("listenChart"), data.listensByDay, "écoute", "écoutes");

  rankBars($("topPlays"), data.topPlays.map((row) => [title(row.episode_id), row.plays]), "écoute");
  rankBars($("topFavorites"), data.topFavorites.map((row) => [title(row.episode_id), row.n]), "favori");

  $("recentActivity").innerHTML = data.recentActivity.length
    ? data.recentActivity.map((row) => `
        <li><span><strong>${esc(row.username)}</strong> a écouté ${esc(title(row.episode_id))}</span>
        <span class="when">${esc(ago(row.listened_at))}</span></li>`).join("")
    : `<li class="empty">Aucune écoute enregistrée pour l'instant.</li>`;

  $("recentSignups").innerHTML = data.recentSignups.length
    ? data.recentSignups.map((row) => `
        <li><span>${esc(row.username)}</span><span class="when">${esc(ago(row.created_at))}</span></li>`).join("")
    : `<li class="empty">Aucun compte.</li>`;
}

function plural(n, one, many) {
  return `${num(n)} ${n > 1 ? many : one}`;
}

// Histogramme d'une seule série sur 30 jours, avec infobulle au survol
function drawDailyChart(container, rows, one, many) {
  const today = Math.floor(Date.now() / DAY);
  const byDay = new Map(rows.map((row) => [row.day, row.n]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const day = today - 29 + i;
    return { day, n: byDay.get(day) || 0 };
  });
  const total = days.reduce((sum, d) => sum + d.n, 0);

  if (!total) {
    container.innerHTML = `<p class="chart-empty">Rien sur les 30 derniers jours.</p>`;
    return;
  }

  const W = 600, H = 180, left = 28, bottom = 22, top = 8;
  const max = Math.max(...days.map((d) => d.n));
  const niceMax = max <= 4 ? max : Math.ceil(max / 4) * 4;
  const plotH = H - bottom - top;
  const step = (W - left) / days.length;
  const barW = Math.max(step - 2, 2);
  const y = (v) => top + plotH - (v / niceMax) * plotH;

  const ticks = niceMax <= 4
    ? Array.from({ length: niceMax + 1 }, (_, i) => i)
    : [0, niceMax / 4, niceMax / 2, (niceMax * 3) / 4, niceMax];

  const grid = ticks.map((v) => `
    <line class="grid" x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"></line>
    <text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");

  const label = (day) => new Date(day * DAY).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

  const bars = days.map((d, i) => {
    const x = left + i * step + 1;
    const h = Math.max(top + plotH - y(d.n), d.n ? 2 : 0);
    const r = Math.min(4, barW / 2, h);
    const yTop = top + plotH - h;
    // Coins arrondis en haut seulement, ancrés sur la ligne de base
    const path = h ? `M${x},${top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${top + plotH} Z` : "";
    return `<g>
      <rect class="hit" x="${left + i * step}" y="${top}" width="${step}" height="${plotH}"
        data-tip="${esc(label(d.day))} : ${esc(plural(d.n, one, many))}"></rect>
      ${path ? `<path class="bar" d="${path}"></path>` : ""}
    </g>`;
  }).join("");

  const xLabels = [0, 10, 20, 29].map((i) =>
    `<text x="${left + i * step + step / 2}" y="${H - 4}" text-anchor="middle">${esc(label(days[i].day))}</text>`
  ).join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(plural(total, one, many))} sur 30 jours">
      ${grid}${bars}${xLabels}
    </svg>
    <p class="chart-total">Total : ${esc(plural(total, one, many))}</p>`;
}

// Infobulle partagée des graphiques
document.addEventListener("pointermove", (event) => {
  const tip = $("chartTip");
  const target = event.target.closest?.("[data-tip]");
  if (!target) {
    tip.hidden = true;
    return;
  }
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  const x = Math.min(event.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${event.clientY - 38}px`;
});

function rankBars(container, items, unit) {
  if (!items.length) {
    container.innerHTML = `<p class="chart-empty">Pas encore de données.</p>`;
    return;
  }
  const max = Math.max(...items.map(([, n]) => n), 1);
  container.innerHTML = items.map(([name, n]) => `
    <div class="hbar" data-tip="${esc(name)} : ${esc(plural(n, unit, unit + "s"))}">
      <div class="hbar-top"><span>${esc(name)}</span><span>${num(n)}</span></div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${(n / max) * 100}%"></div></div>
    </div>`).join("");
}

$("refreshDashboard").addEventListener("click", async () => {
  await loadEpisodes();
  openTab("dashboard", true);
});

/* ---------- Utilisateurs ---------- */

async function loadUsers() {
  const data = await api("/admin/users");
  users = data.users || [];
  $("usersCountTab").textContent = num(users.length);
  renderUsers();
}

function filteredUsers() {
  const q = $("userSearch").value.trim().toLowerCase();
  const filter = $("userFilter").value;
  const sort = $("userSort").value;

  const list = users.filter((u) => {
    if (q && !u.username.toLowerCase().includes(q)) return false;
    if (filter === "admins") return u.is_admin === 1;
    if (filter === "banned") return u.banned === 1;
    if (filter === "online") return u.sessions > 0;
    if (filter === "inactive") return u.listens === 0;
    return true;
  });

  const sorters = {
    created: (a, b) => b.created_at - a.created_at,
    name: (a, b) => a.username.localeCompare(b.username),
    listens: (a, b) => b.listens - a.listens,
    favorites: (a, b) => b.favorites - a.favorites,
    login: (a, b) => (b.last_login_at || 0) - (a.last_login_at || 0)
  };

  return list.sort(sorters[sort]);
}

function statusTags(u) {
  const tags = [];
  if (u.is_admin === 1) tags.push(`<span class="tag admin">Admin</span>`);
  if (u.banned === 1) tags.push(`<span class="tag banned">Suspendu</span>`);
  if (u.sessions > 0 && u.banned !== 1) tags.push(`<span class="tag online">Connecté</span>`);
  if (!tags.length) tags.push(`<span class="tag">Membre</span>`);
  return tags.join(" ");
}

function renderUsers() {
  const list = filteredUsers();
  $("usersEmpty").hidden = list.length > 0;
  $("usersTable").innerHTML = list.map((u) => `
    <tr>
      <td><button class="user-link" data-user="${esc(u.id)}">${esc(u.username)}</button>${u.id === me.id ? ' <span class="muted small">(toi)</span>' : ""}</td>
      <td>${statusTags(u)}</td>
      <td>${esc(date(u.created_at))}</td>
      <td>${esc(ago(u.last_login_at))}</td>
      <td class="num">${num(u.listens)}</td>
      <td class="num">${num(u.favorites)}</td>
      <td class="num">${num(u.sessions)}</td>
      <td class="actions-cell"><button data-user="${esc(u.id)}">Gérer</button></td>
    </tr>`).join("");
}

["userSearch", "userFilter", "userSort"].forEach((id) =>
  $(id).addEventListener("input", renderUsers)
);

$("usersTable").addEventListener("click", (event) => {
  const button = event.target.closest("[data-user]");
  if (button) openUser(button.dataset.user);
});

let currentUserId = null;

async function openUser(id) {
  currentUserId = id;
  let data;
  try {
    data = await api("/admin/users?id=" + encodeURIComponent(id));
  } catch (error) {
    if (!handleAuthError(error)) toast(error.message, true);
    return;
  }

  const u = data.user;
  const self = u.id === me.id;

  $("udName").innerHTML = `${esc(u.username)} ${statusTags(u)}`;
  $("udMeta").innerHTML = `
    <span>Inscrit le ${esc(date(u.created_at, true))}</span>
    <span>Dernière connexion : ${esc(ago(u.last_login_at))}</span>
    <span>${plural(u.sessions, "session active", "sessions actives")}</span>`;

  const actions = [
    ["rename", "✏️ Renommer"],
    ["resetPassword", "🔑 Nouveau mot de passe"],
    ["logout", "🚪 Déconnecter"],
    ["setAdmin", u.is_admin === 1 ? "⬇ Retirer admin" : "⭐ Rendre admin", self && u.is_admin === 1],
    ["ban", u.banned === 1 ? "✅ Réactiver" : "⛔ Suspendre", self],
    ["clearFavorites", "Effacer favoris"],
    ["clearHistory", "Effacer historique"],
    ["delete", "🗑 Supprimer le compte", self]
  ];

  $("udActions").innerHTML = actions.map(([action, label, disabled]) => `
    <button data-action="${action}" ${disabled ? "disabled title=\"Impossible sur ton propre compte\"" : ""}
      class="${["delete", "ban", "clearHistory", "clearFavorites"].includes(action) ? "danger" : ""}">${label}</button>`).join("");

  $("udFavorites").innerHTML = data.favorites.length
    ? data.favorites.map((f) => `<li><span>${esc(title(f.episode_id))}</span><span class="when">${esc(ago(f.created_at))}</span></li>`).join("")
    : `<li class="empty">Aucun favori.</li>`;

  $("udHistory").innerHTML = data.history.length
    ? data.history.map((h) => `<li><span>${esc(title(h.episode_id))}</span><span class="when">${esc(ago(h.listened_at))}</span></li>`).join("")
    : `<li class="empty">Aucune écoute.</li>`;

  $("udActions").dataset.admin = String(u.is_admin);
  $("udActions").dataset.banned = String(u.banned);
  $("udActions").dataset.name = u.username;

  if (!$("userDialog").open) $("userDialog").showModal();
}

$("udActions").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;

  const action = button.dataset.action;
  const box = $("udActions");
  const name = box.dataset.name;
  const id = currentUserId;
  let value;

  if (action === "rename") {
    value = await promptBox({
      heading: `Renommer ${name}`,
      label: "Nouveau pseudo",
      value: name,
      validate: (v) => /^[a-z0-9_]{3,20}$/i.test(v.trim()) ? "" : "3 à 20 caractères : lettres, chiffres ou _."
    });
    if (value === null) return;
  }

  if (action === "resetPassword") {
    value = await promptBox({
      heading: `Nouveau mot de passe pour ${name}`,
      label: "Mot de passe (6 caractères minimum)",
      type: "text",
      min: 6,
      validate: (v) => v.length >= 6 ? "" : "6 caractères minimum."
    });
    if (value === null) return;
  }

  if (action === "setAdmin") {
    value = box.dataset.admin !== "1";
    const ok = await confirmBox(
      value ? "Donner les droits admin ?" : "Retirer les droits admin ?",
      value ? `${name} aura accès à toute cette page d'administration.` : `${name} redeviendra un membre normal.`
    );
    if (!ok) return;
  }

  if (action === "ban") {
    value = box.dataset.banned !== "1";
    if (value && !(await confirmBox("Suspendre ce compte ?", `${name} sera déconnecté et ne pourra plus se connecter.`, "Suspendre", true))) return;
  }

  const confirmations = {
    logout: ["Déconnecter ce membre ?", `Toutes les sessions de ${name} seront fermées.`, "Déconnecter"],
    clearFavorites: ["Effacer les favoris ?", `Tous les favoris de ${name} seront supprimés.`, "Effacer"],
    clearHistory: ["Effacer l'historique ?", `Tout l'historique d'écoute de ${name} sera supprimé.`, "Effacer"],
    delete: ["Supprimer définitivement ?", `Le compte ${name}, ses favoris et son historique seront supprimés. C'est irréversible.`, "Supprimer"]
  };

  if (confirmations[action]) {
    const [t, text, yes] = confirmations[action];
    if (!(await confirmBox(t, text, yes, action !== "logout"))) return;
  }

  const result = await run(button, () => post("/admin/users", { id, action, value }), "C'est fait ✔");
  if (!result) return;

  if (action === "delete") {
    $("userDialog").close();
  } else {
    await openUser(id);
  }

  if (action === "rename" && id === me.id) me.username = value.trim().toLowerCase();
  await loadUsers();
  loaded.delete("dashboard");
  loaded.delete("log");
});

$("exportUsers").addEventListener("click", () => {
  const head = ["pseudo", "admin", "suspendu", "inscrit_le", "derniere_connexion", "ecoutes", "favoris", "sessions_actives"];
  const iso = (ts) => ts ? new Date(ts).toISOString() : "";
  const lines = filteredUsers().map((u) => [
    u.username, u.is_admin ? "oui" : "non", u.banned ? "oui" : "non",
    iso(u.created_at), iso(u.last_login_at), u.listens, u.favorites, u.sessions
  ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"));

  const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `utilisateurs-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
});

/* ---------- Épisodes ---------- */

async function loadEpisodePanel() {
  const [, favData, settingsData] = await Promise.all([
    loadEpisodes(),
    api("/admin/episodes"),
    api("/admin/settings")
  ]);
  settings = settingsData.settings;
  episodeFavorites = new Map(favData.favorites.map((row) => [row.episode_id, row.n]));
  renderEpisodes();
}

function renderEpisodes() {
  const q = $("episodeSearch").value.trim().toLowerCase();
  const sort = $("episodeSort").value;
  const fav = (e) => episodeFavorites.get(e.id) || 0;

  const sorters = {
    date: (a, b) => new Date(b.date) - new Date(a.date),
    plays: (a, b) => b.plays - a.plays,
    favorites: (a, b) => fav(b) - fav(a),
    title: (a, b) => a.title.localeCompare(b.title)
  };

  const list = episodes
    .filter((e) => !q || e.title.toLowerCase().includes(q))
    .sort(sorters[sort]);

  $("episodesTable").innerHTML = list.length ? list.map((e) => `
    <tr>
      <td class="title" title="${esc(e.title)}">${settings.featured_episode === e.id ? "⭐ " : ""}${esc(e.title)}</td>
      <td>${esc(date(e.date))}</td>
      <td>${esc(e.duration || "—")}</td>
      <td class="num">${num(e.plays)}</td>
      <td class="num">${num(fav(e))}</td>
      <td class="actions-cell">
        <button data-ep="feature" data-id="${esc(e.id)}">${settings.featured_episode === e.id ? "Retirer la une" : "Mettre en avant"}</button>
        <button data-ep="setPlays" data-id="${esc(e.id)}">Modifier</button>
        <button data-ep="resetPlays" data-id="${esc(e.id)}" class="danger">Remettre à 0</button>
        <a class="navlink" href="${esc(e.audio)}" target="_blank" rel="noopener">▶</a>
      </td>
    </tr>`).join("") : `<tr><td colspan="6" class="muted">Aucun épisode.</td></tr>`;
}

["episodeSearch", "episodeSort"].forEach((id) => $(id).addEventListener("input", renderEpisodes));

$("episodesTable").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-ep]");
  if (!button) return;
  const id = button.dataset.id;
  const episode = episodes.find((e) => e.id === id);
  if (!episode) return;

  if (button.dataset.ep === "feature") {
    const value = settings.featured_episode === id ? "" : id;
    const result = await run(button, () => post("/admin/settings", { featured_episode: value }),
      value ? "Épisode mis en avant sur l'accueil" : "Mise en avant retirée");
    if (result) settings = result.settings;
  }

  if (button.dataset.ep === "resetPlays") {
    if (!(await confirmBox("Remettre à zéro ?", `Les écoutes de « ${episode.title} » repasseront à 0.`, "Remettre à 0", true))) return;
    if (!(await run(button, () => post("/admin/episodes", { action: "resetPlays", episodeId: id, title: episode.title }), "Écoutes remises à zéro"))) return;
  }

  if (button.dataset.ep === "setPlays") {
    const value = await promptBox({
      heading: "Nombre d'écoutes",
      label: episode.title,
      type: "number",
      value: String(episode.plays || 0),
      validate: (v) => /^\d+$/.test(v) ? "" : "Entre un nombre entier positif."
    });
    if (value === null) return;
    if (!(await run(button, () => post("/admin/episodes", { action: "setPlays", episodeId: id, title: episode.title, value: Number(value) }), "Écoutes modifiées"))) return;
  }

  await loadEpisodePanel();
  loaded.delete("dashboard");
  loaded.delete("log");
  loaded.delete("settings");
});

$("resetAllPlays").addEventListener("click", async (event) => {
  if (!(await confirmBox("Tout remettre à zéro ?", "Le compteur d'écoutes de TOUS les épisodes repassera à 0. C'est irréversible.", "Tout remettre à 0", true))) return;
  if (await run(event.currentTarget, () => post("/admin/episodes", { action: "resetAllPlays" }), "Toutes les écoutes sont à zéro")) {
    await loadEpisodePanel();
    loaded.delete("dashboard");
    loaded.delete("log");
  }
});

/* ---------- Réglages ---------- */

async function loadSettings() {
  const [settingsData, stats] = await Promise.all([api("/admin/settings"), api("/admin/stats")]);
  settings = settingsData.settings;

  $("announcementText").value = settings.announcement;
  $("announcementType").value = settings.announcement_type;
  $("registrationsOpen").checked = settings.registrations_open === "1";
  updatePreview();

  $("featuredEpisode").innerHTML = `<option value="">Aucun</option>` + episodes.map((e) =>
    `<option value="${esc(e.id)}" ${e.id === settings.featured_episode ? "selected" : ""}>${esc(e.title)}</option>`
  ).join("");

  $("sessionInfo").textContent =
    `${plural(stats.totals.connectedUsers, "membre connecté", "membres connectés")} · ${plural(stats.totals.expiredSessions, "session expirée", "sessions expirées")} à nettoyer.`;
}

function updatePreview() {
  const text = $("announcementText").value.trim();
  const preview = $("announcementPreview");
  $("announcementCount").textContent = `${$("announcementText").value.length} / 500`;
  preview.hidden = !text;
  preview.className = "announcement " + $("announcementType").value;
  preview.textContent = text;
}

$("announcementText").addEventListener("input", updatePreview);
$("announcementType").addEventListener("input", updatePreview);

$("announcementForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = await run(event.submitter, () => post("/admin/settings", {
    announcement: $("announcementText").value,
    announcement_type: $("announcementType").value
  }), $("announcementText").value.trim() ? "Annonce publiée sur le site" : "Annonce retirée");
  if (result) {
    settings = result.settings;
    loaded.delete("log");
  }
});

$("registrationsOpen").addEventListener("change", async (event) => {
  const open = event.target.checked;
  const result = await run(null, () => post("/admin/settings", { registrations_open: open }),
    open ? "Inscriptions ouvertes" : "Inscriptions fermées");
  if (result) {
    settings = result.settings;
    loaded.delete("log");
  } else {
    event.target.checked = !open;
  }
});

$("saveFeatured").addEventListener("click", async (event) => {
  const result = await run(event.currentTarget, () => post("/admin/settings", { featured_episode: $("featuredEpisode").value }),
    $("featuredEpisode").value ? "Épisode mis en avant sur l'accueil" : "Mise en avant retirée");
  if (result) {
    settings = result.settings;
    loaded.delete("episodes");
    loaded.delete("log");
  }
});

$("purgeSessions").addEventListener("click", async (event) => {
  const result = await run(event.currentTarget, () => post("/admin/sessions", { action: "purgeExpired" }),
    (r) => `${plural(r.removed, "session supprimée", "sessions supprimées")}`);
  if (result) openTab("settings", true);
});

$("logoutEveryone").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (!(await confirmBox("Déconnecter tout le monde ?", "Tous les membres (sauf toi) devront se reconnecter.", "Déconnecter", true))) return;
  const result = await run(button, () => post("/admin/sessions", { action: "logoutEveryone" }),
    (r) => `${plural(r.removed, "session fermée", "sessions fermées")}`);
  if (result) openTab("settings", true);
});

$("myPasswordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if ($("myPassword").value !== $("myPassword2").value) {
    toast("Les deux mots de passe ne correspondent pas.", true);
    return;
  }
  const result = await run(event.submitter, () => post("/admin/users", {
    id: me.id, action: "resetPassword", value: $("myPassword").value
  }), "Mot de passe changé ✔");
  if (result) event.target.reset();
});

/* ---------- Journal ---------- */

async function loadLog() {
  const data = await api("/admin/log");
  $("logEmpty").hidden = data.log.length > 0;
  $("logTable").innerHTML = data.log.map((row) => `
    <tr>
      <td>${esc(date(row.created_at, true))}</td>
      <td>${esc(row.admin_name)}</td>
      <td>${esc(row.action)}</td>
      <td class="title">${esc(row.target || "—")}</td>
    </tr>`).join("");
}

$("clearLog").addEventListener("click", async (event) => {
  if (!(await confirmBox("Vider le journal ?", "Tout l'historique des actions admin sera effacé.", "Vider", true))) return;
  if (await run(event.currentTarget, () => post("/admin/log", { action: "clear" }), "Journal vidé")) openTab("log", true);
});

checkAccess();
