import type { HairStyle, SuitPattern, SuitStyle, SwimmerLook } from '../types';
import type { Rng } from './rng';

const NAMES = [
  'Finn Rapids', 'Coral Reyes', 'Gil Waters', 'Marina Okafor', 'Splash Gordon', 'Nadia Current',
  'Buoy George', 'Misty Lane', 'Duncan Dive', 'Wade Rivers', 'Brooke Tanaka', 'Lars Laps',
  'Tidal Wavery', 'Ripley Pool', 'Dory Lindqvist', 'Chad Wick', 'Anchor Singh', 'Pearl Diver',
  'Flip Turner', 'Kelp Carlsen', 'Bubbles McGraw', 'Rafael Marea', 'Yuki Nami', 'Otter Haines',
  'Skip Stone', 'Goggles Magee', 'Delta Moreau', 'Moana Kealoha', 'Bay Watson', 'Ebb Flowers',
];
const SKINS = ['#f6d7c3', '#eec1a0', '#dba67e', '#c68a5e', '#a86d44', '#83502f', '#5c3723', '#3d251a'];
const HAIR = ['#1b1714', '#3b2518', '#6b4226', '#a8622c', '#d9b36c', '#7a1f1f', '#b9b4ac'];
const CAPS = ['#ffffff', '#e63946', '#1d3557', '#ffd23f', '#111418'];
/** Suit and accent. */
const SUITS: readonly (readonly [string, string])[] = [
  ['#e63946', '#ffffff'], ['#1d4ed8', '#ffd23f'], ['#0f9d58', '#d9ffe8'], ['#f77f00', '#1b1b2f'],
  ['#7b2cbf', '#f9c6ff'], ['#111418', '#00e5ff'], ['#00a6a6', '#fff1c1'], ['#e0218a', '#1a1a40'],
  ['#ffd23f', '#1d3557'], ['#8b1e3f', '#ffb4a2'],
];
const HAIR_STYLES: HairStyle[] = ['cap', 'short', 'long', 'bun', 'mohawk', 'bald'];
const SUIT_STYLES: SuitStyle[] = ['briefs', 'jammers', 'onepiece', 'fullsuit'];
const PATTERNS: SuitPattern[] = ['plain', 'stripe', 'split', 'chevron'];

export function npcField(count: number, player: { name: string; look: SwimmerLook }, rng: Rng): { name: string; look: SwimmerLook }[] {
  // Cycling through a shuffled list uses every option before repeating one.
  const deal = <T>(items: readonly T[]): ((i: number) => T) => {
    const order = rng.shuffle(items);
    return (i) => order[i % order.length];
  };
  const taken = player.look.suitColor.toLowerCase();
  const name = deal(NAMES.filter((n) => n !== player.name));
  const suit = deal(SUITS.filter(([c]) => c !== taken));
  const [skin, hair, cap] = [deal(SKINS), deal(HAIR), deal(CAPS)];
  const [hairStyle, suitStyle, pattern] = [deal(HAIR_STYLES), deal(SUIT_STYLES), deal(PATTERNS)];
  return Array.from({ length: count }, (_, i) => ({
    name: name(i),
    look: {
      skin: skin(i),
      hairStyle: hairStyle(i),
      hairColor: hairStyle(i) === 'cap' ? cap(i) : hair(i),
      suitStyle: suitStyle(i),
      suitPattern: pattern(i),
      suitColor: suit(i)[0],
      suitAccent: suit(i)[1],
      goggles: rng.next() < 0.85,
      goggleColor: suit(i + 3)[0],
      height: rng.range(0.93, 1.08),
      build: rng.range(0.88, 1.18),
    },
  }));
}
