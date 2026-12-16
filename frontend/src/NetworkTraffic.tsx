import { useEffect, useState, type CSSProperties } from "react";
import type { DiagramNode, NetworkDiagram, NodeCommand } from "./diagrams";
import type { NetworkHop, NetworkProbe, NetworkTrace } from "./networkSimulation";

type Packet = { label: string; direction: "request" | "reply"; duration: number; ttl: number };
type TrafficFrame = Packet &
  ({ state: "moving"; hop: NetworkHop } | { state: "arrived" | "dropped"; nodeId?: string });
type TrafficCheck = { kind: NodeCommand["kind"]; result: NetworkProbe };
type Playback = {
  nodes: NetworkDiagram["nodes"];
  connections: NetworkDiagram["connections"];
  frames: TrafficFrame[];
  index: number;
  paused: boolean;
  stepping: boolean;
};

export function trafficFrames(checks: TrafficCheck[]): TrafficFrame[] {
  function traverse(
    trace: NetworkTrace,
    kind: TrafficCheck["kind"],
    direction: Packet["direction"],
  ): TrafficFrame[] {
    const label = kind + (direction === "request" ? " · запрос" : " · ответ");
    const hops: TrafficFrame[] = trace.hops.map((hop) => ({
      label,
      direction,
      duration: 540,
      ttl: hop.ttl,
      state: "moving",
      hop,
    }));
    return [
      ...hops,
      {
        label,
        direction,
        duration: 660,
        ttl: trace.ttl,
        state: trace.ok ? "arrived" : "dropped",
        nodeId: trace.nodes[trace.nodes.length - 1],
      },
    ];
  }
  return checks.flatMap(({ kind, result }) =>
    result.diagnostic
      ? []
      : [
          ...traverse(result.request, kind, "request"),
          ...(result.reply ? traverse(result.reply, kind, "reply") : []),
        ],
  );
}

export function useNetworkTraffic(diagram?: NetworkDiagram) {
  const [playback, setPlayback] = useState<Playback>();
  const active =
    diagram && playback?.nodes === diagram.nodes && playback.connections === diagram.connections
      ? playback
      : undefined;
  const frame = active?.frames[active.index];
  useEffect(() => {
    if (!active || !frame || active.paused) return;
    const timer = window.setTimeout(
      () =>
        setPlayback((current) =>
          current === active ? { ...current, index: current.index + 1 } : current,
        ),
      frame.duration,
    );
    return () => window.clearTimeout(timer);
  }, [active, frame]);

  return {
    frame,
    paused: active?.paused ?? false,
    stepping: active?.stepping ?? false,
    index: active?.index ?? 0,
    total: active?.frames.length ?? 0,
    start(checks: TrafficCheck[]) {
      if (diagram)
        setPlayback({
          nodes: diagram.nodes,
          connections: diagram.connections,
          frames: trafficFrames(checks),
          index: 0,
          paused: false,
          stepping: false,
        });
    },
    togglePause() {
      setPlayback((current) => current && { ...current, paused: !current.paused, stepping: false });
    },
    step() {
      setPlayback(
        (current) =>
          current && { ...current, index: current.index + 1, paused: true, stepping: true },
      );
    },
    stop() {
      setPlayback(undefined);
    },
  };
}

export function PacketMarker({
  frame,
  paused,
  stepping,
  nodes,
}: {
  frame: TrafficFrame;
  paused: boolean;
  stepping: boolean;
  nodes: ReadonlyMap<string, DiagramNode>;
}) {
  const from = nodes.get((frame.state === "moving" ? frame.hop.from : frame.nodeId) ?? "");
  const to = frame.state === "moving" ? nodes.get(frame.hop.to) : from;
  if (!from || !to) return null;
  const style = {
    "--packet-from-x": from.x + "%",
    "--packet-from-y": from.y + "%",
    "--packet-to-x": to.x + "%",
    "--packet-to-y": to.y + "%",
    "--packet-duration": frame.duration + "ms",
    animationPlayState: paused ? "paused" : "running",
    animationDelay: stepping ? "-" + frame.duration + "ms" : undefined,
  } as CSSProperties;
  return (
    <div
      className="diagram-packet"
      data-packet-state={frame.state}
      data-packet-direction={frame.direction}
      style={style}
      aria-hidden="true"
    >
      <i />
      <span>
        {frame.state === "arrived"
          ? "Доставлено"
          : frame.state === "dropped"
            ? "Потеря"
            : frame.label}
      </span>
    </div>
  );
}

export function TrafficProgress({
  frame,
  index,
  total,
  nodes,
}: {
  frame: TrafficFrame;
  index: number;
  total: number;
  nodes: ReadonlyMap<string, DiagramNode>;
}) {
  const name = (id?: string) => (id ? (nodes.get(id)?.name ?? id) : "—");
  const status =
    frame.state === "moving"
      ? name(frame.hop.from) + " → " + name(frame.hop.to)
      : (frame.state === "arrived" ? "Доставлено: " : "Пакет потерян: ") + name(frame.nodeId);
  return (
    <div
      className="diagram-traffic-progress"
      role="status"
      aria-label="Ход симуляции"
      data-packet-state={frame.state}
    >
      <span>
        {index + 1}/{total}
      </span>
      <strong>{frame.label}</strong>
      <span>TTL {frame.ttl}</span>
      <span>{status}</span>
    </div>
  );
}
