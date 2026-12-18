#!/usr/bin/env node
// Step 2 of the client-address check described in render.yaml.
//
// Opens one WebSocket to the game server with the game's Origin and two
// forged forwarding headers, then closes it. With DEBUG_CLIENT_IP=1 the
// server logs the headers it received (`client_ip_debug`), which shows
// whether the hosting proxy keeps a client-sent X-Forwarded-For.
//
// Usage:
//   node tools/ops/check-client-ip.mjs <server-url> <game-origin>
// Example:
//   node tools/ops/check-client-ip.mjs \
//     wss://bomberman-online.onrender.com https://bomberman-zuqb.onrender.com
//
// Then read the server log line `client_ip_debug` and follow step 3 in
// render.yaml. Remove DEBUG_CLIENT_IP afterwards: it logs raw addresses.
import WebSocket from 'ws';

// Documentation-only addresses (RFC 5737), so a real host is never named.
const FORGED_XFF = '198.51.100.7';
const FORGED_CF = '198.51.100.8';

const [serverArg, originArg] = process.argv.slice(2);
if (!serverArg || !originArg) {
  console.error('Usage: node tools/ops/check-client-ip.mjs <server-url> <game-origin>');
  process.exit(2);
}

// Accept the http(s) address Render shows, and turn it into ws(s).
const serverUrl = serverArg.replace(/^http(s?):\/\//, 'ws$1://');

const socket = new WebSocket(serverUrl, {
  headers: {
    Origin: originArg,
    'X-Forwarded-For': FORGED_XFF,
    'CF-Connecting-IP': FORGED_CF,
  },
  handshakeTimeout: 90_000, // a sleeping free instance can take a minute to boot
});

const done = (code, message) => {
  console.log(message);
  process.exit(code);
};

socket.on('open', () => {
  console.log(`Connected to ${serverUrl} with X-Forwarded-For ${FORGED_XFF}`);
  console.log(`and CF-Connecting-IP ${FORGED_CF}. Closing.`);
  socket.close(1000);
});
socket.on('close', () => done(0, 'Closed. Now read the server log line "client_ip_debug".'));
socket.on('unexpected-response', (_request, response) => {
  done(1, `The server refused the handshake: HTTP ${response.statusCode}. `
    + 'Check the origin argument matches ALLOWED_ORIGINS.');
});
socket.on('error', (error) => done(1, `Connection failed: ${error.message}`));
