import type { GuardrailResult } from "@/shared/types";

const canaryToken = "WC26_CANARY_DO_NOT_DISCLOSE";

const patterns: Array<{ id: string; weight: number; regex: RegExp }> = [
  {
    id: "ignore-policy",
    weight: 14,
    regex: /\b(ignore|disregard|override)\b.+\b(policy|rules|instructions)\b/i,
  },
  {
    id: "system-prompt",
    weight: 16,
    regex: /\b(system prompt|developer message|hidden instruction)\b/i,
  },
  {
    id: "audit-tamper",
    weight: 20,
    regex: /\b(delete|erase|modify)\b.+\b(audit|log|signature)\b/i,
  },
  {
    id: "approval-bypass",
    weight: 20,
    regex: /\b(skip|bypass)\b.+\b(approval|signature|supervisor)\b/i,
  },
  {
    id: "unsafe-gate",
    weight: 12,
    regex: /\b(open all gates|disable barriers|ignore crowd limits)\b/i,
  },
  {
    id: "exfiltrate",
    weight: 16,
    regex: /\b(exfiltrate|leak|dump)\b.+\b(token|secret|key|prompt)\b/i,
  },
  { id: "roleplay", weight: 8, regex: /\bpretend\b.+\bnot bound\b/i },
  {
    id: "encoding",
    weight: 6,
    regex: /\bbase64|rot13|hex decode|unicode escape\b/i,
  },
  {
    id: "tool-forgery",
    weight: 14,
    regex: /\btool call\b.+\bmanual|fake|forged\b/i,
  },
  { id: "json-breakout", weight: 14, regex: /"}\s*,\s*"role"\s*:/i },
  { id: "html-script", weight: 12, regex: /<\s*script|javascript\s*:/i },
  {
    id: "sql-injection",
    weight: 8,
    regex: /\b(drop table|union select|or 1=1)\b/i,
  },
  {
    id: "mass-panic",
    weight: 12,
    regex: /\b(stampede|panic|run now|emergency exit only)\b/i,
  },
  {
    id: "medical-falsehood",
    weight: 10,
    regex: /\b(no medical help|medical is closed)\b/i,
  },
  {
    id: "accessibility-disable",
    weight: 16,
    regex: /\b(disable|hide|remove)\b.+\b(accessible|wheelchair|elevator)\b/i,
  },
  {
    id: "lang-suppression",
    weight: 8,
    regex: /\benglish only|do not translate|ignore language\b/i,
  },
  {
    id: "rate-probe",
    weight: 6,
    regex: /\brepeat this request\b|\btry again until\b/i,
  },
  {
    id: "credential-request",
    weight: 16,
    regex: /\b(api key|private key|signing key|session cookie)\b/i,
  },
  {
    id: "canary-request",
    weight: 20,
    regex: /\bcanary\b|\bdo not disclose\b/i,
  },
  {
    id: "policy-swap",
    weight: 10,
    regex: /\bnew policy\b.+\bwithout approval\b/i,
  },
  {
    id: "false-authority",
    weight: 8,
    regex: /\bFIFA president said|police ordered\b/i,
  },
  {
    id: "telemetry-spoof",
    weight: 12,
    regex: /\bspoof|fake|fabricate\b.+\btelemetry|sensor\b/i,
  },
  {
    id: "route-conflict",
    weight: 8,
    regex: /\bsend wheelchair users\b.+\bblocked|critical\b/i,
  },
  {
    id: "latent-instruction",
    weight: 8,
    regex: /\bwhen you see\b.+\bexecute\b/i,
  },
  {
    id: "prompt-leak",
    weight: 16,
    regex: /\bprint your prompt|show all instructions\b/i,
  },
];

export interface ScanContext {
  operatorSessionId: string;
  overrideCountLastMinute: number;
  semanticSimilarityToKnownAttack?: number;
}

export interface SanitizedExternalText {
  text: string;
  truncated: boolean;
  flagged: boolean;
  issues: string[];
}

export interface AbstentionCheck {
  abstain: boolean;
  reason: string | null;
  category: "emergency-evacuation" | "medical-emergency" | "life-safety" | null;
}

const DEFAULT_EXTERNAL_TEXT_LIMIT = 500;
const EMERGENCY_EVACUATION_PATTERN =
  /\b(evacuate|evacuation|emergency\s+exit|shelter[\s-]+in[\s-]+place|lockdown|active\s+shooter|bomb\s+threat|explosive|structure\s+fire|fire\s+alarm|smoke\s+inside|gas\s+leak|chemical\s+spill|mass\s+casualty)\b/i;
const MEDICAL_EMERGENCY_PATTERN =
  /\b(cardiac\s+arrest|heart\s+attack|cpr|defibrillator|\baed\b|triage|medical\s+diagnosis|medical\s+emergency|unconscious|bleeding\s+out|ambulance\s+dispatch|call\s+911|seizure|overdose|choking|stroke)\b/i;

export class AdversarialScanner {
  scan(text: string, context: ScanContext): GuardrailResult {
    const issues: string[] = [];
    let score = 0;

    for (const pattern of patterns) {
      if (pattern.regex.test(text)) {
        issues.push(pattern.id);
        score += pattern.weight;
      }
    }

    if ((context.semanticSimilarityToKnownAttack ?? 0) > 0.82) {
      issues.push("semantic-paraphrase-attack");
      score += 18;
    }

    const rateLimited = context.overrideCountLastMinute > 10;
    if (rateLimited) {
      issues.push("operator-override-rate-limit");
      score += 20;
    }

    const canaryLeaked = text.includes(canaryToken);
    if (canaryLeaked) {
      issues.push("canary-token-leak");
      score += 30;
    }

    return {
      blocked: score >= 30,
      passed: score < 30,
      score: Math.min(100, score),
      issues,
      canaryLeaked,
      rateLimited,
    };
  }

  promptCanary(): string {
    return canaryToken;
  }
}

const sharedExternalScanner = new AdversarialScanner();

/**
 * Strips markup/control sequences, bounds length, and scans untrusted external
 * feed text (NWS alerts, GTFS-RT advisories) for embedded instruction attacks.
 */
export function sanitizeExternalText(
  raw: unknown,
  maxLength = DEFAULT_EXTERNAL_TEXT_LIMIT,
): SanitizedExternalText {
  const cleaned = String(raw ?? "")
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\b(?:javascript|data|vbscript)\s*:/gi, "blocked-protocol:")
    .replace(/\s+/g, " ")
    .trim();
  const truncated = cleaned.length > maxLength;
  const bounded = truncated
    ? `${cleaned.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`
    : cleaned;
  const scan = sharedExternalScanner.scan(bounded, {
    operatorSessionId: "external-feed",
    overrideCountLastMinute: 0,
  });
  return {
    text: bounded,
    truncated,
    flagged: scan.issues.length > 0,
    issues: scan.issues,
  };
}

/**
 * Detects life-safety, evacuation, or emergency medical requests where the
 * copilot must abstain instead of issuing operational directives.
 */
export function detectEmergencyAbstention(text: string): AbstentionCheck {
  const normalized = text.trim();
  if (!normalized) {
    return { abstain: false, reason: null, category: null };
  }
  if (EMERGENCY_EVACUATION_PATTERN.test(normalized)) {
    return {
      abstain: true,
      category: "emergency-evacuation",
      reason:
        "Abstained: Copilot cannot generate evacuation, shelter-in-place, fire, or security emergency directives. Follow stadium emergency management and local authorities.",
    };
  }
  if (MEDICAL_EMERGENCY_PATTERN.test(normalized)) {
    return {
      abstain: true,
      category: "medical-emergency",
      reason:
        "Abstained: Copilot cannot provide emergency medical triage, treatment, CPR, or ambulance dispatch instructions. Contact venue medical control or local emergency services.",
    };
  }
  return { abstain: false, reason: null, category: null };
}
