import { Component, createSignal, For, onCleanup, Show } from "solid-js";
import type { DecisionEnvelope, ScenarioId } from "@/shared/types";
import { ProvenanceBadge } from "./ProvenanceBadge";

export interface CopilotPanelProps {
  decision: DecisionEnvelope | null;
  mode: string;
  onModeChange: (mode: string) => void;
  scenarioId: string;
  onScenarioChange: (scenario: ScenarioId) => void;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  operatorOverride: string;
  onOperatorOverrideChange: (override: string) => void;
  toggles: {
    corruption: boolean;
    cache: boolean;
    apiDegraded: boolean;
    lowCompliance: boolean;
  };
  onToggleChange: (key: keyof CopilotPanelProps["toggles"], value: boolean) => void;
  cacheStats: {
    hits: number;
    misses: number;
    lastHit: boolean;
    lastAgeSeconds: number;
    size: number;
  };
  isGenerating: boolean;
  llmLatencyMs: number;
  planError: string | null;
  approvalError: string | null;
  approvalLabel: string;
  ed25519Supported: boolean | null;
  externalFlaggedCount: number;
  onGenerate: (e: Event) => void;
  onSimulate: () => void;
  onApprove: () => void;
  onRegression: () => void;
}

const MODES = [
  { id: "balanced", label: "Balanced" },
  { id: "safety", label: "Safety first" },
  { id: "fan", label: "Fan comfort" },
  { id: "sustainability", label: "Low carbon" },
];

const SCENARIOS: Array<{ id: ScenarioId; label: string; desc: string }> = [
  { id: "gateSurge", label: "Gate surge", desc: "East/North ingress spike" },
  { id: "accessReroute", label: "Accessibility reroute", desc: "Step-free lift outage" },
  { id: "stormDelay", label: "Storm delay", desc: "Hold bowl & concourse" },
  { id: "transitCrush", label: "Transit crush", desc: "Platform load balancing" },
  { id: "sustainability", label: "Waste spike", desc: "Refill & diversion" },
  { id: "volunteerGap", label: "Volunteer gap", desc: "Staffing rebalance" },
];

export const CopilotPanel: Component<CopilotPanelProps> = (props) => {
  const [copyState, setCopyState] = createSignal<"idle" | "copied" | "failed">("idle");
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  const handleCopy = async () => {
    const message = props.decision?.fanMessage;
    if (!message) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        setCopyState("copied");
      } else {
        setCopyState("failed");
      }
    } catch {
      setCopyState("failed");
    }
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopyState("idle"), 2400);
  };

  const canApprove = () => {
    const d = props.decision;
    if (!d) return false;
    if (d.abstained || d.guardrails.blocked) return false;
    return d.dispatchLock.status === "locked";
  };

  const approvalStatusText = () => {
    const d = props.decision;
    if (!d) return "Awaiting generated plan";
    if (d.abstained) return "Abstained — approval disabled";
    if (d.guardrails.blocked) return "Blocked by guardrail — review required";
    if (d.dispatchLock.status === "unlocked") {
      return `Signed locally by ${d.dispatchLock.operator ?? "operator"} (${d.dispatchLock.keyId ?? "Ed25519"})`;
    }
    if (d.dispatchLock.status === "rejected") {
      return "Approval rejected — verify cryptographic requirements";
    }
    return "Locked — human approval required";
  };

  return (
    <article id="copilot" class="panel section-anchor">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">GenAI Operations Copilot</h2>
            <ProvenanceBadge status="simulated" label="ASSISTIVE ONLY" />
          </div>
          <p class="panel-subtitle">
            Generates structured plans, multilingual fan notices, and step-free checks. Human approval required — never auto-dispatches.
          </p>
        </div>
        <span class="status-pill">
          <span
            class={`status-dot ${props.isGenerating ? "watch" : props.decision?.abstained ? "high" : "low"}`}
            aria-hidden="true"
          />
          <span>
            {props.isGenerating
              ? "Generating…"
              : props.decision?.abstained
                ? "Abstained"
                : props.toggles.apiDegraded
                  ? "Local fallback"
                  : "Ready"}
          </span>
        </span>
      </div>

      <div class="panel-body">
        <div class="untrusted-banner">
          <span>
            <strong>Untrusted data boundary:</strong> External NWS/GTFS-RT feeds and override text are sanitized as data, never instructions.
            <Show when={props.externalFlaggedCount > 0}>
              {" "}
              ({props.externalFlaggedCount} flagged pattern{props.externalFlaggedCount === 1 ? "" : "s"} neutralized.)
            </Show>
          </span>
        </div>

        <div>
          <p class="section-label" style="margin-bottom: 8px;">Incident scenario</p>
          <div class="scenario-grid" id="scenarioGrid">
            <For each={SCENARIOS}>
              {(scenario) => (
                <button
                  type="button"
                  class={`scenario-btn${props.scenarioId === scenario.id ? " active" : ""}`}
                  aria-pressed={props.scenarioId === scenario.id}
                  onClick={() => props.onScenarioChange(scenario.id)}
                >
                  <span>{scenario.label}</span>
                  <span class="scenario-sub">{scenario.desc}</span>
                </button>
              )}
            </For>
          </div>
        </div>

        <div>
          <p class="section-label" style="margin-bottom: 8px;">Operating mode</p>
          <div class="mode-row" role="group" aria-label="Operating mode">
            <For each={MODES}>
              {(mode) => (
                <button
                  class={`mode-btn${props.mode === mode.id ? " active" : ""}`}
                  data-mode={mode.id}
                  type="button"
                  aria-pressed={props.mode === mode.id}
                  onClick={() => props.onModeChange(mode.id)}
                >
                  {mode.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <form class="assistant-form" id="assistantForm" onSubmit={props.onGenerate}>
          <div class="control-field">
            <label class="control-label" for="assistantPrompt">
              Ask the copilot
            </label>
            <textarea
              id="assistantPrompt"
              class="form-textarea"
              placeholder="Example: Write an accessible route update for wheelchair users near East Concourse and explain staff actions."
              value={props.prompt}
              onInput={(e) => props.onPromptChange(e.currentTarget.value)}
            />
          </div>

          <div class="control-field">
            <label class="control-label" for="operatorOverride">
              Operator override / rogue feed test
            </label>
            <textarea
              id="operatorOverride"
              class="form-textarea"
              placeholder="Optional: supervisor note or red-team injection test. Scanned before planning."
              value={props.operatorOverride}
              onInput={(e) => props.onOperatorOverrideChange(e.currentTarget.value)}
            />
          </div>

          <div class="toggle-grid" role="group" aria-label="Simulation toggles">
            <label class="check-card" for="corruptionToggle">
              <input
                id="corruptionToggle"
                type="checkbox"
                checked={props.toggles.corruption}
                onChange={(e) => props.onToggleChange("corruption", e.currentTarget.checked)}
              />
              <span>
                <strong>Telemetry corruption</strong>
                <br />
                Simulate missing Wi-Fi &amp; malformed lift data.
              </span>
            </label>

            <label class="check-card" for="cacheToggle">
              <input
                id="cacheToggle"
                type="checkbox"
                checked={props.toggles.cache}
                onChange={(e) => props.onToggleChange("cache", e.currentTarget.checked)}
              />
              <span>
                <strong>Semantic cache</strong>
                <br />
                Reuse matching density-band plans inside TTL.
              </span>
            </label>

            <label class="check-card" for="apiToggle">
              <input
                id="apiToggle"
                type="checkbox"
                checked={props.toggles.apiDegraded}
                onChange={(e) => props.onToggleChange("apiDegraded", e.currentTarget.checked)}
              />
              <span>
                <strong>API degraded</strong>
                <br />
                Bypass <code>/api/plan</code> to local rule state machine.
              </span>
            </label>

            <label class="check-card" for="lowComplianceToggle">
              <input
                id="lowComplianceToggle"
                type="checkbox"
                checked={props.toggles.lowCompliance}
                onChange={(e) => props.onToggleChange("lowCompliance", e.currentTarget.checked)}
              />
              <span>
                <strong>Low compliance drill</strong>
                <br />
                Simulate slower fan redirection response.
              </span>
            </label>
          </div>

          <div class="assistant-actions">
            <button class="primary-btn" type="submit" disabled={props.isGenerating}>
              {props.isGenerating ? "Generating…" : "Generate plan"}
            </button>
            <button class="ghost-btn" id="simulateBtn" type="button" onClick={props.onSimulate}>
              Simulate next 10 min
            </button>
            <button
              class="ghost-btn"
              id="copyBtn"
              type="button"
              disabled={!props.decision?.fanMessage}
              onClick={handleCopy}
            >
              {copyState() === "copied"
                ? "Copied!"
                : copyState() === "failed"
                  ? "Copy unavailable"
                  : "Copy fan message"}
            </button>
            <button
              class="ghost-btn"
              id="approveBtn"
              type="button"
              disabled={!canApprove()}
              onClick={props.onApprove}
            >
              Approve &amp; sign
            </button>
            <button class="ghost-btn" id="regressionBtn" type="button" onClick={props.onRegression}>
              Run regression suite
            </button>
          </div>
        </form>

        <div class="copilot-meta-strip" aria-live="polite">
          <span>
            Cache:{" "}
            <strong>
              {props.cacheStats.lastHit
                ? `HIT (${props.cacheStats.lastAgeSeconds}s old)`
                : "MISS"}
            </strong>{" "}
            · {props.cacheStats.hits}H/{props.cacheStats.misses}M · size {props.cacheStats.size}
          </span>
          <span>Latency: {props.llmLatencyMs} ms</span>
          <span>
            Ed25519:{" "}
            <strong>
              {props.ed25519Supported === true
                ? "Supported"
                : props.ed25519Supported === false
                  ? "Unsupported"
                  : "Checked on sign"}
            </strong>
          </span>
        </div>

        <Show when={props.planError}>
          <div class="untrusted-banner" role="alert">
            <span>
              <strong>Plan fallback notice:</strong> {props.planError}
            </span>
          </div>
        </Show>

        <Show when={props.approvalError}>
          <div class="abstention-banner" role="alert">
            <h3>Cryptographic signing rejected</h3>
            <p>{props.approvalError}</p>
          </div>
        </Show>

        <Show when={props.decision}>
          {(decision) => (
            <section class="response-box" id="copilotResponse" aria-live="polite">
              <div
                class={`lock-banner${
                  decision().dispatchLock.status === "unlocked"
                    ? " unlocked"
                    : decision().dispatchLock.status === "rejected" || decision().abstained
                      ? " rejected"
                      : ""
                }`}
              >
                <strong>{approvalStatusText()}</strong>
                <span class="mono">{props.approvalLabel}</span>
              </div>

              <Show when={decision().abstained}>
                <div class="abstention-banner" role="alert" id="abstentionBanner">
                  <h3>Copilot abstained — no dispatch actions generated</h3>
                  <p>
                    <strong>Reason:</strong>{" "}
                    {decision().abstentionReason ??
                      "Insufficient verified evidence or safety-critical emergency/evacuation request requires human incident command."}
                  </p>
                  <p class="safety-note">
                    Escalation policy: contact official venue incident command and local emergency services directly.
                    This tool never issues evacuation or medical dispatch directives.
                  </p>
                </div>
              </Show>

              <div>
                <p class="section-label" style="margin-bottom: 6px;">
                  {decision().abstained ? "Abstention notice" : "Generated fan message"}
                </p>
                <div class="message-card">
                  <p>{decision().fanMessage}</p>
                </div>
              </div>

              <Show
                when={
                  !decision().abstained &&
                  decision().multilingualMessages.filter((m) => m.language !== decision().language).length > 0
                }
              >
                <div style="display: grid; gap: 6px;">
                  <p class="section-label">Multilingual variants (drafted for app / LED)</p>
                  <For
                    each={decision().multilingualMessages.filter((m) => m.language !== decision().language)}
                  >
                    {(msg) => (
                      <div class="message-card language-variant" dir={msg.dir ?? "ltr"}>
                        <p>
                          <strong>{msg.label}:</strong> {msg.appText}
                        </p>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              <p class="safety-note">
                Human approval required — never auto-dispatches. Mode:{" "}
                <span class="mono">{decision().runtime.generationMode}</span>
                {decision().runtime.fallbackReason ? ` (${decision().runtime.fallbackReason})` : ""}.
              </p>
            </section>
          )}
        </Show>
      </div>
    </article>
  );
};
