/**
 * LocalPros · services/leadNotifier.js
 * ---------------------------------------------------------------------------
 * Real-time fan-out for a newly posted job.
 *
 * When a customer posts a job we look up every provider that is eligible to
 * see it (same rules as the dashboard feed: category match + inside radius or
 * explicitly requested) and push the rendered lead card to each provider's
 * personal socket room as `job:new`.
 *
 * This is deliberately best-effort: a Socket.IO/database hiccup must never fail
 * the customer's POST. Errors are logged and swallowed.
 */
import path from "path";
import { fileURLToPath } from "url";
import ejs from "ejs";
import { getRealtime, publishJobNew } from "../lib/realtime.js";
import { listEligibleProviderLeads } from "./providerService.js";
import { formatBudget } from "../config/mockData.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEAD_CARD = path.join(__dirname, "..", "views", "partials", "lead-card.ejs");

/** Render one lead card to HTML (the exact partial the server page uses). */
export function renderLeadCard(lead) {
  return ejs.renderFile(LEAD_CARD, { lead, formatBudget });
}

/**
 * Push `jobId` to every eligible provider's room. No-op when Socket.IO is not
 * mounted (tests) or nobody is eligible.
 *
 * @param {number} jobId
 * @param {import("pg").Pool} [client]
 */
export async function notifyNewLead(jobId, client) {
  if (!getRealtime()) return;

  let entries = [];
  try {
    entries = await listEligibleProviderLeads(jobId, client);
  } catch (error) {
    console.error("[leadNotifier] eligibility lookup failed:", error.message);
    return;
  }

  for (const entry of entries) {
    try {
      const html = await renderLeadCard(entry.lead);
      publishJobNew(entry.provider_id, {
        jobId: Number(jobId),
        leadId: entry.lead.id,
        html,
      });
    } catch (error) {
      console.error("[leadNotifier] render/emit failed:", error.message);
    }
  }
}
