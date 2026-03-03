/** Express + WebSocket server -- thin composition root. */


/** Express + WebSocket server -- Ollama local version (cloud removed). */

import 'dotenv/config';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'node:http';

import { HardwareService } from './services/hardwareService.js';
import { SessionStore } from './services/sessionStore.js';
import { createSessionRouter } from './routes/sessions.js';
import { createHardwareRouter } from './routes/hardware.js';
import { createSkillRouter } from './routes/skills.js';
import { createWorkspaceRouter } from './routes/workspace.js';
import { DeviceRegistry } from './services/deviceRegistry.js';
import { createDeviceRouter } from './routes/devices.js';
import { MeetingRegistry } from './services/meetingRegistry.js';
import { MeetingService } from './services/meetingService.js';
import { MeetingAgentService } from './services/meetingAgentService.js';
import { createMeetingRouter } from './routes/meetings.js';
import { AgentStore } from './services/runtime/agentStore.js';
import { ConversationManager } from './services/runtime/conversationManager.js';
import { ConsentManager } from './services/runtime/consentManager.js';
import { TurnPipeline } from './services/runtime/turnPipeline.js';
import { AudioPipeline } from './services/runtime/audioPipeline.js';
import { KnowledgeBackpack } from './services/runtime/knowledgeBackpack.js';
import { StudyMode } from './services/runtime/studyMode.js';
import { GapDetector } from './services/runtime/gapDetector.js';
import { LocalRuntimeProvisioner } from './services/runtimeProvisioner.js';
import { createRuntimeRouter } from './routes/runtime.js';
import { SpecGraphService } from './services/specGraph.js';
import { createSpecGraphRouter } from './routes/specGraph.js';
import { CompositionService } from './services/compositionService.js';
import type { WSEvent } from './services/phases/types.js';

// ---- Core State ----

const store = new SessionStore();
const hardwareService = new HardwareService();
const deviceRegistry = new DeviceRegistry(path.resolve(import.meta.dirname, '../../devices'));
const meetingRegistry = new MeetingRegistry();
const meetingService = new MeetingService(meetingRegistry);
const meetingAgentService = new MeetingAgentService();
const specGraphService = new SpecGraphService();
const compositionService = new CompositionService(specGraphService);

// ---- Runtime (no cloud client) ----

const agentStore = new AgentStore();
const consentManager = new ConsentManager();
const conversationManager = new ConversationManager(undefined, consentManager);
const knowledgeBackpack = new KnowledgeBackpack();
const studyMode = new StudyMode(knowledgeBackpack);
const gapDetector = new GapDetector();
const runtimeProvisioner = new LocalRuntimeProvisioner(agentStore);

const turnPipeline = new TurnPipeline({
  agentStore,
  conversationManager,
  getClient: undefined as any,
  knowledgeBackpack,
  consentManager,
  gapDetector,
});

const audioPipeline = new AudioPipeline(turnPipeline, agentStore);

// ---- WebSocket Manager ----

class ConnectionManager {
  private connections = new Map<string, Set<WebSocket>>();

  connect(sessionId: string, ws: WebSocket): void {
    if (!this.connections.has(sessionId)) {
      this.connections.set(sessionId, new Set());
    }
    this.connections.get(sessionId)!.add(ws);
  }

  disconnect(sessionId: string, ws: WebSocket): void {
    this.connections.get(sessionId)?.delete(ws);
  }

  async sendEvent(sessionId: string, event: WSEvent): Promise<void> {
    const conns = this.connections.get(sessionId);
    if (!conns) return;
    const data = JSON.stringify(event);
    for (const ws of conns) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }

  cleanup(sessionId: string): void {
    const conns = this.connections.get(sessionId);
    if (conns) {
      for (const ws of conns) {
        try { ws.close(); } catch {}
      }
      this.connections.delete(sessionId);
    }
  }
}

const manager = new ConnectionManager();

// ---- Express App ----

function createApp(staticDir?: string, authToken?: string) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Simple health endpoint (no cloud validation)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', ai: 'ollama-local' });
  });

  const sendEvent = (sessionId: string, event: WSEvent) =>
    manager.sendEvent(sessionId, event);

  app.use('/api/sessions', createSessionRouter({
    store,
    sendEvent,
    hardwareService,
    deviceRegistry,
    meetingRegistry,
    meetingService,
    runtimeProvisioner,
    specGraphService
  }));

  app.use('/api/skills', createSkillRouter({ store, sendEvent }));
  app.use('/api/hardware', createHardwareRouter({ store, hardwareService }));
  app.use('/api/workspace', createWorkspaceRouter());
  app.use('/api/devices', createDeviceRouter({ registry: deviceRegistry }));
  app.use('/api/sessions/:sessionId/meetings',
    createMeetingRouter({ store, meetingService, meetingAgentService, sendEvent })
  );

  app.use('/api/spec-graph',
    createSpecGraphRouter({ specGraphService, compositionService, sendEvent })
  );

  app.use('/v1',
    createRuntimeRouter({
      agentStore,
      conversationManager,
      turnPipeline,
      audioPipeline,
      knowledgeBackpack,
      studyMode,
      gapDetector
    })
  );

  return app;
}

// ---- Startup ----

export function startServer(
  port: number,
  staticDir?: string,
  authToken?: string,
): Promise<{ server: http.Server; authToken: string }> {

  const token = authToken ?? randomUUID();
  const app = createApp(staticDir, token);
  const server = http.createServer(app);

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      console.log(`Elisa backend listening on 127.0.0.1:${port}`);
      resolve({ server, authToken: token });
    });
  });
}

// ---- Direct Run ----

const isDirectRun =
  import.meta.url.toLowerCase() === pathToFileURL(process.argv[1] ?? '').href.toLowerCase();

if (isDirectRun) {
  const port = Number(process.env.PORT ?? 8000);
  startServer(port).catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}