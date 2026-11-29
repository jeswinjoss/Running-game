export const CHARACTERS = [
  {
    id: 'explorer',
    name: 'Explorer',
    tag: 'The original',
    colors: { shirt: 0xc2562c, pants: 0x3b4a63, hat: 0x7a5a33, pack: 0x4f6b3a, skin: 0xe0ac80, accent: 0xf0c348, hair: 0x3a2417 },
  },
  {
    id: 'ranger',
    name: 'Ranger',
    tag: 'Blends with the moss',
    colors: { shirt: 0x3f7a4a, pants: 0x29321f, hat: 0x3a2d1e, pack: 0x274029, skin: 0xdba57a, accent: 0xb9d27a, hair: 0x1f1a14 },
  },
  {
    id: 'scout',
    name: 'Scout',
    tag: 'Travels light',
    colors: { shirt: 0x3a6ea5, pants: 0x2b2b3a, hat: 0x6b5a3f, pack: 0x274463, skin: 0xe7bd93, accent: 0xe8e0c8, hair: 0x7a4a22 },
  },
  {
    id: 'relic-hunter',
    name: 'Relic hunter',
    tag: 'Gold runs in the family',
    colors: { shirt: 0x8a4a9b, pants: 0x332238, hat: 0xd4a23c, pack: 0x5c3566, skin: 0xc98a60, accent: 0x4fd1c5, hair: 0x14101a },
  },
];

export const DEFAULT_CHARACTER_ID = CHARACTERS[0].id;

export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

export function toHex(n) { return `#${n.toString(16).padStart(6, '0')}`; }
