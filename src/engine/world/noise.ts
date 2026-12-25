/**
 * Deterministic seeded PRNG and 2D value / fractal Brownian motion noise.
 * Guarantees identical worlds for identical seeds without external deps.
 */

export function hash2D(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 2D value noise in range [0, 1]. */
export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);

  const v00 = hash2D(ix, iz, seed);
  const v10 = hash2D(ix + 1, iz, seed);
  const v01 = hash2D(ix, iz + 1, seed);
  const v11 = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fz);
}

export interface FbmOptions {
  octaves?: number;
  frequency?: number;
  lacunarity?: number;
  gain?: number;
}

/** Multi-octave fractal Brownian motion in roughly [0, 1]. */
export function fbm2D(x: number, z: number, seed: number, options: FbmOptions = {}): number {
  const octaves = options.octaves ?? 4;
  let frequency = options.frequency ?? 0.025;
  const lacunarity = options.lacunarity ?? 2.0;
  const gain = options.gain ?? 0.5;

  let amplitude = 1;
  let total = 0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    total += valueNoise2D(x * frequency, z * frequency, seed + i * 1013) * amplitude;
    norm += amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }

  return norm > 0 ? total / norm : 0;
}

export function generateRandomSeed(): number {
  return Math.floor(Math.random() * 899999) + 100000;
}
