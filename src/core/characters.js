/**
 * Each runner has its own gear (see entities/Character.js) as well as its own colours.
 * gear: explorer | ranger | scout | relic
 */
export const CHARACTERS = [
  {
    id: 'wanderer',
    name: 'Wanderer',
    tag: 'Real 3D runner',
    build: { h: 1, w: 1, head: 1 },
    // model: use the skinned 3D model (public/models/man.glb). The colours are only used for the portrait backdrop,
    // and to dress the built-in runner while the model is still loading.
    colors: { model: 'man', gear: 'explorer', build: { h: 1.04, w: 1.0, head: 1.0 }, shirt: 0x5a6b4a, pants: 0x3a4468, hat: 0x6b4a2b, pack: 0x4a6b3a, skin: 0xd9a37a, accent: 0x6ee0ff, hair: 0x2a1c12 },
  },
  {
    id: 'explorer',
    name: 'Explorer',
    tag: 'Fedora, vest & whip',
    build: { h: 1.04, w: 1.0, head: 1.0 },
    colors: { gear: 'explorer', build: { h: 1.04, w: 1.0, head: 1.0 }, shirt: 0xd08a3e, pants: 0x3a4468, hat: 0x6b4a2b, pack: 0x4a6b3a, skin: 0xe0ac80, accent: 0xe0523a, hair: 0x3a2417 },
  },
  {
    id: 'ranger',
    name: 'Ranger',
    tag: 'Hooded archer',
    build: { h: 1.09, w: 0.93, head: 0.96 },
    colors: { gear: 'ranger', build: { h: 1.09, w: 0.93, head: 0.96 }, shirt: 0x4d7a3a, pants: 0x2b3322, hat: 0x2e6b57, pack: 0x6a4527, skin: 0xdba57a, accent: 0xc4e86b, hair: 0x6b3a1e },
  },
  {
    id: 'scout',
    name: 'Scout',
    tag: 'Aviator cap & goggles',
    build: { h: 0.94, w: 0.95, head: 1.14 },
    colors: { gear: 'scout', build: { h: 0.94, w: 0.95, head: 1.14 }, shirt: 0x2f86c8, pants: 0x3a3350, hat: 0xa04a2a, pack: 0x7a5f3a, skin: 0xe7bd93, accent: 0xf4d35e, hair: 0x2a1a12 },
  },
  {
    id: 'relic-hunter',
    name: 'Relic hunter',
    tag: 'Pith helmet & cape',
    build: { h: 1.0, w: 1.1, head: 0.98 },
    colors: { gear: 'relic', build: { h: 1.0, w: 1.1, head: 0.98 }, shirt: 0x7a2f4f, pants: 0x2a2230, hat: 0xe3cf9a, pack: 0x5b2a6b, skin: 0xc98a60, accent: 0x4fd1c5, hair: 0x14101a },
  },
];

export const DEFAULT_CHARACTER_ID = CHARACTERS[0].id;

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export function toHex(n) { return `#${n.toString(16).padStart(6, '0')}`; }
