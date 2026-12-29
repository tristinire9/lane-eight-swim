import type { Difficulty, HairStyle, PlayerProfile, RaceDistance, SuitPattern, SuitStyle, SwimmerLook } from '../types';

const KEY = 'lane-eight.save';

export const HAIR_STYLES: readonly HairStyle[] = ['cap', 'short', 'long', 'bun', 'mohawk', 'bald'];
export const SUIT_STYLES: readonly SuitStyle[] = ['briefs', 'jammers', 'onepiece', 'fullsuit'];
export const SUIT_PATTERNS: readonly SuitPattern[] = ['plain', 'stripe', 'split', 'chevron'];
export const DISTANCES: readonly RaceDistance[] = [25, 50, 100];
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];
export const HEIGHT = [0.92, 1.08] as const;
export const BUILD = [0.85, 1.2] as const;
export const NAME_MAX = 12;

export interface Save {
  profile: PlayerProfile;
  distance: RaceDistance;
  difficulty: Difficulty;
  /** Seconds, by "50-medium". */
  bests: Record<string, number>;
  /** Coach hints the player no longer needs. */
  learned: string[];
}

export const bestKey = (distance: RaceDistance, difficulty: Difficulty): string => `${distance}-${difficulty}`;

const DEFAULT_LOOK: SwimmerLook = {
  skin: '#b9794f',
  hairStyle: 'cap',
  hairColor: '#ff4b1f',
  suitStyle: 'jammers',
  suitPattern: 'stripe',
  suitColor: '#0b3a5b',
  suitAccent: '#ff4b1f',
  goggles: true,
  goggleColor: '#1f2a33',
  height: 1,
  build: 1,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const oneOf = <T>(v: unknown, all: readonly T[], or: T): T => (all.includes(v as T) ? (v as T) : or);
const color = (v: unknown, or: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : or);
const between = (v: unknown, [lo, hi]: readonly [number, number], or: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or;

export function cleanName(v: string): string {
  return v.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trimStart().slice(0, NAME_MAX);
}

/** Whatever is in storage, made safe: anything missing or malformed falls back to its default. */
export function loadSave(): Save {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* blocked or corrupt */
  }
  const r = isObj(raw) ? raw : {};
  const p = isObj(r.profile) ? r.profile : {};
  const l = isObj(p.look) ? p.look : {};
  const d = DEFAULT_LOOK;
  const bests: Record<string, number> = {};
  if (isObj(r.bests))
    for (const dist of DISTANCES)
      for (const diff of DIFFICULTIES) {
        const t = r.bests[bestKey(dist, diff)];
        if (typeof t === 'number' && Number.isFinite(t) && t > 0) bests[bestKey(dist, diff)] = t;
      }
  return {
    profile: {
      name: typeof p.name === 'string' ? cleanName(p.name) : '',
      look: {
        skin: color(l.skin, d.skin),
        hairStyle: oneOf(l.hairStyle, HAIR_STYLES, d.hairStyle),
        hairColor: color(l.hairColor, d.hairColor),
        suitStyle: oneOf(l.suitStyle, SUIT_STYLES, d.suitStyle),
        suitPattern: oneOf(l.suitPattern, SUIT_PATTERNS, d.suitPattern),
        suitColor: color(l.suitColor, d.suitColor),
        suitAccent: color(l.suitAccent, d.suitAccent),
        goggles: typeof l.goggles === 'boolean' ? l.goggles : d.goggles,
        goggleColor: color(l.goggleColor, d.goggleColor),
        height: between(l.height, HEIGHT, d.height),
        build: between(l.build, BUILD, d.build),
      },
    },
    distance: oneOf(r.distance, DISTANCES, 50),
    difficulty: oneOf(r.difficulty, DIFFICULTIES, 'easy'),
    bests,
    learned: Array.isArray(r.learned) ? r.learned.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
  };
}

export function writeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* private mode or full: the choices last for this visit */
  }
}
