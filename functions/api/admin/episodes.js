import { json, readBody, logAdmin } from "../../_shared.js";

// Favoris par épisode (les écoutes viennent déjà de /api/episodes)
export async function onRequestGet({ env }) {
  const favorites = await env.DB.prepare(
    "SELECT episode_id, COUNT(*) AS n FROM favorites GROUP BY episode_id"
  ).all();

  return json({ favorites: favorites.results || [] });
}

export async function onRequestPost({ request, env, data }) {
  const body = await readBody(request);
  const admin = data.admin;

  if (!body || typeof body.action !== "string") {
    return json({ error: "Requête invalide." }, 400);
  }

  const episodeId = typeof body.episodeId === "string" ? body.episodeId : "";
  const title = typeof body.title === "string" ? body.title.slice(0, 150) : episodeId;

  switch (body.action) {
    case "resetPlays":
      if (!episodeId) return json({ error: "Épisode manquant." }, 400);
      await env.DB.prepare("DELETE FROM episode_plays WHERE episode_id = ?").bind(episodeId).run();
      await logAdmin(env, admin, "Écoutes remises à zéro", title);
      break;

    case "setPlays": {
      const plays = Number(body.value);
      if (!episodeId || !Number.isInteger(plays) || plays < 0 || plays > 100000000) {
        return json({ error: "Nombre d'écoutes invalide." }, 400);
      }
      await env.DB.prepare(
        `INSERT INTO episode_plays (episode_id, plays) VALUES (?, ?)
         ON CONFLICT(episode_id) DO UPDATE SET plays = excluded.plays`
      ).bind(episodeId, plays).run();
      await logAdmin(env, admin, `Écoutes fixées à ${plays}`, title);
      break;
    }

    case "resetAllPlays":
      await env.DB.prepare("DELETE FROM episode_plays").run();
      await logAdmin(env, admin, "Toutes les écoutes remises à zéro");
      break;

    default:
      return json({ error: "Action inconnue." }, 400);
  }

  return json({ success: true });
}
