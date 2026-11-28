// @ts-check
// Homelab addition: GET /refresh-lineup re-reads the channel lineup from the
// Tablo in-process (same work as pressing 'l' in the console) so a Homepage
// bookmark can act as a "refresh channels" button. LAN only.
const fs = require('fs');
const path = require('path');

const { CONST } = require('./Constants');
const { makeLineup, lineupCount } = require('./Device');
const Logger = require('./Logger');

/** Minimum time between refreshes; also stops double-clicks and link prefetch. */
const COOLDOWN_MS = 5 * 60 * 1000;

let running = false;
let lastRun = 0;

function mtime() {
    try {
        // resolved lazily: CONST.DIR_NAME is only final after CONST.init()
        return fs.statSync(path.join(CONST.DIR_NAME, "lineup.json")).mtimeMs;
    } catch {
        return 0;
    }
}

/**
 * @param {number} status
 * @param {string} title
 * @param {string} body
 */
function page(status, title, body) {
    const color = status == 200 ? "#2e7d32" : status == 429 ? "#b26a00" : "#c62828";
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tablo refresh</title><style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5}
h1{font-size:1.3rem;color:${color}}code{background:#8882;padding:.1rem .3rem;border-radius:4px}</style></head>
<body><h1>${title}</h1>${body}</body></html>`;
}

/**
 * Send an HTML page, or plain text when called with ?text=1 (refresh-tablo script).
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {number} status
 * @param {string} title
 * @param {string} body
 */
function reply(req, res, status, title, body) {
    if (req.query.text) {
        const text = body.replace(/<\/p>/g, "\n").replace(/<[^>]*>/g, "")
            .replace(/&rsaquo;/g, ">").replace(/&rarr;/g, "->").replace(/&amp;/g, "&")
            .split("\n").map(l => l.trim()).filter(l => l).join("\n");
        res.status(status).type("text/plain").send(`${title}\n${text}\n`);
    } else {
        res.status(status).send(page(status, title, body));
    }
}

const PLEX_STEP = `<p>Next, in Plex: <b>Settings &rsaquo; Live TV &amp; DVR &rsaquo; Tablo 4th Gen Proxy &rsaquo; Scan Channels</b>.</p>`;

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function _refresh_lineup(req, res) {
    const now = Date.now();

    if (running) {
        reply(req, res, 429, "Already refreshing", "<p>A refresh is in progress. Reload this page in a minute.</p>");
        return;
    }

    if (now - lastRun < COOLDOWN_MS) {
        const wait = Math.ceil((COOLDOWN_MS - (now - lastRun)) / 60000);
        reply(req, res, 429, "Refreshed recently",
            `<p>The channels were refreshed less than 5 minutes ago (${lineupCount()} channels). Try again in about ${wait} min.</p>${PLEX_STEP}`);
        return;
    }

    running = true;
    lastRun = now;
    const before = lineupCount();
    const oldMtime = mtime();

    try {
        Logger.info(`Lineup refresh requested by ${(req.ip || "").replace(/::ffff:/, "")}`);

        await makeLineup();

        if (mtime() <= oldMtime) {
            // makeLineup logs and swallows its own errors; an unwritten file is the failure signal.
            // Allow an immediate retry after a failure.
            lastRun = 0;
            reply(req, res, 502, "Refresh failed",
                `<p>The Tablo did not return a new channel list. Check <code>docker logs tablo2plex</code>.</p>
<p>If the log mentions login or credentials, log in again on the homelab: <code>cd ~/tablo2plex</code> then <code>docker compose run --rm -it tablo2plex</code>.</p>`);
            return;
        }

        const after = lineupCount();
        Logger.info(`Lineup refresh done: ${before} -> ${after} channels`);
        reply(req, res, 200, `Refreshed: ${after} channels`,
            `<p>Before: ${before} &rarr; now: ${after}.</p>${PLEX_STEP}`);
    } catch (error) {
        lastRun = 0;
        Logger.error("Lineup refresh failed", error);
        reply(req, res, 500, "Refresh failed", "<p>Unexpected error. Check <code>docker logs tablo2plex</code>.</p>");
    } finally {
        running = false;
    }
}

module.exports = {
    _refresh_lineup
};
