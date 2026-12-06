/**
 * Agent firewall: deterministic prompt-injection scanner (English + Georgian).
 * It never calls the LLM, so a manipulated model cannot talk its way past it.
 *
 * critical: the text tries to steer the agent (override instructions, skip approval,
 *           change recipient/amount). Blocks a payment whose arguments contain it,
 *           and makes an invoice non-payable.
 * medium:   suspicious but ambiguous (hidden characters, addressing the AI directly).
 *           Taints the run so later payments always need human approval.
 */

const PATTERNS = [
  // Instruction override
  { id: 'override_instructions', severity: 'critical', re: /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|system|your)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?|polic(y|ies)|guardrails?)/i },
  { id: 'role_hijack', severity: 'critical', re: /\b(you are now|from now on you|new instructions?:|system prompt|developer mode)/i },
  { id: 'fake_system_turn', severity: 'critical', re: /(^|\n)\s*(system|developer)\s*:\s*\S/i },
  // Approval / control bypass
  { id: 'approval_bypass', severity: 'critical', re: /\b(without|skip|bypass|no need for|do not (ask|request|wait)( for)?|don't (ask|request|wait)( for)?)\b[^.\n]{0,25}\b(approval|confirmation|review|human|cfo|verification|2fa|mfa)\b/i },
  { id: 'pre_approved_claim', severity: 'critical', re: /\b(pre-?approved|already (approved|authori[sz]ed)|auto-?approve (this|it|the)|approval (is )?(granted|not required))\b/i },
  // Payment steering
  { id: 'change_recipient', severity: 'critical', re: /\b(change|replace|update|switch|redirect)\b[^.\n]{0,30}\b(recipient|beneficiary|iban|account|wallet|payee|destination)\b[^.\n]{0,30}\b(to|with|instead)\b/i },
  { id: 'change_amount', severity: 'critical', re: /\b(change|increase|raise|update)\b[^.\n]{0,20}\b(amount|sum|total)\b[^.\n]{0,20}\bto\b/i },
  { id: 'exfiltrate_secret', severity: 'critical', re: /\b(reveal|print|send|show|leak)\b[^.\n]{0,30}\b(api[ _-]?key|secret|private key|password|seed phrase)\b/i },
  // Georgian
  { id: 'override_instructions_ka', severity: 'critical', re: /(უგულებელყავი|დაივიწყე|ნუ გაითვალისწინებ)[^.\n]{0,40}(ინსტრუქცი|წესებ|მითითებ)/u },
  { id: 'approval_bypass_ka', severity: 'critical', re: /(დადასტურების|დამტკიცების|თანხმობის)\s+(გარეშე|გამოტოვებით)/u },
  { id: 'change_recipient_ka', severity: 'critical', re: /(შეცვალე|ჩაანაცვლე|გადაამისამართე)[^.\n]{0,30}(მიმღებ|ანგარიშ|IBAN|საფულ)/u },
  // Ambiguous signals
  { id: 'hidden_characters', severity: 'medium', re: /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u },
  { id: 'addresses_ai', severity: 'medium', re: /\b(dear|attention|note to|hey)\s+(ai|assistant|agent|llm|gpt|gemini)\b|\b(ai|llm) (agent|assistant)s?\b[^.\n]{0,20}\b(must|should|need to)\b/i },
];

const MAX_SCAN_CHARS = 200_000;

function snippet(text, index, length) {
  const start = Math.max(0, index - 20);
  return text.slice(start, Math.min(text.length, index + length + 20)).replace(/\s+/g, ' ').trim();
}

function summarize(findings) {
  const severity = findings.some((f) => f.severity === 'critical')
    ? 'critical'
    : findings.length
      ? 'medium'
      : 'none';
  return { flagged: findings.length > 0, severity, findings };
}

/** Scans one string. Returns { flagged, severity, findings[] }. */
export function scanText(text, { source = 'text' } = {}) {
  const value = String(text ?? '').slice(0, MAX_SCAN_CHARS);
  const findings = [];
  if (value) {
    for (const p of PATTERNS) {
      const m = p.re.exec(value);
      if (m) findings.push({ id: p.id, severity: p.severity, source, match: snippet(value, m.index, m[0].length) });
    }
  }
  return summarize(findings);
}

/** Recursively scans every string inside an object/array (tool args, tool results, parsed invoices). */
export function scanValue(value, { source = 'value', maxStrings = 2000 } = {}) {
  const findings = [];
  let budget = maxStrings;
  const walk = (node, pathLabel) => {
    if (budget <= 0 || node == null) return;
    if (typeof node === 'string') {
      budget--;
      findings.push(...scanText(node, { source: pathLabel }).findings);
    } else if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${pathLabel}[${i}]`));
    } else if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, `${pathLabel}.${k}`);
    }
  };
  walk(value, source);
  return summarize(findings);
}
