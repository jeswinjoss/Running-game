import re,json
def sub(p,a,b,c=1):
    s=open(p).read(); assert s.count(a)>=1,(p,a); open(p,'w').write(s.replace(a,b,c))
T='src/world/TrackSegment.js'
s=open(T).read()
sub(T,"import { TRACK } from '../core/constants.js';","import { TRACK } from '../core/constants.js';\nimport { DEVICE } from '../core/device.js';\nimport { NaturePatch } from './Nature.js';")
s=open(T).read()
# jungle: drop the primitive plants
a=s.index("      trunk: this._inst(P, geo.trunk"); b=s.index("      stem: this._inst(P, geo.stem")
s=s[:a]+s[b:]
s=s.replace("      shaft: this._inst(P, geo.pillar, mat.ruin, this.n.pillar","      shaft: this._inst(P, geo.pillar, mat.ruin, this.n.pillar",1)
a=s.index("      gTrunk: this._inst"); b=s.index("      wall: this._inst")
s=s[:a]+s[b:]
s=s.replace("this.n = { tree: T, bush: 10, rock: 8, mush: 12, pillar: 2 };","this.n = { mush: 12, pillar: 2 };").replace("const P = this.jungle, T = 12;","const P = this.jungle;")
s=s.replace("    this.inst = {\n","    this.jungleNature = new NaturePatch(this.shared.nature, 64);\n    P.add(this.jungleNature.mesh);\n    this.inst = {\n",1)
s=s.replace("    this.kInst = {\n","    this.kingdomNature = new NaturePatch(this.shared.nature, 40);\n    P.add(this.kingdomNature.mesh);\n    this.kInst = {\n",1)
# jungle dressing
a=s.index("    let ti = 0, bi = 0"); b=s.index("      for (let k = 0; k < 6; k++) {\n        const s = 0.7 + r() * 1.1;")
s=s[:a]+'''    let mi = 0, pi = 0;
    const N = this.jungleNature;
    const lite = DEVICE.lowEnd;
    const pick = (list) => list[(r() * list.length) | 0];
    // one slot per plant along the segment (jittered), so they spread out instead of piling up
    const row = (count, names, side, near, spread, hMin, hMax, tint) => {
      for (let k = 0; k < count; k++) {
        const z = ((k + r()) / count - 0.5) * L;
        N.add(pick(names), side * (edge + near + r() * spread), z, hMin + r() * (hMax - hMin), tint, edge + 0.55);
      }
    };
    N.begin();

    for (const side of [-1, 1]) {
      row(lite ? 4 : 6, JUNGLE_TREES, side, 2.6, 11, 5.5, 9, 0xc8d8c0);
      row(lite ? 4 : 7, UNDERGROWTH, side, 0.7, 4, 0.8, 1.6, 0xd4e0cc);
      row(lite ? 3 : 6, FLOWERS, side, 0.55, 2.5, 0.45, 0.9, 0xffffff);
      row(lite ? 2 : 4, GROUND, side, 0.8, 5, 0.5, 1.2, 0xdddddd);
'''+s[b:]
s=s.replace("    this._flush(I);\n  }\n\n  _dressFantasy","    N.end();\n    this._flush(I);\n  }\n\n  _dressFantasy")
# kingdom dressing
a=s.index("    let gi = 0, bi = 0"); b=s.index("      // a crumbling stretch of the old kingdom wall")
s=s[:a]+'''    let wi = 0, si = 0, ti = 0, hi = 0, ci = 0, pi = 0;
    const N = this.kingdomNature;
    const lite = DEVICE.lowEnd;
    const pick = (list) => list[(r() * list.length) | 0];
    const row = (count, names, side, near, spread, hMin, hMax, tint) => {
      for (let k = 0; k < count; k++) {
        const z = ((k + r()) / count - 0.5) * L;
        N.add(pick(names), side * (edge + near + r() * spread), z, hMin + r() * (hMax - hMin), tint, edge + 0.55);
      }
    };
    N.begin();

    for (const side of [-1, 1]) {
      row(lite ? 3 : 4, ANCIENT_TREES, side, 3.6, 10, 9, 14, 0xb8b098);
      row(lite ? 3 : 5, ANCIENT_GROUND, side, 0.9, 4.5, 0.8, 1.7, 0xc8bca0);
      row(lite ? 2 : 3, GROUND, side, 0.8, 5, 0.6, 1.3, 0xc0b49c);
'''+s[b:]
i=s.index("    this._flush(I);",s.index("I.archGold.setMatrixAt(0, ZERO)"))
s=s[:i]+"    N.end();\n"+s[i:]
s=s.replace("  dispose() {\n","  dispose() {\n    this.jungleNature.dispose();\n    this.kingdomNature.dispose();\n",1)
# palettes
a=s.index("const LEAF_TINTS"); b=s.index("const GLOW_TINTS")
s=s[:a]+'''// sprite names from the nature atlas
const JUNGLE_TREES = ['oak-tree', 'oak-tree', 'apple-tree', 'birch-tree', 'willow-tree', 'pine-tree', 'cherry-blossom-tree'];
const UNDERGROWTH = ['bush', 'fern', 'fern', 'hedge', 'lavender-bush'];
const FLOWERS = ['tulip', 'rose', 'daisy-patch', 'forest-mushroom', 'toadstool-cluster', 'cattail'];
const GROUND = ['boulder-rock-set', 'small-rock-set', 'tree-stump', 'fallen-log'];
const ANCIENT_TREES = ['autumn-tree', 'autumn-tree', 'oak-tree', 'pine-tree', 'dead-tree'];
const ANCIENT_GROUND = ['bush', 'fern', 'stone-wall', 'toadstool-cluster'];
'''+s[b:]
for x in ("ROCK_TINTS","ANCIENT_LEAF","ANCIENT_BUSH"):
    s=re.sub(r"const %s = \[.*\n"%x,'',s)
s=s.replace(" * The path itself is 4 merged meshes; all scenery is InstancedMesh (one draw call per kind of object), and\n"," * The path itself is 4 merged meshes; built scenery is InstancedMesh and each world's plants are one sprite mesh, and\n")
open(T,'w').write(s)
E='src/world/Environment.js'
sub(E,"import { TrackSegment }","import { createNatureMaterial } from './Nature.js';\nimport { TrackSegment }")
sub(E,"    this.shared = {\n","    const nature = createNatureMaterial();\n    this._own(nature.material);\n    this._own(nature.map);\n\n    this.shared = {\n      nature: nature.material,\n")
G='src/core/Game.js'
sub(G,"this._models = GlbCharacter.load().then((ok) => {","this._models = Promise.all([GlbCharacter.load(), natureReady]).then(([ok]) => {")
s=open(G).read(); i=s.index("\n",s.rindex("\nimport "  ,0,s.index("class "))+1)
open(G,'w').write(s[:i+1]+"import { natureReady } from '../world/Nature.js';\n"+s[i+1:])
sub('src/core/changelog.js',"export const CHANGELOG = [\n","""export const CHANGELOG = [
  {
    version: '4.13.0',
    date: '2026-12-13',
    title: 'Living nature',
    items: [
      { tag: 'new', text: 'The Lost Jungle and Ancient Kingdom now have painted trees, flowers, ferns, rocks, logs and mushrooms.' },
      { tag: 'better', text: 'All the plants on a stretch of track are drawn in a single step, which is lighter on the device than the old block-shaped ones.' },
    ],
  },
""")
sub('package.json','"4.12.1"','"4.13.0"')
sub('package-lock.json','"version": "4.12.1"','"version": "4.13.0"',2) if '4.12.1' in open('package-lock.json').read() else None
