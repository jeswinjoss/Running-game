/**
 * Each runner has its own gear (see entities/Character.js) as well as its own colours.
 * gear: explorer | ranger | scout | relic
 */
export const CHARACTERS = [
  {
    id: 'explorer',
    name: 'Explorer',
    tag: 'Fedora & bedroll',
    colors: { gear: 'explorer', shirt: 0xc2562c, pants: 0x3b4a63, hat: 0x7a5a33, pack: 0x4f6b3a, skin: 0xe0ac80, accent: 0xf0c348, hair: 0x3a2417 },
  },
  {
    id: 'ranger',
    name: 'Ranger',
    tag: 'Hooded archer',
    colors: { gear: 'ranger', shirt: 0x3f6a48, pants: 0x29321f, hat: 0x2f5a3a, pack: 0x5a3a22, skin: 0xdba57a, accent: 0xb9d27a, hair: 0x2a1f16 },
  },
  {
    id: 'scout',
    name: 'Scout',
    tag: 'Goggles & satchel',
    colors: { gear: 'scout', shirt: 0x3a6ea5, pants: 0x2b2b3a, hat: 0xb8452f, pack: 0x6b5a3f, skin: 0xe7bd93, accent: 0xf1e6c4, hair: 0x7a4a22 },
  },
  {
    id: 'relic-hunter',
    name: 'Relic hunter',
    tag: 'Pith helmet & cape',
    colors: { gear: 'relic', shirt: 0x8a4a9b, pants: 0x332238, hat: 0xd8b66a, pack: 0x5c3566, skin: 0xc98a60, accent: 0x4fd1c5, hair: 0x14101a },
  },
];

export const DEFAULT_CHARACTER_ID = CHARACTERS[0].id;

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export function toHex(n) { return `#${n.toString(16).padStart(6, '0')}`; }
