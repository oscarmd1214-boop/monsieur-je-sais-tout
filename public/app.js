
const API = "/api";

let episodes = [];
let currentUser = null;
let favorites = new Set();
let authMode = "login";
let siteSettings = {
  announcement: "",
  announcementType: "info",
  registrationsOpen: true,
  featuredEpisode: ""
};

const $ = (id) => document.getElementById(id);

// API avec gestion détaillée des erreurs
async function api(path, options = {}) {
  let response;

  try {
    response = await fetch(API + path, {
      credentials: "same-origin",
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers
      }
    });
  } catch (error) {
    console.error("Erreur réseau :", error);
    throw new Error("Impossible de contacter le serveur.");
  }

  const text = await response.text();
  let data = {};

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    console.error("Réponse serveur non JSON :", text);
    throw new Error(
      `Réponse serveur invalide (HTTP ${response.status}).`
    );
  }

  if (!response.ok) {
    console.error("Erreur API :", response.status, data);
    throw new Error(
      data.error || `Erreur serveur HTTP ${response.status}.`
    );
  }

  return data;
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function episodeCard(episode) {
  const isFavorite = favorites.has(episode.id);

  return `
    <article class="episode-card">
      <img
        src="${escapeHTML(episode.image || "")}"
        alt=""
        loading="lazy"
        onerror="this.style.visibility='hidden'"
      >
      <div class="episode-content">
        <h3>${escapeHTML(episode.title)}</h3>
        <div class="episode-date">
          ${escapeHTML(formatDate(episode.date))}
        </div>
        <p>${escapeHTML(episode.description || "Aucune description.")}</p>
        <div class="episode-actions">
          <button data-play="${escapeHTML(episode.id)}">▶ Écouter</button>
          <button data-favorite="${escapeHTML(episode.id)}">
            ${isFavorite ? "♥" : "♡"} Favori
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderEpisodes(list = episodes) {
  $("episodes").innerHTML = list.length
    ? list.map(episodeCard).join("")
    : "<p>Aucun épisode trouvé.</p>";

  $("episodeCount").textContent =
    `${list.length} épisode${list.length > 1 ? "s" : ""}`;
}

function renderFavorites() {
  if (episodes.length) renderFeatured();

  const list = episodes.filter((episode) =>
    favorites.has(episode.id)
  );

  $("favorites").innerHTML = currentUser
    ? (list.length
      ? list.map(episodeCard).join("")
      : "<p>Tu n'as pas encore de favoris.</p>")
    : "<p>Connecte-toi pour retrouver tes favoris.</p>";
}

function renderRanking() {
  const sorted = episodes
    .filter((episode) => episode.plays > 0)
    .sort((a, b) => b.plays - a.plays);

  $("ranking").innerHTML = sorted.length
    ? sorted.slice(0, 5).map((episode, index) => `
      <article class="episode-card">
        <div class="episode-content">
          <p class="eyebrow">N° ${index + 1}</p>
          <h3>${escapeHTML(episode.title)}</h3>
          <p>${episode.plays} écoute${episode.plays > 1 ? "s" : ""}</p>
          <div class="episode-actions">
            <button data-play="${escapeHTML(episode.id)}">
              ▶ Écouter
            </button>
          </div>
        </div>
      </article>
    `).join("")
    : "<p>Pas encore d'écoute : lance un épisode pour démarrer le classement !</p>";
}

async function loadSettings() {
  try {
    siteSettings = { ...siteSettings, ...(await api("/settings")) };
  } catch (error) {
    console.error("Réglages :", error);
  }

  const banner = $("announcement");
  banner.hidden = !siteSettings.announcement;
  banner.className =
    `announcement site-announcement ${siteSettings.announcementType || "info"}`;
  banner.textContent = siteSettings.announcement || "";
}

function renderFeatured() {
  const episode = episodes.find(
    (item) => item.id === siteSettings.featuredEpisode
  );
  const box = $("featured");

  if (!episode) {
    box.hidden = true;
    return;
  }

  const isFavorite = favorites.has(episode.id);

  box.hidden = false;
  box.innerHTML = `
    <img src="${escapeHTML(episode.image || "")}" alt="" onerror="this.style.visibility='hidden'">
    <div>
      <p class="eyebrow">À LA UNE</p>
      <h2>${escapeHTML(episode.title)}</h2>
      <p>${escapeHTML(episode.description || "")}</p>
      <div class="episode-actions">
        <button data-play="${escapeHTML(episode.id)}">▶ Écouter</button>
        <button data-favorite="${escapeHTML(episode.id)}">
          ${isFavorite ? "♥" : "♡"} Favori
        </button>
      </div>
    </div>
  `;
}

async function loadEpisodes() {
  $("episodes").innerHTML = "<p>Chargement des épisodes…</p>";

  try {
    const data = await api("/episodes");

    episodes = data.episodes || [];

    renderEpisodes();
    renderFavorites();
    renderRanking();
    renderFeatured();
  } catch (error) {
    $("episodes").innerHTML =
      `<p>Impossible de charger les épisodes : ${escapeHTML(error.message)}</p>`;
  }
}

async function loadMe() {
  try {
    const data = await api("/me");

    currentUser = data.user || null;
    favorites = new Set(data.favorites || []);
  } catch (error) {
    console.error("Chargement du compte :", error);

    currentUser = null;
    favorites = new Set();
  }

  updateAccount();
  renderFavorites();
  renderEpisodes();
}

function updateAccount() {
  $("loginButton").hidden = Boolean(currentUser);
  $("registerButton").hidden =
    Boolean(currentUser) || !siteSettings.registrationsOpen;
  $("adminLink").hidden = !(currentUser && currentUser.isAdmin);
  $("logoutButton").hidden = !currentUser;
  $("accountPanel").hidden = !currentUser;

  if (currentUser) {
    $("accountTitle").textContent =
      `Bienvenue, ${currentUser.username} !`;

    $("accountMessage").textContent =
      "Tes favoris sont associés à ton compte.";
  }
}

function openAuth(mode) {
  authMode = mode;

  $("authTitle").textContent =
    mode === "login" ? "Connexion" : "Créer un compte";

  $("authEyebrow").textContent =
    mode === "login" ? "TON ESPACE" : "INSCRIPTION";

  $("authSubmit").textContent =
    mode === "login" ? "Se connecter" : "Créer mon compte";

  $("authError").textContent = "";
  $("password").value = "";

  $("password").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  // 10 caractères minimum seulement pour créer un compte
  $("password").minLength = mode === "login" ? 1 : 10;

  $("authDialog").showModal();
}

async function submitAuth(event) {
  event.preventDefault();

  $("authError").textContent = "";
  $("authSubmit").disabled = true;
  $("authSubmit").textContent = "Chargement…";

  try {
    const data = await api(
      authMode === "login" ? "/auth/login" : "/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          username: $("username").value.trim(),
          password: $("password").value
        })
      }
    );

    currentUser = data.user;
    favorites = new Set(data.favorites || []);

    $("authDialog").close();
    $("authForm").reset();

    updateAccount();
    renderFavorites();
    renderEpisodes();

  } catch (error) {
    console.error("Erreur authentification :", error);
    $("authError").textContent = error.message;

  } finally {
    $("authSubmit").disabled = false;
    $("authSubmit").textContent =
      authMode === "login" ? "Se connecter" : "Créer mon compte";
  }
}

async function logout() {
  try {
    await api("/auth/logout", { method: "POST" });
  } catch (error) {
    alert(error.message);
  }

  currentUser = null;
  favorites = new Set();

  updateAccount();
  renderFavorites();
  renderEpisodes();
}

async function playEpisode(id) {
  const episode = episodes.find((item) => item.id === id);

  if (!episode || !episode.audio) return;

  $("player").hidden = false;
  $("playerTitle").textContent = episode.title;
  $("playerStatus").textContent = "Chargement…";

  const audio = $("audioPlayer");
  audio.src = episode.audio;

  try {
    await audio.play();

    $("playerStatus").textContent = "Lecture en cours";
  } catch (error) {
    console.error("Erreur lecture :", error);

    $("playerStatus").textContent = "Lecture impossible pour le moment.";
    return;
  }

  // Un souci d'enregistrement ne doit pas gêner l'écoute.
  try {
    await api("/episodes", {
      method: "POST",
      body: JSON.stringify({ episodeId: id })
    });

    const data = await api("/episodes");

    episodes = data.episodes || [];

    renderRanking();

  } catch (error) {
    console.error("Écoute non enregistrée :", error);
  }
}

async function toggleFavorite(id) {
  if (!currentUser) {
    openAuth("login");
    return;
  }

  const wasFavorite = favorites.has(id);

  try {
    await api("/favorites", {
      method: "POST",
      body: JSON.stringify({
        episodeId: id,
        favorite: !wasFavorite
      })
    });

    if (wasFavorite) {
      favorites.delete(id);
    } else {
      favorites.add(id);
    }

    renderEpisodes();
    renderFavorites();

  } catch (error) {
    alert(error.message);
  }
}

$("episodes").addEventListener("click", handleEpisodeClick);
$("favorites").addEventListener("click", handleEpisodeClick);
$("ranking").addEventListener("click", handleEpisodeClick);
$("featured").addEventListener("click", handleEpisodeClick);

function handleEpisodeClick(event) {
  const playButton = event.target.closest("[data-play]");
  const favoriteButton = event.target.closest("[data-favorite]");

  if (playButton) {
    playEpisode(playButton.dataset.play);
  }

  if (favoriteButton) {
    toggleFavorite(favoriteButton.dataset.favorite);
  }
}

$("searchInput").addEventListener("input", (event) => {
  const query = event.target.value.toLowerCase().trim();

  const filtered = episodes.filter((episode) =>
    `${episode.title} ${episode.description}`
      .toLowerCase()
      .includes(query)
  );

  renderEpisodes(filtered);
});

$("loginButton").addEventListener("click", () => openAuth("login"));
$("registerButton").addEventListener("click", () => openAuth("register"));
$("logoutButton").addEventListener("click", logout);
$("authForm").addEventListener("submit", submitAuth);
$("closeDialog").addEventListener("click", () =>
  $("authDialog").close()
);

$("audioPlayer").addEventListener("play", () => {
  $("playerStatus").textContent = "Lecture en cours";
});

$("audioPlayer").addEventListener("pause", () => {
  $("playerStatus").textContent = "En pause";
});

$("audioPlayer").addEventListener("ended", () => {
  $("playerStatus").textContent = "Épisode terminé";
});

async function start() {
  await loadSettings();
  await loadMe();
  await loadEpisodes();
}

start();
