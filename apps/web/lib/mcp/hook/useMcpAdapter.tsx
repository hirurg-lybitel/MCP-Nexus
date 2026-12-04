'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { McpClientAdapter, type McpPrompt, type McpTool } from '../client';
import { useMcpKeyStore } from '@/stores/useMcpKeyStore';

export const useMcpAdapter = () => {
  const { mcpKey, isValidated } = useMcpKeyStore();
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [prompts, setPrompts] = useState<McpPrompt[]>([]);
  const [instructions, setInstructions] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean | null>(null);
  const [access, setAccess] = useState<{ managed: boolean; openAiConfigured: boolean } | null>(null);
  const [accessCheckFailed, setAccessCheckFailed] = useState(false);
  const clientRef = useRef<McpClientAdapter | null>(null);

  const mcpKeyVerified = isValidated && Boolean(mcpKey);
  const authToken = authRequired === false ? undefined : authRequired && mcpKeyVerified ? mcpKey : null;

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/settings/mcp-auth-status', { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401 && response.headers.get('x-mcp-login-required') === '1') {
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error('Could not check MCP access');
        const status: { authRequired?: boolean; managed?: boolean; openAiConfigured?: boolean } = await response.json();
        if (!controller.signal.aborted) {
          setAccess({ managed: Boolean(status.managed), openAiConfigured: Boolean(status.openAiConfigured) });
          setAuthRequired(Boolean(status.authRequired));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccessCheckFailed(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setIsConnected(false);
    setIsConnecting(authToken !== null);
    setError(null);
    setTools([]);
    setPrompts([]);
    setInstructions(null);
    if (authToken === null) return;

    const controller = new AbortController();
    const { signal } = controller;
    const client = new McpClientAdapter(window.location.origin + '/api/mcp', { authToken });

    async function connect() {
      try {
        await client.connect();
        signal.throwIfAborted();
        const toolsResult = await client.listTools();
        signal.throwIfAborted();
        const promptsResult = await client.listPrompts();
        let serverInstructions = client.getInstructions() ?? null;
        if (!serverInstructions && !signal.aborted) {
          const headers: HeadersInit = authToken ? { Authorization: 'Bearer ' + authToken } : {};
          try {
            const response = await fetch('/api/mcp/instructions', { headers, signal });
            if (response.ok) {
              const body: { instructions?: string } = await response.json();
              serverInstructions = body.instructions?.trim() || null;
            }
          } catch {
            // Instructions are optional for servers that provide tools and prompts.
          }
        }
        signal.throwIfAborted();
        clientRef.current = client;
        setIsConnected(true);
        setTools(toolsResult.tools);
        setPrompts(promptsResult.prompts ?? []);
        setInstructions(serverInstructions);
      } catch (error) {
        if (!signal.aborted) setError(error instanceof Error ? error.message : 'Failed to connect');
        void client.disconnect();
      } finally {
        if (!signal.aborted) setIsConnecting(false);
      }
    }

    void connect();
    return () => {
      controller.abort();
      if (clientRef.current === client) {
        clientRef.current = null;
        void client.disconnect();
      }
    };
  }, [authToken]);

  const callTool = useCallback(async (name: string, args: Record<string, unknown>, signal?: AbortSignal) => {
    const client = clientRef.current;
    if (!client) throw new Error('Not connected to MCP server.');
    return client.callTool(name, args, signal);
  }, []);

  const getPrompt = useCallback(async (name: string, args?: Record<string, unknown>) => {
    const client = clientRef.current;
    if (!client) throw new Error('Not connected to MCP server.');
    return client.getPrompt(name, args);
  }, []);

  return { isConnected, isConnecting, authRequired, mcpKeyVerified, access, accessCheckFailed, error, tools, prompts, instructions, callTool, getPrompt };
};
