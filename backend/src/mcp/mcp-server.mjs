/**
 * FinPilot MCP server (Model Context Protocol, JSON-RPC 2.0, Streamable HTTP transport, JSON responses).
 *
 * Any MCP client (Claude Desktop, Copilot CLI, VS Code, another shopping/finance agent) can use
 * FinPilot's TBC + Solana tools. Read-only tools run directly. Money-moving tools go through
 * agent.submitToolCall(): the same validation, firewall, mandate check, duplicate-invoice check
 * and human approval as FinPilot's own agent. An external agent can never skip the payment guard.
 */

export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'finpilot-treasury', title: 'FinPilot Treasury (TBC Bank + Solana Devnet)', version: '1.0.0' };

const INSTRUCTIONS = [
  'FinPilot exposes a Georgian SME treasury: TBC Bank BIS sandbox accounts, NBG/TBC exchange rates and a Solana Devnet wallet.',
  'Money-moving tools (import_single_transfers, import_batch_transfer, execute_solana_devnet_payout) are executed only if the',
  'CFO-signed intent mandate covers them; otherwise they return status "awaiting_approval" with an approvalId that the CFO',
  'resolves in the FinPilot dashboard. Poll get_approval_status. Always pass the end user\'s instruction verbatim in userIntent.',
].join(' ');

const USER_INTENT_PROP = {
  userIntent: {
    type: 'string',
    description: "The end user's original instruction, verbatim. Amounts not present in it raise the payment risk level.",
  },
};

const RPC = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 };

function rpcError(id, code, message, data) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } };
}

function toolResult(payload, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError,
  };
}

export function createMcpHandler({ agent }) {
  const guard = agent.guard;
  const registry = agent.toolsRegistry;

  const extraTools = [
    {
      name: 'get_approval_status',
      title: 'Get approval status',
      description: 'Status of a payment that is waiting for CFO approval (pending, approved, rejected, failed) and the resulting payment, if any.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['approvalId'],
        properties: { approvalId: { type: 'string', description: 'Approval id such as apr-1a2b3c4d.' } },
      },
      annotations: { readOnlyHint: true },
      run: ({ approvalId }) => {
        const approval = agent.getApproval(approvalId);
        if (!approval) return toolResult({ error: `Approval "${approvalId}" not found.` }, true);
        const { authorization, args, ...rest } = approval;
        return toolResult({ approval: { ...rest, guardDecision: authorization?.decision, guardReasons: authorization?.reasons } });
      },
    },
  ];

  function listTools() {
    const fromRegistry = registry.getToolSchemas().map((t) => ({
      name: t.name,
      title: t.name.replace(/_/g, ' '),
      description: t.requiresApproval
        ? `${t.description} [Payment guard: runs only inside the CFO's intent mandate, otherwise waits for human approval.]`
        : t.description,
      inputSchema: t.requiresApproval
        ? { ...t.parameters, properties: { ...(t.parameters?.properties || {}), ...USER_INTENT_PROP } }
        : t.parameters || { type: 'object', properties: {} },
      annotations: t.requiresApproval
        ? { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }
        : { readOnlyHint: t.name !== 'request_refund', openWorldHint: true },
    }));
    return [...fromRegistry, ...extraTools.map(({ run, ...schema }) => schema)];
  }

  async function callTool(name, rawArgs = {}) {
    const extra = extraTools.find((t) => t.name === name);
    if (extra) return extra.run(rawArgs);

    const tool = registry.getTool(name);
    if (!tool) return null;

    if (!tool.requiresApproval) {
      try {
        const result = await registry.executeTool(name, rawArgs);
        guard.audit('mcp_tool_call', { actor: 'mcp_client', data: { toolName: name, ok: true } });
        return toolResult(result);
      } catch (err) {
        guard.audit('mcp_tool_call', { actor: 'mcp_client', data: { toolName: name, ok: false, error: err.message } });
        return toolResult({ error: err.message, code: err.code || null, errors: err.errors || [] }, true);
      }
    }

    const { userIntent, ...args } = rawArgs || {};
    const run = await agent.submitToolCall({ toolName: name, args, intent: userIntent, origin: 'mcp' });
    const resultEvent = [...run.trace].reverse().find((e) => e.type === 'tool_result');
    const firewall = run.trace.filter((e) => e.type === 'firewall_alert').map((e) => ({ stage: e.stage, severity: e.severity, findings: e.findings }));
    const payload = {
      runId: run.runId,
      status: run.status,
      message: run.reply,
      approvalId: run.pendingApproval?.approvalId || null,
      guard: run.pendingApproval
        ? { decision: 'approval', reasons: run.pendingApproval.risk?.reasons || [], riskLevel: run.pendingApproval.risk?.level }
        : undefined,
      firewall: firewall.length ? firewall : undefined,
      result: resultEvent?.ok ? resultEvent.result : undefined,
      error: resultEvent && !resultEvent.ok ? resultEvent.error : undefined,
    };
    return toolResult(payload, run.status === 'failed');
  }

  function listResources() {
    return [
      { uri: 'finpilot://mandate/active', name: 'active-intent-mandate', title: 'Active AP2 intent mandate', mimeType: 'application/json' },
      { uri: 'finpilot://payments', name: 'payments', title: 'Payments and their lifecycle status', mimeType: 'application/json' },
      { uri: 'finpilot://audit/verify', name: 'audit-verification', title: 'Audit log hash-chain verification', mimeType: 'application/json' },
    ];
  }

  function readResource(uri) {
    const data =
      uri === 'finpilot://mandate/active'
        ? { mandate: guard.mandates.getActive() }
        : uri === 'finpilot://payments'
          ? { payments: guard.payments.list() }
          : uri === 'finpilot://audit/verify'
            ? guard.auditLog.verify()
            : null;
    return data && { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] };
  }

  /** Handles one JSON-RPC message. Returns the response, or null for notifications. */
  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return rpcError(msg?.id, RPC.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 request.');
    }
    const isNotification = msg.id === undefined || msg.id === null;
    const { id, method, params = {} } = msg;
    if (isNotification) return null;

    try {
      switch (method) {
        case 'initialize': {
          const requested = params?.protocolVersion;
          const protocolVersion = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
          guard.audit('mcp_session_initialized', { actor: 'mcp_client', data: { clientInfo: params?.clientInfo || null, protocolVersion } });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion,
              capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
              serverInfo: SERVER_INFO,
              instructions: INSTRUCTIONS,
            },
          };
        }
        case 'ping':
          return { jsonrpc: '2.0', id, result: {} };
        case 'tools/list':
          return { jsonrpc: '2.0', id, result: { tools: listTools() } };
        case 'tools/call': {
          if (typeof params?.name !== 'string') return rpcError(id, RPC.INVALID_PARAMS, 'params.name is required.');
          const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
          const result = await callTool(params.name, args);
          if (!result) return rpcError(id, RPC.INVALID_PARAMS, `Unknown tool: ${params.name}`);
          return { jsonrpc: '2.0', id, result };
        }
        case 'resources/list':
          return { jsonrpc: '2.0', id, result: { resources: listResources() } };
        case 'resources/read': {
          const result = readResource(params?.uri);
          if (!result) return rpcError(id, RPC.INVALID_PARAMS, `Unknown resource: ${params?.uri}`);
          return { jsonrpc: '2.0', id, result };
        }
        default:
          return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${method}`);
      }
    } catch (err) {
      return rpcError(id, RPC.INTERNAL, err.message || 'Internal error');
    }
  }

  /** Handles a parsed HTTP body (single message or batch). Returns the response body or null (202). */
  async function handleBody(body) {
    if (Array.isArray(body)) {
      const responses = (await Promise.all(body.map(handleMessage))).filter(Boolean);
      return responses.length ? responses : null;
    }
    return handleMessage(body);
  }

  return { handleMessage, handleBody, listTools, parseError: () => rpcError(null, RPC.PARSE, 'Parse error') };
}
