import * as THREE from 'three';
import { BlockType } from '../../types/game';

export interface ModernTexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const TEX_SIZE = 64;
const pairCache = new Map<string, ModernTexturePair>();

function hash2d(x: number, y: number, seed: number): number {
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    clampByte(a[0] + (b[0] - a[0]) * t),
    clampByte(a[1] + (b[1] - a[1]) * t),
    clampByte(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgbStr(c: [number, number, number], delta = 0): string {
  return `rgb(${clampByte(c[0] + delta)},${clampByte(c[1] + delta)},${clampByte(c[2] + delta)})`;
}

function makeCanvas(size = TEX_SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

type PixelPainter = (
  x: number,
  y: number,
  setAlbedo: (r: number, g: number, b: number) => void,
  setHeight: (h: number) => void
) => void;

let currentSmoothMag = true;

function buildTexturePair(key: string, painter: PixelPainter, anisotropy = 4): ModernTexturePair {
  const cached = pairCache.get(key);
  if (cached) return cached;

  const [albedoCanvas, aCtx] = makeCanvas();
  const [bumpCanvas, bCtx] = makeCanvas();
  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const idx = (y * TEX_SIZE + x) * 4;
      let ar = 128, ag = 128, ab = 128;
      let height = 128;
      painter(
        x,
        y,
        (r, g, b) => {
          ar = clampByte(r);
          ag = clampByte(g);
          ab = clampByte(b);
        },
        (h) => {
          height = clampByte(h);
        }
      );

      // Subtle bevel micro-occlusion around block edges for physical depth
      const edgeDist = Math.min(x, y, TEX_SIZE - 1 - x, TEX_SIZE - 1 - y);
      const ao = edgeDist === 0 ? 0.90 : edgeDist === 1 ? 0.95 : edgeDist === 2 ? 0.985 : 1.0;

      aImg.data[idx] = clampByte(ar * ao);
      aImg.data[idx + 1] = clampByte(ag * ao);
      aImg.data[idx + 2] = clampByte(ab * ao);
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = height;
      bImg.data[idx + 1] = height;
      bImg.data[idx + 2] = height;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = currentSmoothMag ? THREE.LinearFilter : THREE.NearestFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
  bumpMap.generateMipmaps = true;
  bumpMap.anisotropy = anisotropy;

  const pair = { map, bumpMap };
  pairCache.set(key, pair);
  return pair;
}

function paintWool(
  base: [number, number, number],
  light: [number, number, number],
  dark: [number, number, number],
  seed: number
): PixelPainter {
  return (x, y, setAlbedo, setHeight) => {
    const weaveX = ((x >> 1) + (y >> 2)) % 2 === 0;
    const weaveY = ((y >> 1) + (x >> 2)) % 2 === 0;
    const tuft = hash2d(x >> 2, y >> 2, seed);
    const thread = hash2d(x >> 1, y >> 1, seed + 5);
    const fiber = hash2d(x, y, seed + 13);
    const border = x <= 1 || y <= 1 || x >= TEX_SIZE - 2 || y >= TEX_SIZE - 2;

    let col = mixRgb(base, tuft > 0.5 ? light : dark, 0.24);
    col = mixRgb(col, weaveX === weaveY ? light : dark, 0.14);
    col = mixRgb(col, fiber > 0.5 ? light : dark, 0.08 + thread * 0.08);
    if (border) col = mixRgb(col, dark, 0.2);

    setAlbedo(col[0], col[1], col[2]);
    setHeight(112 + (weaveX ? 18 : -10) + (weaveY ? 12 : -6) + tuft * 18 + fiber * 8);
  };
}

function paintMetalOrGemBlock(
  outer: [number, number, number],
  mid: [number, number, number],
  core: [number, number, number],
  highlight: [number, number, number],
  mode: 'metal' | 'diamond' | 'emerald',
  seed: number
): PixelPainter {
  return (x, y, setAlbedo, setHeight) => {
    const d = Math.min(x, y, TEX_SIZE - 1 - x, TEX_SIZE - 1 - y);
    const n = hash2d(x >> 1, y >> 1, seed);
    const fine = hash2d(x, y, seed + 29);
    let col = mid;
    let h = 138;

    if (mode === 'emerald') {
      if (d <= 4) {
        col = mixRgb(outer, mid, 0.3 + fine * 0.1);
        h = 96;
      } else if (d <= 8) {
        col = x < 34 || y < 34 ? highlight : mid;
        h = 158;
      } else if (d <= 16) {
        col = mixRgb(mid, core, 0.45 + n * 0.15);
        h = 182;
      } else if (d <= 20) {
        col = x + y < 64 ? highlight : outer;
        h = 208;
      } else {
        col = mixRgb(core, highlight, (x + y < 56 ? 0.42 : 0.1) + n * 0.14);
        h = 232;
      }
    } else if (mode === 'diamond') {
      if (d <= 3) {
        col = outer;
        h = 102;
      } else if (d <= 7) {
        col = x < 48 && y < 48 ? highlight : mid;
        h = 176;
      } else {
        const diag = ((x + y) % 24) < 5 && d >= 10 && d <= 24;
        const shine = x + y < 44 ? 0.34 : 0.08;
        col = mixRgb(mid, core, 0.42 + n * 0.16);
        if (diag || (x >= 12 && x <= 20 && y >= 12 && y <= 20)) {
          col = mixRgb(col, highlight, 0.62);
          h = 224;
        } else {
          col = mixRgb(col, highlight, shine);
          h = 194 + n * 16;
        }
      }
    } else {
      // Brushed machined metal plates with chamfered frame & bolts
      const brush = hash2d(x >> 3, y, seed + 19);
      const rivet =
        (x >= 9 && x <= 12 && (y >= 9 && y <= 12 || y >= 51 && y <= 54)) ||
        (x >= 51 && x <= 54 && (y >= 9 && y <= 12 || y >= 51 && y <= 54));
      if (d <= 2) {
        col = outer;
        h = 92;
      } else if (d <= 6) {
        col = x < 56 && y < 56 ? highlight : outer;
        h = 172;
      } else if (d <= 8) {
        col = mixRgb(outer, mid, 0.45);
        h = 122;
      } else if (rivet) {
        col = highlight;
        h = 220;
      } else {
        col = mixRgb(mid, core, 0.35 + brush * 0.28 + fine * 0.08);
        if (x + y < 42) col = mixRgb(col, highlight, 0.2);
        h = 182 + brush * 14;
      }
    }

    setAlbedo(col[0], col[1], col[2]);
    setHeight(h);
  };
}

export function getModernBlockTexturePair(key: string, anisotropy = 4): ModernTexturePair {
  switch (key) {
    case 'grass_top':
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const patch = hash2d(x >> 3, y >> 3, 11);
        const blade = hash2d(x >> 1, y >> 1, 13);
        const fine = hash2d(x, y, 17);
        const base: [number, number, number] = [84, 158, 58];
        const light: [number, number, number] = [112, 186, 74];
        const deep: [number, number, number] = [62, 128, 44];
        let col = mixRgb(base, patch > 0.5 ? light : deep, 0.32);
        col = mixRgb(col, blade > 0.55 ? light : deep, 0.24);
        col = mixRgb(col, fine > 0.5 ? light : deep, 0.12);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(118 + blade * 28 + fine * 14);
      }, anisotropy);

    case 'grass_side':
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const fringe = 11 + Math.round(hash2d(x >> 2, 0, 21) * 7 + hash2d(x >> 1, 1, 22) * 3);
        const grain = hash2d(x >> 1, y >> 1, 23);
        const micro = hash2d(x, y, 25);
        if (y <= fringe) {
          const gBase: [number, number, number] = [82, 156, 56];
          const gLight: [number, number, number] = [108, 182, 72];
          const gEdge: [number, number, number] = [56, 116, 40];
          const col = y >= fringe - 1 ? gEdge : mixRgb(gBase, gLight, grain * 0.45 + micro * 0.15);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(172 - (y >= fringe - 1 ? 28 : 0) + micro * 12);
        } else {
          const dBase: [number, number, number] = [126, 88, 60];
          const dDark: [number, number, number] = [96, 65, 42];
          const dLight: [number, number, number] = [146, 105, 72];
          const pebble = hash2d(x >> 2, y >> 2, 29) > 0.87 && hash2d(x >> 1, y >> 1, 30) > 0.4;
          let col = pebble
            ? ([124, 120, 114] as [number, number, number])
            : mixRgb(dBase, grain > 0.5 ? dLight : dDark, 0.36);
          col = mixRgb(col, micro > 0.5 ? dLight : dDark, 0.12);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(pebble ? 156 : 112 + grain * 20 + micro * 8);
        }
      }, anisotropy);

    case 'dirt':
    case `tex_${BlockType.DIRT}`:
      return buildTexturePair('dirt', (x, y, setAlbedo, setHeight) => {
        const n = hash2d(x >> 2, y >> 2, 31);
        const p = hash2d(x >> 2, y >> 2, 37);
        const fine = hash2d(x, y, 39);
        const base: [number, number, number] = [126, 88, 60];
        const dark: [number, number, number] = [96, 64, 42];
        const light: [number, number, number] = [146, 106, 74];
        const isPebble = p > 0.88 && hash2d(x >> 1, y >> 1, 40) > 0.45;
        let col = isPebble ? ([124, 119, 112] as [number, number, number]) : mixRgb(base, n > 0.5 ? light : dark, 0.38);
        col = mixRgb(col, fine > 0.5 ? light : dark, 0.14);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(isPebble ? 158 : 112 + n * 24 + fine * 10);
      }, anisotropy);

    case `tex_${BlockType.STONE}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const strata = hash2d(x >> 3, y >> 2, 41);
        const fine = hash2d(x >> 1, y >> 1, 43);
        const micro = hash2d(x, y, 45);
        const base: [number, number, number] = [124, 130, 138];
        const light: [number, number, number] = [148, 155, 164];
        const dark: [number, number, number] = [96, 102, 110];
        const seam = ((y % 16 === 0 || y % 16 === 1) && hash2d(x >> 3, y >> 1, 47) > 0.52);
        let col = mixRgb(base, strata > 0.5 ? light : dark, 0.3);
        col = mixRgb(col, fine > 0.5 ? light : dark, 0.16);
        col = mixRgb(col, micro > 0.5 ? light : dark, 0.08);
        if (seam) col = mixRgb(col, dark, 0.48);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(seam ? 92 : 122 + strata * 20 + fine * 12);
      }, anisotropy);

    case `tex_${BlockType.COBBLESTONE}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        // Irregular rounded cobblestone blocks with recessed mortar grooves
        const row = Math.floor(y / 16);
        const ly = y % 16;
        const rowShift = (row % 2) * 11 + Math.round(hash2d(0, row, 171) * 7);
        const colIdx = Math.floor((x + rowShift) / 16);
        const lx = (x + rowShift) % 16;
        const dx = Math.abs(lx - 7.5) / 7.5;
        const dy = Math.abs(ly - 7.5) / 7.5;
        const wobble = (hash2d(x >> 1, y >> 1, 173) - 0.5) * 0.18;
        const stoneDist = Math.hypot(dx * 0.95, dy * 1.05) + wobble;
        const stoneTone = hash2d(colIdx, row, 177);
        const grain = hash2d(x >> 1, y >> 1, 179);
        const micro = hash2d(x, y, 181);
        const mortar: [number, number, number] = [66, 70, 76];
        const base: [number, number, number] = [118, 122, 128];
        const light: [number, number, number] = [156, 160, 166];
        const dark: [number, number, number] = [84, 88, 95];

        if (stoneDist > 0.88) {
          const m = mixRgb(mortar, dark, micro * 0.3);
          setAlbedo(m[0], m[1], m[2]);
          setHeight(68 + micro * 12);
        } else {
          let col = mixRgb(base, stoneTone > 0.5 ? light : dark, 0.38);
          col = mixRgb(col, grain > 0.5 ? light : dark, 0.18);
          col = mixRgb(col, micro > 0.5 ? light : dark, 0.08);
          if (lx <= 2 || ly <= 2) col = mixRgb(col, light, 0.24);
          if (stoneDist > 0.72) col = mixRgb(col, mortar, 0.35);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(138 + (1 - stoneDist) * 42 + grain * 14);
        }
      }, anisotropy);

    case `tex_${BlockType.STONE_BRICKS}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const row = Math.floor(y / 16);
        const localY = y % 16;
        const offset = row % 2 === 0 ? 0 : 16;
        const localX = (x + offset) % 32;
        const isMortar = localY <= 1 || localX <= 1;
        const brickSeed = hash2d((x + offset) >> 5, row, 191);
        const grain = hash2d(x >> 1, y >> 1, 193);
        const micro = hash2d(x, y, 197);
        if (isMortar) {
          const m = 72 + (micro - 0.5) * 12;
          setAlbedo(m, m + 2, m + 5);
          setHeight(76);
        } else {
          const base: [number, number, number] = [126, 131, 138];
          const light: [number, number, number] = [150, 155, 162];
          const dark: [number, number, number] = [96, 101, 108];
          let col = mixRgb(base, brickSeed > 0.5 ? light : dark, 0.34);
          col = mixRgb(col, grain > 0.5 ? light : dark, 0.16);
          col = mixRgb(col, micro > 0.5 ? light : dark, 0.08);
          if (localY === 2 || localX === 2) col = mixRgb(col, light, 0.24);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(148 + grain * 16 + micro * 6);
        }
      }, anisotropy);

    case `tex_${BlockType.WOOD}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const plankIdx = Math.floor(y / 16);
        const localY = y % 16;
        const offsetX = plankIdx % 2 === 0 ? 0 : 32;
        const seamV = ((x + offsetX) % 64) <= 1;
        const seamH = localY <= 1;
        const grain = hash2d((x + plankIdx * 11) >> 3, y >> 1, 53);
        const fiber = hash2d((x + plankIdx * 7) >> 2, y, 55);
        const plankTone = hash2d(plankIdx, 0, 59);
        const base: [number, number, number] = [164, 120, 74];
        const light: [number, number, number] = [188, 142, 90];
        const dark: [number, number, number] = [128, 90, 50];
        let col = mixRgb(base, plankTone > 0.5 ? light : dark, 0.22);
        col = mixRgb(col, grain > 0.5 ? light : dark, 0.22);
        col = mixRgb(col, fiber > 0.5 ? light : dark, 0.10);
        if (seamH || seamV) col = mixRgb(dark, [84, 54, 28], 0.5);
        else if (localY === 2) col = mixRgb(col, light, 0.22);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(seamH || seamV ? 82 : 134 + grain * 16 + fiber * 8);
      }, anisotropy);

    case `tex_${BlockType.LEAVES}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const cluster = hash2d(x >> 3, y >> 3, 61);
        const leaf = hash2d(x >> 1, y >> 1, 67);
        const fine = hash2d(x, y, 69);
        const base: [number, number, number] = [56, 132, 46];
        const light: [number, number, number] = [88, 168, 66];
        const shadow: [number, number, number] = [30, 78, 28];
        let col = mixRgb(base, cluster > 0.45 ? light : shadow, 0.45);
        if (leaf > 0.72) col = mixRgb(col, light, 0.35);
        else if (leaf < 0.22) col = mixRgb(col, shadow, 0.5);
        col = mixRgb(col, fine > 0.5 ? light : shadow, 0.12);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(106 + leaf * 52 + fine * 10);
      }, anisotropy);

    case 'tex_18': // Cherry Log
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const bark = hash2d(x >> 1, y >> 2, 71);
        const fine = hash2d(x, y >> 1, 72);
        const stripe = ((x + Math.floor(y / 10)) % 14 <= 1) && hash2d(x >> 1, y >> 2, 73) > 0.4;
        const base: [number, number, number] = [62, 36, 46];
        const light: [number, number, number] = [90, 54, 68];
        const dark: [number, number, number] = [38, 20, 28];
        let col = mixRgb(base, bark > 0.5 ? light : dark, 0.35);
        col = mixRgb(col, fine > 0.5 ? light : dark, 0.14);
        if (stripe) col = mixRgb(col, [176, 118, 138], 0.4);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(stripe ? 152 : 112 + bark * 24 + fine * 10);
      }, anisotropy);

    case 'tex_19': // Cherry Leaves
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const cluster = hash2d(x >> 3, y >> 3, 79);
        const petal = hash2d(x >> 1, y >> 1, 83);
        const fine = hash2d(x, y, 85);
        const base: [number, number, number] = [232, 154, 186];
        const light: [number, number, number] = [248, 202, 220];
        const deep: [number, number, number] = [196, 102, 142];
        let col = mixRgb(base, cluster > 0.45 ? light : deep, 0.4);
        if (petal > 0.72) col = mixRgb(col, light, 0.52);
        else if (petal < 0.2) col = mixRgb(col, deep, 0.5);
        col = mixRgb(col, fine > 0.5 ? light : deep, 0.12);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(114 + petal * 48 + fine * 8);
      }, anisotropy);

    case `tex_${BlockType.RED_WOOL}`:
      return buildTexturePair(
        key,
        paintWool([186, 46, 44], [216, 78, 72], [140, 28, 28], 91),
        anisotropy
      );

    case `tex_${BlockType.BLUE_WOOL}`:
      return buildTexturePair(
        key,
        paintWool([46, 84, 192], [76, 118, 222], [30, 56, 146], 97),
        anisotropy
      );

    case `tex_${BlockType.WHITE_WOOL}`:
      return buildTexturePair(
        key,
        paintWool([214, 218, 226], [234, 238, 244], [182, 188, 198], 101),
        anisotropy
      );

    case `tex_${BlockType.BRICKS}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const row = Math.floor(y / 16);
        const localY = y % 16;
        const offset = row % 2 === 0 ? 0 : 16;
        const localX = (x + offset) % 32;
        const isMortar = localY <= 1 || localX <= 1;
        const brickSeed = hash2d((x + offset) >> 5, row, 107);
        const grain = hash2d(x >> 1, y >> 1, 109);
        const micro = hash2d(x, y, 111);
        if (isMortar) {
          const m = 178 + (micro - 0.5) * 14;
          setAlbedo(m, m - 6, m - 14);
          setHeight(88);
        } else {
          const base: [number, number, number] = [158, 72, 56];
          const warm: [number, number, number] = [178, 88, 68];
          const cool: [number, number, number] = [132, 58, 46];
          let col = mixRgb(base, brickSeed > 0.5 ? warm : cool, 0.55);
          col = mixRgb(col, grain > 0.5 ? warm : cool, 0.22);
          col = mixRgb(col, micro > 0.5 ? warm : cool, 0.1);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(150 + grain * 16 + micro * 6);
        }
      }, anisotropy);

    case `tex_${BlockType.DIAMOND_BLOCK}`:
      return buildTexturePair(
        key,
        paintMetalOrGemBlock([40, 162, 164], [76, 206, 204], [118, 230, 224], [198, 246, 245], 'diamond', 113),
        anisotropy
      );

    case `tex_${BlockType.EMERALD_BLOCK}`:
      return buildTexturePair(
        key,
        paintMetalOrGemBlock([24, 134, 62], [46, 184, 90], [78, 214, 122], [170, 238, 188], 'emerald', 127),
        anisotropy
      );

    case `tex_${BlockType.GOLD_BLOCK}`:
      return buildTexturePair(
        key,
        paintMetalOrGemBlock([186, 130, 20], [228, 180, 48], [242, 208, 84], [252, 234, 158], 'metal', 131),
        anisotropy
      );

    case `tex_${BlockType.IRON_BLOCK}`:
      return buildTexturePair(
        key,
        paintMetalOrGemBlock([150, 156, 166], [196, 202, 210], [216, 222, 228], [238, 242, 246], 'metal', 137),
        anisotropy
      );

    case `tex_${BlockType.OBSIDIAN}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const facet = hash2d(x >> 3, y >> 3, 149);
        const grain = hash2d(x >> 1, y >> 1, 151);
        const micro = hash2d(x, y, 153);
        const vein = Math.abs(((x * 2 + y) % 32) - 16) <= 2 && facet > 0.52;
        const base: [number, number, number] = [24, 18, 38];
        const deep: [number, number, number] = [14, 10, 22];
        const crystal: [number, number, number] = [82, 48, 134];
        let col = mixRgb(base, facet > 0.5 ? crystal : deep, 0.34);
        col = mixRgb(col, grain > 0.5 ? crystal : deep, 0.16);
        col = mixRgb(col, micro > 0.5 ? crystal : deep, 0.06);
        if (vein) col = mixRgb(col, [118, 72, 186], 0.55);
        setAlbedo(col[0], col[1], col[2]);
        setHeight(vein ? 164 : 116 + grain * 26);
      }, anisotropy);

    case `tex_${BlockType.GLOWSTONE}`:
      return buildTexturePair(key, (x, y, setAlbedo, setHeight) => {
        const d = Math.min(x, y, TEX_SIZE - 1 - x, TEX_SIZE - 1 - y);
        const cell = hash2d(x >> 3, y >> 3, 157);
        const fine = hash2d(x >> 1, y >> 1, 159);
        const frame = d <= 3 || ((x >= 30 && x <= 33 || y >= 30 && y <= 33) && d <= 11);
        if (frame) {
          setAlbedo(142, 98, 42);
          setHeight(158);
        } else {
          const warm: [number, number, number] = [234, 184, 82];
          const bright: [number, number, number] = [248, 222, 146];
          const amber: [number, number, number] = [208, 136, 44];
          let col = mixRgb(warm, cell > 0.55 ? bright : amber, 0.45);
          col = mixRgb(col, fine > 0.5 ? bright : amber, 0.18);
          setAlbedo(col[0], col[1], col[2]);
          setHeight(122 + cell * 24 + fine * 10);
        }
      }, anisotropy);

    default:
      return buildTexturePair('default_stone', (x, y, setAlbedo, setHeight) => {
        const n = hash2d(x >> 1, y >> 1, 163);
        const c = 122 + (n - 0.5) * 26;
        setAlbedo(c, c, c);
        setHeight(120 + n * 20);
      }, anisotropy);
  }
}

export function configureModernBlockTextures(smoothMagFilter: boolean, anisotropy: number): void {
  currentSmoothMag = smoothMagFilter;
  const mag = smoothMagFilter ? THREE.LinearFilter : THREE.NearestFilter;
  for (const pair of pairCache.values()) {
    pair.map.magFilter = mag;
    pair.map.anisotropy = anisotropy;
    pair.map.needsUpdate = true;
    pair.bumpMap.anisotropy = anisotropy;
    pair.bumpMap.needsUpdate = true;
  }
}

export function setModernBlockTexturesAnisotropy(anisotropy: number): void {
  configureModernBlockTextures(currentSmoothMag, anisotropy);
}

export { rgbStr };
