import { json, getSettings } from "../_shared.js";

// Réglages publics du site (annonce, inscriptions, épisode mis en avant)
export async function onRequestGet({ env }) {
  try {
    const settings = await getSettings(env);

    return json({
      announcement: settings.announcement,
      announcementType: settings.announcement_type,
      registrationsOpen: settings.registrations_open === "1",
      featuredEpisode: settings.featured_episode
    });
  } catch (error) {
    console.error("Erreur /api/settings :", error);
    return json({
      announcement: "",
      announcementType: "info",
      registrationsOpen: true,
      featuredEpisode: ""
    });
  }
}
