import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { InMemoryEventStore } from "@modelcontextprotocol/sdk/examples/shared/inMemoryEventStore.js";
import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { registerDemoTools, registerDemoPrompts } from './demo-tools';
import { registerFirebirdTools } from './firebird-tools';
import { registerFirebirdPrompts } from './firebird-prompts';
import {
  getMcpApiKey,
  isMcpAuthRequired,
  requireMcpAuth,
} from './auth';

const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

const transports: { [sessionId: string]: StreamableHTTPServerTransport } = {};
const sessionLastActive: { [sessionId: string]: number } = {};

function touchSession(sessionId: string): void {
  sessionLastActive[sessionId] = Date.now();
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [sessionId, lastActive] of Object.entries(sessionLastActive)) {
    if (now - lastActive <= SESSION_TTL_MS) {
      continue;
    }

    const transport = transports[sessionId];
    if (transport) {
      void transport.close().catch(() => undefined);
      delete transports[sessionId];
    }
    delete sessionLastActive[sessionId];
    console.log(`Expired MCP session removed: ${sessionId}`);
  }
}

function createServer() {
  const server = new McpServer({
    name: "mcp-nexus-firebird",
    version: "1.1.0",
    description: "Legacy embedded server with read-only Firebird tools and demo tools. The standalone MCP Nexus server provides Gedemin accounting tools.",
    title: "MCP Nexus",
  }, {
    capabilities: { 
      tools: {},
      logging: {}, 
      tasks: { requests: { tools: { call: {} } } },
      prompts: {
        listChanged: true
      }
    },
  });

  registerDemoTools(server);
  registerFirebirdTools(server);
  registerFirebirdPrompts(server);
  registerDemoPrompts(server);

  return server;
}

export function startMcpServer(port: number) {
  if (isMcpAuthRequired() && !getMcpApiKey()) {
    console.error(
      'MCP_API_KEY is not set. MCP endpoints will return 503 in production.'
    );
  }

  const app = createMcpExpressApp();
  const mcpRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const sessionCleanupTimer = setInterval(
    cleanupExpiredSessions,
    SESSION_CLEANUP_INTERVAL_MS
  );
  sessionCleanupTimer.unref();

  // CORS middleware
  app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    
    // Allow requests from localhost on any port (for development)
    if (origin && (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-protocol-version, mcp-session-id, last-event-id, authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id, content-type');
    
    // Handle preflight requests
    if (req.method === 'OPTIONS') {
      res.status(200).end();
      return;
    }
    
    next();
  });

  app.use('/mcp', mcpRateLimiter);
  app.use('/mcp', requireMcpAuth);

  const mcpPostHandler = async (req: Request, res: Response) => {
    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (sessionId) {
      touchSession(sessionId);
      console.log(`Received MCP request for session: ${sessionId}`);
    }

    try {
      let transport: StreamableHTTPServerTransport;
      if (sessionId && transports[sessionId]) {
        transport = transports[sessionId];
      } else {

        const initializeRequest = isInitializeRequest(req.body);
        if (!initializeRequest) {
          res.status(400).json({
            jsonrpc: '2.0',
            error: {
              code: -32_000,
              message: 'Bad Request: No valid session ID provided'
            },
            id: null
          });
          return;
        }

        const eventStore = new InMemoryEventStore();
        
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (sessionId) => {
            console.log(`Session initialized with ID: ${sessionId}`);
            transports[sessionId] = transport;
            touchSession(sessionId);
          },
          eventStore
        });

        // Set up onclose handler to clean up transport when closed
        transport.onclose = () => {
          console.log('Transport closed');
          const sid = transport.sessionId;
          if (sid && transports[sid]) {
            console.log(`Transport closed for session ${sid}, removing from transports map`);
            delete transports[sid];
            delete sessionLastActive[sid];
          }
        };

        transport.onerror = (error) => {
          console.error('Transport error:', error);
        };

        const server = createServer();
        await server.connect(transport);
        
        console.log('Transport connected');
        await transport.handleRequest(req, res, req.body);
        console.log('Transport handled');
        return;
      }
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error('Error handling MCP request:', error);
    }
  };

  const mcpGetHandler = async (req: Request, res: Response) => {
    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send('Invalid or missing session ID');
      return;
    }

    touchSession(sessionId);

    // Check for Last-Event-ID header for resumability
    const lastEventId = req.headers['last-event-id'] as string | undefined;
    if (lastEventId) {
      console.log(`Client reconnecting with Last-Event-ID: ${lastEventId}`);
    } else {
      console.log(`Establishing new SSE stream for session ${sessionId}`);
    }

    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  };

  const mcpDeleteHandler = async (req: Request, res: Response) => {
    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send('Invalid or missing session ID');
      return;
    }

    touchSession(sessionId);

    console.log(`Received session termination request for session ${sessionId}`);

    try {
      const transport = transports[sessionId];
      await transport.handleRequest(req, res);
    } catch (error) {
      console.error('Error handling session termination:', error);
      if (!res.headersSent) {
        res.status(500).send('Error processing session termination');
      }
    }
  };

  // Handle OPTIONS for all routes
  app.options('/mcp', (req: Request, res: Response) => {
    res.status(200).end();
  });

  app.post('/mcp', mcpPostHandler);
  app.get('/mcp', mcpGetHandler);
  app.delete('/mcp', mcpDeleteHandler);

  app.listen(port, error => {
    if (error) {
      console.error('Failed to start server:', error);
      process.exit(1);
    }
    console.log(`MCP Streamable HTTP Server listening on port ${port}`);
  });
}
