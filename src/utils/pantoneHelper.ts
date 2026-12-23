/**
 * Pantone FHI (Fashion, Home + Interiors) Textile Color Helper
 *
 * Recommended structure:
 * 1) Canonical TCX dataset = source of truth (one record per TCX code)
 * 2) Alias map = friendly/business/local names -> canonical TCX code
 * 3) Custom overrides in localStorage = highest priority
 */

import type { PantoneColorSpec } from '../types';

export type PantoneColor = PantoneColorSpec;

export const PANTONE_CATEGORIES = [
  'Neutrals',
  'Browns',
  'Greens',
  'Blues',
  'Pinks',
  'Yellows',
  'Reds',
  'Purples',
  'Custom',
] as const;

type PantoneCategory = NonNullable<PantoneColor['category']>;

type CanonicalPantoneRecord = {
  name: string;   // canonical official-ish name
  hex: string;    // without or with #
  category?: PantoneCategory;
};

/**
 * Normalize user/display color strings for matching.
 */
export function cleanColorStr(str: string): string {
  if (!str) return '';
  return str
    .toLowerCase()
    .trim()
    .replace(/^warna\s+/i, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Normalize hex into #RRGGBB format if valid-ish.
 */
function normalizeHex(hex: string): string {
  if (!hex) return '#94A3B8';
  let v = hex.trim().replace(/^#/, '').toUpperCase();

  if (v.length === 3) {
    v = v.split('').map(ch => ch + ch).join('');
  }

  if (!/^[0-9A-F]{6}$/.test(v)) {
    return '#94A3B8';
  }

  return `#${v}`;
}

/**
 * Extract bare TCX code, e.g.:
 * "14-1803 TCX" -> "14-1803"
 * "14-1803" -> "14-1803"
 */
export function extractBareCode(input: string): string {
  return (input || '')
    .toUpperCase()
    .replace(/\s*TCX\s*/g, '')
    .trim();
}

/**
 * Checks if a code represents a real, official Pantone TCX standard.
 * If false, it's a custom shade with no official TCX code (e.g. Broken White).
 */
export function isOfficialTCXCode(code?: string | null): boolean {
  if (!code || !code.trim()) return false;
  const bare = extractBareCode(code);
  return /^\d{2}-\d{4}$/.test(bare) && bare !== '00-0000';
}

/**
 * Checks whether a bare TCX code belongs to the built-in static canonical dataset.
 */
export function isBuiltInCanonicalTCX(code?: string | null): boolean {
  if (!code || !code.trim()) return false;
  const bare = extractBareCode(code);
  return /^\d{2}-\d{4}$/.test(bare) && Boolean(CANONICAL_TCX_BY_CODE[bare]);
}

/**
 * Normalize code into "NN-NNNN TCX" display format.
 * Returns empty string if the code is blank or placeholder.
 */
export function normalizeCode(code: string): string {
  const raw = (code || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!raw || raw === 'CUSTOM COLOR' || raw === 'CUSTOM' || raw === 'TCX —' || raw === '—' || raw === 'TCX' || raw === 'TCX-CUSTOM') {
    return '';
  }

  const bare = extractBareCode(raw);
  if (/^\d{2}-\d{4}$/.test(bare)) {
    return `${bare} TCX`;
  }

  return raw;
}

/**
 * Normalizes a category label into one of the valid Pantone categories.
 */
export function normalizePantoneCategory(category?: string | null, fallbackName: string = ''): PantoneCategory {
  const clean = (category || '').trim().toLowerCase();
  const matched = PANTONE_CATEGORIES.find(c => c.toLowerCase() === clean);
  if (matched) return matched;
  if (clean.includes('neutral') || clean.includes('grey') || clean.includes('gray') || clean.includes('black') || clean.includes('white')) return 'Neutrals';
  if (clean.includes('brown') || clean.includes('tan') || clean.includes('earth')) return 'Browns';
  if (clean.includes('green') || clean.includes('olive')) return 'Greens';
  if (clean.includes('blue') || clean.includes('navy') || clean.includes('teal')) return 'Blues';
  if (clean.includes('pink') || clean.includes('rose')) return 'Pinks';
  if (clean.includes('yellow') || clean.includes('gold') || clean.includes('orange')) return 'Yellows';
  if (clean.includes('red') || clean.includes('maroon') || clean.includes('crimson')) return 'Reds';
  if (clean.includes('purple') || clean.includes('violet') || clean.includes('lilac')) return 'Purples';
  if (clean === 'custom') return 'Custom';
  return fallbackName ? inferCategory(fallbackName) : 'Custom';
}

/**
 * Optional category guessing if omitted.
 */
function inferCategory(name: string): PantoneCategory {
  const n = cleanColorStr(name);

  if (/(black|white|gray|grey|silver|charcoal|taupe|cream|beige|neutral|stone|cloud|ash|fog|dove|bw|tulang)/.test(n)) return 'Neutrals';
  if (/(brown|coffee|mocha|mocca|camel|tan|umber|cognac|caramel|rust|sepia|choco|espresso|milo|cinnamon|cocoa)/.test(n)) return 'Browns';
  if (/(green|olive|sage|aloe|mint|forest|army|eucalyptus|tea|matcha|pistachio|celadon|emerald|lime)/.test(n)) return 'Greens';
  if (/(blue|navy|denim|teal|aqua|sky|indigo|cerulean|turquoise|cyan)/.test(n)) return 'Blues';
  if (/(pink|rose|blush|coral|salmon|peach|dogwood|fuchsia|magenta)/.test(n)) return 'Pinks';
  if (/(yellow|corn|butter|lemon|gold|amber|mustard|vanilla|custard|ochre|honey)/.test(n)) return 'Yellows';
  if (/(red|scarlet|crimson|maroon|burgundy|brick|terracotta|henna|tomato|chili|wine)/.test(n)) return 'Reds';
  if (/(purple|violet|lavender|lilac|mauve|plum|taro|berry|grape)/.test(n)) return 'Purples';

  return 'Custom';
}

export function inferPantoneCategory(name: string): PantoneCategory {
  return inferCategory(name);
}

/**
 * Generates a textile-appropriate hex swatch when creating a new custom color
 * that does not yet have a Pantone DB entry or user-supplied hex.
 */
export function suggestCustomColorHex(name: string): string {
  const clean = cleanColorStr(name);
  if (!clean) return '#94A3B8';

  const keywordHexMap: Array<[RegExp, string]> = [
    [/brokenwhite|putihtulang|^bw$/, '#FDFBF7'],
    [/snow|brightwhite|purewhite|white/, '#F4F4F0'],
    [/ivory|cream|oat|vanilla|ecru|pearl/, '#EFE4CF'],
    [/beige|sand|khaki|biscotti|latte|champagne/, '#D5C2A5'],
    [/taupe|greige|stone|pebble|ash|mist|fog/, '#B4ADA3'],
    [/charcoal|graphite|slate|darkgr/, '#55585E'],
    [/silver|grey|gray/, '#A9ADB2'],
    [/black|onyx|jet|caviar|obsidian/, '#26282C'],
    [/burgundy|maroon|wine|oxblood|cranberry/, '#6E2B3E'],
    [/terracotta|brick|rust|clay|sienna/, '#B5634B'],
    [/red|crimson|scarlet|cherry|chili/, '#A8323B'],
    [/blush|rose|pink|petal|salmon|coral|peach/, '#D6999E'],
    [/mauve|plum|berry|mulberry|orchid/, '#8B5E78'],
    [/lavender|lilac|taro|violet|purple/, '#A794C2'],
    [/navy|midnight|indigo/, '#25354E'],
    [/denim|cobalt|royal|sapphire/, '#3F638E'],
    [/teal|aqua|turquoise|mint|seafoam/, '#5E9893'],
    [/sky|babyblue|iceblue|blue/, '#7BA0C0'],
    [/army|forest|moss|pine|emerald/, '#4A644E'],
    [/sage|olive|eucalyptus|matcha|pistachio|green/, '#889F84'],
    [/mustard|ochre|amber|honey|gold/, '#C89D54'],
    [/butter|lemon|yellow|canary/, '#E5CE7A'],
    [/milo|mocha|mocca|coffee|espresso|choco|cocoa/, '#715142'],
    [/caramel|cognac|camel|cinnamon|tan|brown/, '#A17453'],
  ];

  for (const [pattern, hex] of keywordHexMap) {
    if (pattern.test(clean)) return hex;
  }

  // Deterministic pleasant muted garment tint from string hash
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  const sat = 28 + (Math.abs(hash >> 8) % 24); // 28–51%
  const light = 46 + (Math.abs(hash >> 16) % 24); // 46–69%

  const h = hue / 360;
  const s = sat / 100;
  const l = light / 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const toHex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(hue2rgb(h + 1 / 3))}${toHex(hue2rgb(h))}${toHex(hue2rgb(h - 1 / 3))}`;
}

/**
 * ------------------------------------------------------------------
 * CANONICAL TCX DATASET
 * Source of truth: one entry per bare TCX code.
 * Replace/expand this with your full JSON source.
 * ------------------------------------------------------------------
 */
const CANONICAL_TCX_BY_CODE: Record<string, CanonicalPantoneRecord> = {
'11-0103': { name: 'Egret', hex: 'f3ece0' },
'11-0602': { name: 'Snow White', hex: 'f2f0eb' },
'11-0601': { name: 'Bright White', hex: 'f4f5f0' },
'11-4201': { name: 'Cloud Dancer', hex: 'f0eee9' },
'11-0604': { name: 'Gardenia', hex: 'f1e8df' },
'11-4300': { name: 'Marshmallow', hex: 'f0eee4' },
'11-4800': { name: 'Blanc De Blanc', hex: 'e7e9e7' },
'11-0606': { name: 'Pristine', hex: 'f2e8da' },
'11-0701': { name: 'Whisper White', hex: 'ede6db' },
'12-0104': { name: 'White Asparagus', hex: 'e1dbc8' },
'13-0905': { name: 'Birch', hex: 'ddd5c7' },
'12-5202': { name: 'Turtledove', hex: 'ded7c8' },
'12-0105': { name: 'Bone White', hex: 'd7d0c0' },
'13-4403': { name: 'Silver Birch', hex: 'd2cfc4' },
'11-0104': { name: 'Vanilla Ice', hex: 'f0eada' },
'11-0107': { name: 'Papyrus', hex: 'f5edd6' },
'11-0105': { name: 'Antique White', hex: 'ede3d2' },
'11-0507': { name: 'Winter White', hex: 'f5ecd2' },
'12-0804': { name: 'Cloud Cream', hex: 'e6ddc5' },
'12-0605': { name: 'Angora', hex: 'dfd1bb' },
'12-0703': { name: 'Seedpearl', hex: 'e6dac4' },
'12-0815': { name: 'Vanilla Custard', hex: 'f3e0be' },
'12-0713': { name: 'Almond Oil', hex: 'f4efc1' },
'12-0812': { name: 'Alabaster Gleam', hex: 'f0debd' },
'12-0712': { name: 'Vanilla', hex: 'f4e1c1' },
'12-0806': { name: 'Rutabaga', hex: 'ecddbe' },
'13-0815': { name: 'Banana Crepe', hex: 'e7d3ad' },
'13-0917': { name: 'Italian Straw', hex: 'e7d1a1' },
'12-0304': { name: 'Whitecap Gray', hex: 'e0d5c6' },
'13-0607': { name: 'Fog', hex: 'd0c5b1' },
'12-0000': { name: 'White Swan', hex: 'e4d7c5' },
'13-0907': { name: 'Sandshell', hex: 'd8ccbb' },
'12-1403': { name: 'Tapioca', hex: 'dccdbc' },
'13-1006': { name: 'Creme Brulee', hex: 'dbccb5' },
'13-0908': { name: 'Parchment', hex: 'dfd1be' },
'12-1106': { name: 'Sheer Pink', hex: 'f6e5db' },
'12-1108': { name: 'Dew', hex: 'eeded1' },
'11-1404': { name: 'Powder Puff', hex: 'f3e0d6' },
'11-0907': { name: 'Pearled Ivory', hex: 'f0dfcc' },
'12-0704': { name: 'White Smoke', hex: 'eddcc9' },
'11-0809': { name: 'Ecru', hex: 'f3dfca' },
'12-0710': { name: 'Navajo', hex: 'efdcc3' },
'12-2103': { name: 'Almost Mauve', hex: 'e7dcd9' },
'11-2409': { name: 'Delicacy', hex: 'f5e3e2' },
'11-2309': { name: 'Petal Pink', hex: 'f2e2e0' },
'11-1005': { name: 'Bridal Blush', hex: 'eee2dd' },
'11-1306': { name: 'Cream Pink', hex: 'f6e4d9' },
'11-1305': { name: 'Angel Wing', hex: 'f3dfd7' },
'11-0603': { name: 'Pastel Parchment', hex: 'e5d9d3' },
'11-4202': { name: 'Star White', hex: 'efefe8' },
'11-4301': { name: 'Lily White', hex: 'e2e2da' },
'12-4302': { name: 'Vaporous Gray', hex: 'dfddd7' },
'11-4802': { name: 'Summer Shower', hex: 'e5ebe3' },
'11-4803': { name: 'Ice', hex: 'e0e4d9' },
'12-6207': { name: 'Frost', hex: 'dde2d6' },
'12-5201': { name: 'Icicle', hex: 'dadcd0' },
'11-4601': { name: 'Bit Of Blue', hex: 'e2eaeb' },
'11-4303': { name: 'Mystic Blue', hex: 'e1e3de' },
'12-4304': { name: 'Bluewash', hex: 'e2e6e0' },
'12-4305': { name: 'Spa Blue', hex: 'd3dedf' },
'11-4804': { name: 'Lightest Sky', hex: 'e4eadf' },
'11-4805': { name: 'Hint Of Mint', hex: 'd8e8e6' },
'12-5203': { name: 'Murmur', hex: 'd2d8d2' },
'12-4306': { name: 'Barely Blue', hex: 'dde0df' },
'12-4705': { name: 'Blue Blush', hex: 'd6dbd9' },
'12-5603': { name: 'Zephyr Blue', hex: 'd3d9d1' },
'12-5403': { name: 'Blue Flower', hex: 'd0d9d4' },
'12-5303': { name: 'Sprout Green', hex: 'cbd7d2' },
'11-4604': { name: 'Billowing Sail', hex: 'd8e7e7' },
'12-5508': { name: 'Hushed Green', hex: 'd8e9e5' },
'12-0910': { name: 'Lambs Wool', hex: 'e5d0b1' },
'14-1119': { name: 'Winter Wheat', hex: 'dfc09f' },
'13-0814': { name: 'Summer Melon', hex: 'ead3ae' },
'13-0916': { name: 'Chamomile', hex: 'e8d0a7' },
'12-0714': { name: 'Cornhusk', hex: 'f2d6ae' },
'12-0817': { name: 'Apricot Gelato', hex: 'f5d7af' },
'13-1009': { name: 'Biscotti', hex: 'dac7ab' },
'12-0311': { name: 'Asparagus Green', hex: 'd2cdb4' },
'13-1007': { name: 'Oyster White', hex: 'd2caaf' },
'13-0711': { name: 'Putty', hex: 'd4cab0' },
'13-0611': { name: 'Moth', hex: 'd2cbaf' },
'14-1108': { name: 'Wood Ash', hex: 'd7cab0' },
'14-1014': { name: 'Gravel', hex: 'cbbfa2' },
'15-1216': { name: 'Pale Khaki', hex: 'bfaf92' },
'12-0404': { name: 'Light Gray', hex: 'dad8c9' },
'12-6204': { name: 'Silver Green', hex: 'd7d7c7' },
'14-6305': { name: 'Pelican', hex: 'c1bcac' },
'14-0105': { name: 'Overcast', hex: 'c3bdab' },
'14-0210': { name: 'Tidal Foam', hex: 'bfb9a3' },
'15-6307': { name: 'Agate Gray', hex: 'b1b09f' },
'14-6308': { name: 'Alfalfa', hex: 'b7b59f' },
'14-0108': { name: 'Castle Wall', hex: 'c8c1ab' },
'14-1107': { name: 'Oyster Gray', hex: 'cbc1ae' },
'14-0708': { name: 'Cement', hex: 'c4b6a6' },
'15-0309': { name: 'Spray Green', hex: 'aea692' },
'15-0513': { name: 'Eucalyptus', hex: 'b1a992' },
'16-1108': { name: 'Twill', hex: 'a79b82' },
'16-1110': { name: 'Olive Gray', hex: 'a6997a' },
'17-1109': { name: 'Chinchilla', hex: '9c8e7b' },
'17-1107': { name: 'Seneca Rock', hex: '9a927f' },
'17-0610': { name: 'Laurel Oak', hex: '918c7e' },
'17-1113': { name: 'Coriander', hex: '938772' },
'17-1009': { name: 'Dune', hex: '998978' },
'17-1118': { name: 'Lead Gray', hex: '8a7963' },
'18-0617': { name: 'Covert Green', hex: '80765f' },
'15-1306': { name: 'Oxford Tan', hex: 'b8a99a' },
'16-1105': { name: 'Plaza Taupe', hex: 'aea393' },
'16-1106': { name: 'Tuffet', hex: 'a59788' },
'17-1312': { name: 'Silver Mink', hex: '9f8d7c' },
'17-1310': { name: 'Timber Wolf', hex: '8d8070' },
'17-0808': { name: 'Taupe Gray', hex: '8e7c71' },
'17-1410': { name: 'Pine Bark', hex: '827064' },
'14-0002': { name: 'Pumice Stone', hex: 'cac2b9' },
'16-0906': { name: 'Simply Taupe', hex: 'ad9f93' },
'16-1107': { name: 'Aluminum', hex: '9f9586' },
'16-1407': { name: 'Cobblestone', hex: 'a89a8e' },
'18-1110': { name: 'Brindle', hex: '82776b' },
'18-1112': { name: 'Walnut', hex: '776a5f' },
'18-0513': { name: 'Bungee Cord', hex: '696156' },
'13-0401': { name: 'Oatmeal', hex: 'cbc3b4' },
'13-0000': { name: 'Moonbeam', hex: 'cdc6bd' },
'13-5304': { name: 'Rainy Day', hex: 'cfc8bd' },
'13-0403': { name: 'Gray Morn', hex: 'cabeb5' },
'14-1106': { name: 'Peyote', hex: 'c5bbae' },
'15-1305': { name: 'Feather Gray', hex: 'b8ad9e' },
'16-0806': { name: 'Goat', hex: 'a89a91' },
'13-0002': { name: 'White Sand', hex: 'dbd5d1' },
'14-0000': { name: 'Silver Gray', hex: 'c1b7b0' },
'15-4503': { name: 'Chateau Gray', hex: 'bbb1a8' },
'16-1305': { name: 'String', hex: 'aa9f96' },
'16-1406': { name: 'Atmosphere', hex: 'a89c94' },
'17-1210': { name: 'Moon Rock', hex: '958b84' },
'17-1212': { name: 'Fungi', hex: '8f8177' },
'14-4501': { name: 'Silver Lining', hex: 'bdb6ab' },
'14-4500': { name: 'Moonstruck', hex: 'c2beb6' },
'15-6304': { name: 'Pussywillow Gray', hex: 'aeaca1' },
'16-0207': { name: 'London Fog', hex: 'a29e92' },
'17-0207': { name: 'Rock Ridge', hex: '918c86' },
'18-4105': { name: 'Moon Mist', hex: '80817d' },
'18-0510': { name: 'Castor Gray', hex: '646762' },
'14-4102': { name: 'Glacier Gray', hex: 'c5c6c7' },
'14-4201': { name: 'Lunar Rock', hex: 'c5c5c5' },
'13-4303': { name: 'Dawn Blue', hex: 'cacccb' },
'14-4103': { name: 'Gray Violet', hex: 'bbbcbc' },
'14-4203': { name: 'Vapor Blue', hex: 'bebdbd' },
'15-4101': { name: 'High Rise', hex: 'aeb2b5' },
'16-4702': { name: 'Limestone', hex: '989a98' },
'15-4502': { name: 'Silver Cloud', hex: 'beb7b0' },
'15-0000': { name: 'Dove', hex: 'b3ada7' },
'16-5803': { name: 'Flint Gray', hex: 'a09c98' },
'16-4402': { name: 'Drizzle', hex: 'a09f9c' },
'17-0205': { name: 'Elephant Skin', hex: '8f8982' },
'17-1506': { name: 'Cinder', hex: '8a7e78' },
'17-1500': { name: 'Steeple Gray', hex: '827e7c' },
'14-4503': { name: 'Metal', hex: 'babfbc' },
'14-4804': { name: 'Blue Fox', hex: 'b9bcb6' },
'15-4003': { name: 'Storm Gray', hex: 'b5bab6' },
'15-4704': { name: 'Pigeon', hex: 'a9afaa' },
'15-4703': { name: 'Mirage Gray', hex: 'abafae' },
'15-4702': { name: 'Puritan Gray', hex: 'a8b0ae' },
'16-5904': { name: 'Wrought Iron', hex: '999e98' },
'16-3801': { name: 'Opal Gray', hex: 'a49e9e' },
'17-1501': { name: 'Wild Dove', hex: '8b8c89' },
'17-4402': { name: 'Neutral Gray', hex: '8e918f' },
'18-0503': { name: 'Gargoyle', hex: '686767' },
'18-0000': { name: 'Smoked Pearl', hex: '656466' },
'18-5105': { name: 'Sedona Sage', hex: '686d6c' },
'18-0306': { name: 'Gunmetal', hex: '5c5d5b' },
'14-4002': { name: 'Wind Chime', hex: 'cac5c2' },
'16-0000': { name: 'Paloma', hex: '9f9c99' },
'18-0601': { name: 'Charcoal Gray', hex: '6c6868' },
'18-4005': { name: 'Steel Gray', hex: '726f70' },
'18-5203': { name: 'Pewter', hex: '666564' },
'18-0201': { name: 'Castlerock', hex: '5f5e62' },
'19-3908': { name: 'Nine Iron', hex: '46434a' },
'16-3802': { name: 'Ash', hex: 'a09998' },
'17-1502': { name: 'Cloudburst', hex: '837f7f' },
'17-0000': { name: 'Frost Gray', hex: '848283' },
'18-3905': { name: 'Excalibur', hex: '676168' },
'18-0403': { name: 'Dark Gull Gray', hex: '625d5d' },
'19-3905': { name: 'Rabbit', hex: '5f575c' },
'19-3903': { name: 'Shale', hex: '4a3f41' },
'17-0909': { name: 'Fossil', hex: '806f63' },
'19-0810': { name: 'Major Brown', hex: '5b5149' },
'19-0809': { name: 'Chocolate Chip', hex: '685a4e' },
'19-0820': { name: 'Canteen', hex: '5e5347' },
'18-0615': { name: 'Stone Gray', hex: '685e4f' },
'18-0820': { name: 'Capers', hex: '695e4b' },
'19-0618': { name: 'Beech', hex: '5b4f3b' },
'19-0822': { name: 'Tarmac', hex: '5a5348' },
'19-0614': { name: 'Wren', hex: '4a4139' },
'19-0608': { name: 'Black Olive', hex: '48413b' },
'19-0405': { name: 'Beluga', hex: '4a4843' },
'19-0506': { name: 'Black Ink', hex: '44413c' },
'19-0508': { name: 'Peat', hex: '3b3a36' },
'19-5708': { name: 'Jet Set', hex: '262c2a' },
'18-1306': { name: 'Iron', hex: '736460' },
'19-3803': { name: 'Plum Kitten', hex: '625b5c' },
'19-0812': { name: 'Turkish Coffee', hex: '483f39' },
'19-1111': { name: 'Black Coffee', hex: '3b302f' },
'19-1101': { name: 'After Dark', hex: '3c3535' },
'19-1102': { name: 'Licorice', hex: '3a3536' },
'19-0000': { name: 'Raven', hex: '413e3d' },
'19-0303': { name: 'Jet Black', hex: '2d2c2f' },
'19-4205': { name: 'Phantom', hex: '39373b' },
'19-4005': { name: 'Stretch Limo', hex: '2b2c30' },
'19-4203': { name: 'Moonless Night', hex: '2f2d30' },
'19-4006': { name: 'Caviar', hex: '292a2d' },
'19-4305': { name: 'Pirate Black', hex: '363838' },
'19-4007': { name: 'Anthracite', hex: '28282d' },
'12-1009': { name: 'Vanilla Cream', hex: 'f4d8c6' },
'12-0811': { name: 'Dawn', hex: 'ebd2b7' },
'13-1010': { name: 'Gray Sand', hex: 'e5ccaf' },
'12-0813': { name: 'Autumn Blonde', hex: 'eed0ae' },
'14-1120': { name: 'Apricot Illusion', hex: 'e2c4a6' },
'13-1014': { name: 'Mellow Buff', hex: 'd8b998' },
'14-1122': { name: 'Sheepskin', hex: 'dab58f' },
'14-1116': { name: 'Almond Buff', hex: 'ccb390' },
'14-1118': { name: 'Beige', hex: 'd5ba98' },
'15-1225': { name: 'Sand', hex: 'cca67f' },
'15-1220': { name: 'Latte', hex: 'c5a582' },
'16-1334': { name: 'Tan', hex: 'b69574' },
'16-1333': { name: 'Doe', hex: 'b98e68' },
'17-1328': { name: 'Indian Tan', hex: 'ad8567' },
'15-1116': { name: 'Safari', hex: 'baaa91' },
'15-1213': { name: 'Candied Ginger', hex: 'bfa387' },
'15-1214': { name: 'Warm Sand', hex: 'c5ae91' },
'15-1314': { name: 'Cuban Sand', hex: 'c1a68d' },
'16-1320': { name: 'Nougat', hex: 'b69885' },
'16-1310': { name: 'Natural', hex: 'aa907d' },
'16-1212': { name: 'Nomad', hex: 'b49f89' },
'13-0513': { name: 'Frozen Dew', hex: 'd8cfb2' },
'13-1008': { name: 'Bleached Sand', hex: 'daccb4' },
'14-1112': { name: 'Pebble', hex: 'cab698' },
'16-0924': { name: 'Croissant', hex: 'c4ab86' },
'16-1010': { name: 'Incense', hex: 'af9a7e' },
'16-1315': { name: 'Cornstalk', hex: 'a9947a' },
'17-1320': { name: 'Tannin', hex: 'a68a6d' },
'14-0615': { name: 'Green Haze', hex: 'cac4a4' },
'15-1217': { name: 'Mojave Desert', hex: 'c7b595' },
'15-1119': { name: 'Taos Taupe', hex: 'bfa77f' },
'16-1324': { name: 'Lark', hex: 'b89b72' },
'17-1022': { name: 'Kelp', hex: '988467' },
'17-1028': { name: 'Antique Bronze', hex: '907954' },
'17-0935': { name: 'Dull Gold', hex: '8a6f48' },
'17-1134': { name: 'Brown Sugar', hex: 'a17249' },
'17-1044': { name: 'Chipmunk', hex: '976f4c' },
'17-1327': { name: 'Tobacco Brown', hex: '9a7352' },
'18-1027': { name: 'Bison', hex: '6e4f3a' },
'18-1048': { name: 'Monks Robe', hex: '704822' },
'18-1033': { name: 'Dachshund', hex: '704f37' },
'18-1031': { name: 'Toffee', hex: '755139' },
'18-1130': { name: 'Aztec', hex: '7a5747' },
'18-1222': { name: 'Cocoa Brown', hex: '6c5043' },
'18-1124': { name: 'Partridge', hex: '725440' },
'19-1230': { name: 'Friar Brown', hex: '6e493a' },
'19-1217': { name: 'Mustang', hex: '684b40' },
'19-1121': { name: 'Pinecone', hex: '61473b' },
'19-1218': { name: 'Potting Soil', hex: '54392d' },
'18-1022': { name: 'Ermine', hex: '836b4f' },
'18-1018': { name: 'Otter', hex: '7f674f' },
'18-0920': { name: 'Kangaroo', hex: '725e43' },
'18-0928': { name: 'Sepia', hex: '6b543e' },
'18-0930': { name: 'Coffee Liqueur', hex: '6a513b' },
'19-0815': { name: 'Desert Palm', hex: '5a4632' },
'19-0617': { name: 'Teak', hex: '655341' },
'18-1015': { name: 'Shitake', hex: '736253' },
'18-1016': { name: 'Cub', hex: '6e5c4b' },
'19-1116': { name: 'Carafe', hex: '5d473a' },
'19-1020': { name: 'Dark Earth', hex: '5c4939' },
'19-0814': { name: 'Slate Black', hex: '4b3d33' },
'19-0912': { name: 'Chocolate Brown', hex: '4e403b' },
'19-0712': { name: 'Demitasse', hex: '40342b' },
'18-1312': { name: 'Deep Taupe', hex: '7b6660' },
'19-1213': { name: 'Shopping Bag', hex: '5a4743' },
'19-1118': { name: 'Chestnut', hex: '584039' },
'19-1015': { name: 'Bracken', hex: '4f3f3b' },
'19-1314': { name: 'Seal Brown', hex: '493b39' },
'19-1016': { name: 'Java', hex: '433331' },
'19-0915': { name: 'Coffee Bean', hex: '40312f' },
'12-1006': { name: 'Mother Of Pearl', hex: 'e9d4c3' },
'12-1007': { name: 'Pastel Rose Tan', hex: 'e9d1bf' },
'12-1005': { name: 'Novelle Peach', hex: 'e7cfbd' },
'12-0807': { name: 'Sun Kiss', hex: 'ebd1bb' },
'13-1011': { name: 'Ivory Cream', hex: 'dac0a7' },
'14-1210': { name: 'Shifting Sand', hex: 'd8c0ad' },
'13-1013': { name: 'Appleblossom', hex: 'ddbca0' },
'12-0601': { name: 'Eggnog', hex: 'ece1d3' },
'13-1108': { name: 'Cream Tan', hex: 'e4c7b8' },
'13-1106': { name: 'Sand Dollar', hex: 'decdbe' },
'14-1209': { name: 'Smoke Gray', hex: 'cebaa8' },
'15-1308': { name: 'Doeskin', hex: 'bdab9b' },
'15-1215': { name: 'Sesame', hex: 'baa38b' },
'16-1210': { name: 'Light Taupe', hex: 'b19d8d' },
'16-1318': { name: 'Warm Taupe', hex: 'af9483' },
'16-1412': { name: 'Stucco', hex: 'a58d7f' },
'16-1415': { name: 'Almondine', hex: 'a78c8b' },
'16-1414': { name: 'Chanterelle', hex: 'a28776' },
'17-1418': { name: 'Ginger Snap', hex: '977d70' },
'17-1321': { name: 'Woodsmoke', hex: '947764' },
'17-1319': { name: 'Amphora', hex: '9f8672' },
'15-1309': { name: 'Moonlight', hex: 'c5b1a0' },
'14-1212': { name: 'Frappe', hex: 'd1b7a0' },
'15-1315': { name: 'Rugby Tan', hex: 'c2a594' },
'16-1221': { name: 'Roebuck', hex: 'b09080' },
'17-1223': { name: 'Praline', hex: 'ad8b75' },
'17-1322': { name: 'Burro', hex: '947764' },
'17-1417': { name: 'Beaver Fur', hex: '997867' },
'14-1213': { name: 'Toasted Almond', hex: 'd2b49c' },
'17-1225': { name: 'Tawny Birch', hex: 'ae856c' },
'16-1323': { name: 'Macaroon', hex: 'b38b71' },
'17-1226': { name: 'Tawny Brown', hex: 'ab856f' },
'17-1224': { name: 'Camel', hex: 'b0846a' },
'16-1331': { name: 'Toast', hex: 'ca9978' },
'16-1327': { name: 'Toasted Nut', hex: 'c08768' },
'12-0911': { name: 'Nude', hex: 'f2d3bc' },
'12-0912': { name: 'Tender Peach', hex: 'f8d5b8' },
'12-0913': { name: 'Alesan', hex: 'f1ceb3' },
'12-0915': { name: 'Pale Peach', hex: 'fed1bd' },
'12-1011': { name: 'Peach Puree', hex: 'efcfba' },
'13-1114': { name: 'Bellini', hex: 'f4c9b1' },
'14-1217': { name: 'Amberlight', hex: 'e2bea2' },
'12-1107': { name: 'Peach Dust', hex: 'f0d8cc' },
'12-1008': { name: 'Linen', hex: 'edd2c0' },
'12-1010': { name: 'Scallop Shell', hex: 'fbd8c9' },
'12-1209': { name: 'Soft Pink', hex: 'f2d8cd' },
'13-1404': { name: 'Pale Dogwood', hex: 'edcdc2' },
'12-1206': { name: 'Silver Peony', hex: 'e7cfc7' },
'14-1307': { name: 'Rose Dust', hex: 'cdb2a5' },
'13-1405': { name: 'Shell', hex: 'e1cfc6' },
'13-1107': { name: 'Whisper Pink', hex: 'dacbbe' },
'12-1404': { name: 'Pink Tint', hex: 'dbcbbd' },
'14-1311': { name: 'Evening Sand', hex: 'ddb6ab' },
'15-1317': { name: 'Sirocco', hex: 'c39d88' },
'16-1317': { name: 'Brush', hex: 'b99984' },
'17-1227': { name: 'Cafe Au Lait', hex: 'ae8774' },
'14-1310': { name: 'Cameo Rose', hex: 'd7b8ab' },
'14-1312': { name: 'Pale Blush', hex: 'e4bfb3' },
'14-1313': { name: 'Rose Cloud', hex: 'dbb0a2' },
'14-1314': { name: 'Spanish Villa', hex: 'dfbaa9' },
'15-1316': { name: 'Maple Sugar', hex: 'c9a38d' },
'16-1219': { name: 'Tuscany', hex: 'be9785' },
'16-1422': { name: 'Cork', hex: 'ba8671' },
'13-1109': { name: 'Bisque', hex: 'edcab5' },
'15-1319': { name: 'Almost Apricot', hex: 'e5b39b' },
'15-1318': { name: 'Pink Sand', hex: 'dfb19b' },
'14-1220': { name: 'Peach Nougat', hex: 'e6af91' },
'15-1327': { name: 'Peach Bloom', hex: 'd99b7c' },
'15-1322': { name: 'Dusty Coral', hex: 'd29b83' },
'16-1220': { name: 'Cafe Creme', hex: 'c79685' },
'16-1235': { name: 'Sandstorm', hex: 'bd8b69' },
'16-1341': { name: 'Butterum', hex: 'c68f65' },
'16-1336': { name: 'Biscuit', hex: 'b4835b' },
'17-1137': { name: 'Cashew', hex: 'a47149' },
'16-1432': { name: 'Almond', hex: 'a7754d' },
'17-1330': { name: 'Lion', hex: 'a0714f' },
'18-1030': { name: 'Thrush', hex: '936b4f' },
'17-1230': { name: 'Mocha Mousse', hex: 'a47864' },
'17-1430': { name: 'Pecan Brown', hex: 'a36e51' },
'17-1143': { name: 'Hazel', hex: 'ae7250' },
'17-1336': { name: 'Bran', hex: 'a66e4a' },
'17-1340': { name: 'Adobe', hex: 'a3623b' },
'18-1142': { name: 'Leather Brown', hex: '97572b' },
'18-1154': { name: 'Glazed Ginger', hex: '91552b' },
'16-1328': { name: 'Sandstone', hex: 'c48a69' },
'16-1439': { name: 'Caramel', hex: 'c37c54' },
'17-1147': { name: 'Amber Brown', hex: 'a66646' },
'18-1239': { name: 'Sierra', hex: '985c41' },
'18-1244': { name: 'Ginger Bread', hex: '8c4a2f' },
'18-1140': { name: 'Mocha Bisque', hex: '8c543a' },
'19-1241': { name: 'Tortoise Shell', hex: '754734' },
'16-1332': { name: 'Pheasant', hex: 'c68463' },
'16-1429': { name: 'Sunburn', hex: 'b37256' },
'17-1436': { name: 'Raw Sienna', hex: 'b9714f' },
'17-1347': { name: 'Autumn Leaf', hex: 'b56a4c' },
'18-1450': { name: 'Mecca Orange', hex: 'bd5745' },
'18-1248': { name: 'Rust', hex: 'b55a30' },
'18-1250': { name: 'Bombay Brown', hex: '9f5130' },
'13-1012': { name: 'Frosted Almond', hex: 'd2c2ac' },
'14-1012': { name: 'Gilded Beige', hex: 'b39f8d' },
'15-0927': { name: 'Pale Gold', hex: 'bd9865' },
'16-0836': { name: 'Rich Gold', hex: 'c8b273' },
'16-1325': { name: 'Copper', hex: 'c47e5a' },
'18-1537': { name: 'Copper Coin', hex: 'ba6b57' },
'14-5002': { name: 'Silver', hex: 'a2a2a1' },
'17-1422': { name: 'Raw Umber', hex: '92705f' },
'18-1321': { name: 'Brownie', hex: '8f7265' },
'18-1314': { name: 'Acorn', hex: '7e5e52' },
'18-1320': { name: 'Clove', hex: '876155' },
'18-1229': { name: 'Carob Brown', hex: '855c4c' },
'18-1235': { name: 'Russet', hex: '8f5f50' },
'18-1137': { name: 'Rawhide', hex: '865e49' },
'18-1433': { name: 'Chutney', hex: '98594b' },
'18-1441': { name: 'Baked Clay', hex: '9c5642' },
'18-1336': { name: 'Copper Brown', hex: '9a6051' },
'18-1242': { name: 'Brown Patina', hex: '834f3d' },
'18-1238': { name: 'Rustic Brown', hex: '855141' },
'18-1230': { name: 'Coconut Shell', hex: '874e3c' },
'19-1333': { name: 'Sequoia', hex: '804839' },
'19-1228': { name: 'Root Beer', hex: '714a41' },
'19-1235': { name: 'Brunette', hex: '664238' },
'19-1320': { name: 'Sable', hex: '6e403c' },
'19-1436': { name: 'Cinnamon', hex: '6b4139' },
'19-1431': { name: 'Fudgesickle', hex: '63403a' },
'19-1430': { name: 'Mink', hex: '734b42' },
'19-1220': { name: 'Cappuccino', hex: '633f33' },
'18-1421': { name: 'Cognac', hex: '8b645a' },
'18-1326': { name: 'Nutmeg', hex: '7e5c54' },
'19-1012': { name: 'French Roast', hex: '58423f' },
'19-1420': { name: 'Deep Mahogany', hex: '553b39' },
'19-1321': { name: 'Rum Raisin', hex: '583432' },
'19-1322': { name: 'Brown Stone', hex: '593c39' },
'19-1317': { name: 'Bitter Chocolate', hex: '503130' },
'18-1425': { name: 'Mahogany', hex: '824d46' },
'19-1334': { name: 'Henna', hex: '7c423c' },
'19-1245': { name: 'Arabian Spice', hex: '884332' },
'19-1325': { name: 'Hot Chocolate', hex: '683b39' },
'19-1338': { name: 'Russet Brown', hex: '743332' },
'19-1331': { name: 'Madder Brown', hex: '6a3331' },
'19-1327': { name: 'Andorra', hex: '603535' },
'11-0510': { name: 'Afterglow', hex: 'f3e6c9' },
'11-0617': { name: 'Transparent Yellow', hex: 'f4ecc2' },
'12-0715': { name: 'Double Cream', hex: 'f3e0ac' },
'13-0822': { name: 'Sunlight', hex: 'edd59e' },
'13-0922': { name: 'Straw', hex: 'e0c992' },
'14-0935': { name: 'Jojoba', hex: 'dabe81' },
'14-1031': { name: 'Rattan', hex: 'd1b272' },
'14-1110': { name: 'Boulder', hex: 'd1be9b' },
'13-0715': { name: 'Sea Mist', hex: 'd8c9a3' },
'13-0915': { name: 'Reed Yellow', hex: 'dcc99e' },
'13-0613': { name: 'Chino Green', hex: 'd9caa5' },
'14-0925': { name: 'Parsnip', hex: 'd6c69a' },
'12-0619': { name: 'Dusty Yellow', hex: 'd4cc9a' },
'15-0719': { name: 'Silver Fern', hex: 'bbaa7e' },
'12-0626': { name: 'Lemon Grass', hex: 'dcd494' },
'13-0725': { name: 'Raffia', hex: 'dac483' },
'13-0624': { name: 'Golden Mist', hex: 'd5cd94' },
'14-0826': { name: 'Pampas', hex: 'cfbb7b' },
'14-0740': { name: 'Bamboo', hex: 'd2b04c' },
'15-0643': { name: 'Cress Green', hex: 'bca949' },
'16-0847': { name: 'Olive Oil', hex: 'a98b2d' },
'14-0626': { name: 'Dried Moss', hex: 'ccb97e' },
'14-0647': { name: 'Celery', hex: 'cec153' },
'13-0640': { name: 'Acacia', hex: 'dacd65' },
'14-0755': { name: 'Sulphur', hex: 'ddb614' },
'15-0743': { name: 'Oil Yellow', hex: 'c4a647' },
'16-0742': { name: 'Green Sulphur', hex: 'ae8e2c' },
'17-0839': { name: 'Golden Palm', hex: 'aa8805' },
'14-1025': { name: 'Cocoon', hex: 'c9b27c' },
'14-0721': { name: 'Hemp', hex: 'c0ad7c' },
'15-0730': { name: 'Southern Moss', hex: 'bca66a' },
'15-0732': { name: 'Olivenite', hex: 'c1a65c' },
'15-0636': { name: 'Golden Green', hex: 'bdb369' },
'16-0730': { name: 'Antique Gold', hex: 'b59e5f' },
'16-0737': { name: 'Burnished Gold', hex: 'aa9855' },
'12-0722': { name: 'French Vanilla', hex: 'efe1a7' },
'11-0616': { name: 'Pastel Yellow', hex: 'f2e6b1' },
'11-0710': { name: 'Tender Yellow', hex: 'ededb7' },
'11-0618': { name: 'Wax Yellow', hex: 'ede9ad' },
'12-0721': { name: 'Lemonade', hex: 'f0e79d' },
'11-0620': { name: 'Elfin Yellow', hex: 'eeea97' },
'12-0740': { name: 'Limelight', hex: 'f0e87d' },
'14-0827': { name: 'Dusky Citron', hex: 'e3cc81' },
'14-0636': { name: 'Muted Lime', hex: 'd1c87c' },
'13-0632': { name: 'Endive', hex: 'd2cc81' },
'13-0720': { name: 'Custard', hex: 'e5d68e' },
'12-0633': { name: 'Canary Yellow', hex: 'dfd87e' },
'12-0738': { name: 'Yellow Cream', hex: 'efdc75' },
'13-0739': { name: 'Cream Gold', hex: 'dec05f' },
'12-0642': { name: 'Aurora', hex: 'eddd59' },
'13-0648': { name: 'Green Sheen', hex: 'd9ce52' },
'13-0746': { name: 'Maize', hex: 'eec843' },
'12-0643': { name: 'Blazing Yellow', hex: 'fee715' },
'12-0752': { name: 'Buttercup', hex: 'fae03c' },
'14-0756': { name: 'Empire Yellow', hex: 'f7d000' },
'13-0752': { name: 'Lemon', hex: 'f3bf08' },
'14-0848': { name: 'Mimosa', hex: 'f0c05a' },
'13-0850': { name: 'Aspen Gold', hex: 'ffd662' },
'13-0758': { name: 'Dandelion', hex: 'ffd02e' },
'13-0858': { name: 'Vibrant Yellow', hex: 'ffda29' },
'14-0760': { name: 'Cyber Yellow', hex: 'ffd400' },
'14-0852': { name: 'Freesia', hex: 'f3c12c' },
'13-0859': { name: 'Lemon Chrome', hex: 'ffc300' },
'12-0720': { name: 'Mellow Yellow', hex: 'f0dd9d' },
'12-0824': { name: 'Pale Banana', hex: 'fae199' },
'12-0825': { name: 'Popcorn', hex: 'f8de8d' },
'12-0727': { name: 'Sunshine', hex: 'fade85' },
'12-0736': { name: 'Lemon Drop', hex: 'fdd878' },
'13-0755': { name: 'Primrose Yellow', hex: 'f6d155' },
'14-0754': { name: 'Super Lemon', hex: 'e4bf45' },
'14-0837': { name: 'Misted Yellow', hex: 'dab965' },
'15-0942': { name: 'Sauterne', hex: 'c5a253' },
'16-0946': { name: 'Honey', hex: 'ba9238' },
'16-0954': { name: 'Arrowwood', hex: 'bc8d1f' },
'16-0953': { name: 'Tawny Olive', hex: 'c4962c' },
'15-0850': { name: 'Ceylon Yellow', hex: 'd4ae40' },
'15-0751': { name: 'Lemon Curry', hex: 'cda323' },
'15-1132': { name: 'Fall Leaf', hex: 'c9a86a' },
'16-1126': { name: 'Antelope', hex: 'b19664' },
'16-1133': { name: 'Mustard Gold', hex: 'b08e51' },
'16-0948': { name: 'Harvest Gold', hex: 'b68a3a' },
'16-0952': { name: 'Nugget Gold', hex: 'c89720' },
'15-0948': { name: 'Golden Spice', hex: 'c6973f' },
'15-0953': { name: 'Golden Yellow', hex: 'cb8e16' },
'14-1036': { name: 'Ochre', hex: 'd6af66' },
'16-0945': { name: 'Tinsel', hex: 'c3964d' },
'16-0947': { name: 'Bright Gold', hex: 'cf9f52' },
'15-1142': { name: 'Honey Gold', hex: 'd1a054' },
'16-1139': { name: 'Amber Gold', hex: 'c19552' },
'15-1046': { name: 'Mineral Yellow', hex: 'd39c43' },
'16-0950': { name: 'Narcissus', hex: 'c39449' },
'14-1113': { name: 'Marzipan', hex: 'd8c09d' },
'16-0928': { name: 'Curry', hex: 'be9e6f' },
'16-1326': { name: 'Prairie Sand', hex: 'b59a6a' },
'17-1047': { name: 'Honey Mustard', hex: 'b68f52' },
'17-1129': { name: 'Wood Thrush', hex: 'a47d43' },
'18-0940': { name: 'Golden Brown', hex: '91672f' },
'18-0937': { name: 'Bronze Brown', hex: '825e2f' },
'17-1045': { name: 'Apple Cinnamon', hex: 'b0885a' },
'17-1128': { name: 'Bone Brown', hex: '9d7446' },
'17-1125': { name: 'Dijon', hex: '97754c' },
'17-1036': { name: 'Bistre', hex: '98754a' },
'17-0942': { name: 'Medal Bronze', hex: '977547' },
'18-0939': { name: 'Cumin', hex: '927240' },
'19-1034': { name: 'Breen', hex: '795d34' },
'13-0840': { name: 'Snapdragon', hex: 'fed777' },
'13-0941': { name: 'Banana Cream', hex: 'ffcf73' },
'14-0850': { name: 'Daffodil', hex: 'fdc04e' },
'14-0846': { name: 'Yolk Yellow', hex: 'e2b051' },
'14-0951': { name: 'Golden Rod', hex: 'e2a829' },
'15-0955': { name: 'Old Gold', hex: 'eca825' },
'14-0957': { name: 'Spectra Yellow', hex: 'f7b718' },
'12-0826': { name: 'Golden Haze', hex: 'fbd897' },
'14-0936': { name: 'Sahara Sun', hex: 'dfc08a' },
'14-1038': { name: 'New Wheat', hex: 'd7b57f' },
'13-0932': { name: 'Cornsilk', hex: 'edc373' },
'14-0847': { name: 'Buff Yellow', hex: 'f1bf70' },
'13-0940': { name: 'Sunset Gold', hex: 'f7c46c' },
'13-0939': { name: 'Golden Cream', hex: 'f7b768' },
'13-1025': { name: 'Impala', hex: 'f8ce97' },
'13-0935': { name: 'Flax', hex: 'ffc87d' },
'13-0945': { name: 'Pale Marigold', hex: 'ffc66e' },
'13-0942': { name: 'Amber Yellow', hex: 'fab75a' },
'14-1045': { name: 'Amber', hex: 'efad55' },
'14-1041': { name: 'Golden Apricot', hex: 'dda758' },
'14-0941': { name: 'Beeswax', hex: 'eba851' },
'13-0947': { name: 'Banana', hex: 'fcb953' },
'14-0955': { name: 'Citrus', hex: 'f9ac2f' },
'15-1050': { name: 'Golden Glow', hex: 'd99938' },
'15-1049': { name: 'Artisans Gold', hex: 'f2ab46' },
'16-1054': { name: 'Sunflower', hex: 'd39237' },
'18-0935': { name: 'Buckthorn Brown', hex: 'a76f1f' },
'18-0950': { name: 'Cathay Spice', hex: '99642c' },
'16-0940': { name: 'Taffy', hex: 'c39b6a' },
'16-1144': { name: 'Oak Buff', hex: 'cf9c63' },
'16-1143': { name: 'Honey Yellow', hex: 'ca9456' },
'17-1040': { name: 'Spruce Yellow', hex: 'be8a4a' },
'17-1048': { name: 'Inca Gold', hex: 'bb7a2c' },
'18-1160': { name: 'Sudan Brown', hex: 'ac6b29' },
'18-0933': { name: 'Rubber', hex: '815b37' },
'13-1016': { name: 'Wheat', hex: 'dec5a5' },
'13-1015': { name: 'Honey Peach', hex: 'dcbd9e' },
'13-1018': { name: 'Desert Dust', hex: 'e3bc8e' },
'12-0921': { name: 'Golden Straw', hex: 'e6bd8f' },
'13-1024': { name: 'Buff', hex: 'ebc396' },
'14-1127': { name: 'Desert Mist', hex: 'e0b589' },
'15-1231': { name: 'Clay', hex: 'd2a172' },
'12-0822': { name: 'Golden Fleece', hex: 'f2d1a0' },
'13-1031': { name: 'Apricot Sherbet', hex: 'facd9e' },
'13-1030': { name: 'Sunburst', hex: 'f6c289' },
'13-1027': { name: 'Apricot Cream', hex: 'f1bd89' },
'14-1128': { name: 'Buff Orange', hex: 'ffbb7c' },
'15-1145': { name: 'Chamois', hex: 'f7b26a' },
'14-1051': { name: 'Warm Apricot', hex: 'ffb865' },
'14-1050': { name: 'Marigold', hex: 'fadc53' },
'16-1142': { name: 'Golden Nugget', hex: 'db9b59' },
'15-1147': { name: 'Butterscotch', hex: 'e19640' },
'16-1148': { name: 'Nugget', hex: 'cf8848' },
'16-1342': { name: 'Buckskin', hex: 'd18e54' },
'16-1140': { name: 'Yam', hex: 'd0893f' },
'17-1046': { name: 'Golden Oak', hex: 'be752d' },
'15-1062': { name: 'Gold Fusion', hex: 'ffb000' },
'14-1064': { name: 'Saffron', hex: 'ffa500' },
'15-1054': { name: 'Cadmium Yellow', hex: 'ee9626' },
'14-1159': { name: 'Zinnia', hex: 'ffa010' },
'15-1058': { name: 'Radiant Yellow', hex: 'fc9e21' },
'15-1153': { name: 'Apricot', hex: 'f19035' },
'15-1150': { name: 'Dark Cheddar', hex: 'e08119' },
'13-1020': { name: 'Apricot Ice', hex: 'fbbe99' },
'14-1133': { name: 'Apricot Nectar', hex: 'ecaa79' },
'15-1234': { name: 'Gold Earth', hex: 'dd9c6b' },
'15-1237': { name: 'Apricot Tan', hex: 'dd9760' },
'16-1150': { name: 'Topaz', hex: 'd08344' },
'16-1346': { name: 'Golden Ochre', hex: 'c77943' },
'16-1443': { name: 'Apricot Buff', hex: 'cd7e4d' },
'14-1231': { name: 'Peach Cobbler', hex: 'ffb181' },
'14-1135': { name: 'Salmon Buff', hex: 'feaa7b' },
'14-1139': { name: 'Pumpkin', hex: 'f5a26f' },
'15-1245': { name: 'Mock Orange', hex: 'ffa368' },
'15-1242': { name: 'Muskmelon', hex: 'ec935e' },
'16-1338': { name: 'Copper Tan', hex: 'de8e65' },
'16-1337': { name: 'Coral Gold', hex: 'd27d56' },
'16-1255': { name: 'Russet Orange', hex: 'e47127' },
'16-1253': { name: 'Orange Ochre', hex: 'dc793a' },
'16-1350': { name: 'Amberglow', hex: 'dc793e' },
'16-1454': { name: 'Jaffa Orange', hex: 'd86d39' },
'17-1353': { name: 'Apricot Orange', hex: 'c86b3c' },
'16-1448': { name: 'Burnt Orange', hex: 'c86733' },
'16-1260': { name: 'Harvest Pumpkin', hex: 'd56231' },
'15-1160': { name: 'Blazing Orange', hex: 'ffa64f' },
'15-1157': { name: 'Flame Orange', hex: 'fb8b23' },
'15-1164': { name: 'Bright Marigold', hex: 'ff8d00' },
'15-1263': { name: 'Autumn Glory', hex: 'ff8812' },
'16-1257': { name: 'Sun Orange', hex: 'f48037' },
'16-1356': { name: 'Persimmon Orange', hex: 'f47327' },
'17-1350': { name: 'Orange Popsicle', hex: 'ff7913' },
'16-1343': { name: 'Autumn Sunset', hex: 'f38554' },
'15-1247': { name: 'Tangerine', hex: 'f88f58' },
'16-1357': { name: 'Bird Of Paradise', hex: 'ff8c55' },
'16-1359': { name: 'Orange Peel', hex: 'fa7a35' },
'16-1459': { name: 'Mandarin Orange', hex: 'ec6a37' },
'16-1462': { name: 'Golden Poppy', hex: 'f56733' },
'16-1364': { name: 'Vibrant Orange', hex: 'ff7420' },
'16-1360': { name: 'Nectarine', hex: 'ff8656' },
'16-1349': { name: 'Coral Rose', hex: 'f3774d' },
'16-1361': { name: 'Carrot', hex: 'fd6f3b' },
'16-1452': { name: 'Firecracker', hex: 'f36944' },
'17-1464': { name: 'Red Orange', hex: 'f05627' },
'16-1362': { name: 'Vermillion Orange', hex: 'f9633b' },
'17-1462': { name: 'Flame', hex: 'f2552c' },
'13-1026': { name: 'Creampuff', hex: 'ffcda8' },
'12-0917': { name: 'Bleached Apricot', hex: 'fccaac' },
'13-1017': { name: 'Almond Cream', hex: 'f4c29f' },
'14-1225': { name: 'Beach Sand', hex: 'fbb995' },
'13-1019': { name: 'Cream Blush', hex: 'f8c19a' },
'13-1022': { name: 'Caramel Cream', hex: 'f4ba94' },
'13-1023': { name: 'Peach Fuzz', hex: 'ffbe98' },
'13-1021': { name: 'Prairie Sunset', hex: 'ffbb9e' },
'14-1224': { name: 'Coral Sands', hex: 'edaa86' },
'14-1230': { name: 'Apricot Wash', hex: 'fbac82' },
'15-1333': { name: 'Canyon Sunset', hex: 'e1927a' },
'16-1340': { name: 'Brandied Melon', hex: 'ce7b5b' },
'16-1435': { name: 'Carnelian', hex: 'ce785d' },
'17-1446': { name: 'Mango', hex: 'b75e41' },
'14-1227': { name: 'Peach', hex: 'f2a987' },
'15-1239': { name: 'Cantaloupe', hex: 'ffa177' },
'15-1331': { name: 'Coral Reef', hex: 'faa181' },
'15-1334': { name: 'Shell Coral', hex: 'ea9575' },
'15-1340': { name: 'Cadmium Orange', hex: 'f99471' },
'16-1442': { name: 'Melon', hex: 'fe8863' },
'16-1344': { name: 'Dusty Orange', hex: 'e27a53' },
'16-1441': { name: 'Arabesque', hex: 'd16f52' },
'16-1440': { name: 'Langoustino', hex: 'ca6c56' },
'17-1444': { name: 'Ginger', hex: 'c96551' },
'16-1450': { name: 'Flamingo', hex: 'df7253' },
'18-1447': { name: 'Orange Rust', hex: 'c25a3c' },
'18-1354': { name: 'Burnt Ochre', hex: 'bb4f35' },
'18-1448': { name: 'Chili', hex: 'be5141' },
'18-1535': { name: 'Ginger Spice', hex: 'b65d48' },
'18-1451': { name: 'Autumn Glaze', hex: 'b3573f' },
'18-1343': { name: 'Auburn', hex: 'a15843' },
'19-1250': { name: 'Picante', hex: '8d3f2d' },
'18-1444': { name: 'Tandori Spice', hex: '9f4440' },
'18-1540': { name: 'Cinnabar', hex: '9c453b' },
'18-1547': { name: 'Bossa Nova', hex: '973a36' },
'13-1318': { name: 'Tropical Peach', hex: 'ffc4b2' },
'14-1219': { name: 'Peach Parfait', hex: 'f8bfa8' },
'14-1318': { name: 'Coral Pink', hex: 'e8a798' },
'14-1316': { name: 'Dusty Pink', hex: 'deaa9b' },
'16-1330': { name: 'Muted Clay', hex: 'd29380' },
'15-1523': { name: 'Shrimp', hex: 'e29a86' },
'17-1341': { name: 'Tawny Orange', hex: 'd37f6f' },
'16-1329': { name: 'Coral Haze', hex: 'e38e84' },
'16-1431': { name: 'Canyon Clay', hex: 'ce8477' },
'16-1526': { name: 'Terra Cotta', hex: 'd38377' },
'17-1524': { name: 'Desert Sand', hex: 'bd7b74' },
'18-1436': { name: 'Light Mahogany', hex: 'ad6d68' },
'17-1525': { name: 'Cedar Wood', hex: 'a1655b' },
'18-1435': { name: 'Withered Rose', hex: 'a26666' },
'16-1522': { name: 'Rose Dawn', hex: 'c2877b' },
'17-1514': { name: 'Ash Rose', hex: 'b5817d' },
'17-1518': { name: 'Old Rose', hex: 'b47b77' },
'17-1424': { name: 'Brick Dust', hex: 'b07069' },
'17-1520': { name: 'Canyon Rose', hex: 'af6c67' },
'18-1630': { name: 'Dusty Cedar', hex: 'ad5d5d' },
'18-1438': { name: 'Marsala', hex: '964f4c' },
'17-1540': { name: 'Apricot Brandy', hex: 'c26a5a' },
'17-1532': { name: 'Aragon', hex: 'b06455' },
'18-1536': { name: 'Hot Sauce', hex: 'ab4f41' },
'18-1346': { name: 'Bruschetta', hex: 'a75949' },
'18-1434': { name: 'Etruscan Red', hex: 'a2574b' },
'18-1443': { name: 'Redwood', hex: 'a6594c' },
'18-1350': { name: 'Burnt Brick', hex: 'a14d3a' },
'18-1629': { name: 'Faded Rose', hex: 'bf6464' },
'18-1648': { name: 'Baked Apple', hex: 'b34646' },
'18-1658': { name: 'Pompeian Red', hex: 'a4292e' },
'18-1449': { name: 'Ketchup', hex: '9a382d' },
'18-1442': { name: 'Red Ochre', hex: '913832' },
'18-1531': { name: 'Barn Red', hex: '8f423b' },
'19-1540': { name: 'Burnt Henna', hex: '7e392f' },
'14-1419': { name: 'Peach Pearl', hex: 'ffb2a5' },
'14-1418': { name: 'Peach Melba', hex: 'fbbdaf' },
'14-1420': { name: 'Apricot Blush', hex: 'feaea5' },
'14-1324': { name: 'Peach Bud', hex: 'fdb2ab' },
'16-1434': { name: 'Coral Almond', hex: 'e29d94' },
'16-1520': { name: 'Lobster Bisque', hex: 'dd9289' },
'16-1624': { name: 'Lantana', hex: 'da7e7a' },
'14-1228': { name: 'Peach Nectar', hex: 'ffb59b' },
'14-1323': { name: 'Salmon', hex: 'faaa94' },
'15-1423': { name: 'Peach Amber', hex: 'fb9f93' },
'15-1435': { name: 'Desert Flower', hex: 'ff9687' },
'15-1530': { name: 'Peach Pink', hex: 'fa9a85' },
'16-1529': { name: 'Burnt Coral', hex: 'e9897e' },
'16-1532': { name: 'Crabapple', hex: 'd77e70' },
'15-1433': { name: 'Papaya Punch', hex: 'fca289' },
'16-1543': { name: 'Fusion Coral', hex: 'ff8576' },
'16-1542': { name: 'Fresh Salmon', hex: 'ff7f6a' },
'16-1544': { name: 'Persimmon', hex: 'f67866' },
'16-1539': { name: 'Coral', hex: 'ed7464' },
'16-1546': { name: 'Living Coral', hex: 'ff6f61' },
'17-1656': { name: 'Hot Coral', hex: 'f35b53' },
'16-1632': { name: 'Shell Pink', hex: 'f88180' },
'16-1641': { name: 'Georgia Peach', hex: 'f97272' },
'16-1640': { name: 'Sugar Coral', hex: 'f56c73' },
'17-1647': { name: 'Dubarry', hex: 'f25f66' },
'17-1643': { name: 'Porcelain Rose', hex: 'ea6b6a' },
'17-1644': { name: 'Spiced Coral', hex: 'd75c5d' },
'18-1649': { name: 'Deep Sea Coral', hex: 'd9615b' },
'17-1635': { name: 'Rose Of Sharon', hex: 'dc5b62' },
'18-1651': { name: 'Cayenne', hex: 'e04951' },
'18-1762': { name: 'Hibiscus', hex: 'dd3848' },
'17-1654': { name: 'Poinsettia', hex: 'cb3441' },
'17-1641': { name: 'Chrysanthemum', hex: 'be454f' },
'17-1545': { name: 'Cranberry', hex: 'bb4a4d' },
'18-1643': { name: 'Cardinal', hex: 'ad3e48' },
'17-1456': { name: 'Tigerlily', hex: 'e2583e' },
'17-1558': { name: 'Grenadine', hex: 'df3f32' },
'17-1562': { name: 'Mandarin Red', hex: 'e74a33' },
'17-1564': { name: 'Fiesta', hex: 'dd4132' },
'17-1563': { name: 'Cherry Tomato', hex: 'eb3c27' },
'18-1561': { name: 'Orange Com', hex: 'da321c' },
'18-1445': { name: 'Spicy Orange', hex: 'd73c26' },
'16-1541': { name: 'Camellia', hex: 'f6745f' },
'16-1451': { name: 'Nasturtium', hex: 'fe6347' },
'17-1547': { name: 'Emberglow', hex: 'ea6759' },
'17-1544': { name: 'Burnt Sienna', hex: 'c65d52' },
'17-1553': { name: 'Paprika', hex: 'ce4d42' },
'18-1454': { name: 'Red Clay', hex: 'c2452d' },
'18-1555': { name: 'Molten Lava', hex: 'b5332e' },
'17-1663': { name: 'Bittersweet', hex: 'd93744' },
'17-1664': { name: 'Poppy Red', hex: 'dc343b' },
'18-1660': { name: 'Tomato', hex: 'ce2939' },
'18-1664': { name: 'Fiery Red', hex: 'd01c1f' },
'18-1662': { name: 'Flame Scarlet', hex: 'cd212a' },
'18-1763': { name: 'High Risk Red', hex: 'c71f2d' },
'18-1550': { name: 'Aurora Red', hex: 'b93a32' },
'18-1652': { name: 'Rococco Red', hex: 'bb363f' },
'18-1661': { name: 'Tomato Puree', hex: 'c53346' },
'18-1764': { name: 'Lollipop', hex: 'cc1c3b' },
'18-1761': { name: 'Ski Patrol', hex: 'bb1237' },
'19-1760': { name: 'Scarlet', hex: 'bc2b3d' },
'19-1764': { name: 'Lipstick Red', hex: 'b31a38' },
'19-1762': { name: 'Crimson', hex: 'ae0e36' },
'19-1763': { name: 'Racing Red', hex: 'bd162c' },
'18-1655': { name: 'Mars Red', hex: 'bc2731' },
'19-1761': { name: 'Tango Red', hex: 'ac0e2e' },
'18-1663': { name: 'Chinese Red', hex: 'be132d' },
'19-1663': { name: 'Ribbon Red', hex: 'b92636' },
'19-1664': { name: 'True Red', hex: 'bf1932' },
'19-1557': { name: 'Chili Pepper', hex: '9b1b30' },
'14-1714': { name: 'Quartz Pink', hex: 'efa6aa' },
'15-1717': { name: 'Pink Icing', hex: 'eea0a6' },
'14-1513': { name: 'Blossom', hex: 'f2b2ae' },
'14-1521': { name: 'Peaches N Cream', hex: 'f4a6a3' },
'15-1621': { name: 'Candlelight Peach', hex: 'f8a39d' },
'16-1720': { name: 'Strawberry Ice', hex: 'e78b90' },
'16-1626': { name: 'Peach Blossom', hex: 'de8286' },
'15-1821': { name: 'Flamingo Pink', hex: 'f7969e' },
'16-1723': { name: 'Confetti', hex: 'e6798e' },
'17-1928': { name: 'Bubblegum', hex: 'ea738d' },
'16-1735': { name: 'Pink Lemonade', hex: 'ee6d8a' },
'17-1930': { name: 'Camellia Rose', hex: 'eb6081' },
'17-1929': { name: 'Rapture Rose', hex: 'd16277' },
'17-1927': { name: 'Desert Rose', hex: 'cf6977' },
'15-1922': { name: 'Geranium Pink', hex: 'f6909d' },
'15-1624': { name: 'Conch Shell', hex: 'fc8f9b' },
'15-1626': { name: 'Salmon Rose', hex: 'ff8d94' },
'16-1731': { name: 'Strawberry Pink', hex: 'f57f8e' },
'17-1736': { name: 'Sunkist Coral', hex: 'ea6676' },
'17-1744': { name: 'Calypso Coral', hex: 'ee5c6c' },
'16-1620': { name: 'Tea Rose', hex: 'dc7178' },
'17-1753': { name: 'Geranium', hex: 'da3d58' },
'17-1755': { name: 'Paradise Pink', hex: 'e4445e' },
'18-1756': { name: 'Teaberry', hex: 'dc3855' },
'18-1755': { name: 'Rouge Red', hex: 'e24666' },
'18-1754': { name: 'Raspberry', hex: 'd32e5e' },
'17-1842': { name: 'Azalea', hex: 'd42e5b' },
'18-1856': { name: 'Virtual Pink', hex: 'c6174e' },
'17-1740': { name: 'Claret Red', hex: 'c84c61' },
'18-1741': { name: 'Raspberry Wine', hex: 'b63753' },
'18-1852': { name: 'Rose Red', hex: 'c92351' },
'18-1760': { name: 'Barberry', hex: 'bf1945' },
'18-1945': { name: 'Bright Rose', hex: 'c51959' },
'19-1860': { name: 'Persian Red', hex: 'a21441' },
'19-1955': { name: 'Cerise', hex: 'a41247' },
'13-2806': { name: 'Pink Lady', hex: 'efc1d6' },
'14-2710': { name: 'Lilac Sachet', hex: 'e9adca' },
'14-2311': { name: 'Prism Pink', hex: 'f0a1bf' },
'15-2215': { name: 'Begonia Pink', hex: 'ec9abe' },
'15-2718': { name: 'Fuchsia Pink', hex: 'df88b7' },
'15-2214': { name: 'Rosebloom', hex: 'e290b2' },
'17-2520': { name: 'Ibis Rose', hex: 'ca628f' },
'15-2216': { name: 'Sachet Pink', hex: 'f18aad' },
'16-2120': { name: 'Wild Orchid', hex: 'd979a2' },
'15-2217': { name: 'Aurora Pink', hex: 'e881a6' },
'17-2120': { name: 'Chateau Rose', hex: 'd2738f' },
'15-1920': { name: 'Morning Glory', hex: 'ee819f' },
'16-2126': { name: 'Azalea Pink', hex: 'e96a97' },
'17-2127': { name: 'Shocking Pink', hex: 'de5b8c' },
'17-1937': { name: 'Hot Pink', hex: 'e55982' },
'17-2033': { name: 'Fandango Pink', hex: 'e04f80' },
'18-2120': { name: 'Honeysuckle', hex: 'd94f70' },
'18-2043': { name: 'Raspberry Sorbet', hex: 'd2386c' },
'17-1831': { name: 'Carmine', hex: 'bc4869' },
'17-2031': { name: 'Fuchsia Rose', hex: 'c74375' },
'18-2143': { name: 'Beetroot Purple', hex: 'cf2d71' },
'16-2124': { name: 'Pink Carnation', hex: 'ed7a9e' },
'17-2230': { name: 'Carmine Rose', hex: 'e35b8f' },
'17-2036': { name: 'Magenta', hex: 'd23c77' },
'18-2133': { name: 'Pink Flambe', hex: 'd3507a' },
'18-2436': { name: 'Fuchsia Purple', hex: 'd33479' },
'17-2227': { name: 'Lilac Rose', hex: 'bd4275' },
'18-2336': { name: 'Very Berry', hex: 'b73275' },
'17-2625': { name: 'Super Pink', hex: 'ce6ba4' },
'17-2627': { name: 'Phlox Pink', hex: 'ce5e9a' },
'18-2333': { name: 'Raspberry Rose', hex: 'cc4385' },
'17-2624': { name: 'Rose Violet', hex: 'c0428a' },
'18-2328': { name: 'Fuchsia Red', hex: 'ab3475' },
'18-2326': { name: 'Cactus Flower', hex: 'a83e6c' },
'18-2525': { name: 'Magenta Haze', hex: '9d446e' },
'11-2511': { name: 'Shrinking Violet', hex: 'f4e1e6' },
'12-2904': { name: 'Primrose Pink', hex: 'eed4d9' },
'14-1508': { name: 'Silver Pink', hex: 'dcb1af' },
'14-1511': { name: 'Powder Pink', hex: 'ecb2b3' },
'16-1617': { name: 'Mauveglow', hex: 'd18489' },
'16-1610': { name: 'Brandied Apricot', hex: 'ca848a' },
'17-1718': { name: 'Dusty Rose', hex: 'ba797d' },
'12-2102': { name: 'Mauve Morn', hex: 'ecd6d6' },
'12-2902': { name: 'Mauve Chalk', hex: 'e5d0cf' },
'12-1304': { name: 'Pearl', hex: 'f9dbd8' },
'15-1611': { name: 'Bridal Rose', hex: 'd69fa2' },
'15-1614': { name: 'Blush', hex: 'd1969a' },
'18-1634': { name: 'Baroque Rose', hex: 'b35a66' },
'18-1635': { name: 'Slate Rose', hex: 'b45865' },
'17-1537': { name: 'Mineral Red', hex: 'b35457' },
'18-1633': { name: 'Garnet Rose', hex: 'ac4b55' },
'17-1633': { name: 'Holly Berry', hex: 'b44e5d' },
'19-1759': { name: 'American Beauty', hex: 'a73340' },
'19-1862': { name: 'Jester Red', hex: '9e1030' },
'19-1656': { name: 'Rio Red', hex: '8a2232' },
'19-1940': { name: 'Rumba Red', hex: '7c2439' },
'18-1631': { name: 'Earth Red', hex: '95424e' },
'19-1840': { name: 'Deep Claret', hex: '973443' },
'19-1655': { name: 'Garnet', hex: '953640' },
'19-1543': { name: 'Brick Red', hex: '8c373e' },
'19-1532': { name: 'Rosewood', hex: '813639' },
'19-1934': { name: 'Tibetan Red', hex: '782a39' },
'19-1650': { name: 'Biking Red', hex: '77212e' },
'18-1426': { name: 'Apple Butter', hex: '844b4d' },
'19-1524': { name: 'Oxblood Red', hex: '70393f' },
'19-1533': { name: 'Cowhide', hex: '884344' },
'19-1530': { name: 'Burnt Russet', hex: '7e3940' },
'19-1629': { name: 'Ruby Wine', hex: '77333b' },
'19-1726': { name: 'Cordovan', hex: '702f3b' },
'19-1725': { name: 'Tawny Port', hex: '5c2c35' },
'13-1407': { name: 'Creole Pink', hex: 'f7d5cc' },
'13-1504': { name: 'Peach Blush', hex: 'e4ccc6' },
'13-1406': { name: 'Cloud Pink', hex: 'f5d1c8' },
'12-1212': { name: 'Veiled Rose', hex: 'f8cdc9' },
'12-1207': { name: 'Pearl Blush', hex: 'f4cec5' },
'13-1310': { name: 'English Rose', hex: 'f4c6c3' },
'14-1905': { name: 'Lotus', hex: 'e2c1c0' },
'11-1408': { name: 'Rosewater', hex: 'f6dbd8' },
'14-1309': { name: 'Peach Whip', hex: 'dbbeb7' },
'14-1506': { name: 'Rose Smoke', hex: 'd3b4ad' },
'15-1415': { name: 'Coral Cloud', hex: 'e2a9a1' },
'15-1512': { name: 'Misty Rose', hex: 'caa39a' },
'15-1516': { name: 'Peach Beige', hex: 'd3a297' },
'16-1516': { name: 'Cameo Brown', hex: 'c08a80' },
'13-1409': { name: 'Seashell Pink', hex: 'f7c8c2' },
'13-1408': { name: 'Chintz Rose', hex: 'eec4be' },
'13-1510': { name: 'Impatiens Pink', hex: 'ffc4bc' },
'14-1907': { name: 'Peachskin', hex: 'dfb8b6' },
'15-1515': { name: 'Mellow Rose', hex: 'd9a6a1' },
'16-1511': { name: 'Rose Tan', hex: 'd19c97' },
'16-1518': { name: 'Rosette', hex: 'ce8e8b' },
'17-1522': { name: 'Mauvewood', hex: 'a75d67' },
'17-1623': { name: 'Rose Wine', hex: 'a4596d' },
'17-1723': { name: 'Malaga', hex: '9f5069' },
'18-1725': { name: 'Dry Rose', hex: '8c4759' },
'18-1718': { name: 'Hawthorn Rose', hex: '884c5e' },
'18-1619': { name: 'Maroon', hex: '834655' },
'18-1420': { name: 'Wild Ginger', hex: '7c4c53' },
'19-2047': { name: 'Sangria', hex: '982551' },
'19-1850': { name: 'Red Bud', hex: '962d49' },
'18-2027': { name: 'Beaujolais', hex: '80304c' },
'19-2033': { name: 'Anemone', hex: '842c48' },
'19-2030': { name: 'Beet Red', hex: '7a1f3d' },
'19-2025': { name: 'Red Plum', hex: '7c2946' },
'19-2024': { name: 'Rhododendron', hex: '722b3f' },
'12-2906': { name: 'Barely Pink', hex: 'f8d7dd' },
'12-1310': { name: 'Blushing Bride', hex: 'fbd3d9' },
'12-2905': { name: 'Cradle Pink', hex: 'edd0dd' },
'13-2803': { name: 'Pale Lilac', hex: 'e1c6cc' },
'13-1904': { name: 'Chalk Pink', hex: 'e6c5ca' },
'12-2903': { name: 'Light Lilac', hex: 'dec6d3' },
'14-2305': { name: 'Pink Nectar', hex: 'd8aab7' },
'12-1305': { name: 'Heavenly Pink', hex: 'f4dede' },
'13-2004': { name: 'Potpourri', hex: 'e7c9ca' },
'12-1605': { name: 'Crystal Pink', hex: 'edd0ce' },
'12-1706': { name: 'Pink Dogwood', hex: 'f7d1d1' },
'12-1708': { name: 'Crystal Rose', hex: 'fdc3c6' },
'13-2005': { name: 'Strawberry Cream', hex: 'f4c3c4' },
'13-1513': { name: 'Gossamer Pink', hex: 'fac8c3' },
'13-1906': { name: 'Rose Shadow', hex: 'f9c2cd' },
'13-2010': { name: 'Orchid Pink', hex: 'f3bbca' },
'13-2006': { name: 'Almond Blossom', hex: 'f5bec7' },
'14-1909': { name: 'Coral Blush', hex: 'e6b2b8' },
'14-1911': { name: 'Candy Pink', hex: 'f5b0bd' },
'15-1816': { name: 'Peony', hex: 'ed9ca8' },
'15-1912': { name: 'Sea Pink', hex: 'de98ab' },
'16-2215': { name: 'Cashmere Rose', hex: 'ce879f' },
'16-1715': { name: 'Wild Rose', hex: 'ce8498' },
'15-2210': { name: 'Orchid Smoke', hex: 'd294aa' },
'16-1712': { name: 'Polignac', hex: 'c28799' },
'16-1708': { name: 'Lilas', hex: 'b88995' },
'16-2111': { name: 'Mauve Orchid', hex: 'b58299' },
'16-2107': { name: 'Orchid Haze', hex: 'b0879b' },
'13-2804': { name: 'Parfait Pink', hex: 'e9c3cf' },
'13-2805': { name: 'Pink Mist', hex: 'e6bccd' },
'14-2307': { name: 'Cameo Pink', hex: 'dba9b8' },
'14-2808': { name: 'Sweet Lilac', hex: 'e8b5ce' },
'14-3207': { name: 'Pink Lavender', hex: 'd9afca' },
'14-3209': { name: 'Pastel Lavender', hex: 'd8a1c4' },
'15-3214': { name: 'Orchid', hex: 'd198c5' },
'15-2913': { name: 'Lilac Chiffon', hex: 'de9bc4' },
'16-2614': { name: 'Moonlite Mauve', hex: 'd28fb0' },
'16-3118': { name: 'Cyclamen', hex: 'd687ba' },
'16-3116': { name: 'Opera Mauve', hex: 'ca80b1' },
'16-3115': { name: 'Crocus', hex: 'c67fae' },
'17-3014': { name: 'Mulberry', hex: 'a76c97' },
'18-3025': { name: 'Striking Purple', hex: '944e87' },
'16-3320': { name: 'Violet', hex: 'c17fb5' },
'17-3323': { name: 'Iris Orchid', hex: 'a767a2' },
'18-3224': { name: 'Radiant Orchid', hex: 'ad5e99' },
'17-3020': { name: 'Spring Crocus', hex: 'ba69a1' },
'18-3230': { name: 'Meadow Mauve', hex: 'a9568c' },
'18-3015': { name: 'Amethyst', hex: '864d75' },
'19-2428': { name: 'Magenta Purple', hex: '6b264b' },
'17-3023': { name: 'Rosebud', hex: 'b65f9a' },
'18-3027': { name: 'Purple Orchid', hex: 'ad4d8c' },
'19-2434': { name: 'Festival Fuchsia', hex: '9e2c6a' },
'18-2527': { name: 'Baton Rouge', hex: '973c6c' },
'19-2431': { name: 'Boysenberry', hex: '85325c' },
'19-2432': { name: 'Raspberry Radiance', hex: '802a50' },
'19-2430': { name: 'Purple Potion', hex: '692746' },
'17-2617': { name: 'Dahlia Mauve', hex: 'a64f82' },
'18-3339': { name: 'Vivid Viola', hex: '993c7c' },
'19-2630': { name: 'Wild Aster', hex: '92316f' },
'18-3022': { name: 'Deep Orchid', hex: '903f75' },
'18-2320': { name: 'Clover', hex: '8a3371' },
'18-2929': { name: 'Purple Wine', hex: '8c3573' },
'19-2924': { name: 'Hollyhock', hex: '823270' },
'18-3331': { name: 'Hyacinth Violet', hex: '8d4687' },
'18-3324': { name: 'Dahlia', hex: '843e83' },
'19-3336': { name: 'Sparkling Grape', hex: '773376' },
'19-3138': { name: 'Byzantium', hex: '853b7b' },
'19-2820': { name: 'Phlox', hex: '692d5d' },
'19-3230': { name: 'Grape Juice', hex: '682961' },
'19-3022': { name: 'Gloxinia', hex: '622e5a' },
'13-3801': { name: 'Crystal Gray', hex: 'd7cbc4' },
'14-1305': { name: 'Mushroom', hex: 'bdaca3' },
'16-1509': { name: 'Shadow Gray', hex: 'bba5a0' },
'16-1703': { name: 'Sphinx', hex: 'ab9895' },
'16-1506': { name: 'Bark', hex: 'a99592' },
'16-1510': { name: 'Fawn', hex: 'ae9490' },
'16-1508': { name: 'Adobe Rose', hex: 'ba9f99' },
'15-1607': { name: 'Pale Mauve', hex: 'c6a4a4' },
'16-1806': { name: 'Woodrose', hex: 'ae8c8e' },
'16-1707': { name: 'Deauville Mauve', hex: 'af9294' },
'18-1807': { name: 'Twilight Mauve', hex: '8b6f70' },
'18-1612': { name: 'Rose Taupe', hex: '806062' },
'18-1512': { name: 'Rose Brown', hex: '80565b' },
'18-1616': { name: 'Roan Rouge', hex: '885157' },
'17-1510': { name: 'Antler', hex: '957a76' },
'18-1409': { name: 'Peppercorn', hex: '6c5656' },
'19-1606': { name: 'Raisin', hex: '524144' },
'19-1620': { name: 'Huckleberry', hex: '5b4349' },
'19-1621': { name: 'Catawba Grape', hex: '5d3c43' },
'19-1518': { name: 'Puce', hex: '503938' },
'19-1619': { name: 'Fudge', hex: '493338' },
'15-1511': { name: 'Mahogany Rose', hex: 'c5a193' },
'17-1516': { name: 'Burlwood', hex: '9b716b' },
'18-1415': { name: 'Marron', hex: '6e4c4b' },
'19-1625': { name: 'Decadent Chocolate', hex: '513235' },
'19-1521': { name: 'Red Mahogany', hex: '60373d' },
'19-1623': { name: 'Vineyard Wine', hex: '58363d' },
'19-2118': { name: 'Winetasting', hex: '492a34' },
'19-1525': { name: 'Port', hex: '663336' },
'19-1526': { name: 'Chocolate Truffle', hex: '612e35' },
'19-1617': { name: 'Burgundy', hex: '64313e' },
'19-1522': { name: 'Zinfandel', hex: '5c2935' },
'19-1528': { name: 'Windsor Wine', hex: '582b36' },
'19-1627': { name: 'Port Royale', hex: '502b33' },
'19-1718': { name: 'Fig', hex: '532d3b' },
'15-2706': { name: 'Violet Ice', hex: 'c2acb1' },
'15-1905': { name: 'Burnished Lilac', hex: 'c5aeb1' },
'15-2705': { name: 'Keepsake Lilac', hex: 'c0a5ae' },
'16-3205': { name: 'Mauve Shadows', hex: 'b598a3' },
'15-2205': { name: 'Dawn Pink', hex: 'bfa3af' },
'14-3204': { name: 'Fragrant Lilac', hex: 'ceadbe' },
'15-3207': { name: 'Mauve Mist', hex: 'c49bd4' },
'17-1608': { name: 'Heather Rose', hex: 'ad6d7f' },
'17-1818': { name: 'Red Violet', hex: 'a35776' },
'17-1612': { name: 'Mellow Mauve', hex: '996378' },
'17-1710': { name: 'Bordeaux', hex: '96637b' },
'18-1720': { name: 'Violet Quartz', hex: '8b4963' },
'18-1716': { name: 'Damson', hex: '854c65' },
'19-2410': { name: 'Amaranth', hex: '6f3c56' },
'15-1906': { name: 'Zephyr', hex: 'c89fa5' },
'17-1610': { name: 'Dusky Orchid', hex: '9a7182' },
'18-2109': { name: 'Grape Shake', hex: '886971' },
'17-1511': { name: 'Wistful Mauve', hex: '946c74' },
'18-1709': { name: 'Tulipwood', hex: '805466' },
'18-1710': { name: 'Grape Nectar', hex: '8d5c74' },
'18-3011': { name: 'Argyle Purple', hex: '895c79' },
'17-1512': { name: 'Nostalgia Rose', hex: 'a4777e' },
'17-1614': { name: 'Deco Rose', hex: '985f68' },
'18-1613': { name: 'Renaissance Rose', hex: '865560' },
'18-1614': { name: 'Nocturne', hex: '7a4b56' },
'18-1418': { name: 'Crushed Berry', hex: '804f5a' },
'19-2312': { name: 'Crushed Violets', hex: '643a4c' },
'19-1716': { name: 'Mauve Wine', hex: '5b3644' },
'18-1411': { name: 'Plum Wine', hex: '674550' },
'19-2311': { name: 'Eggplant', hex: '613f4c' },
'19-2014': { name: 'Prune', hex: '603749' },
'19-1608': { name: 'Prune Purple', hex: '5c3a4d' },
'19-2315': { name: 'Grape Wine', hex: '5a2f43' },
'19-2514': { name: 'Italian Plum', hex: '533146' },
'19-2520': { name: 'Potent Purple', hex: '462639' },
'16-3310': { name: 'Lavender Herb', hex: 'b18eaa' },
'16-3307': { name: 'Lavender Mist', hex: 'ae90a7' },
'17-3410': { name: 'Valerian', hex: '9f7a93' },
'18-3220': { name: 'Very Grape', hex: '927288' },
'18-3211': { name: 'Grapeade', hex: '85677b' },
'18-3012': { name: 'Purple Gumdrop', hex: '7a596f' },
'18-3013': { name: 'Berry Conserve', hex: '765269' },
'18-3418': { name: 'Chinese Violet', hex: '835e81' },
'18-3522': { name: 'Crushed Grape', hex: '7a547f' },
'18-3218': { name: 'Concord Grape', hex: '7c5379' },
'19-3424': { name: 'Sunset Purple', hex: '6f456e' },
'19-3325': { name: 'Wood Violet', hex: '75406a' },
'19-3223': { name: 'Purple Passion', hex: '683d62' },
'19-2524': { name: 'Dark Purple', hex: '582147' },
'18-3415': { name: 'Grape Jam', hex: '725671' },
'19-3323': { name: 'Deep Purple', hex: '50314c' },
'19-2814': { name: 'Wineberry', hex: '5a395b' },
'19-3518': { name: 'Grape Royale', hex: '4f2d54' },
'19-3218': { name: 'Plum Purple', hex: '51304e' },
'19-2009': { name: 'Hortensia', hex: '553b50' },
'19-2816': { name: 'Blackberry Wine', hex: '4d3246' },
'19-3714': { name: 'Navy Cosmos', hex: '503b53' },
'19-3215': { name: 'Indigo', hex: '4c3957' },
'19-3519': { name: 'Purple Pennant', hex: '432c47' },
'19-3316': { name: 'Plum Perfect', hex: '473442' },
'19-3619': { name: 'Sweet Grape', hex: '4b3b4f' },
'19-3217': { name: 'Shadow Purple', hex: '4e334e' },
'19-3520': { name: 'Blackberry Cordial', hex: '3f2a47' },
'19-3620': { name: 'Purple Reign', hex: '56456b' },
'19-3722': { name: 'Mulberry Purple', hex: '493c62' },
'19-3720': { name: 'Gothic Grape', hex: '473951' },
'19-3728': { name: 'Grape', hex: '433455' },
'19-3617': { name: 'Mysterioso', hex: '46394b' },
'19-3725': { name: 'Purple Velvet', hex: '41354d' },
'19-3712': { name: 'Nightshade', hex: '433748' },
'13-3802': { name: 'Orchid Tint', hex: 'dbd2db' },
'13-3803': { name: 'Lilac Ash', hex: 'd7cdcd' },
'13-3804': { name: 'Gray Lilac', hex: 'd4cacd' },
'14-3803': { name: 'Hushed Violet', hex: 'd1c0bf' },
'15-3802': { name: 'Cloud Gray', hex: 'b7a9ac' },
'17-1505': { name: 'Quail', hex: '98868c' },
'17-3808': { name: 'Nirvana', hex: 'a2919b' },
'13-3805': { name: 'Orchid Hush', hex: 'cec3d2' },
'14-3805': { name: 'Iris', hex: 'baafbc' },
'16-3304': { name: 'Sea Fog', hex: 'a5929d' },
'17-1605': { name: 'Elderberry', hex: '9d848e' },
'18-1706': { name: 'Black Plum', hex: '6c5765' },
'18-1405': { name: 'Flint', hex: '705861' },
'19-1624': { name: 'Sassafras', hex: '54353b' },
'14-3904': { name: 'Evening Haze', hex: 'bdb8c7' },
'14-3907': { name: 'Thistle', hex: 'b9b3c5' },
'17-3910': { name: 'Lavender Gray', hex: '9890a2' },
'17-3906': { name: 'Minimal Gray', hex: '948d99' },
'17-3810': { name: 'Purple Ash', hex: '8f8395' },
'18-3710': { name: 'Gray Ridge', hex: '847986' },
'18-3712': { name: 'Purple Sage', hex: '75697e' },
'16-3812': { name: 'Heirloom Lilac', hex: '9d96b2' },
'16-3810': { name: 'Wisteria', hex: 'a198af' },
'17-3812': { name: 'Dusk', hex: '897f98' },
'17-3817': { name: 'Daybreak', hex: '8981a0' },
'18-3812': { name: 'Cadet', hex: '6a6378' },
'18-3714': { name: 'Mulled Grape', hex: '675a74' },
'19-3716': { name: 'Purple Plumeria', hex: '473854' },
'14-3903': { name: 'Lilac Marble', hex: 'c3babf' },
'15-0703': { name: 'Ashes Of Roses', hex: 'b5acab' },
'16-3803': { name: 'Gull Gray', hex: 'a49ca0' },
'17-2601': { name: 'Zinc', hex: '92898a' },
'17-3802': { name: 'Gull', hex: '918c8f' },
'18-1703': { name: 'Shark', hex: '6d636b' },
'18-1404': { name: 'Sparrow', hex: '69595c' },
'13-3406': { name: 'Orchid Ice', hex: 'e0d0db' },
'13-3405': { name: 'Lilac Snow', hex: 'e0c7d7' },
'14-3206': { name: 'Winsome Orchid', hex: 'd4b9cb' },
'15-3508': { name: 'Fair Orchid', hex: 'c0aac0' },
'15-3507': { name: 'Lavender Frost', hex: 'bdabbe' },
'14-3710': { name: 'Orchid Petal', hex: 'bfb4cb' },
'14-3812': { name: 'Pastel Lilac', hex: 'bdb0d0' },
'14-3612': { name: 'Orchid Bloom', hex: 'c5aecf' },
'15-3412': { name: 'Orchid Bouquet', hex: 'd1acce' },
'16-3521': { name: 'Lupine', hex: 'be9cc1' },
'16-3416': { name: 'Violet Tulle', hex: 'c193c0' },
'16-3617': { name: 'Sheer Lilac', hex: 'b793c0' },
'16-3520': { name: 'African Violet', hex: 'b085b7' },
'17-3313': { name: 'Dusty Lavender', hex: 'a1759c' },
'17-3730': { name: 'Paisley Purple', hex: '8b79b1' },
'17-3619': { name: 'Hyacinth', hex: '936ca7' },
'17-3628': { name: 'Amethyst Orchid', hex: '926aa6' },
'18-3533': { name: 'Dewberry', hex: '8b5987' },
'18-3520': { name: 'Purple Heart', hex: '745587' },
'19-3526': { name: 'Meadow Violet', hex: '764f82' },
'19-3642': { name: 'Royal Purple', hex: '603f83' },
'18-3633': { name: 'Deep Lavender', hex: '775496' },
'18-3531': { name: 'Royal Lilac', hex: '774d8e' },
'19-3542': { name: 'Pansy', hex: '653d7c' },
'19-3438': { name: 'Bright Violet', hex: '784384' },
'19-3536': { name: 'Amaranth Purple', hex: '6a397b' },
'19-3540': { name: 'Purple Magic', hex: '663271' },
'19-3220': { name: 'Plum', hex: '5a315d' },
'18-3615': { name: 'Imperial Palace', hex: '604e7a' },
'18-3518': { name: 'Patrician Purple', hex: '6c4e79' },
'19-3622': { name: 'Loganberry', hex: '5a4769' },
'19-3514': { name: 'Majesty', hex: '593761' },
'19-3528': { name: 'Imperial Purple', hex: '542c5d' },
'19-3640': { name: 'Crown Jewel', hex: '482d54' },
'19-3731': { name: 'Parachute Purple', hex: '392852' },
'13-3820': { name: 'Lavender Fog', hex: 'd2c4d6' },
'15-3620': { name: 'Lavendula', hex: 'bca4cb' },
'15-3817': { name: 'Lavender', hex: 'afa4ce' },
'17-3725': { name: 'Bougainvillea', hex: '9884b9' },
'16-3823': { name: 'Violet Tulip', hex: '9e91c3' },
'17-3615': { name: 'Chalk Violet', hex: '8f7da5' },
'18-3718': { name: 'Purple Haze', hex: '807396' },
'16-3110': { name: 'Smoky Grape', hex: 'b88aac' },
'16-3525': { name: 'Regal Orchid', hex: 'a98baf' },
'16-3815': { name: 'Viola', hex: 'a692ba' },
'17-3612': { name: 'Orchid Mist', hex: '917798' },
'18-3513': { name: 'Grape Compote', hex: '6b5876' },
'18-3715': { name: 'Montana Grape', hex: '6c5971' },
'18-3410': { name: 'Vintage Violet', hex: '634f62' },
'17-3826': { name: 'Aster Purple', hex: '7d74a8' },
'17-3834': { name: 'Dahlia Purple', hex: '7e6eac' },
'18-3737': { name: 'Passion Flower', hex: '6d5698' },
'18-3838': { name: 'Ultra Violet', hex: '5f4b8b' },
'19-3748': { name: 'Prism Violet', hex: '53357d' },
'19-3737': { name: 'Heliotrope', hex: '4f3872' },
'19-3632': { name: 'Petunia', hex: '4f3466' },
'18-3828': { name: 'Corsican Blue', hex: '646093' },
'18-3834': { name: 'Veronica', hex: '6d6695' },
'18-3943': { name: 'Blue Iris', hex: '5a5b9f' },
'18-3840': { name: 'Purple Opulence', hex: '60569a' },
'19-3730': { name: 'Gentian Violet', hex: '544275' },
'19-3850': { name: 'Liberty', hex: '4d448a' },
'19-3847': { name: 'Deep Blue', hex: '44377d' },
'18-3930': { name: 'Bleached Denim', hex: '646f9b' },
'18-3817': { name: 'Heron', hex: '62617e' },
'19-3936': { name: 'Skipper Blue', hex: '484a72' },
'19-3832': { name: 'Navy Blue', hex: '403f6f' },
'19-3842': { name: 'Deep Wisteria', hex: '443f6f' },
'19-3839': { name: 'Blue Ribbon', hex: '3a395f' },
'19-3830': { name: 'Astral Aura', hex: '363151' },
'13-4105': { name: 'Lilac Hint', hex: 'd0d0da' },
'15-3807': { name: 'Misty Lilac', hex: 'bcb4c4' },
'14-3905': { name: 'Lavender Blue', hex: 'c5c0d0' },
'14-3911': { name: 'Purple Heather', hex: 'bab8d3' },
'15-3909': { name: 'Cosmic Sky', hex: 'aaaac4' },
'15-3910': { name: 'Languid Lavender', hex: 'a2a1ba' },
'16-3907': { name: 'Dapple Gray', hex: '9c9ba7' },
'16-3931': { name: 'Sweet Lavender', hex: '9a9bc1' },
'16-3925': { name: 'Easter Egg', hex: '919bc9' },
'17-3930': { name: 'Jacaranda', hex: '848dc5' },
'17-3932': { name: 'Deep Periwinkle', hex: '7c83bc' },
'18-3833': { name: 'Dusted Peri', hex: '696ba0' },
'18-3944': { name: 'Violet Storm', hex: '5c619d' },
'18-3946': { name: 'Baja Blue', hex: '5f6db0' },
'16-3930': { name: 'Thistle Down', hex: '9499bb' },
'17-3925': { name: 'Persian Violet', hex: '8c8eb2' },
'18-3820': { name: 'Twilight Purple', hex: '66648b' },
'19-3947': { name: 'Orient Blue', hex: '47457a' },
'19-3951': { name: 'Clematis Blue', hex: '363b7c' },
'19-3955': { name: 'Royal Blue', hex: '3d428b' },
'18-3963': { name: 'Spectrum Blue', hex: '3d3c7c' },
'17-3924': { name: 'Lavender Violet', hex: '767ba5' },
'17-3922': { name: 'Blue Ice', hex: '70789b' },
'18-3927': { name: 'Velvet Morning', hex: '60688d' },
'18-3932': { name: 'Marlin', hex: '515b87' },
'19-3939': { name: 'Blueprint', hex: '2d3359' },
'19-3940': { name: 'Blue Depths', hex: '263056' },
'19-3933': { name: 'Medieval Blue', hex: '29304e' },
'16-3911': { name: 'Lavender Aura', hex: '9f99aa' },
'17-3917': { name: 'Stonewash', hex: '74809a' },
'19-3919': { name: 'Nightshadow Blue', hex: '4e5368' },
'19-3928': { name: 'Blue Indigo', hex: '49516d' },
'19-3915': { name: 'Graystone', hex: '4d495b' },
'19-3926': { name: 'Crown Blue', hex: '464b65' },
'19-3935': { name: 'Deep Cobalt', hex: '404466' },
'13-4110': { name: 'Arctic Ice', hex: 'bfc7d6' },
'14-4106': { name: 'Gray Dawn', hex: 'bbc1cc' },
'14-4110': { name: 'Heather', hex: 'b7c0d6' },
'16-3919': { name: 'Eventide', hex: '959eb7' },
'17-4030': { name: 'Silver Lake Blue', hex: '618bb9' },
'17-3936': { name: 'Blue Bonnet', hex: '6384b8' },
'18-3937': { name: 'Blue Yonder', hex: '5a77a8' },
'16-3920': { name: 'Lavender Lustre', hex: '8c9cc1' },
'17-3919': { name: 'Purple Impression', hex: '858fb1' },
'16-3929': { name: 'Grapemist', hex: '8398ca' },
'15-3930': { name: 'Vista Blue', hex: '81a0d4' },
'16-4031': { name: 'Cornflower Blue', hex: '7391c8' },
'17-3934': { name: 'Persian Jewel', hex: '6e81be' },
'18-3935': { name: 'Wedgewood', hex: '6479b3' },
'14-4112': { name: 'Skyway', hex: 'adbed3' },
'14-4115': { name: 'Cashmere Blue', hex: 'a5b8d0' },
'14-4121': { name: 'Blue Bell', hex: '93b4d7' },
'15-3920': { name: 'Placid Blue', hex: '8cadd3' },
'16-4020': { name: 'Della Robbia Blue', hex: '7a9dcb' },
'16-4032': { name: 'Provence', hex: '658dc6' },
'17-4037': { name: 'Ultramarine', hex: '5b7ebd' },
'16-4021': { name: 'Allure', hex: '7291b4' },
'17-3923': { name: 'Colony Blue', hex: '65769a' },
'18-4027': { name: 'Moonlight Blue', hex: '506886' },
'18-3928': { name: 'Dutch Blue', hex: '4a638d' },
'19-4039': { name: 'Delft', hex: '3d5e8c' },
'19-4044': { name: 'Limoges', hex: '243f6c' },
'19-4027': { name: 'Estate Blue', hex: '233658' },
'17-4015': { name: 'Infinity', hex: '6e7e99' },
'18-3921': { name: 'Bijou Blue', hex: '4e5e7f' },
'18-3920': { name: 'Coastal Fjord', hex: '505d7e' },
'19-4030': { name: 'True Navy', hex: '3f5277' },
'19-4026': { name: 'Ensign Blue', hex: '384c67' },
'19-4118': { name: 'Dark Denim', hex: '35465e' },
'19-4028': { name: 'Insignia Blue', hex: '2f3e55' },
'15-4319': { name: 'Air Blue', hex: '77acc7' },
'16-4127': { name: 'Heritage Blue', hex: '5d96bc' },
'15-4323': { name: 'Ethereal Blue', hex: '5ca6ce' },
'16-4134': { name: 'Bonnie Blue', hex: '539ccc' },
'17-4131': { name: 'Cendre Blue', hex: '3e7fa5' },
'18-4036': { name: 'Parisian Blue', hex: '4f7ca4' },
'18-4232': { name: 'Faience', hex: '2a6a8b' },
'15-4225': { name: 'Alaskan Blue', hex: '6da9d2' },
'16-4132': { name: 'Little Boy Blue', hex: '6ea2d5' },
'17-4139': { name: 'Azure Blue', hex: '4d91c6' },
'17-4027': { name: 'Riviera', hex: '5879a2' },
'18-4029': { name: 'Federal Blue', hex: '43628b' },
'18-4041': { name: 'Star Sapphire', hex: '386192' },
'19-4037': { name: 'Bright Cobalt', hex: '385d8d' },
'16-4120': { name: 'Dusk Blue', hex: '7ba0c0' },
'18-4039': { name: 'Regatta', hex: '487ab7' },
'18-4043': { name: 'Palace Blue', hex: '346cb0' },
'18-4051': { name: 'Strong Blue', hex: '1f5da0' },
'19-4053': { name: 'Turkish Sea', hex: '195190' },
'19-4056': { name: 'Olympian Blue', hex: '1a4c8b' },
'19-4052': { name: 'Classic Blue', hex: '0f4c81' },
'17-4041': { name: 'Marina', hex: '4f84c4' },
'18-4141': { name: 'Campanula', hex: '3272af' },
'18-4045': { name: 'Daphne', hex: '0f5f9a' },
'18-4148': { name: 'Victoria Blue', hex: '08589d' },
'19-4049': { name: 'Snorkel Blue', hex: '034f84' },
'19-4050': { name: 'Nautical Blue', hex: '1a5091' },
'19-4150': { name: 'Princess Blue', hex: '00539c' },
'18-3949': { name: 'Dazzling Blue', hex: '3850a0' },
'18-3945': { name: 'Amparo Blue', hex: '4960a8' },
'19-3950': { name: 'Deep Ultramarine', hex: '384883' },
'19-3952': { name: 'Surf The Web', hex: '203c7f' },
'19-3864': { name: 'Mazarine Blue', hex: '273c76' },
'19-4057': { name: 'True Blue', hex: '1e4477' },
'19-3938': { name: 'Twilight Blue', hex: '313d64' },
'15-3915': { name: 'Kentucky Blue', hex: 'a5b3cc' },
'15-4020': { name: 'Cerulean', hex: '9bb7d4' },
'14-4214': { name: 'Powder Blue', hex: '96b3d2' },
'16-4019': { name: 'Forever Blue', hex: '899bb8' },
'17-3915': { name: 'Tempest', hex: '79839b' },
'17-3918': { name: 'Country Blue', hex: '717f9b' },
'17-3920': { name: 'English Manor', hex: '7181a4' },
'13-4103': { name: 'Illusion Blue', hex: 'c9d3dc' },
'13-4304': { name: 'Ballad Blue', hex: 'c0ceda' },
'13-4308': { name: 'Baby Blue', hex: 'b5c7d3' },
'14-4210': { name: 'Celestial Blue', hex: 'a3b4c4' },
'15-4008': { name: 'Blue Fog', hex: '9babbb' },
'18-3916': { name: 'Flint Stone', hex: '677283' },
'18-3910': { name: 'Folkstone Gray', hex: '626879' },
'14-4206': { name: 'Pearl Blue', hex: 'b0b7be' },
'17-4405': { name: 'Monument', hex: '84898c' },
'19-4220': { name: 'Dark Slate', hex: '46515a' },
'19-4110': { name: 'Midnight Navy', hex: '34414e' },
'19-4010': { name: 'Total Eclipse', hex: '2c313d' },
'19-4015': { name: 'Blue Graphite', hex: '323137' },
'19-4013': { name: 'Dark Navy', hex: '232f36' },
'13-4404': { name: 'Ice Flow', hex: 'c6d2d2' },
'15-4305': { name: 'Quarry', hex: '98a0a5' },
'17-5102': { name: 'Griffin', hex: '8d8f8f' },
'19-3906': { name: 'Dark Shadow', hex: '4a4b4d' },
'19-4014': { name: 'Ombre Blue', hex: '434854' },
'19-4019': { name: 'India Ink', hex: '3c3f4a' },
'19-4104': { name: 'Ebony', hex: '41424a' },
'19-3925': { name: 'Patriot Blue', hex: '363756' },
'19-3810': { name: 'Eclipse', hex: '343148' },
'19-4025': { name: 'Mood Indigo', hex: '353a4c' },
'19-3920': { name: 'Peacoat', hex: '2b2e43' },
'19-3921': { name: 'Black Iris', hex: '2b3042' },
'19-4024': { name: 'Dress Blues', hex: '2a3244' },
'19-4023': { name: 'Blue Nights', hex: '363b48' },
'15-4105': { name: 'Angel Falls', hex: 'a3bdd3' },
'15-4005': { name: 'Dream Blue', hex: 'a0bcd0' },
'16-4013': { name: 'Ashley Blue', hex: '8699ab' },
'16-4010': { name: 'Dusty Blue', hex: '8c9dad' },
'19-4227': { name: 'Indian Teal', hex: '3c586b' },
'19-4316': { name: 'Stargazer', hex: '39505c' },
'19-4229': { name: 'Orion Blue', hex: '3e4f5c' },
'15-4312': { name: 'Forget Me Not', hex: '8fadbd' },
'17-4021': { name: 'Faded Denim', hex: '798ea4' },
'17-4020': { name: 'Blue Shadow', hex: '66829a' },
'18-3922': { name: 'Coronet Blue', hex: '59728e' },
'18-4020': { name: 'Captains Blue', hex: '557088' },
'18-4025': { name: 'Copen Blue', hex: '516b84' },
'18-3918': { name: 'China Blue', hex: '546477' },
'17-4320': { name: 'Adriatic Blue', hex: '5c899b' },
'18-4220': { name: 'Provincial Blue', hex: '5c798e' },
'17-4123': { name: 'Niagara', hex: '5487a4' },
'17-4023': { name: 'Blue Heaven', hex: '5b7e98' },
'18-4026': { name: 'Stellar', hex: '46647e' },
'18-4018': { name: 'Real Teal', hex: '405d73' },
'19-4125': { name: 'Majolica Blue', hex: '274357' },
'12-4609': { name: 'Starlight Blue', hex: 'b5ced4' },
'14-4307': { name: 'Winter Sky', hex: 'a9c0cb' },
'14-4508': { name: 'Stratosphere', hex: '9ec1cc' },
'15-4309': { name: 'Sterling Blue', hex: 'a2b9c2' },
'16-4109': { name: 'Arona', hex: '879ba3' },
'17-4111': { name: 'Citadel', hex: '748995' },
'18-4215': { name: 'Blue Mirage', hex: '5c6d7c' },
'14-4306': { name: 'Cloud Blue', hex: 'a2b6b9' },
'14-4506': { name: 'Ether', hex: '9eb6b8' },
'16-4414': { name: 'Cameo Blue', hex: '769da6' },
'16-4114': { name: 'Stone Blue', hex: '829ca5' },
'16-4411': { name: 'Tourmaline', hex: '86a1a9' },
'17-4412': { name: 'Smoke Blue', hex: '6d8994' },
'18-4217': { name: 'Bluestone', hex: '577284' },
'14-4313': { name: 'Aquamarine', hex: '9dc3d4' },
'14-4318': { name: 'Sky Blue', hex: '8abad3' },
'15-4415': { name: 'Milky Blue', hex: '72a8ba' },
'15-4421': { name: 'Blue Grotto', hex: '5cacce' },
'15-4427': { name: 'Norse Blue', hex: '4ca5c7' },
'16-4530': { name: 'Aquarius', hex: '3cadd4' },
'16-4525': { name: 'Maui Blue', hex: '52a2b4' },
'16-4421': { name: 'Blue Mist', hex: '5bacc3' },
'15-4720': { name: 'River Blue', hex: '38afcd' },
'16-4529': { name: 'Cyan Blue', hex: '14a3c7' },
'16-4427': { name: 'Horizon Blue', hex: '289dbe' },
'17-4328': { name: 'Blue Moon', hex: '3686a0' },
'17-4427': { name: 'Bluejay', hex: '157ea0' },
'18-4334': { name: 'Mediterranean Blue', hex: '1478a7' },
'14-4522': { name: 'Bachelor Button', hex: '4abbd5' },
'16-4535': { name: 'Blue Atoll', hex: '00b1d2' },
'17-4432': { name: 'Vivid Blue', hex: '0088b0' },
'17-4540': { name: 'Hawaiian Ocean', hex: '008db9' },
'17-4440': { name: 'Blue Danube', hex: '0087b6' },
'18-4535': { name: 'Blue Jewel', hex: '007baa' },
'18-4537': { name: 'Methyl Blue', hex: '0074a8' },
'17-4435': { name: 'Malibu Blue', hex: '008cc1' },
'17-4336': { name: 'Blithe', hex: '0084bd' },
'18-4330': { name: 'Swedish Blue', hex: '007eb1' },
'17-4433': { name: 'Dresden Blue', hex: '0086bb' },
'17-4247': { name: 'Diva Blue', hex: '007bb2' },
'18-4252': { name: 'Blue Aster', hex: '0077b3' },
'18-4440': { name: 'Cloisonne', hex: '0075af' },
'18-4140': { name: 'French Blue', hex: '0072b5' },
'18-4247': { name: 'Brilliant Blue', hex: '0075b3' },
'18-4244': { name: 'Directoire Blue', hex: '0061a3' },
'19-4151': { name: 'Skydiver', hex: '00589b' },
'19-4245': { name: 'Imperial Blue', hex: '005a92' },
'18-4032': { name: 'Deep Water', hex: '266691' },
'19-4035': { name: 'Dark Blue', hex: '305679' },
'12-4607': { name: 'Pastel Blue', hex: 'bcd3d5' },
'12-4608': { name: 'Clearwater', hex: 'aad5db' },
'13-4409': { name: 'Blue Glow', hex: 'b2d4dd' },
'13-4809': { name: 'Plume', hex: 'a5cfd5' },
'14-4512': { name: 'Porcelain Blue', hex: '95c0cb' },
'13-4411': { name: 'Crystal Blue', hex: 'a1c8db' },
'14-4516': { name: 'Petit Four', hex: '87c2d4' },
'12-4805': { name: 'Wan Blue', hex: 'cbdcdf' },
'12-4610': { name: 'Whispering Blue', hex: 'c9dcdc' },
'12-4604': { name: 'Skylight', hex: 'c8e0e0' },
'14-4510': { name: 'Aquatic', hex: '99c1cc' },
'15-4712': { name: 'Marine Blue', hex: '76afb6' },
'16-4612': { name: 'Reef Waters', hex: '6f9fa9' },
'17-4911': { name: 'Arctic', hex: '648589' },
'12-4806': { name: 'Chalk Blue', hex: 'ccdad7' },
'13-4804': { name: 'Pale Blue', hex: 'c4d6d3' },
'13-4405': { name: 'Misty Blue', hex: 'bfcdcc' },
'14-4504': { name: 'Sky Gray', hex: 'bcc8c6' },
'14-4807': { name: 'Surf Spray', hex: 'b4c8c2' },
'15-4706': { name: 'Gray Mist', hex: '99aeae' },
'15-5207': { name: 'Aquifer', hex: '89acac' },
'12-5206': { name: 'Blue Glass', hex: 'c6e3e1' },
'13-5306': { name: 'Icy Morn', hex: 'b0d3d1' },
'14-4810': { name: 'Canal Blue', hex: '9cc2c5' },
'13-5309': { name: 'Pastel Turquoise', hex: '99c5c4' },
'15-5209': { name: 'Aqua Haze', hex: '87b9bc' },
'15-4715': { name: 'Aqua Sea', hex: '6baaae' },
'16-5121': { name: 'Meadowbrook', hex: '60a0a3' },
'12-5505': { name: 'Glacier', hex: 'c3dbd4' },
'12-5409': { name: 'Fair Aqua', hex: 'b8e2dc' },
'12-5209': { name: 'Soothing Sea', hex: 'c3e9e4' },
'12-5410': { name: 'Bleached Aqua', hex: 'bce3df' },
'13-4909': { name: 'Blue Light', hex: 'acdfdd' },
'13-4910': { name: 'Blue Tint', hex: '9fd9d7' },
'14-4811': { name: 'Aqua Sky', hex: '7bc4c4' },
'12-5204': { name: 'Morning Mist', hex: 'cfdfdb' },
'14-4908': { name: 'Harbor Gray', hex: 'a8c0bb' },
'14-4809': { name: 'Eggshell Blue', hex: 'a3ccc9' },
'16-5114': { name: 'Dusty Turquoise', hex: '649b9e' },
'16-4719': { name: 'Porcelain', hex: '5d9ca4' },
'18-5610': { name: 'Brittany Blue', hex: '4c7e86' },
'18-4718': { name: 'Hydro', hex: '426972' },
'15-4707': { name: 'Blue Haze', hex: 'a5bcbb' },
'15-5210': { name: 'Nile Blue', hex: '76a7ab' },
'16-4712': { name: 'Mineral Blue', hex: '6d9192' },
'17-4818': { name: 'Bristol Blue', hex: '558f91' },
'17-4919': { name: 'Teal', hex: '478589' },
'18-5308': { name: 'Blue Spruce', hex: '486b67' },
'18-5612': { name: 'Sagebrush Green', hex: '567572' },
'16-5806': { name: 'Green Milieu', hex: '8a9992' },
'16-5304': { name: 'Jadeite', hex: '95a69f' },
'16-5106': { name: 'Blue Surf', hex: '90a8a4' },
'17-5111': { name: 'Oil Blue', hex: '658c88' },
'17-5110': { name: 'Trellis', hex: '6a8988' },
'18-4612': { name: 'North Atlantic', hex: '536d70' },
'18-5112': { name: 'Sea Pine', hex: '4c6969' },
'16-4408': { name: 'Slate', hex: '8c9fa1' },
'16-4706': { name: 'Silver Blue', hex: '8a9a9a' },
'16-4404': { name: 'Abyss', hex: '8f9e9d' },
'17-4408': { name: 'Lead', hex: '7a898f' },
'18-4711': { name: 'Stormy Sea', hex: '6e8082' },
'18-4510': { name: 'Trooper', hex: '697a7e' },
'18-4011': { name: 'Goblin Blue', hex: '5f7278' },
'16-5804': { name: 'Slate Gray', hex: '8a9691' },
'17-5107': { name: 'Chinois Green', hex: '7c8c87' },
'18-5611': { name: 'Dark Forest', hex: '556962' },
'18-5606': { name: 'Balsam Green', hex: '576664' },
'19-0312': { name: 'Beetle', hex: '55584c' },
'19-5004': { name: 'Urban Chic', hex: '464e4d' },
'19-5212': { name: 'Darkest Spruce', hex: '303d3c' },
'19-4318': { name: 'Mallard Blue', hex: '3a5c6e' },
'18-4530': { name: 'Celestial', hex: '006380' },
'18-4225': { name: 'Saxony Blue', hex: '1f6680' },
'19-4340': { name: 'Lyons Blue', hex: '005871' },
'19-4234': { name: 'Ink Blue', hex: '0b5369' },
'19-4329': { name: 'Corsair', hex: '18576c' },
'19-4324': { name: 'Legion Blue', hex: '1f495b' },
'18-4320': { name: 'Aegean Blue', hex: '4e6e81' },
'18-4222': { name: 'Bluesteel', hex: '35637c' },
'18-4023': { name: 'Blue Ashes', hex: '3b5f78' },
'19-4127': { name: 'Midnight', hex: '325b74' },
'18-4231': { name: 'Blue Sapphire', hex: '09577b' },
'19-4342': { name: 'Seaport', hex: '005e7d' },
'19-4241': { name: 'Moroccan Blue', hex: '0f4e67' },
'19-4535': { name: 'Ocean Depths', hex: '006175' },
'19-4526': { name: 'Blue Coral', hex: '1b5366' },
'19-4826': { name: 'Dragonfly', hex: '2a5c6a' },
'19-4916': { name: 'Pacific', hex: '1f595c' },
'19-4820': { name: 'Balsam', hex: '33565e' },
'19-4517': { name: 'Mediterranea', hex: '32575d' },
'19-4726': { name: 'Atlantic Deep', hex: '274e55' },
'15-4717': { name: 'Aqua', hex: '64a1ad' },
'16-4610': { name: 'Stillwater', hex: '70a4b0' },
'16-4519': { name: 'Delphinium Blue', hex: '6198ae' },
'17-4421': { name: 'Larkspur', hex: '3c7d90' },
'17-4716': { name: 'Storm Blue', hex: '47788a' },
'18-4417': { name: 'Tapestry', hex: '436573' },
'18-4522': { name: 'Colonial Blue', hex: '2d6471' },
'16-4728': { name: 'Peacock Blue', hex: '00a0b0' },
'17-4735': { name: 'Capri Breeze', hex: '008799' },
'17-4728': { name: 'Algiers Blue', hex: '00859c' },
'17-4730': { name: 'Caneel Bay', hex: '00849f' },
'18-4525': { name: 'Caribbean Sea', hex: '00819d' },
'18-4528': { name: 'Mosaic Blue', hex: '00758f' },
'18-4432': { name: 'Turkish Tile', hex: '00698b' },
'14-4814': { name: 'Angel Blue', hex: '83c5cd' },
'14-4816': { name: 'Blue Radiance', hex: '58c9d4' },
'15-4722': { name: 'Capri', hex: '44bbca' },
'15-4825': { name: 'Blue Curacao', hex: '32becc' },
'16-4725': { name: 'Scuba Blue', hex: '00abc0' },
'16-4834': { name: 'Bluebird', hex: '009dae' },
'18-4733': { name: 'Enamel Blue', hex: '007a8e' },
'15-5218': { name: 'Pool Blue', hex: '67bcb3' },
'15-5217': { name: 'Blue Turquoise', hex: '53b0ae' },
'16-5123': { name: 'Baltic', hex: '279d9f' },
'17-4928': { name: 'Lake Blue', hex: '008c96' },
'18-4735': { name: 'Tile Blue', hex: '008491' },
'17-4724': { name: 'Pagoda Blue', hex: '1a7f8e' },
'18-4726': { name: 'Biscay Bay', hex: '097988' },
'13-5313': { name: 'Aruba Blue', hex: '81d7d3' },
'16-5127': { name: 'Ceramic', hex: '00aaa9' },
'17-5126': { name: 'Viridian Green', hex: '009499' },
'18-4930': { name: 'Tropical Green', hex: '008786' },
'17-5025': { name: 'Navigate', hex: '008583' },
'17-5029': { name: 'Deep Peacock Blue', hex: '008381' },
'17-5034': { name: 'Lapis', hex: '008684' },
'15-5519': { name: 'Turquoise', hex: '45b5aa' },
'15-5516': { name: 'Waterfall', hex: '3ab0a2' },
'16-5418': { name: 'Lagoon', hex: '4d9e9a' },
'16-5422': { name: 'Bright Aqua', hex: '30a299' },
'17-5421': { name: 'Porcelain Green', hex: '108780' },
'18-5128': { name: 'Blue Grass', hex: '007c7a' },
'18-4936': { name: 'Fanfare', hex: '006d70' },
'15-5425': { name: 'Atlantis', hex: '00af9f' },
'16-5425': { name: 'Pool Green', hex: '00af9d' },
'17-5330': { name: 'Dynasty Green', hex: '008e80' },
'17-5335': { name: 'Spectra Green', hex: '009b8c' },
'17-5130': { name: 'Columbia', hex: '009288' },
'17-5024': { name: 'Teal Blue', hex: '007f7c' },
'18-5020': { name: 'Parasailing', hex: '00736c' },
'16-5109': { name: 'Wasabi', hex: '73a89e' },
'16-5515': { name: 'Beryl Green', hex: '619187' },
'17-5513': { name: 'Deep Sea', hex: '4f7c74' },
'17-5722': { name: 'Bottle Green', hex: '427d6d' },
'18-5725': { name: 'Galapagos Green', hex: '29685f' },
'18-5418': { name: 'Antique Green', hex: '29675c' },
'19-5217': { name: 'Storm', hex: '035453' },
'16-5721': { name: 'Marine Green', hex: '40a48e' },
'16-5421': { name: 'Sea Green', hex: '149c88' },
'17-5528': { name: 'Greenlake', hex: '007d69' },
'18-5619': { name: 'Tidepool', hex: '0a6f69' },
'18-5620': { name: 'Ivy', hex: '226c63' },
'18-5424': { name: 'Cadmium Green', hex: '00675b' },
'18-5322': { name: 'Alpine Green', hex: '005f56' },
'16-5112': { name: 'Canton', hex: '6da29e' },
'16-5412': { name: 'Agate Green', hex: '599f99' },
'16-5119': { name: 'Sea Blue', hex: '549f98' },
'17-5122': { name: 'Latigo Bay', hex: '379190' },
'17-5117': { name: 'Green Blue Slate', hex: '358082' },
'18-5121': { name: 'Bayou', hex: '20706f' },
'18-5115': { name: 'North Sea', hex: '316c6b' },
'18-5618': { name: 'Deep Jungle', hex: '36716f' },
'19-5226': { name: 'Everglade', hex: '005b5d' },
'19-4922': { name: 'Teal Green', hex: '006361' },
'18-4728': { name: 'Harbor Blue', hex: '00656e' },
'18-4834': { name: 'Deep Lake', hex: '00656b' },
'19-4524': { name: 'Shaded Spruce', hex: '00585e' },
'19-4914': { name: 'Deep Teal', hex: '18454b' },
'18-5410': { name: 'Silver Pine', hex: '4e6866' },
'19-4818': { name: 'Mallard Green', hex: '405e5c' },
'19-5408': { name: 'Bistro Green', hex: '395551' },
'19-5413': { name: 'Jasper', hex: '335959' },
'18-5315': { name: 'Bayberry', hex: '255958' },
'19-5414': { name: 'June Bug', hex: '264a48' },
'19-5320': { name: 'Ponderosa Pine', hex: '203b3d' },
'12-5407': { name: 'Aqua Glass', hex: 'd2e8e0' },
'12-5406': { name: 'Opal Blue', hex: 'c3ddd6' },
'12-5506': { name: 'Dusty Aqua', hex: 'c0dccd' },
'14-5711': { name: 'Ocean Wave', hex: '8ec5b6' },
'14-5413': { name: 'Holiday', hex: '81c3b4' },
'14-5713': { name: 'Cascade', hex: '76c1b2' },
'15-5711': { name: 'Dusty Jade Green', hex: '7bb5a3' },
'12-5808': { name: 'Honeydew', hex: 'bae1d3' },
'13-6009': { name: 'Brook Green', hex: 'afddcc' },
'13-5714': { name: 'Cabbage', hex: '87d7be' },
'14-5714': { name: 'Beveled Glass', hex: '7accb8' },
'14-5718': { name: 'Opal', hex: '77cfb7' },
'15-5718': { name: 'Biscay Green', hex: '55c6a9' },
'15-5819': { name: 'Spearmint', hex: '64bfa4' },
'12-5408': { name: 'Moonlight Jade', hex: 'c7e5df' },
'12-5507': { name: 'Bay', hex: 'bae5d6' },
'13-5409': { name: 'Yucca', hex: 'a1d7c9' },
'13-5412': { name: 'Beach Glass', hex: '96dfce' },
'13-5414': { name: 'Ice Green', hex: '87d8c3' },
'14-5420': { name: 'Cockatoo', hex: '58c8b6' },
'15-5416': { name: 'Florida Keys', hex: '56beab' },
'14-5416': { name: 'Bermuda', hex: '60c9b3' },
'14-5721': { name: 'Electric Green', hex: '4bc3a8' },
'15-5421': { name: 'Aqua Green', hex: '00b89f' },
'16-5427': { name: 'Billiard', hex: '00aa92' },
'16-5533': { name: 'Arcadia', hex: '00a28a' },
'17-5430': { name: 'Alhambra', hex: '008778' },
'17-5633': { name: 'Deep Green', hex: '009276' },
'15-5728': { name: 'Mint Leaf', hex: '00b694' },
'16-5431': { name: 'Peacock Green', hex: '00a78b' },
'17-5638': { name: 'Vivid Green', hex: '009e82' },
'17-5641': { name: 'Emerald', hex: '009473' },
'17-5734': { name: 'Viridis', hex: '00846b' },
'18-5624': { name: 'Shady Glade', hex: '006e5b' },
'18-5338': { name: 'Ultramarine Green', hex: '006b54' },
'14-5706': { name: 'Silt Green', hex: 'a9bdb1' },
'15-5706': { name: 'Frosty Green', hex: 'a3b5a6' },
'16-5808': { name: 'Iceberg Green', hex: '8c9c92' },
'16-5907': { name: 'Granite Green', hex: '86a293' },
'16-5810': { name: 'Green Bay', hex: '7e9285' },
'16-5807': { name: 'Lily Pad', hex: '818f84' },
'17-6009': { name: 'Laurel Wreath', hex: '616f65' },
'16-5820': { name: 'Green Spruce', hex: '589f7e' },
'18-6216': { name: 'Comfrey', hex: '5b7961' },
'17-5912': { name: 'Dark Ivy', hex: '5b7763' },
'18-6018': { name: 'Foliage Green', hex: '3e6f58' },
'18-6114': { name: 'Myrtle', hex: '4f6b58' },
'18-5616': { name: 'Posy Green', hex: '325b51' },
'19-5920': { name: 'Pineneedle', hex: '334d41' },
'17-6212': { name: 'Sea Spray', hex: '717e6f' },
'18-6011': { name: 'Duck Green', hex: '53665c' },
'18-5622': { name: 'Frosty Spruce', hex: '578270' },
'18-5621': { name: 'Fir', hex: '3a725f' },
'19-5420': { name: 'Evergreen', hex: '11574a' },
'19-5511': { name: 'Hunter Green', hex: '335749' },
'19-5513': { name: 'Dark Green', hex: '314f40' },
'16-5815': { name: 'Feldspar', hex: '729b8b' },
'18-5718': { name: 'Smoke Pine', hex: '3e6257' },
'19-5411': { name: 'Trekking Green', hex: '355048' },
'18-5913': { name: 'Garden Topiary', hex: '3e524b' },
'19-5914': { name: 'Jungle Green', hex: '3c4e47' },
'19-5917': { name: 'Sycamore', hex: '35463d' },
'19-4906': { name: 'Green Gables', hex: '324241' },
'17-0613': { name: 'Vetiver', hex: '807d6f' },
'18-0312': { name: 'Deep Lichen Green', hex: '6e6e5c' },
'19-0309': { name: 'Thyme', hex: '50574c' },
'19-0417': { name: 'Kombu Green', hex: '3a4032' },
'19-6110': { name: 'Deep Forest', hex: '37413a' },
'19-0414': { name: 'Forest Night', hex: '434237' },
'19-0509': { name: 'Rosin', hex: '36362d' },
'13-6108': { name: 'Celadon', hex: 'b8ccba' },
'13-5305': { name: 'Pale Aqua', hex: 'c1ccc2' },
'14-4505': { name: 'Smoke', hex: 'bfc8c3' },
'13-4305': { name: 'Foggy Dew', hex: 'd1d5d0' },
'14-4502': { name: 'Mercury', hex: 'bac2ba' },
'15-5704': { name: 'Mineral Gray', hex: 'b2b6ac' },
'15-5205': { name: 'Aqua Gray', hex: 'a5b2aa' },
'12-6206': { name: 'Fairest Jade', hex: 'd8e3d7' },
'11-0304': { name: 'Water Lily', hex: 'dde3d5' },
'12-0108': { name: 'Canary Green', hex: 'd6dec9' },
'13-6006': { name: 'Almost Aqua', hex: 'cad3c1' },
'13-6106': { name: 'Green Tint', hex: 'c5ccc0' },
'14-6007': { name: 'Sea Foam', hex: 'b7c2b2' },
'16-0110': { name: 'Desert Sage', hex: 'a7ae9e' },
'12-5404': { name: 'Whisper Green', hex: 'e0e6d7' },
'13-6105': { name: 'Celadon Tint', hex: 'cbcebe' },
'13-0107': { name: 'Dewkist', hex: 'c4d1c2' },
'13-6107': { name: 'Green Lily', hex: 'c1cec1' },
'14-6312': { name: 'Cameo Green', hex: 'aac0ad' },
'16-6008': { name: 'Seagrass', hex: '959889' },
'17-6206': { name: 'Shadow', hex: '888d82' },
'12-5504': { name: 'Clearly Aqua', hex: 'cee1d4' },
'13-6008': { name: 'Misty Jade', hex: 'bcd9c8' },
'14-6008': { name: 'Subtle Green', hex: 'b5cbbb' },
'14-5707': { name: 'Aqua Foam', hex: 'adc3b4' },
'13-5907': { name: 'Gossamer Green', hex: 'b2cfbe' },
'15-5812': { name: 'Lichen', hex: '9bc2b1' },
'14-6011': { name: 'Grayed Jade', hex: '9bbea9' },
'12-6205': { name: 'Milky Green', hex: 'cfdbd1' },
'12-6208': { name: 'Phantom Green', hex: 'dce4d7' },
'13-6110': { name: 'Mist Green', hex: 'aacebc' },
'13-5911': { name: 'Birds Egg Green', hex: 'aaccb9' },
'13-6208': { name: 'Bok Choy', hex: 'bccab3' },
'15-6315': { name: 'Smoke Green', hex: 'a8bba2' },
'16-5917': { name: 'Malachite Green', hex: '709a89' },
'16-0220': { name: 'Mistletoe', hex: '8aa282' },
'16-6216': { name: 'Basil', hex: '879f84' },
'16-6318': { name: 'Mineral Green', hex: '7a9b78' },
'16-0224': { name: 'Green Eyes', hex: '7d956d' },
'17-0119': { name: 'Turf Green', hex: '6f8c69' },
'17-0220': { name: 'Watercress', hex: '748c69' },
'18-0121': { name: 'Elm Green', hex: '547053' },
'17-6323': { name: 'Hedge Green', hex: '768a75' },
'17-0210': { name: 'Loden Frost', hex: '788f74' },
'16-6116': { name: 'Shale Green', hex: '739072' },
'17-6319': { name: 'Kashmir', hex: '6f8d6a' },
'17-0123': { name: 'Stone Green', hex: '658e67' },
'18-0110': { name: 'English Ivy', hex: '61845b' },
'17-6219': { name: 'Deep Grass Green', hex: '558367' },
'17-0235': { name: 'Piquant Green', hex: '769358' },
'17-0230': { name: 'Forest Green', hex: '6b8d53' },
'17-0133': { name: 'Fluorite Green', hex: '699158' },
'18-0130': { name: 'Cactus', hex: '53713d' },
'19-0230': { name: 'Garden Green', hex: '495e35' },
'18-0125': { name: 'Artichoke Green', hex: '4b6d41' },
'18-0119': { name: 'Willow Bough', hex: '59754d' },
'17-0215': { name: 'Aspen Green', hex: '7e9b76' },
'17-6229': { name: 'Medium Green', hex: '3c824e' },
'18-6330': { name: 'Juniper', hex: '3d7245' },
'18-6320': { name: 'Fairway', hex: '477050' },
'18-0117': { name: 'Vineyard Green', hex: '5f7355' },
'18-0108': { name: 'Dill', hex: '6f7755' },
'19-6311': { name: 'Greener Pastures', hex: '37503d' },
'18-0420': { name: 'Four Leaf Clover', hex: '616652' },
'18-0317': { name: 'Bronze Green', hex: '525f48' },
'19-0323': { name: 'Chive', hex: '4a5335' },
'18-0322': { name: 'Cypress', hex: '545a3e' },
'19-0315': { name: 'Black Forest', hex: '414f3c' },
'19-0419': { name: 'Rifle Green', hex: '414832' },
'19-0415': { name: 'Duffel Bag', hex: '394034' },
'12-0109': { name: 'Ambrosia', hex: 'd2e7ca' },
'13-6007': { name: 'Spray', hex: 'bed3bb' },
'13-0116': { name: 'Pastel Green', hex: 'b4d3b2' },
'15-6114': { name: 'Hemlock', hex: '97c1a1' },
'14-6316': { name: 'Sprucestone', hex: '9fc09c' },
'14-6319': { name: 'Meadow', hex: '8bba94' },
'16-6324': { name: 'Jadesheen', hex: '77a276' },
'13-0117': { name: 'Green Ash', hex: 'a0daa9' },
'14-0127': { name: 'Greengage', hex: '8bc28c' },
'15-6120': { name: 'Ming', hex: '7cb08a' },
'14-6327': { name: 'Zephyr Green', hex: '7cb083' },
'14-6324': { name: 'Peapod', hex: '82b185' },
'15-6322': { name: 'Light Grass Green', hex: '7cb68e' },
'14-6329': { name: 'Absinthe Green', hex: '76b583' },
'14-6017': { name: 'Neptune Green', hex: '7fbb9e' },
'16-5919': { name: 'Creme De Menthe', hex: '70a38d' },
'16-5924': { name: 'Winter Green', hex: '4f9e81' },
'16-5825': { name: 'Gumdrop Green', hex: '2ea785' },
'16-5932': { name: 'Holly Green', hex: '0f9d76' },
'17-5735': { name: 'Parakeet', hex: '008c69' },
'18-5642': { name: 'Golf Green', hex: '008763' },
'14-6330': { name: 'Spring Bud', hex: '6bcd9c' },
'16-6030': { name: 'Katydid', hex: '66bc91' },
'15-6123': { name: 'Jade Cream', hex: '60b892' },
'16-5930': { name: 'Ming Green', hex: '3aa278' },
'16-6127': { name: 'Greenbriar', hex: '4b9b69' },
'18-6022': { name: 'Leprechaun', hex: '378661' },
'17-5923': { name: 'Pine Green', hex: '3a795e' },
'16-5942': { name: 'Blarney', hex: '00a776' },
'16-5938': { name: 'Mint', hex: '00a170' },
'17-5937': { name: 'Deep Mint', hex: '009e6d' },
'17-5936': { name: 'Simply Green', hex: '009b75' },
'18-5841': { name: 'Pepper Green', hex: '007d60' },
'18-5633': { name: 'Bosphorus', hex: '007558' },
'19-6026': { name: 'Verdant Green', hex: '12674a' },
'13-0111': { name: 'Seacrest', hex: 'bfd1b3' },
'12-0317': { name: 'Gleam', hex: 'bfd1ad' },
'14-0121': { name: 'Nile Green', hex: 'a7c796' },
'15-6317': { name: 'Quiet Green', hex: '9ebc97' },
'15-6316': { name: 'Fair Green', hex: '92af88' },
'15-6423': { name: 'Forest Shade', hex: '91ac80' },
'16-0228': { name: 'Jade Green', hex: '759465' },
'12-0225': { name: 'Patina Green', hex: 'b9eab3' },
'13-0221': { name: 'Pistachio Green', hex: 'a9d39e' },
'14-0123': { name: 'Arcadian Green', hex: 'a3c893' },
'15-6437': { name: 'Grass Green', hex: '7bb369' },
'15-6442': { name: 'Bud Green', hex: '79b465' },
'15-6428': { name: 'Green Tea', hex: '86a96f' },
'16-0123': { name: 'Tendril', hex: '89a06b' },
'13-0220': { name: 'Paradise Green', hex: 'b2e79f' },
'14-0452': { name: 'Lime Green', hex: '9fc131' },
'15-0545': { name: 'Jasmine Green', hex: '7ec845' },
'15-0146': { name: 'Green Flash', hex: '79c753' },
'16-6340': { name: 'Classic Green', hex: '39a845' },
'17-0145': { name: 'Online Lime', hex: '44883c' },
'18-0135': { name: 'Treetop', hex: '476a30' },
'14-0156': { name: 'Summer Green', hex: '7ed37f' },
'14-6340': { name: 'Spring Bouquet', hex: '6dce87' },
'16-6240': { name: 'Island Green', hex: '2bae66' },
'15-6340': { name: 'Irish Green', hex: '45be76' },
'15-6432': { name: 'Shamrock', hex: '6fa26b' },
'16-6329': { name: 'Peppermint', hex: '699e6d' },
'17-6333': { name: 'Mint Green', hex: '487d49' },
'16-6444': { name: 'Poison Green', hex: '4db560' },
'16-6339': { name: 'Vibrant Green', hex: '55a860' },
'16-6138': { name: 'Kelly Green', hex: '339c5e' },
'15-5534': { name: 'Bright Green', hex: '009b5c' },
'17-6153': { name: 'Fern Green', hex: '008c45' },
'17-6030': { name: 'Jelly Bean', hex: '008658' },
'18-6024': { name: 'Amazon', hex: '1f7349' },
'13-0442': { name: 'Green Glow', hex: 'b0c965' },
'14-0244': { name: 'Bright Lime Green', hex: '97bc62' },
'15-0343': { name: 'Greenery', hex: '88b04b' },
'16-0237': { name: 'Foliage', hex: '75a14f' },
'17-0336': { name: 'Peridot', hex: '819548' },
'16-0233': { name: 'Meadow Green', hex: '739957' },
'18-0538': { name: 'Woodbine', hex: '7b7f32' },
'14-0232': { name: 'Jade Lime', hex: 'a1ca7b' },
'15-0336': { name: 'Herbal Garden', hex: '9cad60' },
'15-0332': { name: 'Leaf Green', hex: '9faf6c' },
'15-0341': { name: 'Parrot Green', hex: '8db051' },
'16-0435': { name: 'Dark Citron', hex: 'a0ac4f' },
'16-0230': { name: 'Macaw Green', hex: '9bb53e' },
'16-0235': { name: 'Kiwi', hex: '7aab55' },
'13-0535': { name: 'Sharp Green', hex: 'c6ec7a' },
'12-0435': { name: 'Daiquiri Green', hex: 'c9d77e' },
'13-0540': { name: 'Wild Lime', hex: 'c3d363' },
'15-0533': { name: 'Linden Green', hex: 'c4bf71' },
'14-0445': { name: 'Bright Chartreuse', hex: 'b5bf50' },
'14-0446': { name: 'Tender Shoots', hex: 'b5cc39' },
'13-0550': { name: 'Lime Punch', hex: 'c0d725' },
'12-0741': { name: 'Sunny Lime', hex: 'dfef87' },
'13-0645': { name: 'Limeade', hex: 'd3d95f' },
'13-0650': { name: 'Sulphur Spring', hex: 'd5d717' },
'15-0548': { name: 'Citronelle', hex: 'b8af23' },
'15-0543': { name: 'Apple Green', hex: 'b5b644' },
'15-0646': { name: 'Warm Olive', hex: 'c7b63c' },
'16-0840': { name: 'Antique Moss', hex: 'b9a023' },
'12-0312': { name: 'Lime Cream', hex: 'd7e8bc' },
'13-0319': { name: 'Shadow Lime', hex: 'cfe09d' },
'13-0530': { name: 'Lime Sherbet', hex: 'cdd78a' },
'13-0324': { name: 'Lettuce Green', hex: 'bed38e' },
'13-0331': { name: 'Sap Green', hex: 'afcb80' },
'14-0226': { name: 'Opaline Green', hex: 'a3c57d' },
'15-0523': { name: 'Winter Pear', hex: 'b0b487' },
'11-0410': { name: 'Sylvan Green', hex: 'e7eacb' },
'11-0205': { name: 'Glass Green', hex: 'ecead0' },
'12-0607': { name: 'Green Essence', hex: 'e9eac8' },
'11-0609': { name: 'Ethereal Green', hex: 'f1ecca' },
'13-0614': { name: 'Garden Glade', hex: 'dcd8a8' },
'12-0418': { name: 'Hay', hex: 'd3cca3' },
'13-0522': { name: 'Pale Green', hex: 'cbce91' },
'12-0521': { name: 'Young Wheat', hex: 'e1e3a9' },
'12-0524': { name: 'Citron', hex: 'dfde9b' },
'12-0525': { name: 'Luminary Green', hex: 'e3eaa5' },
'12-0520': { name: 'Pale Lime Yellow', hex: 'dfe69f' },
'13-0633': { name: 'Chardonnay', hex: 'e7df99' },
'13-0333': { name: 'Lima Bean', hex: 'e1d590' },
'12-0530': { name: 'Charlock', hex: 'e5e790' },
'12-0426': { name: 'Mellow Green', hex: 'd5d593' },
'14-0627': { name: 'Shadow Green', hex: 'cfc486' },
'13-0532': { name: 'Celery Green', hex: 'c5cc7b' },
'14-0434': { name: 'Green Banana', hex: 'babc72' },
'15-0538': { name: 'Green Oasis', hex: 'b0b454' },
'15-0628': { name: 'Leek Green', hex: 'b7b17a' },
'15-0525': { name: 'Weeping Willow', hex: 'b3b17b' },
'15-0535': { name: 'Palm', hex: 'afaf5e' },
'16-0639': { name: 'Golden Olive', hex: 'af9841' },
'16-0540': { name: 'Oasis', hex: 'a3a04e' },
'16-0532': { name: 'Moss', hex: 'a09d59' },
'17-0840': { name: 'Amber Green', hex: '9a803a' },
'17-0836': { name: 'Ecru Olive', hex: '927b3c' },
'17-0636': { name: 'Green Moss', hex: '857946' },
'16-0726': { name: 'Khaki', hex: 'a39264' },
'17-0929': { name: 'Fennel Seed', hex: '998456' },
'16-0632': { name: 'Willow', hex: '9a8b4f' },
'17-0843': { name: 'Bronze Mist', hex: '9c7e41' },
'18-0835': { name: 'Dried Tobacco', hex: '997b38' },
'18-0840': { name: 'Tapenade', hex: '805d24' },
'18-0832': { name: 'Plantation', hex: '7a6332' },
'13-0210': { name: 'Fog Green', hex: 'c2cbb4' },
'13-0212': { name: 'Tender Greens', hex: 'c5cfb6' },
'13-0608': { name: 'Aloe Wash', hex: 'd0d3b7' },
'14-0114': { name: 'Celadon Green', hex: 'b5c1a5' },
'15-6313': { name: 'Laurel Green', hex: 'adbba1' },
'15-6310': { name: 'Swamp', hex: 'a8b197' },
'15-6414': { name: 'Reseda', hex: 'a1ad92' },
'12-0106': { name: 'Meadow Mist', hex: 'd3dec4' },
'12-0322': { name: 'Butterfly', hex: 'cadea5' },
'12-0315': { name: 'White Jade', hex: 'd4dbb2' },
'12-0313': { name: 'Seafoam Green', hex: 'cbd5b1' },
'13-0215': { name: 'Reed', hex: 'c3d3a8' },
'14-0217': { name: 'Seedling', hex: 'c0cba1' },
'14-0115': { name: 'Foam Green', hex: 'b4c79c' },
'13-0317': { name: 'Lily Green', hex: 'c5cf98' },
'14-0425': { name: 'Beechnut', hex: 'c2c18d' },
'14-0223': { name: 'Nile', hex: 'b4bb85' },
'15-0531': { name: 'Sweet Pea', hex: 'a3a969' },
'16-0439': { name: 'Spinach Green', hex: '909b4c' },
'16-0430': { name: 'Fern', hex: '9aa067' },
'17-0535': { name: 'Green Olive', hex: '8d8b55' },
'17-0324': { name: 'Epsom', hex: '849161' },
'18-0332': { name: 'Grasshopper', hex: '77824a' },
'17-0330': { name: 'Turtle Green', hex: '81894e' },
'18-0324': { name: 'Calliste Green', hex: '757a4e' },
'18-0435': { name: 'Calla Green', hex: '6a6f34' },
'18-0328': { name: 'Cedar Green', hex: '5e6737' },
'18-0228': { name: 'Pesto', hex: '595f34' },
'15-0326': { name: 'Tarragon', hex: 'a4ae77' },
'16-0421': { name: 'Sage', hex: '91946e' },
'18-0525': { name: 'Iguana', hex: '818455' },
'17-0115': { name: 'Oil Green', hex: '80856d' },
'18-0422': { name: 'Loden Green', hex: '6e7153' },
'18-0426': { name: 'Capulet Olive', hex: '656344' },
'18-0316': { name: 'Olivine', hex: '666b54' },
'14-0216': { name: 'Lint', hex: 'b6ba99' },
'15-0522': { name: 'Pale Olive Green', hex: 'b5ad88' },
'15-0318': { name: 'Sage Green', hex: 'b2ac88' },
'16-0518': { name: 'Gray Green', hex: 'a49a79' },
'16-1118': { name: 'Sponge', hex: 'a49775' },
'17-0618': { name: 'Mermaid', hex: '817a65' },
'17-0517': { name: 'Dusky Green', hex: '746c57' },
'16-0213': { name: 'Tea', hex: '999b85' },
'17-0510': { name: 'Silver Sage', hex: '938b78' },
'16-0713': { name: 'Slate Green', hex: 'a0987c' },
'16-0613': { name: 'Elm', hex: 'a39f86' },
'17-0525': { name: 'Mosstone', hex: '858961' },
'17-0620': { name: 'Aloe', hex: '817a60' },
'18-0622': { name: 'Olive Drab', hex: '756d47' },
'16-0526': { name: 'Cedar', hex: '928e64' },
'17-0625': { name: 'Boa', hex: '8e855f' },
'17-0627': { name: 'Dried Herb', hex: '847a59' },
'18-0527': { name: 'Olive Branch', hex: '646a45' },
'18-0629': { name: 'Lizard', hex: '71643e' },
'18-0430': { name: 'Avocado', hex: '676232' },
'18-0627': { name: 'Fir Green', hex: '67592a' },
'14-0418': { name: 'Bog', hex: 'bab696' },
'17-1019': { name: 'Elmwood', hex: '8c7c61' },
'18-0724': { name: 'Gothic Olive', hex: '7c6e4f' },
'18-0830': { name: 'Butternut', hex: '7a643f' },
'18-0825': { name: 'Nutria', hex: '75663e' },
'19-0622': { name: 'Military Olive', hex: '63563b' },
'19-0516': { name: 'Dark Olive', hex: '574d35' },
'15-6410': { name: 'Moss Gray', hex: 'afab97' },
'14-6408': { name: 'Abbey Stone', hex: 'aba798' },
'18-0521': { name: 'Burnt Olive', hex: '646049' },
'18-0515': { name: 'Dusty Olive', hex: '646356' },
'19-0512': { name: 'Ivy Green', hex: '585442' },
'19-0515': { name: 'Olive Night', hex: '535040' },
'19-0511': { name: 'Grape Leaf', hex: '545144' },
'15-3800': { name: 'Porpoise', hex: 'a7a19e' },
'16-3800': { name: 'Satellite', hex: '9f8d89' },
'18-1210': { name: 'Driftwood', hex: '847a75' },
'18-1304': { name: 'Falcon', hex: '6d625b' },
'19-0808': { name: 'Morel', hex: '685c53' },
'18-1108': { name: 'Fallen Rock', hex: '807669' },
'16-0205': { name: 'Vintage Khaki', hex: '9a9186' },
'16-1104': { name: 'Crockery', hex: 'a49887' },
'16-1109': { name: 'Greige', hex: '928475' },
'17-1311': { name: 'Desert Taupe', hex: '8d7e71' },
'15-1307': { name: 'White Pepper', hex: 'b6a893' },
'15-1304': { name: 'Humus', hex: 'b7a793' },
'17-1316': { name: 'Portabella', hex: '937b6a' },
'18-1017': { name: 'Caribou', hex: '816d5e' },
'15-1114': { name: 'Travertine', hex: 'ae997d' },
'16-1120': { name: 'Starfish', hex: 'b09a77' },
'15-1218': { name: 'Semolina', hex: 'ceb899' },
'16-0920': { name: 'Curds And Whey', hex: 'bca483' },
'17-1038': { name: 'Tigers Eye', hex: '977c61' },
'18-1029': { name: 'Toasted Coconut', hex: '8b6a4f' },
'19-0916': { name: 'Rain Drum', hex: '5f4c40' },
'11-0615': { name: 'Pear Sorbet', hex: 'f3eac3' },
'12-0718': { name: 'Pineapple Slice', hex: 'e7d391' },
'12-0758': { name: 'Yarrow', hex: 'face6d' },
'12-0717': { name: 'Anise Flower', hex: 'f4e3b5' },
'11-0619': { name: 'Flan', hex: 'f6e3b4' },
'12-0729': { name: 'Sundress', hex: 'ebcf89' },
'12-0709': { name: 'Macadamia', hex: 'e4cfb6' },
'12-0711': { name: 'Lemon Meringue', hex: 'f6e199' },
'11-0622': { name: 'Yellow Iris', hex: 'eee78e' },
'12-0737': { name: 'Goldfinch', hex: 'f8dc6c' },
'13-0756': { name: 'Lemon Zest', hex: 'f9d857' },
'13-0759': { name: 'Solar Power', hex: 'f4bf3a' },
'14-0851': { name: 'Samoan Sun', hex: 'fbc85f' },
'16-1149': { name: 'Desert Sun', hex: 'c87629' },
'18-1163': { name: 'Pumpkin Spice', hex: 'a05c17' },
'16-1164': { name: 'Orange Pepper', hex: 'df7500' },
'17-1140': { name: 'Marmalade', hex: 'c16512' },
'18-1249': { name: 'Hawaiian Sunset', hex: 'bb5c14' },
'17-1342': { name: 'Autumnal', hex: 'a15325' },
'18-1246': { name: 'Umber', hex: '944a1f' },
'17-1349': { name: 'Exuberance', hex: 'e86800' },
'16-1363': { name: 'Puffins Bill', hex: 'e95c20' },
'18-1148': { name: 'Caramel Cafe', hex: '864c24' },
'16-1449': { name: 'Gold Flame', hex: 'b45422' },
'18-1345': { name: 'Cinnamon Stick', hex: '9b4722' },
'18-1340': { name: 'Potters Clay', hex: '9e4624' },
'18-1355': { name: 'Rooibos Tea', hex: 'a23c26' },
'17-1360': { name: 'Celosia Orange', hex: 'e8703a' },
'17-1461': { name: 'Orangeade', hex: 'e2552c' },
'17-1449': { name: 'Pureed Pumpkin', hex: 'c34121' },
'17-1463': { name: 'Tangerine Tango', hex: 'dd4124' },
'18-1564': { name: 'Poinciana', hex: 'ca3422' },
'17-1452': { name: 'Koi', hex: 'd15837' },
'19-1662': { name: 'Samba', hex: 'a2242f' },
'19-1757': { name: 'Barbados Cherry', hex: 'aa0a27' },
'19-1758': { name: 'Haute Red', hex: 'a11729' },
'18-1657': { name: 'Salsa', hex: 'aa182b' },
'19-1559': { name: 'Scarlet Sage', hex: '9d202f' },
'19-1863': { name: 'Scooter', hex: '941e32' },
'19-1555': { name: 'Red Dahlia', hex: '7d2027' },
'19-1531': { name: 'Sun Dried Tomato', hex: '752329' },
'19-1337': { name: 'Fired Brick', hex: '6a2e2a' },
'19-1652': { name: 'Rhubarb', hex: '77202f' },
'19-1535': { name: 'Syrah', hex: '6a282c' },
'19-1930': { name: 'Pomegranate', hex: '6c2831' },
'19-1724': { name: 'Cabernet', hex: '64242e' },
'13-2807': { name: 'Ballerina', hex: 'f2cfdc' },
'13-2802': { name: 'Fairy Tale', hex: 'f2c1d1' },
'15-1506': { name: 'Etherea', hex: 'a5958f' },
'16-1710': { name: 'Foxglove', hex: 'b98391' },
'17-1609': { name: 'Mesa Rose', hex: 'a66e7a' },
'18-1950': { name: 'Jazzy', hex: 'b61c50' },
'19-2039': { name: 'Granita', hex: 'a52350' },
'19-2041': { name: 'Cherries Jubilee', hex: 'a22452' },
'18-2140': { name: 'Cabaret', hex: 'cb3373' },
'19-2045': { name: 'Vivacious', hex: 'a32857' },
'18-3628': { name: 'Bellflower', hex: '9469a2' },
'17-3617': { name: 'English Lavendar', hex: '9d7bb0' },
'16-3817': { name: 'Rhapsody', hex: '9f86aa' },
'19-3628': { name: 'Acai', hex: '46295a' },
'19-3638': { name: 'Tillandsia Purple', hex: '563474' },
'18-3635': { name: 'Picasso Lily', hex: '634878' },
'18-3620': { name: 'Mystical', hex: '5f4e72' },
'15-3908': { name: 'Icelandic Blue', hex: 'a9adc2' },
'15-3912': { name: 'Aleutian', hex: '9a9eb3' },
'17-3933': { name: 'Silver Bullet', hex: '81839a' },
'18-3933': { name: 'Blue Granite', hex: '717388' },
'19-3815': { name: 'Evening Blue', hex: '2a293e' },
'19-3713': { name: 'Deep Well', hex: '2c2a33' },
'19-3924': { name: 'Night Sky', hex: '2a2a35' },
'16-3921': { name: 'Blue Heron', hex: '96a3c7' },
'16-4030': { name: 'Hydrangea', hex: '849bcc' },
'14-3949': { name: 'Xenon Blue', hex: 'b7c0d7' },
'16-3922': { name: 'Brunnera Blue', hex: '9ba9ca' },
'19-3922': { name: 'Sky Captain', hex: '262934' },
'19-3923': { name: 'Navy Blazer', hex: '282d3c' },
'19-4020': { name: 'Dark Sapphire', hex: '262b37' },
'13-4111': { name: 'Plein Air', hex: 'bfcad6' },
'13-3920': { name: 'Halogen Blue', hex: 'bdc6dc' },
'15-4030': { name: 'Chambray Blue', hex: '9eb4d3' },
'15-3932': { name: 'Bel Air Blue', hex: '819ac1' },
'19-3929': { name: 'Vintage Indigo', hex: '4a556b' },
'19-3953': { name: 'Sodalite Blue', hex: '253668' },
'19-4022': { name: 'Parisian Night', hex: '323441' },
'19-3964': { name: 'Monaco Blue', hex: '274374' },
'18-4034': { name: 'Vallarta Blue', hex: '30658e' },
'19-4011': { name: 'Salute', hex: '282b34' },
'19-4009': { name: 'Outer Space', hex: '2f3441' },
'19-4021': { name: 'Blueberry', hex: '2c333e' },
'19-4012': { name: 'Carbon', hex: '272f38' },
'19-4218': { name: 'Vulcan', hex: '2d3036' },
'13-4200': { name: 'Omphalodes', hex: 'b5cedf' },
'14-4317': { name: 'Cool Blue', hex: 'a5c5d9' },
'18-4028': { name: 'Bering Sea', hex: '4b5b6e' },
'19-4121': { name: 'Blue Wing Teal', hex: '2c4053' },
'19-4033': { name: 'Poseidon', hex: '123955' },
'18-4434': { name: 'Mykonos Blue', hex: '005780' },
'19-4326': { name: 'Reflecting Pond', hex: '203e4a' },
'14-4311': { name: 'Corydalis Blue', hex: 'a9cada' },
'14-4310': { name: 'Blue Topaz', hex: '78bdd4' },
'14-4511': { name: 'Gulf Stream', hex: '88c3d0' },
'15-4714': { name: 'Aquarelle', hex: '61aab1' },
'14-4812': { name: 'Aqua Splash', hex: '85ced1' },
'19-5220': { name: 'Botanical Garden', hex: '12403c' },
'19-5350': { name: 'Scarab', hex: '23312d' },
'13-4108': { name: 'Nimbus Cloud', hex: 'd5d5d8' },
'14-4105': { name: 'Micro Chip', hex: 'babcc0' },
'16-5101': { name: 'Wet Weather', hex: '929090' },
'17-4014': { name: 'Titanium', hex: '807d7f' },
'18-4016': { name: 'December Sky', hex: '767275' },
'19-3900': { name: 'Pavement', hex: '524d50' },
'19-3901': { name: 'Magnet', hex: '4d4b4f' },
'16-3850': { name: 'Silver Sconce', hex: 'a19fa5' },
'17-3911': { name: 'Silver Filigree', hex: '7f7c81' },
'17-3907': { name: 'Quicksilver', hex: '7e7d88' },
'17-1503': { name: 'Storm Front', hex: '787376' },
'18-3907': { name: 'Tornado', hex: '5e5b60' },
'18-5210': { name: 'Eiffel Tower', hex: '5c5658' },
'19-3927': { name: 'Graphite', hex: '3b3b48' },
'16-3915': { name: 'Alloy', hex: '98979a' },
'16-3916': { name: 'Sleet', hex: '92949b' },
'15-4307': { name: 'Tradewinds', hex: '7f8793' },
'18-3912': { name: 'Grisaille', hex: '585e6f' },
'19-3918': { name: 'Periscope', hex: '46444c' },
'18-4006': { name: 'Quiet Shade', hex: '66676d' },
'19-4215': { name: 'Turbulence', hex: '4e545b' },
'18-4214': { name: 'Stormy Weather', hex: '58646d' },
'19-3910': { name: 'Iron Gate', hex: '4e5055' },
'19-3907': { name: 'Forged Iron', hex: '48464a' },
'19-0201': { name: 'Asphalt', hex: '434447' },
'16-4703': { name: 'Ghost Gray', hex: '9c9b98' },
'18-5102': { name: 'Brushed Nickel', hex: '73706f' },
'16-4400': { name: 'Mourning Dove', hex: '94908b' },
'15-4306': { name: 'Belgian Block', hex: 'a3a9a6' },
'18-5806': { name: 'Agave Green', hex: '6b7169' },
'19-5621': { name: 'Cilantro', hex: '43544b' },
'19-5406': { name: 'Pine Grove', hex: '213631' },
'19-6050': { name: 'Eden', hex: '264e36' },
'18-6030': { name: 'Jolly Green', hex: '007844' },
'19-5918': { name: 'Mountain View', hex: '2e3d30' },
'14-0116': { name: 'Margarita', hex: 'b5c38e' },
'18-0523': { name: 'Winter Moss', hex: '5b5a41' },
'19-0307': { name: 'Climbing Ivy', hex: '444940' },
'19-0840': { name: 'Delicioso', hex: '3f352f' },
'19-0910': { name: 'Mulch', hex: '433937' },
'19-1106': { name: 'Mole', hex: '392d2b' },
'19-1109': { name: 'Chocolate Torte', hex: '382e2d' },
'19-1018': { name: 'Ganache', hex: '34292a' },
'19-3909': { name: 'Black Bean', hex: '2e272a' },
'19-1103': { name: 'Espresso', hex: '363031' },
'19-4008': { name: 'Meteorite', hex: '2b2929' },
'19-4004': { name: 'Tap Shoe', hex: '2a2b2d' },
'11-1001': { name: 'White Alyssum', hex: 'efebe7' },
'11-0605': { name: 'Jet Stream', hex: 'ede6de' },
'11-0106': { name: 'Sweet Cream', hex: 'f0ead6' },
'11-0110': { name: 'Buttercream', hex: 'efe0cd' },
'11-0515': { name: 'Lemon Icing', hex: 'f6ebc8' },
'11-0607': { name: 'Sugar Swizzle', hex: 'f3eee7' },
'11-0608': { name: 'Coconut Milk', hex: 'f0ede5' },
'11-0623': { name: 'Yellow Pear', hex: 'ece99b' },
'11-1302': { name: 'Sea Salt', hex: 'f1e6de' },
'11-4001': { name: 'Brilliant White', hex: 'edf1fe' },
'11-4302': { name: 'Cannoli Cream', hex: 'f0efe2' },
'11-4801': { name: 'Tofu', hex: 'e8e3d9' },
'12-0110': { name: 'Pistachio Shell', hex: 'd7cfbb' },
'12-0646': { name: 'Celandine', hex: 'ebdf67' },
'12-0742': { name: 'Lemon Verbena', hex: 'f3e779' },
'12-1110': { name: 'Creme De Peche', hex: 'f5d6c6' },
'12-1813': { name: 'Marys Rose', hex: 'f7d1d4' },
'12-2901': { name: 'Morganite', hex: 'dfcdc6' },
'12-2907': { name: 'Rose Water', hex: 'f8e0e7' },
'12-4301': { name: 'Almond Milk', hex: 'd6cebe' },
'13-0443': { name: 'Lime Popsicle', hex: 'c0db3a' },
'13-0644': { name: 'Golden Kiwi', hex: 'f3dd3e' },
'13-0646': { name: 'Meadowlark', hex: 'ead94e' },
'13-0651': { name: 'Evening Primrose', hex: 'ccdb1e' },
'13-0849': { name: 'Habanero Gold', hex: 'fed450' },
'13-0851': { name: 'Minion Yellow', hex: 'fed55d' },
'13-0919': { name: 'Soybean', hex: 'd2c29d' },
'13-0946': { name: 'Jurassic Gold', hex: 'e7aa56' },
'13-1105': { name: 'Brown Rice', hex: 'c7bba4' },
'13-1125': { name: 'Peach Quartz', hex: 'f5b895' },
'13-1208': { name: 'Peachy Keen', hex: 'e2bdb3' },
'13-1308': { name: 'Brazilian Sand', hex: 'dacab7' },
'13-1511': { name: 'Pink Salt', hex: 'f7cdc7' },
'13-1520': { name: 'Rose Quartz', hex: 'f7cac9' },
'13-2808': { name: 'Ballet Slipper', hex: 'ebced5' },
'13-3207': { name: 'Cherry Blossom', hex: 'f7cee0' },
'13-4104': { name: 'Antarctica', hex: 'c6c5c6' },
'13-4201': { name: 'Oyster Mushroom', hex: 'c3c6c8' },
'13-4720': { name: 'Tanager Turquoise', hex: '91dce8' },
'13-4810': { name: 'Limpet Shell', hex: '98ddde' },
'13-5410': { name: 'Iced Aqua', hex: 'abd3db' },
'14-0340': { name: 'Acid Lime', hex: 'badf30' },
'14-0952': { name: 'Spicy Mustard', hex: 'd8ae47' },
'14-1052': { name: 'Kumquat', hex: 'fbaa4c' },
'14-1208': { name: 'Irish Cream', hex: 'c0ac92' },
'14-1241': { name: 'Orange Chiffon', hex: 'f9aa7d' },
'14-1315': { name: 'Hazelnut', hex: 'cfb095' },
'14-1803': { name: 'Sepia Rose', hex: 'd4bab6' },
'14-3906': { name: 'Raindrops', hex: 'b1aab3' },
'14-3912': { name: 'Zen Blue', hex: '9fa9be' },
'14-4107': { name: 'Quiet Gray', hex: 'b9babd' },
'14-4122': { name: 'Airy Blue', hex: '92b6d5' },
'14-4202': { name: 'Harbor Mist', hex: 'afb1b4' },
'14-4315': { name: 'Sea Angel', hex: '98bfca' },
'14-4320': { name: 'Baltic Sea', hex: '79b5db' },
'14-4615': { name: 'Antiqua Sand', hex: '83c2cd' },
'14-4620': { name: 'Island Paradise', hex: '95dee3' },
'14-4710': { name: 'Tibetan Stone', hex: '82c2c7' },
'15-0960': { name: 'Mango Mojito', hex: 'd69c2f' },
'15-1020': { name: 'Ginger Root', hex: 'bfa58a' },
'15-1040': { name: 'Iced Coffee', hex: 'b18f6a' },
'15-1045': { name: 'Autumn Blaze', hex: 'd9922e' },
'15-1051': { name: 'Golden Orange', hex: 'd7942d' },
'15-1125': { name: 'Porcini', hex: 'cca580' },
'15-1151': { name: 'Iceland Poppy', hex: 'f4963a' },
'15-1243': { name: 'Papaya', hex: 'fea166' },
'15-1262': { name: 'Carrot Curl', hex: 'fe8c18' },
'15-1264': { name: 'Turmeric', hex: 'fe840e' },
'15-1335': { name: 'Tangelo', hex: 'fe7e03' },
'15-1425': { name: 'Fenugreek', hex: 'c0916c' },
'15-1429': { name: 'Dusted Clay', hex: 'cc7357' },
'15-1430': { name: 'Pastry Shell', hex: 'bd8c66' },
'15-1520': { name: 'Blooming Dahlia', hex: 'eb9687' },
'15-3520': { name: 'Crocus Petal', hex: 'b99bc5' },
'15-3716': { name: 'Purple Rose', hex: 'b09fca' },
'15-3720': { name: 'Lilac Breeze', hex: 'b3a0c9' },
'15-3919': { name: 'Serenity', hex: '91a8d0' },
'15-4428': { name: 'Crystal Seas', hex: '5dafce' },
'16-0543': { name: 'Golden Lime', hex: '9a9738' },
'16-0545': { name: 'Split Pea', hex: '9c9a40' },
'16-0550': { name: 'Lentil Sprout', hex: 'aba44d' },
'16-1103': { name: 'Pure Cashmere', hex: 'ada396' },
'16-1345': { name: 'Sun Baked', hex: 'd27f63' },
'16-1347': { name: 'Peach Caramel', hex: 'c5733d' },
'16-1348': { name: 'Tomato Cream', hex: 'c57644' },
'16-1358': { name: 'Orange Tiger', hex: 'f96714' },
'16-1438': { name: 'Meerkat', hex: 'a46f44' },
'16-1453': { name: 'Exotic Orange', hex: 'f96531' },
'16-1460': { name: 'Dragon Fire', hex: 'fc642d' },
'16-1545': { name: 'Coral Quartz', hex: 'f77464' },
'16-1548': { name: 'Peach Echo', hex: 'f7786b' },
'16-1606': { name: 'Purple Dove', hex: '98878c' },
'16-3720': { name: 'Sand Verbena', hex: '9f90c1' },
'16-3905': { name: 'Lilac Gray', hex: '9896a4' },
'16-4033': { name: 'Granada Sky', hex: '5d81bb' },
'17-0630': { name: 'Tree House', hex: '988c75' },
'17-0949': { name: 'Chai Tea', hex: 'b1832f' },
'17-1052': { name: 'Roasted Pecan', hex: '93592b' },
'17-1105': { name: 'Roasted Cashew', hex: '918579' },
'17-1108': { name: 'Winter Twig', hex: '948a7a' },
'17-1115': { name: 'Petrified Oak', hex: '8d7960' },
'17-1142': { name: 'Argan Oil', hex: '8b593e' },
'17-1145': { name: 'Autumn Maple', hex: 'c46215' },
'17-1314': { name: 'Sepia Tint', hex: '897560' },
'17-1345': { name: 'Spice Route', hex: 'b95b3f' },
'17-1361': { name: 'Scarlet Ibis', hex: 'f45520' },
'17-1450': { name: 'Summer Fig', hex: 'be4b3b' },
'17-1708': { name: 'Moonscape', hex: '725f69' },
'17-1926': { name: 'Fruit Dove', hex: 'ce5b78' },
'17-2034': { name: 'Pink Yarrow', hex: 'ce3175' },
'17-2411': { name: 'Toadstool', hex: '988088' },
'17-3240': { name: 'Bodacious', hex: 'b76ba3' },
'17-3520': { name: 'Diffused Orchid', hex: '9879a2' },
'17-3640': { name: 'Fairy Wren', hex: '9479af' },
'17-3735': { name: 'Sunlit Allium', hex: '9787bb' },
'17-3914': { name: 'Sharkskin', hex: '838487' },
'17-3929': { name: 'Pale Iris', hex: '8895c5' },
'17-3940': { name: 'Iolite', hex: '707bb4' },
'17-4016': { name: 'Gray Flannel', hex: '848182' },
'17-4028': { name: 'Riverside', hex: '4c6a92' },
'17-4029': { name: 'Quiet Harbor', hex: '5a789a' },
'17-4032': { name: 'Lichen Blue', hex: '5d89b3' },
'17-4033': { name: 'Pacific Coast', hex: '5480ac' },
'17-4245': { name: 'Ibiza Blue', hex: '007cb7' },
'17-4429': { name: 'Navagio Bay', hex: '3183a0' },
'17-4530': { name: 'Barrier Reef', hex: '0084a1' },
'17-0530': { name: 'Guacamole', hex: '797b3a' },
'18-0107': { name: 'Kale', hex: '5a7247' },
'18-0220': { name: 'Mayfly', hex: '65663f' },
'18-0330': { name: 'Twist Of Lime', hex: '4e632c' },
'18-0625': { name: 'Martini Olive', hex: '716a4d' },
'18-1028': { name: 'Emperador', hex: '684832' },
'18-1049': { name: 'Thai Curry', hex: 'ab6819' },
'18-1050': { name: 'Honey Ginger', hex: 'a86217' },
'18-1155': { name: 'Sugar Almond', hex: '935529' },
'18-1325': { name: 'Spiced Apple', hex: '783937' },
'18-1440': { name: 'Chili Oil', hex: '8e3c36' },
'18-1506': { name: 'Plum Truffle', hex: '675657' },
'18-1541': { name: 'Brandy Brown', hex: '73362a' },
'18-1549': { name: 'Valiant Poppy', hex: 'bc322c' },
'18-1551': { name: 'Aura Orange', hex: 'b4262a' },
'18-1653': { name: 'Toreador', hex: 'b61032' },
'18-1654': { name: 'Lychee', hex: 'ba0b32' },
'18-1659': { name: 'Goji Berry', hex: 'b91228' },
'18-1705': { name: 'Arctic Dusk', hex: '735b6a' },
'18-1708': { name: 'Ephemera', hex: '6f5965' },
'18-1759': { name: 'Jalapeno Red', hex: 'b2103c' },
'18-1951': { name: 'Love Potion', hex: 'c01352' },
'18-2045': { name: 'Pink Peacock', hex: 'c62168' },
'18-3014': { name: 'Grape Kiss', hex: '7b4368' },
'18-3120': { name: 'Willowherb', hex: '8e4483' },
'18-3340': { name: 'Charisma', hex: '632a60' },
'18-3521': { name: 'Plum Jam', hex: '624076' },
'18-3530': { name: 'Lavender Crystal', hex: '936a98' },
'18-3540': { name: 'Purple Sapphire', hex: '6f4685' },
'18-3634': { name: 'Chive Blossom', hex: '7d5d99' },
'18-3839': { name: 'Purple Corallite', hex: '5a4e8f' },
'18-3908': { name: 'Volcanic Glass', hex: '615c60' },
'18-3917': { name: 'Gray Blue', hex: '4d587a' },
'18-3929': { name: 'Blue Horizon', hex: '4e6482' },
'18-3950': { name: 'Iris Bloom', hex: '5b609e' },
'18-4048': { name: 'Nebulas Blue', hex: '2d62a3' },
'18-4250': { name: 'Indigo Bunting', hex: '006ca9' },
'18-4430': { name: 'Fjord Blue', hex: '007290' },
'18-4538': { name: 'Hawaiian Surf', hex: '0078a7' },
'18-4630': { name: 'Tahitian Tide', hex: '006b7e' },
'18-5025': { name: 'Quetzal Green', hex: '006865' },
'18-5204': { name: 'Granite Gray', hex: '615e5f' },
'18-5845': { name: 'Lush Meadow', hex: '006e51' },
'19-0203': { name: 'Gray Pinstripe', hex: '49494d' },
'19-0403': { name: 'Sea Turtle', hex: '5e5749' },
'19-0413': { name: 'Deep Depths', hex: '46483c' },
'19-0510': { name: 'Kalamata', hex: '5f5b4c' },
'19-0823': { name: 'Crocodile', hex: '5d5348' },
'19-1110': { name: 'Chocolate Plum', hex: '3c2d2e' },
'19-1214': { name: 'Chocolate Lab', hex: '5c3e35' },
'19-1215': { name: 'Shaved Chocolate', hex: '543b35' },
'19-1224': { name: 'Fondue Fudge', hex: '5d4236' },
'19-1233': { name: 'Tiramisu', hex: '634235' },
'19-1234': { name: 'Rocky Road', hex: '5a3e36' },
'19-1419': { name: 'Chicory Coffee', hex: '4a342e' },
'19-1429': { name: 'Smoked Paprika', hex: '6e362c' },
'19-1432': { name: 'Chocolate Fondant', hex: '56352d' },
'19-1435': { name: 'Cherry Mahogany', hex: '66352b' },
'19-1534': { name: 'Merlot', hex: '72262c' },
'19-1536': { name: 'Red Pear', hex: '7b3539' },
'19-2420': { name: 'Pickled Beet', hex: '4d233d' },
'19-2429': { name: 'Plum Caspia', hex: '61224a' },
'19-2620': { name: 'Winter Bloom', hex: '47243b' },
'19-3425': { name: 'Spiced Plum', hex: '6d4773' },
'19-3750': { name: 'Violet Indigo', hex: '3e285c' },
'19-3831': { name: 'Maritime Blue', hex: '27293d' },
'19-3902': { name: 'Obsidian', hex: '3a363b' },
'19-3911': { name: 'Black Beauty', hex: '26262a' },
'19-3917': { name: 'Blackened Pearl', hex: '4d4b50' },
'19-3930': { name: 'Odyssey Gray', hex: '434452' },
'19-4003': { name: 'Black Onyx', hex: '2b272b' },
'19-4029': { name: 'Navy Peony', hex: '223a5e' },
'19-4031': { name: 'Sargasso Sea', hex: '35435a' },
'19-4034': { name: 'Sailor Blue', hex: '0e3a53' },
'19-4038': { name: 'Gibraltar Sea', hex: '123850' },
'19-4045': { name: 'Lapis Blue', hex: '004b8d' },
'19-4048': { name: 'Baleine Blue', hex: '155187' },
'19-4055': { name: 'Galaxy Blue', hex: '2a4b7c' },
'19-4120': { name: 'Blue Opal', hex: '0f3b57' },
'19-4122': { name: 'Moonlit Ocean', hex: '293b4d' },
'19-4126': { name: 'Deep Dive', hex: '29495c' },
'19-4536': { name: 'Crystal Teal', hex: '00637c' },
'19-4540': { name: 'Deep Lagoon', hex: '005265' },
'19-5030': { name: 'Sea Moss', hex: '254445' },
'19-5230': { name: 'Forest Biome', hex: '184a45' },
'19-5232': { name: 'Rain Forest', hex: '15463e' },
  
};

/**
 * Friendly/business/local aliases -> bare TCX code.
 * Keep synonyms here, not in canonical data.
 */
const COLOR_ALIASES_TO_CODE: Record<string, string> = {
  // Neutrals
  black: '19-0303',
  hitam: '19-0303',
  hitampekad: '19-0303',
  white: '11-0601',
  putih: '11-0601',
  purewhite: '11-0601',
  offwhite: '11-0103',
  cream: '11-0107',
  krem: '11-0107',
  grey: '17-0000',
  gray: '17-0000',
  abu: '17-0000',
  abuabu: '17-0000',
  lightgrey: '14-4102',
  lightgray: '14-4102',
  abumuda: '14-4102',
  darkgrey: '18-0503',
  darkgray: '18-0503',
  abutua: '18-0503',

  // Browns
  espresso: '19-1217',
  espreso: '19-1217',
  choco: '19-1220', // if you add canonical 19-1220 later
  mocha: '18-1110',
  mocca: '18-1110',
  moka: '18-1110',
  coksu: '17-1320',
  cokelatsusu: '17-1320',
  coklatsusu: '17-1320',
  sepia: '18-0928',

  // Pinks
  sepiarose: '14-1803',
  sepiaroses: '14-1803',
  dustypink: '14-1511',
  pinkdusty: '14-1511',
  babypink: '13-1304', // add canonical if desired
  pinkbaby: '13-1304',
  softpink: '13-1304',

  // Yellows
  papercorn: '12-0825',
  popcorn: '12-0825',
  sweetcorn: '12-0825',
  corn: '12-0825',
  butteryellow: '11-0616',
  butter: '11-0616',
  butterylw: '11-0616',
  pastelyellow: '11-0616',
  mustard: '14-0848',
  kunyit: '15-0953',
  kuningkunyit: '15-0953',

  // Greens
  aloewash: '13-0608',
  aloewashed: '13-0608',
  sage: '16-0220',
  hijausage: '16-0220',
  sagegreen: '16-0220',
  army: '19-0309',
  hijauarmy: '19-0309',
  loreng: '19-0309',
  botol: '19-5917',
  hijaubotol: '19-5917',
  bottlegreen: '19-5917',
  hijaulumut: '18-0324', // add canonical if desired

  // Blues
  navy: '19-4024',
  navyblue: '19-3832',
  darkblue: '19-4024',
  dongker: '19-4024',
  birudongker: '19-4024',
  denim: '17-4023',
  birudenim: '17-4023',
  babyblue: '13-4308',
  bluebaby: '13-4308',
  softblue: '13-4308',
  birumuda: '13-4308',
  wardah: '14-4811',
  hijauwardah: '14-4811',
  biruwardah: '14-4811',

  // Purples
  lilac: '14-3907',
  lavender: '15-3817',
  taro: '18-3418',

  // Reds
  maroon: '19-1526',
  marun: '19-1526',
  merahmarun: '19-1526',
  bata: '18-1343',
  merahbata: '18-1343',
  terracotta: '16-1526',
  terrakota: '16-1526',
  salem: '15-1530',
};

function canonicalFromCode(bareCode: string): PantoneColor | null {
  const hit = CANONICAL_TCX_BY_CODE[bareCode];
  if (!hit) return null;

  return {
    name: hit.name,
    code: `${bareCode} TCX`,
    hex: normalizeHex(hit.hex),
    category: hit.category || inferCategory(hit.name),
  };
}

const NAME_TO_CODE_MAP: Map<string, string> = new Map(
  Object.entries(CANONICAL_TCX_BY_CODE).map(([code, rec]) => [cleanColorStr(rec.name), code])
);

/**
 * Converts a hex string (#RRGGBB) to [R, G, B] numbers (0-255).
 */
export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  if (clean.length !== 6) return [148, 163, 184];
  const num = parseInt(clean, 16);
  if (isNaN(num)) return [148, 163, 184];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Converts RGB (0-255) to CIE-L*a*b* under standard D65 illuminant.
 */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  let lr = r / 255;
  let lg = g / 255;
  let lb = b / 255;

  lr = lr > 0.04045 ? Math.pow((lr + 0.055) / 1.055, 2.4) : lr / 12.92;
  lg = lg > 0.04045 ? Math.pow((lg + 0.055) / 1.055, 2.4) : lg / 12.92;
  lb = lb > 0.04045 ? Math.pow((lb + 0.055) / 1.055, 2.4) : lb / 12.92;

  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  const y = (lr * 0.2126729 + lg * 0.7151522 + lb * 0.0721750) / 1.00000;
  const z = (lr * 0.0193339 + lg * 0.1191920 + lb * 0.9503041) / 1.08883;

  const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116;

  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  const L = (116 * fy) - 16;
  const a = 500 * (fx - fy);
  const bVal = 200 * (fy - fz);

  return [L, a, bVal];
}

/**
 * Calculates CIE76 Delta-E color distance between two Lab coordinates.
 */
export function deltaE(lab1: [number, number, number], lab2: [number, number, number]): number {
  const dL = lab1[0] - lab2[0];
  const da = lab1[1] - lab2[1];
  const db = lab1[2] - lab2[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/**
 * Calculates color similarity percentage (0-100%) and delta-E between two hex values.
 */
export function calculateColorSimilarity(hex1: string, hex2: string): { similarity: number; deltaE: number } {
  const lab1 = rgbToLab(...hexToRgb(hex1));
  const lab2 = rgbToLab(...hexToRgb(hex2));
  const dE = deltaE(lab1, lab2);
  // CIE76: deltaE of 0 is identical, ~45 is very distant.
  const similarity = Math.max(0, Math.min(100, Math.round((1 - Math.min(dE, 50) / 50) * 100)));
  return { similarity, deltaE: Math.round(dE * 10) / 10 };
}

export interface DatabaseColorMatch {
  code: string;
  name: string;
  hex: string;
  category: PantoneCategory;
  similarity: number;
  deltaE: number;
  matchReason: string;
}

// Precomputed Lab cache for canonical dataset to ensure near-zero latency
let CANONICAL_LAB_CACHE: { code: string; name: string; hex: string; category: PantoneCategory; lab: [number, number, number]; cleanName: string }[] | null = null;

function getCanonicalLabCache() {
  if (!CANONICAL_LAB_CACHE) {
    CANONICAL_LAB_CACHE = Object.entries(CANONICAL_TCX_BY_CODE).map(([code, rec]) => {
      const hex = normalizeHex(rec.hex);
      const rgb = hexToRgb(hex);
      const lab = rgbToLab(...rgb);
      return {
        code: `${code} TCX`,
        name: rec.name,
        hex,
        category: rec.category || inferCategory(rec.name),
        lab,
        cleanName: cleanColorStr(rec.name),
      };
    });
  }
  return CANONICAL_LAB_CACHE;
}

/**
 * Finds the closest matches in the official 2,625+ Pantone Cotton TCX database
 * by combining CIE-Lab color distance with optional semantic name matching.
 */
export function findClosestDatabaseMatches(
  hex: string,
  name?: string,
  limit: number = 8
): DatabaseColorMatch[] {
  const cache = getCanonicalLabCache();
  const targetHex = normalizeHex(hex);
  const targetRgb = hexToRgb(targetHex);
  const targetLab = rgbToLab(...targetRgb);
  const cleanTargetName = name ? cleanColorStr(name) : '';
  const bareQueryCode = name ? extractBareCode(name) : '';

  // Check alias match first
  const aliasBareCode = cleanTargetName ? COLOR_ALIASES_TO_CODE[cleanTargetName] : undefined;

  const scored: DatabaseColorMatch[] = [];

  for (const item of cache) {
    const dE = deltaE(targetLab, item.lab);
    const colorSimilarity = Math.max(0, Math.min(100, Math.round((1 - Math.min(dE, 50) / 50) * 100)));
    const roundedDE = Math.round(dE * 10) / 10;

    let bonusScore = 0;
    let reason = `${colorSimilarity}% visual match`;

    const itemBareCode = extractBareCode(item.code);
    if (aliasBareCode && itemBareCode === aliasBareCode) {
      bonusScore += 50;
      reason = 'Official alias match';
    } else if (cleanTargetName && item.cleanName === cleanTargetName) {
      bonusScore += 45;
      reason = 'Exact name match';
    } else if (bareQueryCode && itemBareCode === bareQueryCode) {
      bonusScore += 60;
      reason = 'Exact TCX code match';
    } else if (cleanTargetName && cleanTargetName.length >= 3 && (item.cleanName.includes(cleanTargetName) || cleanTargetName.includes(item.cleanName))) {
      bonusScore += 15;
      reason = `Name similarity • ${colorSimilarity}% match`;
    }

    // Overall match score combines visual similarity + name bonus
    const compositeScore = colorSimilarity + bonusScore;

    scored.push({
      code: item.code,
      name: item.name,
      hex: item.hex,
      category: item.category,
      similarity: colorSimilarity,
      deltaE: roundedDE,
      matchReason: reason,
      // @ts-expect-error internal composite score for sorting
      _composite: compositeScore,
    });
  }

  // Sort descending by composite score, then by lowest deltaE
  // @ts-expect-error internal composite score
  scored.sort((a, b) => b._composite - a._composite || a.deltaE - b.deltaE);

  return scored.slice(0, limit);
}

function normalizeOverridesMap(rawMap: Record<string, unknown> | null | undefined): Record<string, PantoneColor> {
  const normalized: Record<string, PantoneColor> = {};
  if (!rawMap || typeof rawMap !== 'object') return normalized;

  for (const [key, value] of Object.entries(rawMap)) {
    if (!value || typeof value !== 'object') continue;
    const v = value as PantoneColor;
    const cleanKey = cleanColorStr(key || v.name || '');
    if (!cleanKey) continue;
    const isCustomVal = v.isCustom === false ? false : true;
    const normCode = normalizeCode(v.code || '');
    const finalCode = isCustomVal && !isOfficialTCXCode(normCode) ? '' : normCode;
    const nameStr = (v.name || key || '').trim();
    if (!nameStr) continue;

    normalized[cleanKey] = {
      name: nameStr,
      code: finalCode,
      hex: normalizeHex(v.hex || ''),
      isCustom: isCustomVal,
      category: normalizePantoneCategory(v.category, nameStr) || (isCustomVal ? 'Custom' : inferCategory(nameStr)),
      ...(v.replacesCode ? { replacesCode: extractBareCode(v.replacesCode) } : {}),
      ...(v.updatedAt ? { updatedAt: v.updatedAt } : {}),
    };
  }

  return normalized;
}

function persistOverridesToStorage(overrides: Record<string, PantoneColor>, emitLocalMutation: boolean): Record<string, PantoneColor> {
  const normalized = normalizeOverridesMap(overrides);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('custom_pantone_overrides', JSON.stringify(normalized));
    } catch (e) {
      console.error('Failed to persist custom pantone overrides', e);
    }
    try {
      window.dispatchEvent(new CustomEvent('pantone-db-updated', { detail: normalized }));
      if (emitLocalMutation) {
        window.dispatchEvent(new CustomEvent('pantone-db-local-mutation', { detail: normalized }));
      }
    } catch (e) {}
  }
  return normalized;
}

/**
 * Hydrates Pantone overrides from cloud sync without re-triggering a cloud write echo.
 */
export function hydrateCustomPantoneOverrides(cloudOverrides: Record<string, PantoneColor> | null | undefined): Record<string, PantoneColor> {
  const normalized = normalizeOverridesMap(cloudOverrides || {});
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('custom_pantone_overrides', JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent('pantone-db-updated', { detail: normalized }));
    } catch (e) {
      console.error('Failed to hydrate custom pantone overrides', e);
    }
  }
  return normalized;
}

/**
 * Retrieves user custom overrides / Pantone database updates saved locally.
 */
export function getCustomPantoneOverrides(): Record<string, PantoneColor> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('custom_pantone_overrides');
    const parsed = raw ? JSON.parse(raw) : {};
    return normalizeOverridesMap(parsed);
  } catch {
    return {};
  }
}

/**
 * Replaces all stored Pantone database overrides and triggers cloud sync.
 */
export function setAllCustomPantoneOverrides(nextOverrides: Record<string, PantoneColor>): Record<string, PantoneColor> {
  return persistOverridesToStorage(nextOverrides, true);
}

/**
 * Saves a user-defined Pantone entry or updates an existing Pantone specification.
 */
export function saveCustomPantoneOverride(
  colorName: string,
  pantone: PantoneColor,
  previousName?: string
): Record<string, PantoneColor> {
  if (typeof window === 'undefined') return {};
  try {
    const current = getCustomPantoneOverrides();
    const clean = cleanColorStr(colorName);
    if (!clean) return current;

    if (previousName) {
      const prevClean = cleanColorStr(previousName);
      if (prevClean && prevClean !== clean) {
        delete current[prevClean];
      }
    }

    const isCustom = pantone.isCustom !== false;
    const normCode = normalizeCode(pantone.code || '');
    const finalCode = isCustom && !isOfficialTCXCode(normCode) ? '' : normCode;

    current[clean] = {
      name: pantone.name?.trim() || colorName.trim(),
      code: finalCode,
      hex: normalizeHex(pantone.hex),
      category: normalizePantoneCategory(pantone.category, pantone.name || colorName),
      isCustom,
      ...(pantone.replacesCode ? { replacesCode: extractBareCode(pantone.replacesCode) } : {}),
      updatedAt: new Date().toISOString(),
    };

    return persistOverridesToStorage(current, true);
  } catch (e) {
    console.error('Failed to save custom pantone override', e);
    return getCustomPantoneOverrides();
  }
}

/**
 * Matches a custom color with an official Pantone database specification,
 * converting it so it is officially matched and NO LONGER CUSTOM.
 */
export function matchCustomWithDatabase(
  customColorIdentifier: string,
  matchedCanonical: { code: string; name: string; hex: string; category?: PantoneCategory }
): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getCustomPantoneOverrides();
    const clean = cleanColorStr(customColorIdentifier);
    const bareCode = extractBareCode(matchedCanonical.code);

    const updatedEntry: PantoneColor = {
      name: matchedCanonical.name.trim(),
      code: bareCode ? `${bareCode} TCX` : '',
      hex: normalizeHex(matchedCanonical.hex),
      category: matchedCanonical.category || inferCategory(matchedCanonical.name),
      isCustom: false, // NO LONGER CUSTOM!
      updatedAt: new Date().toISOString(),
    };

    if (clean) current[clean] = updatedEntry;

    // Also index under the official clean name if different
    const cleanMatchedName = cleanColorStr(matchedCanonical.name);
    if (cleanMatchedName && cleanMatchedName !== clean) {
      current[cleanMatchedName] = updatedEntry;
    }

    persistOverridesToStorage(current, true);
  } catch (e) {
    console.error('Failed to match custom with database', e);
  }
}

/**
 * Automatically matches all currently registered custom colors against the
 * official 2,625+ Pantone Cotton TCX database using CIE-Lab visual similarity.
 */
export function autoMatchAllCustomsWithDatabase(): {
  originalName: string;
  matchedName: string;
  matchedCode: string;
  hex: string;
  similarity: number;
}[] {
  if (typeof window === 'undefined') return [];
  try {
    const current = getCustomPantoneOverrides();
    const results: {
      originalName: string;
      matchedName: string;
      matchedCode: string;
      hex: string;
      similarity: number;
    }[] = [];

    for (const [key, item] of Object.entries(current)) {
      if (item.isCustom !== false) {
        // Find best match in database
        const matches = findClosestDatabaseMatches(item.hex, item.name, 1);
        if (matches.length > 0) {
          const best = matches[0];
          current[key] = {
            name: best.name,
            code: best.code,
            hex: best.hex,
            category: best.category,
            isCustom: false, // Converted: NO LONGER CUSTOM!
            updatedAt: new Date().toISOString(),
          };

          results.push({
            originalName: item.name,
            matchedName: best.name,
            matchedCode: best.code,
            hex: best.hex,
            similarity: best.similarity,
          });
        }
      }
    }

    persistOverridesToStorage(current, true);
    return results;
  } catch (e) {
    console.error('Failed to auto-match all customs with database', e);
    return [];
  }
}

/**
 * Removes a user-defined custom Pantone override.
 */
export function removeCustomPantoneOverride(colorName: string): Record<string, PantoneColor> {
  if (typeof window === 'undefined') return {};
  try {
    const current = getCustomPantoneOverrides();
    const clean = cleanColorStr(colorName);
    delete current[clean];
    for (const [k, v] of Object.entries(current)) {
      if (cleanColorStr(v.name) === clean) {
        delete current[k];
      }
    }
    return persistOverridesToStorage(current, true);
  } catch (e) {
    console.error('Failed to remove custom pantone override', e);
    return getCustomPantoneOverrides();
  }
}

/**
 * Clears all custom Pantone overrides and restores built-in defaults.
 */
export function clearAllCustomPantoneOverrides(): Record<string, PantoneColor> {
  return persistOverridesToStorage({}, true);
}

/**
 * Returns the original built-in canonical Pantone color by name or TCX code (ignoring overrides).
 */
export function getCanonicalPantoneEntry(identifier: string): PantoneColor | null {
  if (!identifier || !identifier.trim()) return null;
  const bare = extractBareCode(identifier);
  if (CANONICAL_TCX_BY_CODE[bare]) return canonicalFromCode(bare);
  const clean = cleanColorStr(identifier);
  const byName = NAME_TO_CODE_MAP.get(clean);
  if (byName) return canonicalFromCode(byName);
  return null;
}

export interface PantoneUpsertInputRow {
  name: string;
  code?: string;
  hex?: string;
  category?: string;
  isCustom?: boolean;
  rowNumber?: number;
}

export interface PantoneUpsertPreviewItem {
  rowNumber: number;
  status: 'new' | 'update' | 'unchanged' | 'invalid';
  reason?: string;
  entry: PantoneColor;
  previous?: PantoneColor | null;
}

export interface PantoneBulkPreviewResult {
  items: PantoneUpsertPreviewItem[];
  newCount: number;
  updateCount: number;
  unchangedCount: number;
  invalidCount: number;
}

/**
 * Validates and compares a batch of Pantone rows against the active database
 * (built-in canonical + existing overrides) so users can preview changes before saving.
 */
export function previewPantoneBulkUpsert(rows: PantoneUpsertInputRow[]): PantoneBulkPreviewResult {
  const currentOverrides = getCustomPantoneOverrides();
  const overridesByBareCode = new Map<string, PantoneColor>();
  Object.values(currentOverrides).forEach(ov => {
    const b = extractBareCode(ov.code || '');
    if (b) overridesByBareCode.set(b, ov);
  });

  const items: PantoneUpsertPreviewItem[] = [];
  let newCount = 0;
  let updateCount = 0;
  let unchangedCount = 0;
  let invalidCount = 0;

  rows.forEach((row, idx) => {
    const rowNumber = row.rowNumber ?? idx + 1;
    const rawName = (row.name || '').trim();
    const rawCode = (row.code || '').trim();
    const rawHex = (row.hex || '').trim();

    if (!rawName) {
      invalidCount++;
      items.push({
        rowNumber,
        status: 'invalid',
        reason: 'Missing Color Name',
        entry: { name: '', code: '', hex: '#94A3B8', category: 'Custom', isCustom: true },
      });
      return;
    }

    const cleanName = cleanColorStr(rawName);
    const normCode = normalizeCode(rawCode);
    const bareCode = extractBareCode(normCode);
    const hasValidTCX = isOfficialTCXCode(normCode);

    // Determine whether this should be marked official standard or custom
    const explicitCustom = row.isCustom;
    const isCustom =
      explicitCustom !== undefined
        ? explicitCustom
        : !hasValidTCX;

    const finalCode = isCustom && !hasValidTCX ? '' : normCode;

    // Look up existing entry (override first, then canonical)
    const existingOverride =
      currentOverrides[cleanName] || (bareCode ? overridesByBareCode.get(bareCode) : undefined);
    const existingCanonical =
      (bareCode && CANONICAL_TCX_BY_CODE[bareCode] ? canonicalFromCode(bareCode) : null) ||
      (NAME_TO_CODE_MAP.has(cleanName) ? canonicalFromCode(NAME_TO_CODE_MAP.get(cleanName)!) : null);
    const previous = existingOverride || existingCanonical || null;

    // Resolve Hex: use provided valid hex, else fallback to existing hex, else smart suggested swatch
    const normalizedInputHex = rawHex ? normalizeHex(rawHex) : '';
    const hasValidHexInput = Boolean(rawHex && /^#?[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(rawHex.trim()));
    const finalHex = hasValidHexInput ? normalizedInputHex : (previous?.hex || suggestCustomColorHex(rawName));

    const finalCategory = row.category?.trim()
      ? normalizePantoneCategory(row.category, rawName)
      : (previous?.category || inferCategory(rawName));

    const entry: PantoneColor = {
      name: rawName,
      code: finalCode,
      hex: finalHex,
      category: finalCategory,
      isCustom,
      ...(existingCanonical ? { replacesCode: extractBareCode(existingCanonical.code) } : {}),
    };

    if (!previous) {
      newCount++;
      items.push({ rowNumber, status: 'new', entry, previous: null });
      return;
    }

    const sameName = cleanColorStr(previous.name) === cleanColorStr(entry.name);
    const sameCode = extractBareCode(previous.code || '') === extractBareCode(entry.code || '');
    const sameHex = normalizeHex(previous.hex) === normalizeHex(entry.hex);
    const sameCat = (previous.category || 'Neutrals') === (entry.category || 'Neutrals');
    const sameCustom = Boolean(previous.isCustom) === Boolean(entry.isCustom);

    if (sameName && sameCode && sameHex && sameCat && sameCustom) {
      unchangedCount++;
      items.push({ rowNumber, status: 'unchanged', entry, previous });
    } else {
      updateCount++;
      items.push({ rowNumber, status: 'update', entry, previous });
    }
  });

  return { items, newCount, updateCount, unchangedCount, invalidCount };
}

/**
 * Applies validated bulk Pantone additions/updates into localStorage and syncs to Firestore.
 */
export function applyPantoneBulkUpsert(rows: PantoneUpsertInputRow[]): {
  added: number;
  updated: number;
  skipped: number;
  overrides: Record<string, PantoneColor>;
} {
  const preview = previewPantoneBulkUpsert(rows);
  const current = getCustomPantoneOverrides();
  const nowIso = new Date().toISOString();

  let added = 0;
  let updated = 0;
  let skipped = 0;

  preview.items.forEach(item => {
    if (item.status === 'invalid' || item.status === 'unchanged') {
      skipped++;
      return;
    }

    const clean = cleanColorStr(item.entry.name);
    if (!clean) {
      skipped++;
      return;
    }

    // If updating a renamed color, clean out the previous override key
    if (item.previous) {
      const prevClean = cleanColorStr(item.previous.name);
      if (prevClean && prevClean !== clean && current[prevClean]) {
        delete current[prevClean];
      }
    }

    current[clean] = {
      ...item.entry,
      updatedAt: nowIso,
    };

    if (item.status === 'new') added++;
    else updated++;
  });

  const saved = persistOverridesToStorage(current, true);
  return { added, updated, skipped, overrides: saved };
}

/**
 * Looks up Pantone color information for a given color name or code.
 *
 * Priority:
 * 0) Cloud-synced / local Pantone overrides (matched by name OR TCX code)
 * 1) Direct TCX code match
 * 2) Exact canonical name match
 * 3) Exact alias match
 * 4) Conservative contains match on canonical names only
 */
export function getPantoneColor(colorName: string): PantoneColor | null {
  if (!colorName || !colorName.trim()) return null;

  const raw = colorName.trim();
  const clean = cleanColorStr(raw);
  const bareCode = extractBareCode(raw);

  // 0. Custom overrides / database updates first (by name or TCX code)
  const overrides = getCustomPantoneOverrides();
  const directOv = overrides[clean];
  if (directOv) {
    const isCustom = directOv.isCustom !== false;
    return {
      ...directOv,
      code: isCustom && !isOfficialTCXCode(directOv.code) ? '' : normalizeCode(directOv.code),
      isCustom,
    };
  }

  if (bareCode && /^\d{2}-\d{4}$/.test(bareCode)) {
    const byCodeOv = Object.values(overrides).find(
      ov => extractBareCode(ov.code || '') === bareCode || ov.replacesCode === bareCode
    );
    if (byCodeOv) {
      const isCustom = byCodeOv.isCustom !== false;
      return {
        ...byCodeOv,
        code: isCustom && !isOfficialTCXCode(byCodeOv.code) ? '' : normalizeCode(byCodeOv.code),
        isCustom,
      };
    }
  }

  // 0.1 Known non-TCX custom textile shades (e.g. Broken White / BW / Putih Tulang)
  const builtInCustom = BUILT_IN_CUSTOM_SHADES.find(
    shade =>
      cleanColorStr(shade.name) === clean ||
      shade.aliases.some(al => al === clean)
  );
  if (builtInCustom) {
    return {
      name: builtInCustom.name,
      code: builtInCustom.code,
      hex: builtInCustom.hex,
      category: builtInCustom.category,
      isCustom: builtInCustom.isCustom,
    };
  }

  // 1. Direct code match
  if (CANONICAL_TCX_BY_CODE[bareCode]) {
    return canonicalFromCode(bareCode);
  }

  // 2. Exact canonical name match
  const canonicalCode = NAME_TO_CODE_MAP.get(clean);
  if (canonicalCode) {
    return canonicalFromCode(canonicalCode);
  }

  // 3. Alias match
  const aliasCode = COLOR_ALIASES_TO_CODE[clean];
  if (aliasCode) {
    const aliased = canonicalFromCode(aliasCode);
    if (aliased) return aliased;
  }

  // 4. Conservative partial match
  // Avoid loose accidental matches; only use reasonably strong contains logic.
  const partial = Array.from(NAME_TO_CODE_MAP.entries()).find(([cleanName]) =>
    clean.length >= 5 && (cleanName.includes(clean) || clean.includes(cleanName))
  );

  if (partial) {
    return canonicalFromCode(partial[1]);
  }

  return null;
}

/**
 * Suggests top matching Pantone colors for an input query.
 */
export function searchPantoneColors(query: string, limit: number = 24): PantoneColor[] {
  const overrides = Object.values(getCustomPantoneOverrides());
  const customNames = new Set(overrides.map(o => cleanColorStr(o.name)));

  const builtInCustoms: PantoneColor[] = BUILT_IN_CUSTOM_SHADES
    .filter(s => !customNames.has(cleanColorStr(s.name)))
    .map(({ aliases: _aliases, ...shade }) => shade);

  const canonical = Object.entries(CANONICAL_TCX_BY_CODE).map(([code, rec]) => ({
    name: rec.name,
    code: `${code} TCX`,
    hex: normalizeHex(rec.hex),
    category: rec.category || inferCategory(rec.name),
  }));

  // Deduplicate canonical + overrides + built-in custom shades (overrides take priority)
  const combined = [...overrides, ...builtInCustoms, ...canonical].filter((item, idx, arr) => {
    const key = `${extractBareCode(item.code)}-${cleanColorStr(item.name)}`;
    return idx === arr.findIndex(x => `${extractBareCode(x.code)}-${cleanColorStr(x.name)}` === key);
  });

  if (!query || !query.trim()) {
    return combined.slice(0, limit);
  }

  const clean = cleanColorStr(query);
  const bareQueryCode = extractBareCode(query);

  const exact: PantoneColor[] = [];
  const starts: PantoneColor[] = [];
  const contains: PantoneColor[] = [];

  for (const item of combined) {
    const itemName = cleanColorStr(item.name);
    const itemCode = extractBareCode(item.code);

    const builtInMatch = BUILT_IN_CUSTOM_SHADES.find(s => cleanColorStr(s.name) === itemName);
    const aliasHit =
      COLOR_ALIASES_TO_CODE[clean] === itemCode ||
      Boolean(builtInMatch && builtInMatch.aliases.includes(clean));

    if (itemName === clean || itemCode === bareQueryCode || aliasHit) {
      exact.push(item);
    } else if (itemName.startsWith(clean) || (bareQueryCode && itemCode.startsWith(bareQueryCode))) {
      starts.push(item);
    } else if (itemName.includes(clean) || (bareQueryCode && itemCode.includes(bareQueryCode))) {
      contains.push(item);
    }
  }

  const merged = [...exact, ...starts, ...contains];
  const seen = new Set<string>();
  const results: PantoneColor[] = [];

  for (const item of merged) {
    const key = `${extractBareCode(item.code)}-${cleanColorStr(item.name)}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(item);
      if (results.length >= limit) break;
    }
  }

  return results;
}

const BUILT_IN_CUSTOM_SHADES: Array<PantoneColor & { aliases: string[] }> = [
  {
    name: 'Broken White',
    code: '', // explicitly blank since there is no official Pantone TCX code
    hex: '#FDFBF7',
    category: 'Neutrals',
    isCustom: true,
    aliases: ['brokenwhite', 'bw', 'putihtulang'],
  },
];

// Reverse lookup map: bare TCX code -> list of friendly/local alias keys
const CODE_TO_ALIASES_MAP: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  Object.entries(COLOR_ALIASES_TO_CODE).forEach(([alias, bareCode]) => {
    const list = map.get(bareCode) || [];
    list.push(alias);
    map.set(bareCode, list);
  });
  return map;
})();

/**
 * Returns searchable textile aliases (e.g. 'bw', 'navy', 'maroon', 'putihtulang')
 * for a given Pantone entry so catalogue search finds entries by both official name and garment alias.
 */
export function getPantoneSearchAliases(code?: string, name?: string): string[] {
  const bare = extractBareCode(code || '');
  const cleanName = cleanColorStr(name || '');
  const codeAliases = bare ? (CODE_TO_ALIASES_MAP.get(bare) || []) : [];
  const builtIn = BUILT_IN_CUSTOM_SHADES.find(s => cleanColorStr(s.name) === cleanName);
  const builtInAliases = builtIn ? builtIn.aliases : [];
  return Array.from(new Set([...codeAliases, ...builtInAliases]));
}

/**
 * Full Pantone color map merged with built-in custom shades and user overrides / database updates.
 * If an override has the same normalized name or replaces the canonical TCX code,
 * the canonical/built-in record is replaced cleanly by the updated entry.
 */
export function getFullPantoneColorMap(): PantoneColor[] {
  const overrides = Object.values(getCustomPantoneOverrides());
  const customNames = new Set(overrides.map(o => cleanColorStr(o.name)));
  const overriddenBareCodes = new Set<string>();
  overrides.forEach(o => {
    const bare = extractBareCode(o.code || '');
    if (bare) overriddenBareCodes.add(bare);
    if (o.replacesCode) overriddenBareCodes.add(extractBareCode(o.replacesCode));
  });

  const builtInCustomList: PantoneColor[] = BUILT_IN_CUSTOM_SHADES
    .filter(s => !customNames.has(cleanColorStr(s.name)))
    .map(({ aliases: _aliases, ...shade }) => shade);

  const canonical = Object.entries(CANONICAL_TCX_BY_CODE).map(([code, rec]) => ({
    name: rec.name,
    code: `${code} TCX`,
    hex: normalizeHex(rec.hex),
    category: rec.category || inferCategory(rec.name),
    isCustom: false,
  }));

  const baseFiltered = canonical.filter(c => {
    const bare = extractBareCode(c.code);
    return !customNames.has(cleanColorStr(c.name)) && !overriddenBareCodes.has(bare);
  });

  // Deduplicate overrides by normalized name + code just in case
  const uniqueOverrides: PantoneColor[] = [];
  const seenOv = new Set<string>();
  overrides.forEach(o => {
    const key = `${cleanColorStr(o.name)}-${extractBareCode(o.code || '')}`;
    if (!seenOv.has(key)) {
      seenOv.add(key);
      uniqueOverrides.push(o);
    }
  });

  return [...uniqueOverrides, ...builtInCustomList, ...baseFiltered];
}

export interface ExtractedModelColorCandidate {
  cleanKey: string;
  name: string;
  models: string[];
  modelCount: number;
  existsInPantone: boolean;
  existingPantone: PantoneColor | null;
  suggestedHex: string;
  suggestedCategory: PantoneCategory;
}

/**
 * Scans existing models in the catalogue (and their matching production orders)
 * to extract all unique color names and classify whether each already exists
 * in the active Pantone DB or needs a new custom color entry.
 */
export function extractColorsFromExistingModels(
  catalogue: Array<{ name: string; colors?: string[] }>,
  orders: Array<{ styleCode?: string; color?: string }> = []
): ExtractedModelColorCandidate[] {
  const colorMap = new Map<
    string,
    {
      name: string;
      models: Set<string>;
    }
  >();

  const registerColor = (rawColor: string, modelName: string) => {
    const trimmed = rawColor.trim();
    if (!trimmed) return;
    const cleanKey = cleanColorStr(trimmed);
    if (!cleanKey) return;

    const existing = colorMap.get(cleanKey);
    if (existing) {
      existing.models.add(modelName);
      // Prefer mixed/title-cased variant over ALL CAPS if encountered
      if (existing.name === existing.name.toUpperCase() && trimmed !== trimmed.toUpperCase()) {
        existing.name = trimmed;
      }
    } else {
      colorMap.set(cleanKey, {
        name: trimmed,
        models: new Set([modelName]),
      });
    }
  };

  catalogue.forEach(model => {
    const modelName = (model.name || '').trim();
    if (!modelName) return;
    const modelUpper = modelName.toUpperCase();

    if (Array.isArray(model.colors)) {
      model.colors.forEach(c => {
        if (c && c.trim()) {
          registerColor(c, modelName);
        }
      });
    }

    orders.forEach(order => {
      if (order.styleCode && order.styleCode.trim().toUpperCase() === modelUpper && order.color) {
        order.color.split(/[,/]+/).forEach(col => {
          if (col && col.trim()) {
            registerColor(col, modelName);
          }
        });
      }
    });
  });

  const results: ExtractedModelColorCandidate[] = [];
  colorMap.forEach((data, cleanKey) => {
    const matched = getPantoneColor(data.name);
    results.push({
      cleanKey,
      name: data.name,
      models: Array.from(data.models).sort((a, b) => a.localeCompare(b)),
      modelCount: data.models.size,
      existsInPantone: Boolean(matched),
      existingPantone: matched,
      suggestedHex: matched ? matched.hex : suggestCustomColorHex(data.name),
      suggestedCategory: matched?.category || inferCategory(data.name),
    });
  });

  // Sort: missing from Pantone first, then by model frequency descending, then alphabetically
  return results.sort((a, b) => {
    if (a.existsInPantone !== b.existsInPantone) {
      return a.existsInPantone ? 1 : -1;
    }
    if (b.modelCount !== a.modelCount) {
      return b.modelCount - a.modelCount;
    }
    return a.name.localeCompare(b.name);
  });
}