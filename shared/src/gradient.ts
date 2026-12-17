/**
 * A gradient as a list of `steps` even colours, from the first stop to the
 * last. Blended in OKLab, where halfway between two colours looks halfway:
 * blending the screen's own red, green and blue goes muddy in the middle.
 */
export function gradientColours(stops: string[], steps: number): string[] {
  const labs = stops.map(toLab);
  if (labs.length === 1) labs.push(labs[0]);
  return Array.from({ length: steps }, (_, i) => {
    const t = (i / Math.max(1, steps - 1)) * (labs.length - 1);
    const k = Math.min(labs.length - 2, Math.floor(t));
    return toHex(labs[k].map((value, j) => value + (labs[k + 1][j] - value) * (t - k)));
  });
}

function toLab(colour: string): number[] {
  const n = Number.parseInt(colour.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toHex([L, a, b]: number[]): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => {
    const shown = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(255 * Math.min(1, Math.max(0, shown))).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}
