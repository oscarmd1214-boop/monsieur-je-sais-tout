import { json, getSession } from "../../_shared.js";

// Protège toutes les routes /api/admin/* : session valide + compte admin.
export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "GET") {
    const origin = request.headers.get("Origin");

    if (origin && origin !== new URL(request.url).origin) {
      return json({ error: "Origine refusée." }, 403);
    }
  }

  const user = await getSession(request, env);

  if (!user) {
    return json({ error: "Connecte-toi d'abord." }, 401);
  }

  if (user.is_admin !== 1) {
    return json({ error: "Accès réservé aux administrateurs." }, 403);
  }

  context.data.admin = user;

  try {
    return await context.next();
  } catch (error) {
    console.error("Erreur admin :", error);
    return json({ error: "Erreur serveur dans l'administration." }, 500);
  }
}
