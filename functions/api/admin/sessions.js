import { json, readBody, logAdmin } from "../../_shared.js";

export async function onRequestPost({ request, env, data }) {
  const body = await readBody(request);
  const admin = data.admin;

  if (body?.action === "purgeExpired") {
    const result = await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .bind(Date.now()).run();
    await logAdmin(env, admin, "Sessions expirées supprimées", `${result.meta?.changes || 0}`);
    return json({ success: true, removed: result.meta?.changes || 0 });
  }

  if (body?.action === "logoutEveryone") {
    const result = await env.DB.prepare("DELETE FROM sessions WHERE user_id != ?")
      .bind(admin.id).run();
    await logAdmin(env, admin, "Tout le monde a été déconnecté", `${result.meta?.changes || 0} session(s)`);
    return json({ success: true, removed: result.meta?.changes || 0 });
  }

  return json({ error: "Action inconnue." }, 400);
}
