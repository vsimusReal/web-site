import type { DeviceType } from "./diagrams";

export type SketchPoint = { x: number; y: number };
export type SketchStroke = readonly SketchPoint[];
export type SketchBounds = { x: number; y: number; width: number; height: number };
export type DeviceSketch = { strokes: readonly SketchStroke[]; bounds: SketchBounds };
export type DeviceRecognition = { type: DeviceType | null; confidence: number };
export interface DeviceRecognizer {
  name: string;
  recognize(
    sketch: DeviceSketch,
    signal: AbortSignal,
  ): DeviceRecognition | Promise<DeviceRecognition>;
}

export function sketchBounds(strokes: readonly SketchStroke[]): SketchBounds {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke) {
      x = Math.min(x, point.x);
      y = Math.min(y, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  return x === Infinity
    ? { x: 0, y: 0, width: 0, height: 0 }
    : {
        x,
        y,
        width: right - x,
        height: bottom - y,
      };
}

function describeOutline(stroke: SketchStroke) {
  const box = sketchBounds([stroke]);
  const first = stroke[0];
  const last = stroke.at(-1);
  if (!first || !last || !box.width || !box.height) return;
  const gap = Math.hypot((last.x - first.x) / box.width, (last.y - first.y) / box.height);
  if (gap > 0.24) return;
  let straight = 0;
  let radialError = 0;
  let length = 0;
  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1],
      b = stroke[i];
    const x = ((a.x + b.x) / 2 - box.x) / box.width;
    const y = ((a.y + b.y) / 2 - box.y) / box.height;
    const weight = Math.hypot((b.x - a.x) / box.width, (b.y - a.y) / box.height);
    if (Math.min(x, 1 - x, y, 1 - y) <= 0.085) straight += weight;
    radialError += Math.abs(Math.hypot(2 * x - 1, 2 * y - 1) - 1) * weight;
    length += weight;
  }
  if (length < 2.2) return;
  return { box, rectangle: straight / length >= 0.82, ellipse: radialError / length < 0.11 };
}

function collectOutlines(strokes: readonly SketchStroke[], bounds: SketchBounds) {
  const tolerance = Math.min(bounds.width, bounds.height) * 0.08;
  const distance = (a: SketchPoint, b: SketchPoint) => Math.hypot(a.x - b.x, a.y - b.y);
  return strokes.flatMap((start, index) => {
    const points = [...start];
    const used = new Set([index]);
    while (points.length > 1 && distance(points[0], points.at(-1)!) > tolerance) {
      const end = points.at(-1)!;
      const next = strokes
        .flatMap((stroke, id) => {
          if (used.has(id) || !stroke.length) return [];
          const forward = distance(end, stroke[0]);
          const reverse = distance(end, stroke.at(-1)!);
          const gap = Math.min(forward, reverse);
          return gap <= tolerance ? [{ id, gap, reverse: reverse < forward }] : [];
        })
        .sort((a, b) => a.gap - b.gap)[0];
      if (!next) break;
      used.add(next.id);
      points.push(...(next.reverse ? [...strokes[next.id]].reverse() : strokes[next.id]));
    }
    return used.size > 1 ? [start, points] : [start];
  });
}

export const geometricDeviceRecognizer: DeviceRecognizer = {
  name: "Геометрическое распознавание",
  recognize({ strokes, bounds }) {
    const outline = collectOutlines(strokes, bounds)
      .map(describeOutline)
      .filter((item) => item !== undefined)
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0];
    if (!outline) return { type: null, confidence: 0 };
    const { box } = outline;
    const ratio = box.width / box.height;
    if (outline.rectangle) {
      const extraBelow = bounds.y + bounds.height - box.y - box.height;
      if (ratio >= 1.1 && extraBelow >= box.height * 0.15) return { type: "ПК", confidence: 0.92 };
      if (ratio < 0.9) return { type: "Сервер", confidence: 0.87 };
      if (ratio > 2.1 || strokes.length > 2) return { type: "Коммутатор", confidence: 0.86 };
      return { type: "ПК", confidence: 0.64 };
    }
    if (outline.ellipse && ratio < 1.65) return { type: "Роутер", confidence: 0.86 };
    if (ratio >= 1.15 && ratio < 3) return { type: "Облако", confidence: 0.74 };
    return { type: null, confidence: 0 };
  },
};
