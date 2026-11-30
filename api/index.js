import { handleApiRequest } from "../server/apiRouter.js";
import { initDatabase, getDbStatus } from "../server/db.js";

let initialized = false;

export default async function handler(req, res) {
  if (!initialized) {
    try {
      await initDatabase();
      const status = getDbStatus();
      if (status.isInitialized) {
        initialized = true;
      }
    } catch (err) {
      console.error("[Vercel DB Init Error]:", err);
    }
  }
  return handleApiRequest(req, res);
}
