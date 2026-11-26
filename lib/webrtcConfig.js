/**
 * LocalPros · lib/webrtcConfig.js
 * ---------------------------------------------------------------------------
 * Builds the ICE server list served by GET /api/webrtc-config. TURN credentials
 * are read from the environment here — never rendered into EJS or logged.
 */

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {Array<{urls: string, username?: string, credential?: string}>}
 */
export function buildIceServers(env = process.env) {
  const servers = [];

  if (env.STUN_URL) {
    servers.push({ urls: env.STUN_URL });
  }

  if (env.TURN_URL) {
    servers.push({
      urls: env.TURN_URL,
      username: env.TURN_USERNAME || "",
      credential: env.TURN_CREDENTIAL || "",
    });
  }

  return servers;
}
