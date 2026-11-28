/**
 * QSystem WebSocket Concurrency & Realtime Fan-Out Benchmark (Section 8.2)
 *
 * Opens N concurrent authenticated Socket.IO connections to `/social-chat` using
 * distinct user accounts from `scripts/perf/.perf-users.json`, joins each user's
 * seeded conversation, sends real HTTP messages via `/api/v1/social/chat/conversations/:id/messages`,
 * and measures:
 *   - WebSocket handshake p50 / p95 / max latency
 *   - End-to-end realtime message delivery p50 / p95 / max latency (HTTP send -> recipient WS event)
 *   - Delivery success rate & data-integrity verification (exact message ID + content match)
 *
 * Usage:
 *   node scripts/perf/ws-load-test.mjs --url=http://127.0.0.1:3001 --clients=40 --messages=40
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { io } = require(
  path.resolve(process.cwd(), 'apps/web/node_modules/socket.io-client'),
);

function argValue(name, fallback) {
  const match = process.argv.find((a) => a.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : fallback;
}

const BASE_URL = argValue('url', process.env.BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const CLIENT_COUNT = Math.max(4, Number(argValue('clients', process.env.WS_CLIENTS || '40')));
const MESSAGE_COUNT = Math.max(4, Number(argValue('messages', process.env.WS_MESSAGES || '40')));
const MANIFEST_PATH = path.resolve(
  process.cwd(),
  argValue('manifest', 'scripts/perf/.perf-users.json'),
);

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(1));
}

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: HTTP ${res.status}`);
  const body = await res.json();
  return body.accessToken;
}

async function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(
      `Manifest not found at ${MANIFEST_PATH}. Run "node scripts/perf/seed-perf-dataset.mjs" first.`,
    );
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const users = manifest.users.slice(0, Math.min(CLIENT_COUNT, manifest.users.length));
  const conversations = manifest.conversations || [];

  console.log(`Authenticating ${users.length} distinct users against ${BASE_URL}...`);
  const tokensById = new Map();
  await Promise.all(
    users.map(async (u) => {
      const token = await login(u.email, u.password);
      tokensById.set(u.id, token);
    }),
  );

  const handshakeLatencies = [];
  const socketsByUserId = new Map();
  let connectErrors = 0;

  console.log(`Opening ${users.length} concurrent Socket.IO connections to /social-chat...`);
  await Promise.all(
    users.map(
      (u) =>
        new Promise((resolve) => {
          const startedAt = performance.now();
          const socket = io(`${BASE_URL}/social-chat`, {
            path: '/socket.io',
            transports: ['websocket'],
            auth: { token: tokensById.get(u.id) },
            reconnection: false,
            timeout: 10_000,
          });
          socket.once('connect', () => {
            handshakeLatencies.push(performance.now() - startedAt);
            socketsByUserId.set(u.id, socket);
            resolve();
          });
          socket.once('connect_error', () => {
            connectErrors += 1;
            resolve();
          });
        }),
    ),
  );

  // Eligible pairs where both userA and userB are connected
  const activePairs = conversations.filter(
    (c) => socketsByUserId.has(c.userAId) && socketsByUserId.has(c.userBId),
  );
  if (activePairs.length === 0) {
    throw new Error('No connected conversation pairs available for fan-out test.');
  }

  // Join conversation rooms
  for (const pair of activePairs) {
    socketsByUserId.get(pair.userAId).emit('chat:join', { conversationId: pair.conversationId });
    socketsByUserId.get(pair.userBId).emit('chat:join', { conversationId: pair.conversationId });
  }
  await new Promise((r) => setTimeout(r, 250));

  const deliveryLatencies = [];
  let deliveredOk = 0;
  let deliveryFailures = 0;

  console.log(
    `Sending ${MESSAGE_COUNT} concurrent messages across ${activePairs.length} active pairs and verifying WS delivery...`,
  );

  const sendOne = async (idx) => {
    const pair = activePairs[idx % activePairs.length];
    const senderId = idx % 2 === 0 ? pair.userAId : pair.userBId;
    const recipientId = idx % 2 === 0 ? pair.userBId : pair.userAId;
    const recipientSocket = socketsByUserId.get(recipientId);
    const marker = `ws-bench-${idx}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const receivedPromise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        recipientSocket.off('chat:message_created', handler);
        resolve(null);
      }, 5_000);

      function handler(evt) {
        if (evt?.conversationId === pair.conversationId && evt?.message?.content === marker) {
          clearTimeout(timer);
          recipientSocket.off('chat:message_created', handler);
          resolve({ receivedAt: performance.now(), messageId: evt.message.id });
        }
      }
      recipientSocket.on('chat:message_created', handler);
    });

    const sentAt = performance.now();
    const res = await fetch(
      `${BASE_URL}/api/v1/social/chat/conversations/${pair.conversationId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokensById.get(senderId)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: marker }),
      },
    );
    if (res.status !== 201) {
      deliveryFailures += 1;
      return;
    }
    const created = await res.json();
    const delivery = await receivedPromise;
    if (delivery && delivery.messageId === created.id) {
      deliveredOk += 1;
      deliveryLatencies.push(delivery.receivedAt - sentAt);
    } else {
      deliveryFailures += 1;
    }
  };

  // Run in waves of 10 concurrent sends
  const batchSize = 10;
  for (let i = 0; i < MESSAGE_COUNT; i += batchSize) {
    const wave = [];
    for (let j = i; j < Math.min(i + batchSize, MESSAGE_COUNT); j += 1) {
      wave.push(sendOne(j));
    }
    await Promise.all(wave);
  }

  for (const sock of socketsByUserId.values()) {
    sock.disconnect();
  }

  const report = {
    concurrentClients: users.length,
    connectedClients: socketsByUserId.size,
    connectErrors,
    handshakeMs: {
      p50: percentile(handshakeLatencies, 50),
      p95: percentile(handshakeLatencies, 95),
      max: percentile(handshakeLatencies, 100),
    },
    messagesSent: MESSAGE_COUNT,
    deliveredOk,
    deliveryFailures,
    deliveryIntegrityPct: Number(((deliveredOk / MESSAGE_COUNT) * 100).toFixed(2)),
    fanoutLatencyMs: {
      p50: percentile(deliveryLatencies, 50),
      p95: percentile(deliveryLatencies, 95),
      max: percentile(deliveryLatencies, 100),
    },
  };

  console.log('\n=== WebSocket Concurrency Benchmark Report ===');
  console.log(JSON.stringify(report, null, 2));

  if (connectErrors > 0 || deliveryFailures > 0 || report.fanoutLatencyMs.p95 >= 500) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
