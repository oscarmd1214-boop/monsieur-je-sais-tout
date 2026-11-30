import { json } from "../../_shared.js";

const DAY = 86400000;

export async function onRequestGet({ env }) {
  const now = Date.now();
  const d7 = now - 7 * DAY;
  const d30 = now - 30 * DAY;
  const db = env.DB;
  const count = (sql, ...args) => db.prepare(sql).bind(...args);

  const results = await db.batch([
    count("SELECT COUNT(*) AS n FROM users"),
    count("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1"),
    count("SELECT COUNT(*) AS n FROM users WHERE banned = 1"),
    count("SELECT COUNT(*) AS n FROM users WHERE created_at > ?", d7),
    count("SELECT COUNT(*) AS n FROM users WHERE created_at > ?", d30),
    count("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires_at > ?", now),
    count("SELECT COUNT(*) AS n FROM favorites"),
    count("SELECT COALESCE(SUM(plays), 0) AS n FROM episode_plays"),
    count("SELECT COUNT(DISTINCT user_id) AS n FROM listening_history WHERE listened_at > ?", d7),
    count("SELECT COUNT(*) AS n FROM sessions WHERE expires_at <= ?", now),
    count(
      "SELECT CAST(created_at / 86400000 AS INTEGER) AS day, COUNT(*) AS n FROM users WHERE created_at > ? GROUP BY day",
      now - 30 * DAY
    ),
    count(
      "SELECT CAST(listened_at / 86400000 AS INTEGER) AS day, COUNT(*) AS n FROM listening_history WHERE listened_at > ? GROUP BY day",
      now - 30 * DAY
    ),
    count("SELECT episode_id, plays FROM episode_plays ORDER BY plays DESC LIMIT 10"),
    count("SELECT episode_id, COUNT(*) AS n FROM favorites GROUP BY episode_id ORDER BY n DESC LIMIT 10"),
    count(
      `SELECT users.username, listening_history.episode_id, listening_history.listened_at
       FROM listening_history JOIN users ON users.id = listening_history.user_id
       ORDER BY listening_history.listened_at DESC LIMIT 15`
    ),
    count("SELECT username, created_at FROM users ORDER BY created_at DESC LIMIT 8")
  ]);

  const n = (index) => results[index].results?.[0]?.n || 0;
  const rows = (index) => results[index].results || [];

  return json({
    totals: {
      users: n(0),
      admins: n(1),
      banned: n(2),
      newUsers7: n(3),
      newUsers30: n(4),
      connectedUsers: n(5),
      favorites: n(6),
      plays: n(7),
      activeListeners7: n(8),
      expiredSessions: n(9)
    },
    signupsByDay: rows(10),
    listensByDay: rows(11),
    topPlays: rows(12),
    topFavorites: rows(13),
    recentActivity: rows(14),
    recentSignups: rows(15)
  });
}
