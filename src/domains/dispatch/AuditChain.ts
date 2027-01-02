import type { DecisionEnvelope } from "@/shared/types";

export const LOCAL_APPROVAL_LABEL =
  "local signed approval record — no automated dispatch";

export interface AuditSignature {
  keyId: string;
  signature: string;
  signedAt: string;
  previousHash: string;
  entryHash: string;
}

export interface AuditEntry extends AuditSignature {
  decisionId: string;
  operatorId: string;
}

export function hasWebCryptoSubtle(): boolean {
  return (
    typeof globalThis.crypto?.subtle?.generateKey === "function" &&
    typeof globalThis.crypto?.subtle?.sign === "function" &&
    typeof globalThis.crypto?.subtle?.verify === "function"
  );
}

export class AuditChain {
  #entries: AuditEntry[] = [];
  #keyPair?: CryptoKeyPair;
  #keyCreatedAt = 0;

  constructor(private readonly keyTtlMs = 86_400_000) {}

  async checkEd25519Support(): Promise<{ supported: boolean; reason?: string }> {
    try {
      await this.activeKeyPair();
      return { supported: true };
    } catch (error) {
      return {
        supported: false,
        reason:
          error instanceof Error
            ? error.message
            : "WebCrypto Ed25519 is unavailable in this environment.",
      };
    }
  }

  async signDecision(
    decision: DecisionEnvelope,
    operatorId: string,
  ): Promise<AuditSignature> {
    const keyPair = await this.activeKeyPair();
    const previousHash = this.#entries.at(-1)?.entryHash ?? "genesis";
    const signedAt = new Date().toISOString();
    const payload = this.canonicalPayload(
      decision,
      operatorId,
      previousHash,
      signedAt,
    );
    const signatureBytes = await globalThis.crypto.subtle.sign(
      { name: "Ed25519" },
      keyPair.privateKey,
      new TextEncoder().encode(payload),
    );
    const signature = this.hex(signatureBytes);
    const entryHash = await this.sha256(`${payload}.${signature}`);
    const keyId = await this.keyId(keyPair.publicKey);
    const entry = {
      decisionId: decision.id,
      operatorId,
      keyId,
      signature,
      signedAt,
      previousHash,
      entryHash,
    };
    this.#entries.push(entry);
    return entry;
  }

  async verify(
    decision: DecisionEnvelope,
    signature: AuditSignature,
    operatorId: string,
  ): Promise<boolean> {
    if (!this.#keyPair || !hasWebCryptoSubtle()) return false;
    const currentKeyId = await this.keyId(this.#keyPair.publicKey);
    if (signature.keyId !== currentKeyId) return false;
    const payload = this.canonicalPayload(
      decision,
      operatorId,
      signature.previousHash,
      signature.signedAt,
    );
    const pairs = signature.signature.match(/.{1,2}/g) ?? [];
    if (pairs.length === 0 || pairs.length * 2 !== signature.signature.length) {
      return false;
    }
    const bytes = new Uint8Array(pairs.length);
    for (let index = 0; index < pairs.length; index += 1) {
      const parsed = Number.parseInt(pairs[index] ?? "", 16);
      if (!Number.isFinite(parsed)) return false;
      bytes[index] = parsed;
    }
    return globalThis.crypto.subtle.verify(
      { name: "Ed25519" },
      this.#keyPair.publicKey,
      bytes,
      new TextEncoder().encode(payload),
    );
  }

  entries(): readonly AuditEntry[] {
    return this.#entries;
  }

  private canonicalPayload(
    decision: DecisionEnvelope,
    operatorId: string,
    previousHash: string,
    signedAt: string,
  ): string {
    return JSON.stringify({
      decisionId: decision.id,
      operatorId,
      approvedActions: decision.actions
        .filter((action) => action.requiresApproval)
        .map((action) => action.id),
      previousHash,
      signedAt,
    });
  }

  private async activeKeyPair(): Promise<CryptoKeyPair> {
    if (!hasWebCryptoSubtle()) {
      throw new Error(
        "WebCrypto Ed25519 is required; approval signing fails closed without crypto.subtle.",
      );
    }
    if (!this.#keyPair || Date.now() - this.#keyCreatedAt > this.keyTtlMs) {
      try {
        this.#keyPair = (await globalThis.crypto.subtle.generateKey(
          { name: "Ed25519" },
          true,
          ["sign", "verify"],
        )) as CryptoKeyPair;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(
          `WebCrypto Ed25519 is not supported in this browser/runtime (${detail}).`,
          { cause: error },
        );
      }
      this.#keyCreatedAt = Date.now();
    }
    return this.#keyPair;
  }

  private async keyId(publicKey: CryptoKey): Promise<string> {
    const exported = await globalThis.crypto.subtle.exportKey("raw", publicKey);
    return `ed25519-${(await this.sha256(this.hex(exported))).slice(0, 16)}`;
  }

  private async sha256(value: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(value),
    );
    return this.hex(digest);
  }

  private hex(buffer: ArrayBuffer): string {
    return [...new Uint8Array(buffer)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
}
