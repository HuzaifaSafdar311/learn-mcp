export const EMBEDDING_DIMS = 1024;
export const SIMILARITY_THRESHOLD = 0.55;

export interface Embedder {
  embed(text: string): Promise<number[]>;
}

// Deterministic 1024-dim unit vector for offline unit tests and CI.
export function deterministicTestEmbed(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMS).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % EMBEDDING_DIMS;
    vec[idx] = (vec[idx] ?? 0) + 1;
  }

  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function toPgVectorLiteral(vec: number[]): string {
  if (vec.length !== EMBEDDING_DIMS) {
    throw new Error(`Expected ${EMBEDDING_DIMS} dimensions, got ${vec.length}`);
  }
  return `[${vec.join(",")}]`;
}

export function createEmbedder(env: Env): Embedder {
  if (env.USE_TEST_EMBEDDER === "true") {
    return {
      async embed(text: string) {
        return deterministicTestEmbed(text);
      },
    };
  }

  return {
    async embed(text: string): Promise<number[]> {
      const result = (await env.AI.run("@cf/baai/bge-m3", {
        text: [text],
      })) as { data?: number[][] };

      const vec = result.data?.[0];
      if (!vec || vec.length !== EMBEDDING_DIMS) {
        throw new Error(
          `bge-m3 returned invalid vector length: ${vec?.length ?? 0}`,
        );
      }
      return vec;
    },
  };
}
