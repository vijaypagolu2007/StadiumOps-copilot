import type { RetrievalChunk, ScenarioId, VenueId } from "@/shared/types";

export interface RagQuery {
  venueId: VenueId;
  scenarioId: ScenarioId;
  tags: string[];
  limit?: number;
}

export class RagClient {
  #pending = new Map<string, Promise<RetrievalChunk[]>>();

  constructor(private readonly worker: Worker) {}

  query(input: RagQuery): Promise<RetrievalChunk[]> {
    const key = JSON.stringify({ ...input, tags: [...input.tags].sort() });
    const existing = this.#pending.get(key);
    if (existing) return existing;

    const request = new Promise<RetrievalChunk[]>((resolve, reject) => {
      const listener = (event: MessageEvent) => {
        if (event.data.key !== key) return;
        window.clearTimeout(timeout);
        this.worker.removeEventListener("message", listener);
        this.#pending.delete(key);
        resolve(event.data.chunks);
      };
      const timeout = window.setTimeout(() => {
        this.worker.removeEventListener("message", listener);
        this.#pending.delete(key);
        reject(new Error("RAG worker timeout"));
      }, 750);
      this.worker.addEventListener("message", listener);
      this.worker.postMessage({ key, type: "rag-query", input });
    });

    this.#pending.set(key, request);
    return request;
  }
}
