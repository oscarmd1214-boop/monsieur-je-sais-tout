import {
  json,
  readBody,
  hashPassword,
  randomBytes,
  toHex,
  logAdmin
} from "../../_shared.js";

// Liste de tous les comptes avec leurs statistiques
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");

  if (id) return userDetail(env, id);

  const users = await env.DB.prepare(
    `SELECT
       u.id, u.username, u.is_admin, u.banned, u.created_at, u.last_login_at,
       (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorites,
       (SELECT COUNT(*) FROM listening_history h WHERE h.user_id = u.id) AS listens,
       (SELECT MAX(listened_at) FROM listening_history h WHERE h.user_id = u.id) AS last_listen,
       (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions
     FROM users u
     ORDER BY u.created_at DESC`
  ).bind(Date.now()).all();

  return json({ users: users.results || [] });
}

async function userDetail(env, id) {
  const user = await env.DB.prepare(
    "SELECT id, username, is_admin, banned, created_at, last_login_at FROM users WHERE id = ?"
  ).bind(id).first();

  if (!user) return json({ error: "Compte introuvable." }, 404);

  const [favorites, history, sessions] = await env.DB.batch([
    env.DB.prepare(
      "SELECT episode_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC"
    ).bind(id),
    env.DB.prepare(
      "SELECT episode_id, listened_at FROM listening_history WHERE user_id = ? ORDER BY listened_at DESC LIMIT 100"
    ).bind(id),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?"
    ).bind(id, Date.now())
  ]);

  return json({
    user: {
      ...user,
      sessions: sessions.results?.[0]?.n || 0
    },
    favorites: favorites.results || [],
    history: history.results || []
  });
}

// Actions sur un compte
export async function onRequestPost({ request, env, data }) {
  const admin = data.admin;
  const body = await readBody(request);

  if (!body || typeof body.id !== "string" || typeof body.action !== "string") {
    return json({ error: "Requête invalide." }, 400);
  }

  const target = await env.DB.prepare(
    "SELECT id, username, is_admin, banned FROM users WHERE id = ?"
  ).bind(body.id).first();

  if (!target) return json({ error: "Compte introuvable." }, 404);

  const isSelf = target.id === admin.id;
  const db = env.DB;

  switch (body.action) {
    case "setAdmin": {
      const value = body.value === true;
      if (isSelf && !value) {
        return json({ error: "Tu ne peux pas retirer tes propres droits d'admin." }, 400);
      }
      await db.prepare("UPDATE users SET is_admin = ? WHERE id = ?")
        .bind(value ? 1 : 0, target.id).run();
      await logAdmin(env, admin, value ? "Droits admin donnés" : "Droits admin retirés", target.username);
      break;
    }

    case "ban": {
      const value = body.value === true;
      if (isSelf) {
        return json({ error: "Tu ne peux pas suspendre ton propre compte." }, 400);
      }
      await db.batch([
        db.prepare("UPDATE users SET banned = ? WHERE id = ?").bind(value ? 1 : 0, target.id),
        ...(value ? [db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target.id)] : [])
      ]);
      await logAdmin(env, admin, value ? "Compte suspendu" : "Compte réactivé", target.username);
      break;
    }

    case "logout": {
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target.id).run();
      await logAdmin(env, admin, "Sessions fermées", target.username);
      break;
    }

    case "resetPassword": {
      const password = body.value;
      if (typeof password !== "string" || password.length < 6 || password.length > 128) {
        return json({ error: "Le nouveau mot de passe doit faire entre 6 et 128 caractères." }, 400);
      }
      const salt = randomBytes(16);
      const hash = await hashPassword(password, salt);
      await db.batch([
        db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?")
          .bind(hash, toHex(salt), target.id),
        // Déconnecte les autres appareils (pas l'admin s'il change le sien)
        isSelf
          ? db.prepare("SELECT 1")
          : db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target.id)
      ]);
      await logAdmin(env, admin, "Mot de passe réinitialisé", target.username);
      break;
    }

    case "rename": {
      const username = typeof body.value === "string" ? body.value.trim().toLowerCase() : "";
      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        return json({ error: "Pseudo invalide (3 à 20 caractères : lettres, chiffres ou _)." }, 400);
      }
      const taken = await db.prepare("SELECT id FROM users WHERE username = ? AND id != ?")
        .bind(username, target.id).first();
      if (taken) return json({ error: "Ce pseudo est déjà utilisé." }, 409);
      await db.prepare("UPDATE users SET username = ? WHERE id = ?").bind(username, target.id).run();
      await logAdmin(env, admin, "Pseudo modifié", `${target.username} → ${username}`);
      break;
    }

    case "clearHistory": {
      await db.prepare("DELETE FROM listening_history WHERE user_id = ?").bind(target.id).run();
      await logAdmin(env, admin, "Historique effacé", target.username);
      break;
    }

    case "clearFavorites": {
      await db.prepare("DELETE FROM favorites WHERE user_id = ?").bind(target.id).run();
      await logAdmin(env, admin, "Favoris effacés", target.username);
      break;
    }

    case "delete": {
      if (isSelf) {
        return json({ error: "Tu ne peux pas supprimer ton propre compte." }, 400);
      }
      await db.batch([
        db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target.id),
        db.prepare("DELETE FROM favorites WHERE user_id = ?").bind(target.id),
        db.prepare("DELETE FROM listening_history WHERE user_id = ?").bind(target.id),
        db.prepare("DELETE FROM users WHERE id = ?").bind(target.id)
      ]);
      await logAdmin(env, admin, "Compte supprimé", target.username);
      break;
    }

    default:
      return json({ error: "Action inconnue." }, 400);
  }

  return json({ success: true });
}
