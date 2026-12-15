import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { ServerAntiCheatEngine } from './server/anticheat/serverAntiCheat';
import { setReplayAntiCheatProvider } from './server/replayRecorder';
import { ClientSocket, queue, checkMatchTimeouts, tickMatchmaking } from './server/matchmaking';
import { handleWsMessage, handleWsClose } from './server/wsMessageHandler';
import { setReportAntiCheatProvider, tickReportSystem } from './server/reportAnalyzer';
import { tickDisconnectedAndStalledPhysics } from './server/matchPhysicsTick';
import { getLeaderboardSnapshot } from './server/rankStore';

const app = express();
const PORT = 3000;
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });
const antiCheat = new ServerAntiCheatEngine();
setReplayAntiCheatProvider((id) => antiCheat.getPlayerData(id));
setReportAntiCheatProvider((id) => antiCheat.getPlayerData(id));

setInterval(checkMatchTimeouts, 2000);
setInterval(tickMatchmaking, 250);
setInterval(() => tickDisconnectedAndStalledPhysics(antiCheat), 100);
setInterval(() => tickReportSystem(antiCheat, wss.clients), 1000);
setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      try { client.ping(); } catch {}
    }
  }
}, 10000);

wss.on('connection', (ws: ClientSocket) => {
  ws.id = `usr_${Math.random().toString(36).slice(2, 9)}`;
  ws.lastSeen = Date.now();
  antiCheat.registerPlayer(ws.id);

  ws.on('pong', () => {
    ws.lastSeen = Date.now();
  });
  ws.on('error', () => {}); // erro de um socket (ex.: payload acima do limite) não pode derrubar o servidor
  ws.on('message', (raw) => {
    handleWsMessage(ws, raw, antiCheat);
  });

  ws.on('close', () => {
    handleWsClose(ws, antiCheat);
  });
});

async function start() {
  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    next();
  });

  app.get('/api/health', (_, res) => res.json({ status: 'ok', queueSize: queue.length }));
  app.get('/api/ranking', (req, res) => {
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : undefined;
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    const snap = getLeaderboardSnapshot({ limit: 50, selfKey: clientId, selfName: name });
    res.json(snap);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    // In production, server.cjs is in the dist folder.
    const distPath = __dirname;
    console.log(`[Production] Serving static files from: ${distPath}`);
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      res.sendFile(indexPath, (err) => {
        if (err) {
          console.error(`[Error] Failed to serve index.html: ${err.message}`);
          res.status(500).send('Internal Server Error - index.html missing');
        }
      });
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Minecraft Web Game server listening on http://0.0.0.0:${PORT}`);
  });
}

start();
