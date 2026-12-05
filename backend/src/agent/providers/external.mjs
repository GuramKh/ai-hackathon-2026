/**
 * External LLM provider adapters (OpenAI, Anthropic, Gemini) via native fetch.
 */

export function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string') return raw ?? fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function stripUnsupportedGeminiSchemaFields(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(stripUnsupportedGeminiSchemaFields);
  const copy = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'additionalProperties' || k === 'exclusiveMinimum') continue;
    copy[k] = stripUnsupportedGeminiSchemaFields(v);
  }
  return copy;
}

export async function callOpenAi({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const openAiMessages = [{ role: 'system', content: systemPrompt }];
  for (const msg of messages) {
    if (msg.role === 'user') {
      openAiMessages.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      openAiMessages.push({
        role: 'assistant',
        content: msg.content || null,
        ...(msg.toolCalls?.length
          ? {
              tool_calls: msg.toolCalls.map((tc) => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: JSON.stringify(tc.args) },
              })),
            }
          : {}),
      });
    } else if (msg.role === 'tool') {
      openAiMessages.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: JSON.stringify(msg.content),
      });
    }
  }

  const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: openAiMessages,
      tools: tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      })),
      tool_choice: 'auto',
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`OpenAI API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const message = data.choices?.[0]?.message;

  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    return {
      type: 'tool_calls',
      plan: message.content || 'Executing requested treasury tools.',
      toolCalls: message.tool_calls.map((tc) => ({
        id: tc.id,
        name: tc.function.name,
        args: safeJsonParse(tc.function.arguments, {}),
      })),
    };
  }

  return {
    type: 'final',
    content: message?.content || '',
  };
}

export async function callAnthropic({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const anthropicMessages = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      anthropicMessages.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      const blocks = [];
      if (msg.content) blocks.push({ type: 'text', text: msg.content });
      for (const tc of msg.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
      }
      anthropicMessages.push({ role: 'assistant', content: blocks });
    } else if (msg.role === 'tool') {
      anthropicMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.toolCallId,
            content: JSON.stringify(msg.content),
          },
        ],
      });
    }
  }

  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: systemPrompt,
      messages: anthropicMessages,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      })),
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Anthropic API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const contentBlocks = Array.isArray(data.content) ? data.content : [];
  const toolUses = contentBlocks.filter((b) => b.type === 'tool_use');
  const textBlocks = contentBlocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');

  if (toolUses.length > 0) {
    return {
      type: 'tool_calls',
      plan: textBlocks || 'Executing treasury tools.',
      toolCalls: toolUses.map((tu) => ({
        id: tu.id,
        name: tu.name,
        args: tu.input || {},
      })),
    };
  }

  return {
    type: 'final',
    content: textBlocks,
  };
}

export async function callGemini({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const contents = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      const parts = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const tc of msg.toolCalls || []) {
        parts.push({
          functionCall: { name: tc.name, args: tc.args },
          ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
        });
      }
      contents.push({ role: 'model', parts });
    } else if (msg.role === 'tool') {
      const fnResponsePart = {
        functionResponse: {
          name: msg.toolName,
          response: { result: msg.content },
        },
      };
      const prev = contents[contents.length - 1];
      if (prev?.role === 'user' && prev.parts.every((p) => p.functionResponse)) {
        prev.parts.push(fnResponsePart);
      } else {
        contents.push({ role: 'user', parts: [fnResponsePart] });
      }
    }
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      tools: [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: stripUnsupportedGeminiSchemaFields(t.parameters),
          })),
        },
      ],
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const parts = data.candidates?.[0]?.content?.parts || [];
  const fnCalls = parts.filter((p) => p.functionCall);
  const textContent = parts
    .filter((p) => p.text && p.thought !== true)
    .map((p) => p.text)
    .join('\n');

  if (fnCalls.length > 0) {
    return {
      type: 'tool_calls',
      plan: textContent || 'Executing treasury tools.',
      toolCalls: fnCalls.map((p, idx) => {
        const thoughtSignature = p.thoughtSignature ?? p.thought_signature;
        return {
          id: `gemini-tc-${Date.now()}-${idx}`,
          name: p.functionCall.name,
          args: p.functionCall.args || {},
          ...(thoughtSignature ? { thoughtSignature } : {}),
        };
      }),
    };
  }

  return {
    type: 'final',
    content: textContent,
  };
}
