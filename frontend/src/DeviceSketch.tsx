import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { DeviceType, DiagramView } from "./diagrams";
import {
  geometricDeviceRecognizer,
  sketchBounds,
  type DeviceRecognition,
  type DeviceRecognizer,
  type SketchPoint,
  type SketchStroke,
} from "./deviceRecognizer";

export function useDeviceSketch(recognizer: DeviceRecognizer = geometricDeviceRecognizer) {
  const [revision, setRevision] = useState(0);
  const [strokes, setStrokes] = useState<readonly SketchStroke[]>([]);
  const [result, setResult] = useState<DeviceRecognition>();
  const [type, setType] = useState<DeviceType | "">("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function clear() {
    request.current?.abort();
    request.current = null;
    setRevision((current) => current + 1);
    setStrokes([]);
    setResult(undefined);
    setType("");
    setBusy(false);
    setFailed(false);
  }
  function change(next: readonly SketchStroke[]) {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setStrokes(next);
    setResult(undefined);
    setType("");
    setFailed(false);
  }
  async function recognize() {
    if (request.current || !strokes.length) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const found = await recognizer.recognize(
        { strokes, bounds: sketchBounds(strokes) },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResult(found);
      setType(found.type ?? "");
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return {
    revision,
    strokes,
    change,
    clear,
    result,
    recognize,
    type,
    setType,
    busy,
    failed,
    provider: recognizer.name,
  };
}

type Sketch = ReturnType<typeof useDeviceSketch>;

export function DeviceSketchTools({
  sketch,
  types,
  onAdd,
}: {
  sketch: Sketch;
  types: readonly DeviceType[];
  onAdd: (type: DeviceType, point: SketchPoint) => void;
}) {
  const { strokes, result, busy, failed, type, provider } = sketch;
  const ready = strokes.length > 0;
  return (
    <section className="diagram-sketch-tools" aria-label="Распознавание эскиза">
      <p role="status">
        {!ready
          ? "Нарисуйте контур и детали устройства на холсте. Можно использовать несколько штрихов."
          : busy
            ? provider + "…"
            : failed
              ? "Распознавание не удалось. Выберите тип вручную."
              : result?.type
                ? provider +
                  ": " +
                  result.type +
                  " · уверенность " +
                  Math.round(result.confidence * 100) +
                  "%."
                : result
                  ? "Форма не распознана. Выберите тип вручную."
                  : "Эскиз готов к распознаванию."}
      </p>
      <button type="button" className="button" disabled={!ready || busy} onClick={sketch.recognize}>
        Распознать
      </button>
      <button type="button" className="button" disabled={!ready} onClick={sketch.clear}>
        Очистить эскиз
      </button>
      {ready && (
        <>
          <label>
            Тип устройства
            <select
              aria-label="Тип устройства по эскизу"
              value={type}
              disabled={busy}
              onChange={(event) => {
                const next = types.find((item) => item === event.target.value);
                sketch.setType(next ?? "");
              }}
            >
              <option value="">Выберите тип</option>
              {types.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button light"
            disabled={!type || busy}
            onClick={() => {
              if (!type) return;
              const { x, y, width, height } = sketchBounds(strokes);
              onAdd(type, { x: x + width / 2, y: y + height / 2 });
            }}
          >
            Добавить устройство
          </button>
        </>
      )}
    </section>
  );
}

export function DeviceSketchLayer({ sketch, view }: { sketch: Sketch; view: DiagramView }) {
  const active = useRef<{ pointerId: number; points: SketchPoint[] } | null>(null);
  const [draft, setDraft] = useState<SketchStroke>([]);

  function pointAt(event: PointerEvent<SVGSVGElement>) {
    const layer = event.currentTarget;
    const rect = layer.getBoundingClientRect();
    return {
      x: (((event.clientX - rect.left) * layer.clientWidth) / rect.width - view.x) / view.scale,
      y: (((event.clientY - rect.top) * layer.clientHeight) / rect.height - view.y) / view.scale,
    };
  }
  function append(event: PointerEvent<SVGSVGElement>) {
    const stroke = active.current;
    if (!stroke || stroke.pointerId !== event.pointerId || stroke.points.length >= 2048) return;
    const point = pointAt(event);
    const last = stroke.points.at(-1)!;
    if (Math.hypot(point.x - last.x, point.y - last.y) * view.scale < 1.5) return;
    stroke.points.push(point);
    setDraft([...stroke.points]);
  }
  function finish(event: PointerEvent<SVGSVGElement>, commit: boolean) {
    event.stopPropagation();
    const stroke = active.current;
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    if (commit) {
      append(event);
      if (stroke.points.length > 1) sketch.change([...sketch.strokes, stroke.points]);
    }
    active.current = null;
    setDraft([]);
  }
  return (
    <svg
      className="diagram-sketch-layer"
      aria-hidden="true"
      onPointerDown={(event) => {
        event.stopPropagation();
        if (event.button !== 0 || active.current || sketch.busy || sketch.strokes.length >= 32)
          return;
        event.preventDefault();
        event.currentTarget.parentElement?.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        const points = [pointAt(event)];
        active.current = { pointerId: event.pointerId, points: [...points] };
        setDraft(points);
      }}
      onPointerMove={(event) => {
        event.stopPropagation();
        append(event);
      }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
    >
      <rect width="100%" height="100%" fill="transparent" />
      <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
        {[...sketch.strokes, draft].map(
          (stroke, index) =>
            stroke.length > 0 && (
              <polyline
                key={index}
                points={stroke.map((point) => point.x + "," + point.y).join(" ")}
                vectorEffect="non-scaling-stroke"
              />
            ),
        )}
      </g>
    </svg>
  );
}
