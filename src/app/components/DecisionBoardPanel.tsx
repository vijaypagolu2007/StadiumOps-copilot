import { Component, For, Show } from "solid-js";
import type { StoreState } from "@/store/useOpsStore";
import { formatClock, ProvenanceBadge } from "./ProvenanceBadge";

function truncateToken(value: string | undefined, len = 14): string {
  if (!value) return "—";
  return value.length <= len ? value : `${value.slice(0, len)}…`;
}

function modeDescription(mode: string): string {
  const map: Record<string, string> = {
    balanced: "balanced safety and fan-flow target",
    safety: "safety-first threshold",
    fan: "fan comfort threshold",
    sustainability: "low-carbon operating target",
  };
  return map[mode] ?? "balanced safety and fan-flow target";
}

export const DecisionBoardPanel: Component<{ state: StoreState }> = (props) => {
  const d = () => props.state.decision;
  const reg = () => props.state.regressionResults;

  return (
    <article id="decisions" class="panel section-anchor">
      <div class="panel-header">
        <div class="panel-title-wrap">
          <div class="panel-title-line">
            <h2 class="panel-title">Decision Board, Audit Ledger &amp; Regression Suite</h2>
            <ProvenanceBadge status="simulated" label="LOCAL RECORD" />
          </div>
          <p class="panel-subtitle">
            Ranked action proposals, Ed25519 local signed approvals, runtime controls, and in-browser regression checks.
          </p>
        </div>
        <span class="status-pill">
          <span
            class={`status-dot ${d()?.abstained ? "high" : d()?.actions.length ? "low" : "unknown"}`}
            aria-hidden="true"
          />
          <span id="actionCount">
            {d()?.abstained ? "0 actions (abstained)" : `${d()?.actions.length ?? 0} actions`}
          </span>
        </span>
      </div>

      <div class="panel-body ops-grid">
        {/* Left Column: Actions + Signed Audit + Regression Results */}
        <div class="ops-col">
          <div>
            <p class="section-label" style="margin-bottom: 8px;">Recommended actions</p>
            <div id="actionBoard" style="display: grid; gap: 8px;">
              <Show
                when={d()}
                fallback={
                  <div class="empty-state">
                    <strong>No plan generated yet</strong>
                    <span>Select a scenario and click <em>Generate plan</em> in the Copilot panel.</span>
                  </div>
                }
              >
                {(decision) => (
                  <Show
                    when={!decision().abstained && decision().actions.length > 0}
                    fallback={
                      <div class="abstention-banner">
                        <h3>No dispatch actions issued</h3>
                        <p>
                          {decision().abstentionReason ??
                            "Copilot abstained from issuing automated or emergency dispatch actions."}
                        </p>
                      </div>
                    }
                  >
                    <For each={decision().actions}>
                      {(action) => (
                        <div class="action-card">
                          <div class="action-body">
                            <span class="action-title">{action.title}</span>
                            <span class="action-copy">
                              {action.dispatch} Optimized for {modeDescription(props.state.mode)}.
                            </span>
                            <div class="action-tags">
                              <span class="tag-chip info">ch: {action.channel}</span>
                              <Show when={action.physicalBackup}>
                                <span class="tag-chip warn">Physical backup</span>
                              </Show>
                              <Show when={action.requiresApproval}>
                                <span class="tag-chip accent">Approval required</span>
                              </Show>
                            </div>
                          </div>
                          <span class={`priority ${action.priority}`}>{action.priority}</span>
                        </div>
                      )}
                    </For>
                  </Show>
                )}
              </Show>
            </div>
          </div>

          <div>
            <div class="section-head-row" style="margin-bottom: 8px;">
              <p class="section-label">Signed approval audit (Ed25519)</p>
              <span class="tag-chip">{props.state.approvalLabel}</span>
            </div>
            <div class="table-scroll" id="auditLog">
              <Show
                when={props.state.auditLog.length > 0}
                fallback={
                  <div style="padding: 12px;" class="action-copy">
                    No locally signed approvals recorded yet. Use <em>Approve &amp; sign</em> after generating a valid plan.
                  </div>
                }
              >
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Operator</th>
                      <th>Key ID</th>
                      <th>Entry Hash</th>
                      <th>Signature</th>
                      <th>Status</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={props.state.auditLog}>
                      {(entry) => (
                        <tr>
                          <td class="nowrap">
                            <strong>{entry.operator}</strong>
                            <div class="action-copy">{entry.actionCount} actions</div>
                          </td>
                          <td class="mono nowrap">{truncateToken(entry.keyId, 16)}</td>
                          <td class="mono nowrap">{truncateToken(entry.entryHash, 14)}</td>
                          <td class="mono nowrap">{truncateToken(entry.signature, 14)}</td>
                          <td class="nowrap">
                            <span class={`tag-chip ${entry.verified ? "accent" : "danger"}`}>
                              {entry.verified ? "Verified (local)" : "Unverified"}
                            </span>
                          </td>
                          <td class="mono nowrap">{formatClock(entry.timestamp)}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </Show>
            </div>
          </div>

          <div>
            <div class="section-head-row" style="margin-bottom: 8px;">
              <p class="section-label">In-browser regression suite</p>
              <Show when={reg()}>
                {(r) => (
                  <span class={`tag-chip ${r().passed === r().total ? "accent" : "danger"}`}>
                    {r().passed}/{r().total} passed · {formatClock(r().ranAt)}
                  </span>
                )}
              </Show>
            </div>
            <div class="table-scroll" id="regressionResults">
              <Show
                when={reg()}
                fallback={
                  <div style="padding: 12px;" class="action-copy">
                    Not executed yet. Click <em>Run regression suite</em> in Copilot to validate injection guards, Zod v4 schemas, abstention, and semantic cache checks.
                  </div>
                }
              >
                {(r) => (
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Check</th>
                        <th>Result</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={r().checks}>
                        {(check) => (
                          <tr>
                            <td><strong>{check.name}</strong></td>
                            <td>
                              <span class={`tag-chip ${check.passed ? "accent" : "danger"}`}>
                                {check.passed ? "PASS" : "FAIL"}
                              </span>
                            </td>
                            <td class="action-copy">{check.detail}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                )}
              </Show>
            </div>
          </div>
        </div>

        {/* Right Column: Runtime Controls, Verification, JSON Inspector */}
        <div class="ops-col">
          <div>
            <p class="section-label" style="margin-bottom: 8px;">Runtime controls &amp; grounding</p>
            <div class="insight-grid">
              <div class="insight-box">
                <strong>RAG grounding</strong>
                <p id="ragStatus">
                  <Show when={d()} fallback="Waiting for retrieval.">
                    {(decision) => (
                      <>
                        {decision().grounding.length} topology/policy chunks retrieved for {decision().venueName}.
                      </>
                    )}
                  </Show>
                </p>
                <div class="chip-row" id="ragChips">
                  <For each={d()?.grounding ?? []}>
                    {(g) => <span class="tag-chip accent">{g.id}</span>}
                  </For>
                </div>
              </div>

              <div class="insight-box">
                <strong>Schema, cache &amp; fallback</strong>
                <Show
                  when={d()}
                  fallback={
                    <>
                      <p id="schemaStatus">No structured output yet.</p>
                      <p id="cacheStatus">Cache idle (size {props.state.cacheStats.size}).</p>
                      <p id="fallbackStatus">Standby.</p>
                    </>
                  }
                >
                  {(decision) => (
                    <>
                      <p id="schemaStatus">
                        Zod v4 schema valid: <strong>{String(decision().runtime.schemaValid ?? true)}</strong> ({decision().actions.length} actions).
                      </p>
                      <p id="cacheStatus">
                        {decision().runtime.cacheHit
                          ? `Cache HIT (${decision().runtime.cacheAgeSeconds ?? 0}s old).`
                          : decision().abstained
                            ? "Cache bypassed (abstention)."
                            : decision().runtime.generationMode === "local-rule-state-machine"
                              ? "Cache bypassed (local fallback)."
                              : props.state.semanticCacheEnabled
                                ? `Cache MISS (size ${props.state.cacheStats.size}).`
                                : "Semantic cache disabled."}
                      </p>
                      <p id="fallbackStatus">
                        Source: <span class="mono">{decision().runtime.source ?? decision().runtime.generationMode}</span>
                        {decision().runtime.fallbackReason ? ` · ${decision().runtime.fallbackReason}` : ""}
                      </p>
                    </>
                  )}
                </Show>
              </div>

              <div class="insight-box">
                <strong>Guardrails</strong>
                <Show
                  when={d()}
                  fallback={<p id="guardrailStatus">No adversarial issues detected.</p>}
                >
                  {(decision) => (
                    <>
                      <p id="guardrailStatus">
                        {decision().guardrails.blocked
                          ? "Blocked: supervisor review required."
                          : decision().guardrails.issues.length
                            ? "Passed with mitigations."
                            : "Clean — no adversarial issues."}
                      </p>
                      <div class="chip-row" id="guardrailChips">
                        <For
                          each={
                            decision().guardrails.issues.length
                              ? decision().guardrails.issues
                              : ["clean"]
                          }
                        >
                          {(issue) => (
                            <span
                              class={`tag-chip ${
                                decision().guardrails.blocked
                                  ? "danger"
                                  : issue === "clean"
                                    ? "accent"
                                    : "warn"
                              }`}
                            >
                              {issue}
                            </span>
                          )}
                        </For>
                      </div>
                    </>
                  )}
                </Show>
              </div>
            </div>
          </div>

          <div class="insight-box">
            <strong>Fan verification loop (simulated)</strong>
            <p id="verificationStatus">
              <Show
                when={d()}
                fallback={props.state.fanVerification.evidence}
              >
                {(decision) => (
                  <>
                    {decision().verification.statusCopy ?? decision().verification.status}:{" "}
                    {decision().verification.evidence}
                  </>
                )}
              </Show>
            </p>
          </div>

          <details class="json-inspector">
            <summary>
              <span>Inspect raw structured action JSON</span>
              <span class="mono" style="font-size: 0.72rem; color: var(--text-subtle);">
                {d() ? `${d()!.runtime.schemaVersion}` : "empty"}
              </span>
            </summary>
            <pre class="json-box" id="jsonOutput">
              {d() ? JSON.stringify(d(), null, 2) : "{}"}
            </pre>
          </details>
        </div>
      </div>
    </article>
  );
};
