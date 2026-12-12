import { Alg } from "cubing/alg";

/**
 * Moves that put a solved cube into the case `algorithm` solves, i.e. its
 * inverse. Null when the notation can't be parsed (user-written algorithms may
 * use their own).
 */
export function setupFor(algorithm: string): string | null {
  const notation = algorithm.replace(/[‘’′`´]/g, "'").trim();
  if (!notation) return null;
  try {
    return Alg.fromString(notation).invert().toString();
  } catch {
    return null;
  }
}
