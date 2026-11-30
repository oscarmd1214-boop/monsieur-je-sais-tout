import { json, readBody, logAdmin } from "../../_shared.js";

export async function onRequestGet({ env }) {
  const rows = await env.DB.prepare(
    "SELECT id, admin_name, action, target, created_at FROM admin_log ORDER BY created_at DESC LIMIT 200"
  ).all();

  return json({ log: rows.results || [] });
}

export async function onRequestPost({ request, env, data }) {
  const body = await readBody(request);

  if (body?.action !== "clear") return json({ error: "Action inconnue." }, 400);

  await env.DB.prepare("DELETE FROM admin_log").run();
  await logAdmin(env, data.admin, "Journal vidé");

  return json({ success: true });
}
