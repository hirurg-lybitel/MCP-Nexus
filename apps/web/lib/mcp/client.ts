import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  ListToolsResult,
  ListPromptsResult,
  GetPromptResult,
} from '@modelcontextprotocol/sdk/types.js';
import { MCP_TOOL_CALL_TIMEOUT_MS } from '@/constants';

export type { 
  Tool as McpTool, 
  Prompt as McpPrompt 
} from '@modelcontextprotocol/sdk/types.js';

/**
 * MCP Client Adapter for browser
 * 
 * Simple adapter based on the official example from:
 * https://github.com/modelcontextprotocol/typescript-sdk/blob/main/examples/client/src/simpleStreamableHttp.ts
 */
export class McpClientAdapter {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;
  private readonly serverUrl: string;
  private readonly authToken?: string;
  private isDisconnecting: boolean = false;

  constructor(serverUrl: string, options?: { authToken?: string }) {
    this.serverUrl = serverUrl;
    this.authToken = options?.authToken;
  }

  /**
   * Connect to MCP server
   */
  async connect(): Promise<void> {
    if (this.client) {
      throw new Error('Already connected. Disconnect first.');
    }

    try {
      // Create a new client
      this.client = new Client(
        {
          name: 'web-client',
          version: '1.0.0'
        },
        {
          capabilities: {}
        }
      );

      // Set up error handler - ignore errors during normal disconnection
      this.client.onerror = (error) => {
        // Ignore errors related to normal disconnection
        console.log('Disconnection error:', { isDisconnecting: this.isDisconnecting, error });
        if (this.isDisconnecting) {
          return;
        }
        
        // Ignore SSE stream disconnection errors (normal when closing)
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorName = error instanceof Error ? error.name : '';
        
        if (errorMessage.includes('SSE stream disconnected') || 
            errorMessage.includes('AbortError') ||
            errorMessage.includes('BodyStreamBuffer was aborted') ||
            errorMessage.includes('signal is aborted') ||
            errorMessage.includes('signal is aborted without reason') ||
            errorName === 'AbortError') {
          return;
        }
        
        console.error('MCP Client error:', error);
      };

      // Create transport
      const requestInit: RequestInit = {};
      if (this.authToken) {
        requestInit.headers = {
          Authorization: `Bearer ${this.authToken}`,
        };
      }

      this.transport = new StreamableHTTPClientTransport(
        new URL(this.serverUrl),
        { requestInit }
      );

      // Connect the client
      await this.client.connect(this.transport);
      console.log('Connected to MCP server');
    } catch (error) {
      console.error('Failed to connect:', error);
      this.client = null;
      this.transport = null;
      throw error;
    }
  }

  /**
   * Disconnect from MCP server
   */
  async disconnect(): Promise<void> {
    if (!this.client || !this.transport) {
      return;
    }

    if (this.isDisconnecting) {
      return;
    }

    console.log('Disconnecting from MCP server', {
      client: this.client,
      transport: this.transport,
      isDisconnecting: this.isDisconnecting,
    });

    // Set flag before closing to ignore errors during disconnection
    this.isDisconnecting = true;
    
    try {
      if (this.transport.sessionId) {
        await this.transport.terminateSession();
      }
      await this.transport.close();
      this.client = null;
      this.transport = null;
      console.log('Disconnected from MCP server');
    } catch (error) {
      // Don't log errors during disconnection - they're expected
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorName = error instanceof Error ? error.name : '';
      if (!errorMessage.includes('signal is aborted') && 
          !errorMessage.includes('AbortError') &&
          errorName !== 'AbortError') {
        console.error('Error disconnecting:', error);
      }
    } finally {
      // Reset flag after a short delay to catch any delayed async errors
      setTimeout(() => {
        this.isDisconnecting = false;
      }, 200);
    }
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.client !== null && this.transport !== null;
  }

  /**
   * Server instructions from MCP initialize (D5 / 2.10).
   */
  getInstructions(): string | undefined {
    if (!this.client) return undefined;
    const client = this.client as unknown as {
      getInstructions?: () => string | undefined;
      instructions?: string;
      _serverInstructions?: string;
    };
    if (typeof client.getInstructions === 'function') {
      const value = client.getInstructions();
      return value?.trim() ? value : undefined;
    }
    const fallback = client.instructions ?? client._serverInstructions;
    return typeof fallback === 'string' && fallback.trim()
      ? fallback
      : undefined;
  }

  /** True when the server advertised the prompts capability on initialize. */
  supportsPrompts(): boolean {
    if (!this.client) return false;
    const caps = (
      this.client as unknown as {
        getServerCapabilities?: () => { prompts?: unknown } | undefined;
      }
    ).getServerCapabilities?.();
    return caps?.prompts != null;
  }

  /**
   * List available tools
   */
  async listTools(): Promise<ListToolsResult> {
    if (!this.client) {
      throw new Error('Not connected to server.');
    }

    try {
      const result = await this.client.listTools();
      return result;
    } catch (error) {
      // Don't log errors if we're disconnecting (connection closed is expected)
      if (this.isDisconnecting) {
        throw error;
      }
      
      // Check if it's a connection closed error - don't log these as they're expected during cleanup
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('Connection closed') || 
          errorMessage.includes('MCP error -32000')) {
        throw error; // Re-throw but don't log
      }
      
      console.error('Error listing tools:', error);
      throw error;
    }
  }

  async listPrompts(): Promise<ListPromptsResult> {
    if (!this.client) {
      throw new Error('Not connected to server.');
    }

    if (!this.supportsPrompts()) {
      return { prompts: [] };
    }

    try {
      const result = await this.client.listPrompts();
      return result;
    } catch (error) {
      // Don't log errors if we're disconnecting (connection closed is expected)
      if (this.isDisconnecting) {
        throw error;
      }

      const errorMessage = error instanceof Error ? error.message : String(error);
      // v2 without prompts handlers → Method not found; treat as empty catalog
      if (
        errorMessage.includes('Connection closed') ||
        errorMessage.includes('MCP error -32000') ||
        errorMessage.includes('MCP error -32601') ||
        errorMessage.includes('Method not found')
      ) {
        return { prompts: [] };
      }

      console.error('Error listing prompts:', error);
      throw error;
    }
  }

  /**
   * Get prompt content by name (for slash-command insertion).
   */
  async getPrompt(
    name: string,
    args?: Record<string, unknown>
  ): Promise<GetPromptResult> {
    if (!this.client) {
      throw new Error('Not connected to server.');
    }

    try {
      const result = await (
        this.client as {
          getPrompt: (params: {
            name: string;
            arguments?: Record<string, unknown>;
          }) => Promise<GetPromptResult>;
        }
      ).getPrompt({
        name,
        arguments: args,
      });
      return result;
    } catch (error) {
      console.error(`Error getting prompt ${name}:`, error);
      throw error;
    }
  }

  /**
   * Call a tool
   */
  async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted();
    if (!this.client) {
      throw new Error('Not connected to server.');
    }

    try {
      const result = await this.client.callTool(
        {
          name,
          arguments: args,
        },
        undefined,
        { timeout: MCP_TOOL_CALL_TIMEOUT_MS, signal }
      );
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      console.error(`Error calling tool ${name}:`, error);
      throw error;
    }
  }
}
