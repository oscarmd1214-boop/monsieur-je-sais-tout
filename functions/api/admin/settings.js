import { json, readBody, getSettings, logAdmin } from "../../_shared.js";

export async function onRequestGet({ env }) {
  return json({ settings: await getSettings(env) });
}

export async function onRequestPost({ request, env, data }) {
  const body = await readBody(request);

  if (!body || typeof body !== "object") {
    return json({ error: "Requête invalide." }, 400);
  }

  const updates = {};

  if ("announcement" in body) {
    if (typeof body.announcement !== "string" || body.announcement.length > 500) {
      return json({ error: "L'annonce doit faire 500 caractères maximum." }, 400);
    }
    updates.announcement = body.announcement.trim();
  }

  if ("announcement_type" in body) {
    if (!["info", "success", "warning"].includes(body.announcement_type)) {
      return json({ error: "Type d'annonce invalide." }, 400);
    }
    updates.announcement_type = body.announcement_type;
  }

  if ("registrations_open" in body) {
    updates.registrations_open = body.registrations_open ? "1" : "0";
  }

  if ("featured_episode" in body) {
    if (typeof body.featured_episode !== "string" || body.featured_episode.length > 1000) {
      return json({ error: "Épisode invalide." }, 400);
    }
    updates.featured_episode = body.featured_episode;
  }

  const keys = Object.keys(updates);
  if (!keys.length) return json({ error: "Rien à enregistrer." }, 400);

  await env.DB.batch(keys.map((key) =>
    env.DB.prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).bind(key, updates[key])
  ));

  const labels = {
    announcement: "annonce",
    announcement_type: "type d'annonce",
    registrations_open: updates.registrations_open === "1" ? "inscriptions ouvertes" : "inscriptions fermées",
    featured_episode: "épisode mis en avant"
  };

  await logAdmin(env, data.admin, "Réglages modifiés", keys.map((key) => labels[key]).join(", "));

  return json({ success: true, settings: await getSettings(env) });
}
