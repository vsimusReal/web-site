import { api } from "./api";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type Dispatch, type SetStateAction } from "react";
import { DeviceSketchLayer, DeviceSketchTools, useDeviceSketch } from "./DeviceSketch";
import type { SketchPoint } from "./deviceRecognizer";
import { useInlineConfirm } from "./inlineConfirm";
import { Icon, type IconName } from "./Icons";
import type { Preferences } from "./preferences";
import { ChangeDetails, recordChange, type Account } from "./activity";
import { PacketMarker, TrafficProgress, useNetworkTraffic } from "./NetworkTraffic";
import { connectDiagramNodes } from "./networkPorts";
import { ProbeDetails } from "./NodeCommands";
import { CableForm, NodeForm, portLabel } from "./NetworkTools";
import { legacyPortId, probeSucceeded, runDiagramChecks, runNetworkCommand, type NetworkProbe, type ArpCache } from "./networkSimulation";

import { defaultDiagramView, type ConnectionType, type NodeCommand, type DeviceType, type DiagramNode, type DiagramView, type NetworkDiagram } from "./diagrams";

const worldWidth = 1600;
const worldHeight = 1000;
const deviceLibrary: { type: DeviceType; icon: IconName }[] = [
  { type: "ПК", icon: "monitor" },
  { type: "Сервер", icon: "server" },
  { type: "Роутер", icon: "router" },
  { type: "Коммутатор", icon: "switch" },
  { type: "Файрвол", icon: "shield" },
  { type: "Точка доступа", icon: "router" },
  { type: "Облако", icon: "cloud" },
];

const deviceTypes = deviceLibrary.map((device) => device.type);

const iconFor = (type: DeviceType): IconName =>
  deviceLibrary.find((item) => item.type === type)?.icon ?? "monitor";

const makeId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function createInitialDiagram(): NetworkDiagram {
  const switchId = makeId();
  const server = makeId();
  const pc = makeId();

  return {
    id: makeId(),
    title: "Основная топология",
    nodes: [
      { id: switchId, type: "Коммутатор", name: "Коммутатор", ip: "", x: 45, y: 43,
        ports: ["eth0", "eth1"].map((id) => ({ id, name: id, ip: "", prefix: 24, vlan: null, enabled: true })) },
      { id: server, type: "Сервер", name: "Основной сервер", ip: "192.168.1.10", x: 75, y: 22,
        commands: [{ id: makeId(), kind: "ping", target: "192.168.1.101" }] },
      { id: pc, type: "ПК", name: "Рабочая станция", ip: "192.168.1.101", x: 75, y: 68 },
    ],
    taskIds: [],
    connections: [
      { id: makeId(), from: switchId, to: server, fromPort: "eth0", toPort: "eth0", connectionType: "Ethernet", label: "1 Gbps" },
      { id: makeId(), from: switchId, to: pc, fromPort: "eth1", toPort: "eth0", connectionType: "Ethernet", label: "" },
    ],
  };
}

const buttonStyle = {
  border: "1px solid var(--diagram-tool-border, light-dark(#cbd0d8, #45454d))",
  background: "var(--diagram-tool-background, var(--surface-input))",
  color: "var(--diagram-tool-text, light-dark(#272a31, #e8e8e8))",
  borderRadius: "calc(7px * var(--ui-radius))",
  padding: "8px 11px",
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  lineHeight: 1.25,
  cursor: "pointer",
  fontSize: "calc(12px * var(--text-scale, 1))",
} as const;

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  background: "var(--surface-input)",
  color: "light-dark(#272a31, #f1f1f1)",
  border: "1px solid light-dark(#cbd0d8, #45454d)",
  borderRadius: "calc(6px * var(--ui-radius))",
  padding: "8px 9px",
  outline: "none",
  fontSize: "calc(12px * var(--text-scale, 1))",
};

export default function NetworkEditor({
  workspaceServerId,
  notify,
  canvasPreferences,
  account,
  profile,
  shortcuts,
  taskId,
  tasks,
  activeDiagramId,
  diagrams,
  setDiagrams,
  onSelectDiagram,
  onToggleTaskLink,
}: {
  workspaceServerId: string;
  notify: (message: string) => void;
  canvasPreferences: Preferences["canvas"];
  account: Account;
  profile: Preferences["profile"];
  shortcuts: boolean;
  taskId?: number;
  tasks: { id: number; title: string; status: string; deadline: string }[];
  activeDiagramId: string;
  diagrams: NetworkDiagram[];
  setDiagrams: Dispatch<SetStateAction<NetworkDiagram[]>>;
  onSelectDiagram: (id: string, replace?: boolean) => void;
  onToggleTaskLink: (diagramId: string, taskId: number) => void;
}) {
  const confirm = useInlineConfirm();
  const [isDiagramListOpen, setIsDiagramListOpen] = useState(false);
  const [isTaskLinkMenuOpen, setIsTaskLinkMenuOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editingListDiagramId, setEditingListDiagramId] = useState<string | null>(null);
  const [editingListOriginalTitle, setEditingListOriginalTitle] = useState("");
  const diagramOptionClickTimer = useRef<number | null>(null);
  const originalInputValue = useRef("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const sketch = useDeviceSketch({name:'ResNet18',async recognize({strokes,bounds},signal){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=224;
    const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,224,224);ctx.strokeStyle='#000';ctx.lineWidth=3;ctx.lineCap='round';ctx.lineJoin='round';
    const scale=192/Math.max(1,bounds.width,bounds.height);const ox=(224-bounds.width*scale)/2,oy=(224-bounds.height*scale)/2;
    for(const stroke of strokes){if(!stroke.length)continue;ctx.beginPath();stroke.forEach((p,i)=>{const x=ox+(p.x-bounds.x)*scale,y=oy+(p.y-bounds.y)*scale;i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();}
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('PNG error')),'image/png'));
    const form=new FormData();form.append('file',blob,'sketch.png');const result=await api('/workspaces/'+workspaceServerId+'/diagrams/recognize','POST',form,signal);
    const types:Record<string,DeviceType>={ap:'Точка доступа',cloud:'Облако',firewall:'Файрвол',pc:'ПК',router:'Роутер',server:'Сервер',switch:'Коммутатор'};
    return {type:types[result.class]??null,confidence:result.confidence};
  }});
  const [connectionStart, setConnectionStart] = useState<string | null>(null);
  const [connectionEnd, setConnectionEnd] = useState<string | null>(null);
  const [batch, setBatch] = useState<{ nodes: NetworkDiagram["nodes"]; links: NetworkDiagram["connections"]; checks: ReturnType<typeof runDiagramChecks> }>();
  const [checkIndex, setCheckIndex] = useState<number | null>(null);
  const [probe, setProbe] = useState<{ nodes: NetworkDiagram["nodes"]; links: NetworkDiagram["connections"]; result: NetworkProbe; origin?: string }>();
  const [titleDraft, setTitleDraft] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const neighborsByDiagram = useRef(new Map<string, ArpCache>());
  const canvasRef = useRef<HTMLDivElement>(null);
  const diagramPickerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    view: DiagramView;
    node?: DiagramNode;
    moved?: boolean;
  } | null>(null);
  // Закрываем выпадающий список при щелчке вне него или нажатии Escape.
  useEffect(() => {
    if (!isDiagramListOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !diagramPickerRef.current?.contains(event.target)) {
        setIsDiagramListOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsDiagramListOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDiagramListOpen]);

  const activeDiagram = diagrams.find((diagram) => diagram.id === activeDiagramId);
  const traffic = useNetworkTraffic(activeDiagram);
  const selectedNode = activeDiagram?.nodes.find((node) => node.id === selectedNodeId);
  const view = activeDiagram?.view ?? defaultDiagramView;
  const probeResult = probe && activeDiagram?.nodes === probe.nodes && activeDiagram?.connections === probe.links ? probe.result : undefined;
  const checks = batch && activeDiagram?.nodes === batch.nodes && activeDiagram?.connections === batch.links ? batch.checks : undefined;
  const selectedCheck = checkIndex === null ? (checks?.length === 1 ? checks[0] : undefined) : checks?.[checkIndex];
  const activeProbes = selectedCheck ? [selectedCheck.result] : checks ? checks.map((check) => check.result) : probeResult ? [probeResult] : [];
  const probeLinks = new Map<string, "ok" | "failed">();
  const probeNodes = new Map<string, "ok" | "failed">();
  function mark(map: typeof probeLinks, id: string, succeeded: boolean) {
    if (!map.has(id) || !succeeded) map.set(id, succeeded ? "ok" : "failed");
  }
  for (const result of activeProbes) {
    for (const trace of [result.request, result.reply]) {
      if (!trace) continue;
      for (const id of trace.links) mark(probeLinks, id, trace.ok);
      for (const id of trace.nodes) mark(probeNodes, id, trace.ok);
    }
  }

  useEffect(() => {
    setIsDiagramListOpen(false);
    setIsTaskLinkMenuOpen(false);
    setIsEditingTitle(false);
    setEditingListDiagramId(null);
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setConnectMode(false);
    setConnectionStart(null);
    setConnectionEnd(null);
    setProbe(undefined);
    setDrawMode(false);
    sketch.clear();
    setBatch(undefined);
    setCheckIndex(null);
    confirm.clear();
    dragRef.current = null;
    if (diagramOptionClickTimer.current !== null) window.clearTimeout(diagramOptionClickTimer.current);
    diagramOptionClickTimer.current = null;
  }, [activeDiagramId]);

  useEffect(() => () => {
    if (diagramOptionClickTimer.current) window.clearTimeout(diagramOptionClickTimer.current);
  }, []);

  const selectDiagram = (diagramId: string) => {
    onSelectDiagram(diagramId);
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setConnectMode(false);
    setConnectionStart(null);
    setIsEditingTitle(false);
    setEditingListDiagramId(null);
    setIsDiagramListOpen(false);
  };

  const scheduleDiagramSelection = (diagramId: string) => {
    if (diagramOptionClickTimer.current) window.clearTimeout(diagramOptionClickTimer.current);
    diagramOptionClickTimer.current = window.setTimeout(() => {
      selectDiagram(diagramId);
      diagramOptionClickTimer.current = null;
    }, 400);
  };

  const beginListDiagramRename = (diagram: NetworkDiagram) => {
    if (diagramOptionClickTimer.current) window.clearTimeout(diagramOptionClickTimer.current);
    diagramOptionClickTimer.current = null;
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setConnectMode(false);
    setConnectionStart(null);
    setIsEditingTitle(false);
    setEditingListOriginalTitle(diagram.title || "");
    setTitleDraft(diagram.title || "");
    setEditingListDiagramId(diagram.id);
    setIsDiagramListOpen(true);
  };

  // Переименование через само поле выбора текущей схемы.
  const beginPickerDiagramRename = (diagram: NetworkDiagram) => {
    if (diagramOptionClickTimer.current) window.clearTimeout(diagramOptionClickTimer.current);
    diagramOptionClickTimer.current = null;
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setConnectMode(false);
    setConnectionStart(null);
    setEditingListOriginalTitle(diagram.title || "");
    setTitleDraft(diagram.title || "");
    setEditingListDiagramId(null);
    setIsDiagramListOpen(false);
    setIsEditingTitle(true);
  };

  const renameDiagramById = (diagramId: string, title: string) => {
    if (!title.trim() || title.trim() === editingListOriginalTitle) return;
    setDiagrams((current) => current.map((diagram) => diagram.id === diagramId
      ? { ...diagram, title: title.trim(), changes: recordChange(account, diagram.changes) } : diagram));
    notify("Изменено название сетевой схемы");
  };

  const updateActiveDiagram = (updater: (diagram: NetworkDiagram) => NetworkDiagram) => {
    setDiagrams((current) => current.map((diagram) => {
      if (diagram.id !== activeDiagramId) return diagram;
      const next = updater(diagram);
      if (next.nodes === diagram.nodes && next.connections === diagram.connections) return next;
      return { ...next, changes: recordChange(account, diagram.changes) };
    }));
  };

  const addDiagram = (example = false) => {
    const next: NetworkDiagram = {
      ...(example ? createInitialDiagram() : {
        id: makeId(),
        title: "Новая схема " + (diagrams.length + 1),
        nodes: [],
        connections: [],
        taskIds: [],
      }),
      taskIds: taskId === undefined ? [] : [taskId],
      changes: recordChange(account, undefined, true),
    };
    setDiagrams((current) => [...current, next]);
    selectDiagram(next.id);
    notify("Новая сетевая схема создана");
  };

  const deleteDiagram = (diagramId: string) => {
    const target = diagrams.find((diagram) => diagram.id === diagramId);
    if (!target) return;
    setDiagrams((current) => current.filter((diagram) => diagram.id !== diagramId));
    if (activeDiagramId === diagramId) onSelectDiagram(diagrams.find((diagram) => diagram.id !== diagramId)?.id ?? "", true);
    notify("Схема удалена");
  };

  const viewportCenter = () => ({
    x: (canvasRef.current?.clientWidth ?? 0) / 2,
    y: (canvasRef.current?.clientHeight ?? 0) / 2,
  });

  const snapPosition = (coordinate: number) => canvasPreferences.snap ? Math.round(coordinate / canvasPreferences.gridSize) * canvasPreferences.gridSize : coordinate;

  const zoomBy = (factor: number, anchor = viewportCenter()) => {
    updateActiveDiagram((diagram) => {
      const previous = diagram.view ?? defaultDiagramView;
      const nextScale = Math.max(0.2, Math.min(3, previous.scale * factor));
      const ratio = nextScale / previous.scale;
      return {
        ...diagram,
        view: {
          x: anchor.x - (anchor.x - previous.x) * ratio,
          y: anchor.y - (anchor.y - previous.y) * ratio,
          scale: nextScale,
        },
      };
    });
  };

  const fitDiagram = () => {
    const center = viewportCenter();
    updateActiveDiagram((diagram) => {
      if (!diagram.nodes.length) return { ...diagram, view: defaultDiagramView };
      const bounds = diagram.nodes.reduce((box, node) => ({
        left: Math.min(box.left, node.x * worldWidth / 100),
        top: Math.min(box.top, node.y * worldHeight / 100),
        right: Math.max(box.right, node.x * worldWidth / 100),
        bottom: Math.max(box.bottom, node.y * worldHeight / 100),
      }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
      const scale = Math.max(0.2, Math.min(1, center.x * 2 / (bounds.right - bounds.left + 180), center.y * 2 / (bounds.bottom - bounds.top + 140)));
      return {
        ...diagram,
        view: {
          x: center.x - (bounds.left + bounds.right) * scale / 2,
          y: center.y - (bounds.top + bounds.bottom) * scale / 2,
          scale,
        },
      };
    });
  };

  useEffect(() => {
    if (activeDiagram && !activeDiagram.view) fitDiagram();
  }, [activeDiagram?.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      const pixelRatio = bounds.width / canvas.clientWidth || 1;
      zoomBy(Math.exp(-event.deltaY * canvasPreferences.zoom * (event.deltaMode ? 0.04 : 0.0015)), {
        x: (event.clientX - bounds.left) / pixelRatio,
        y: (event.clientY - bounds.top) / pixelRatio,
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [activeDiagramId, canvasPreferences.zoom]);

  const addDevice = (type: DeviceType, position?: SketchPoint) => {
    if (!activeDiagram) return;
    const center = viewportCenter();
    const originX = position?.x ?? (center.x - view.x) / view.scale;
    const originY = position?.y ?? (center.y - view.y) / view.scale;
    let x = snapPosition(originX);
    let y = snapPosition(originY);
    if (!position) {
      const occupied = (candidateX: number, candidateY: number) => activeDiagram.nodes.some((item) =>
        Math.abs(item.x * worldWidth / 100 - candidateX) < 175 && Math.abs(item.y * worldHeight / 100 - candidateY) < 105);
      for (let ring = 1; occupied(x, y); ring++) {
        const candidates = [[0, -120], [0, 120], [200, 0], [-200, 0], [200, -120], [-200, -120], [200, 120], [-200, 120]];
        for (const [dx, dy] of candidates) {
          x = snapPosition(originX + dx * ring);
          y = snapPosition(originY + dy * ring);
          if (!occupied(x, y)) break;
        }
      }
    }
    const node: DiagramNode = {
      id: makeId(),
      type,
      name: type === "ПК" ? "Рабочая станция" : type,
      ip: "",
      x: x / worldWidth * 100,
      y: y / worldHeight * 100,
    };
    updateActiveDiagram((diagram) => ({ ...diagram, nodes: [...diagram.nodes, node] }));
    closeSketch();
    cancelConnection();
    setSelectedNodeId(node.id);
    setSelectedConnectionId(null);
    setInspectorOpen(true);
    notify("Добавлено устройство «" + node.name + "»");
  };

  const updateNode = (patch: Partial<DiagramNode>) => {
    if (!selectedNode || !activeDiagram) return false;
    const remaining = patch.ports && new Set(patch.ports.map((port) => port.id));
    const keepConnection = (link: NetworkDiagram["connections"][number]) => !remaining ||
      ((link.from !== selectedNode.id || remaining.has(link.fromPort ?? legacyPortId)) &&
       (link.to !== selectedNode.id || remaining.has(link.toPort ?? legacyPortId)));
    updateActiveDiagram((diagram) => ({
      ...diagram,
      nodes: diagram.nodes.map((node) => node.id === selectedNode.id ? { ...node, ...patch } : node),
      connections: diagram.connections.filter(keepConnection),
    }));
    notify("Изменены параметры устройства «" + selectedNode.name + "»");
    return true;
  };

  const deleteNode = () => {
    if (!selectedNode) return;
    updateActiveDiagram((diagram) => ({
      ...diagram,
      nodes: diagram.nodes.filter((node) => node.id !== selectedNodeId),
      connections: diagram.connections.filter(
        (connection) =>
          connection.from !== selectedNodeId && connection.to !== selectedNodeId,
      ),
    }));
    setSelectedNodeId(null);
    notify("Удалено устройство «" + selectedNode.name + "»");
  };

  function closeSketch() {
    setDrawMode(false);
    sketch.clear();
  }

  function toggleSketch() {
    if (drawMode) return closeSketch();
    confirm.clear();
    cancelConnection();
    setDrawMode(true);
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setInspectorOpen(false);
  }

  function toggleConnection() {
    if (connectMode) return cancelConnection();
    confirm.clear();
    closeSketch();
    setConnectMode(true);
    setSelectedNodeId(null);
    setSelectedConnectionId(null);
    setInspectorOpen(false);
  }

  function cancelConnection() {
    setConnectMode(false);
    setConnectionStart(null);
    setConnectionEnd(null);
  }

  function connectPorts(connectionType: ConnectionType, fromPort?: string, toPort?: string) {
    if (!activeDiagram || !connectionStart || !connectionEnd) return;
    const connection = { id: makeId(), from: connectionStart, to: connectionEnd, connectionType, label: "", enabled: true };
    if (!connectDiagramNodes(activeDiagram, connection, fromPort, toPort)) return;
    updateActiveDiagram((diagram) => connectDiagramNodes(diagram, connection, fromPort, toPort) ?? diagram);
    cancelConnection();
    notify("Интерфейсы подключены");
  }

  const handleNodeClick = (nodeId: string) => {
    setSelectedConnectionId(null);
    if (connectMode) {
      if (!connectionStart || connectionStart === nodeId) {
        setConnectionStart(connectionStart === nodeId ? null : nodeId);
        setConnectionEnd(null);
      } else {
        setConnectionEnd(nodeId);
        setInspectorOpen(true);
      }
      return;
    }
    setSelectedNodeId(nodeId);
    setInspectorOpen(true);
  };

  function saveNodeCommands(commands: NodeCommand[]) {
    if (!selectedNode) return;
    updateActiveDiagram((diagram) => ({
      ...diagram,
      nodes: diagram.nodes.map((node) => node.id === selectedNode.id ? { ...node, commands } : node),
    }));
    notify("Команды устройства «" + selectedNode.name + "» сохранены");
  }

  function arpCacheFor(diagramId: string) {
    const cache = neighborsByDiagram.current.get(diagramId) ?? new Map();
    neighborsByDiagram.current.set(diagramId, cache);
    return cache;
  }

  function checkDiagram() {
    if (!activeDiagram) return;
    const checks = runDiagramChecks(activeDiagram, arpCacheFor(activeDiagram.id));
    setBatch({ nodes: activeDiagram.nodes, links: activeDiagram.connections, checks });
    traffic.start(checks);
    setCheckIndex(null);
    setProbe(undefined);
  }

  const runNodeCommand = (command: NodeCommand) => {
    if (!activeDiagram || !selectedNode) return;
    setBatch(undefined);
    const result = runNetworkCommand(activeDiagram, selectedNode.id, command, arpCacheFor(activeDiagram.id));
    setProbe({ nodes: activeDiagram.nodes, links: activeDiagram.connections, origin: selectedNode.id, result });
    traffic.start([{ kind: command.kind, result }]);
  };

  const startDrag = (event: ReactPointerEvent<HTMLElement>, node?: DiagramNode) => {
    if (!activeDiagram || event.button !== 0 || dragRef.current) return;
    if (!node && event.target instanceof Element && event.target.closest("button, [data-connection]")) return;
    if (node && connectMode) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, view, node };
    setSelectedNodeId(node?.id ?? null);
    setSelectedConnectionId(null);
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas || drag.pointerId !== event.pointerId) return;
    const pixelRatio = canvas.getBoundingClientRect().width / canvas.clientWidth || 1;
    const dx = (event.clientX - drag.clientX) / pixelRatio;
    const dy = (event.clientY - drag.clientY) / pixelRatio;
    const node = drag.node;
    if (node) {
      const x = snapPosition(node.x / 100 * worldWidth + dx / drag.view.scale) / worldWidth * 100;
      const y = snapPosition(node.y / 100 * worldHeight + dy / drag.view.scale) / worldHeight * 100;
      drag.moved ||= x !== node.x || y !== node.y;
      updateActiveDiagram((diagram) => ({
        ...diagram,
        nodes: diagram.nodes.map((item) => item.id === node.id ? { ...item, x, y } : item),
      }));
    } else {
      updateActiveDiagram((diagram) => ({
        ...diagram,
        view: { ...drag.view, x: drag.view.x + dx * canvasPreferences.pan, y: drag.view.y + dy * canvasPreferences.pan },
      }));
    }
  };

  const finishDrag = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.node && drag.moved) notify("Перемещено устройство «" + drag.node.name + "»");
  };

  const nodePositions = useMemo(() => {
    const positions = new Map<string, DiagramNode>();
    activeDiagram?.nodes.forEach((node) => positions.set(node.id, node));
    return positions;
  }, [activeDiagram]);

  return (
    <div className="network-editor-shell" style={{ display: "grid", gridTemplateRows: "minmax(0, 1fr)", gap: 12, minWidth: 0, height: "100%", minHeight: 0 }}>
      <section className="canvas-card" style={{ minWidth: 0, height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div className="canvas-header diagram-editor-header">
          <div className="diagram-editor-heading">
            <div className="canvas-title">
              <span className="project-icon"><Icon name="grid" size={16} /></span>
              <h2 style={{ margin: 0, fontSize: "calc(16px * var(--text-scale, 1))" }}>Сетевые схемы</h2>
            </div>
            <div className="canvas-subtitle">
              <span className="green-dot" /> Схемы можно привязывать к нескольким задачам
            </div>
          </div>
          <button type="button" className="button light diagram-run-button" disabled={!activeDiagram} onClick={checkDiagram}>
            <span aria-hidden="true">▶</span> Запустить проверку схемы
          </button>
          {confirm.here("create", <button
            style={{ ...buttonStyle, background: "var(--accent-fill)", borderColor: "var(--accent-border)", color: "var(--accent-on-fill)", fontWeight: 700, padding: "9px 14px" }}
            onClick={() => confirm.ask("create", "Создать новую сетевую схему?", () => addDiagram())}
          >
            <Icon name="plus" size={14} /> Создать новую схему
          </button>)}
          {!diagrams.length && confirm.here("example", <button style={buttonStyle}
            onClick={() => confirm.ask("example", "Создать схему из примера?", () => addDiagram(true))}>Создать из примера</button>)}
        </div>

        <div className="diagram-switcher">
          <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "start", columnGap: 9, rowGap: 9 }}>
            <span style={{ color: "light-dark(#4c525f, #9da09a)", fontSize: "calc(11px * var(--text-scale, 1))", whiteSpace: "nowrap", paddingTop: 9 }}>ВЫБРАТЬ СХЕМУ:</span>
            <div ref={diagramPickerRef} style={{ position: "relative", display: "flex", flexDirection: "column", alignSelf: "stretch", minWidth: 0, width: "100%" }}>
              {isEditingTitle && activeDiagram ? (
                <input
                  autoFocus
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={(event) => {
                    renameDiagramById(activeDiagram.id, event.currentTarget.value);
                    setIsEditingTitle(false);
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setIsEditingTitle(false);
                    }
                  }}
                  aria-label="Новое название выбранной схемы"
                  title="Введите название схемы; Enter — сохранить, Escape — отменить"
                  style={{
                    ...inputStyle,
                    width: "100%",
                    minWidth: 0,
                    borderColor: "var(--accent-border)",
                    padding: "9px 11px",
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setIsDiagramListOpen((open) => !open)}
                  onDoubleClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (activeDiagram) beginPickerDiagramRename(activeDiagram);
                  }}
                  disabled={diagrams.length === 0}
                  aria-expanded={isDiagramListOpen}
                  title="Один щелчок — открыть список; двойной — переименовать выбранную схему"
                  style={{
                    ...buttonStyle,
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    textAlign: "left",
                    opacity: diagrams.length === 0 ? 0.6 : 1,
                    cursor: diagrams.length === 0 ? "default" : "pointer",
                    borderColor: "light-dark(#cbd0d8, #45454d)",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {activeDiagram?.title ?? (diagrams.length ? "Выберите схему" : "Схем пока нет — создайте первую")}
                  </span>
                  <span aria-hidden="true" style={{ color: "var(--accent-text)", fontSize: "calc(15px * var(--text-scale, 1))", lineHeight: 1 }}>{isDiagramListOpen ? "⌃" : "⌄"}</span>
                </button>
              )}

              {diagrams.length > 0 && isDiagramListOpen && (
                <div
                  aria-label="Список сетевых схем"
                  role="group"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    gap: 6,
                    width: "100%",
                    marginTop: 8,
                    padding: 8,
                    boxSizing: "border-box",
                    background: "light-dark(#ffffff, #1d1d22)",
                    border: "1px solid light-dark(#cbd0d8, #45454d)",
                    borderRadius: "calc(8px * var(--ui-radius))",
                    position: "relative",
                    zIndex: 20,
                  }}
                >
                  {diagrams.map((diagram) => {
                    const linkedToCurrentTask = taskId !== undefined && diagram.taskIds.includes(taskId);
                    return (
                    <div key={diagram.id} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 5, minWidth: 0, padding: 4, borderRadius: "calc(7px * var(--ui-radius))", border: linkedToCurrentTask ? "1px solid var(--accent-border)" : "1px solid transparent", background: linkedToCurrentTask ? "var(--accent-surface)" : "transparent", opacity: linkedToCurrentTask ? 1 : .68 }}>
                      {editingListDiagramId === diagram.id ? (
                        <input
                          autoFocus
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          onBlur={(event) => {
                            renameDiagramById(diagram.id, event.currentTarget.value);
                            setEditingListDiagramId(null);
                          }}
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") event.currentTarget.blur();
                            if (event.key === "Escape") {
                              setEditingListDiagramId(null);
                            }
                          }}
                          aria-label={`Переименовать схему ${diagram.title || "Без названия"}`}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            width: "100%",
                            boxSizing: "border-box",
                            background: "light-dark(#f4f5f7, #19191e)",
                            color: "var(--accent-text)",
                            border: "1px solid var(--accent-border)",
                            borderRadius: "calc(6px * var(--ui-radius))",
                            padding: "8px 9px",
                            outline: "none",
                            fontSize: "calc(12px * var(--text-scale, 1))",
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => scheduleDiagramSelection(diagram.id)}
                          onDoubleClick={() => beginListDiagramRename(diagram)}
                          style={{
                            ...buttonStyle,
                            flex: 1,
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            textAlign: "left",
                            background: diagram.id === activeDiagramId || linkedToCurrentTask ? "var(--accent-surface)" : "var(--surface-input)",
                            borderColor: diagram.id === activeDiagramId ? "var(--accent-border)" : linkedToCurrentTask ? "var(--accent-border)" : "#45454d",
                            color: diagram.id === activeDiagramId || linkedToCurrentTask ? "var(--accent-text)" : "var(--ui-text)",
                          }}
                          title="Один щелчок — выбрать; двойной — переименовать"
                        >
                          {diagram.title || "Без названия"}
                        </button>
                      )}
                      {confirm.here("diagram-" + diagram.id, <button
                        type="button"
                        onClick={() => confirm.ask("diagram-" + diagram.id, "Удалить схему и её устройства и соединения?", () => deleteDiagram(diagram.id))}
                        aria-label={"Удалить схему " + diagram.title}
                        title="Удалить схему из пространства"
                        style={{ ...buttonStyle, padding: "7px 9px", borderColor: "#704e4e", color: "light-dark(#8b3535, #e6aaaa)" }}
                      >
                        <Icon name="trash" size={12} />
                      </button>)}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 3, width: "100%", padding: "0 2px 3px" }}>
                        {diagram.taskIds.map((linkedId) => {
                          const linkedTask = tasks.find((item) => item.id === linkedId);
                          return linkedTask ? <span key={linkedId} style={{ border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(9px * var(--ui-radius))", padding: "2px 6px", fontSize: "calc(9px * var(--text-scale, 1))" }}>NDS–{linkedId.toString().padStart(3, "0")} · {linkedTask.title}</span> : null;
                        })}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="diagram-task-links">
            <span style={{ color: "light-dark(#4c525f, #9da09a)", fontSize: "calc(10px * var(--text-scale, 1))" }}>ПРИВЯЗАНО К ЗАДАЧАМ:</span>
            {activeDiagram && activeDiagram.taskIds.length ? activeDiagram.taskIds.map((linkedId) => {
              const linkedTask = tasks.find((item) => item.id === linkedId);
              return linkedTask ? <span key={linkedId} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(10px * var(--ui-radius))", padding: "3px 8px", fontSize: "calc(10px * var(--text-scale, 1))" }}><Icon name="link" size={9} /> NDS–{linkedId.toString().padStart(3, "0")} · {linkedTask.title}</span> : null;
            }) : <span style={{ color: "light-dark(#5c6370, #85858e)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Не привязана</span>}
            <div style={{ position: "relative" }}>
              <button type="button" style={{ ...buttonStyle, padding: "5px 8px", fontSize: "calc(10px * var(--text-scale, 1))", borderColor: "var(--accent-border)", color: "var(--accent-text)" }} onClick={() => setIsTaskLinkMenuOpen((open) => !open)} disabled={!activeDiagram} aria-expanded={isTaskLinkMenuOpen}>
                <Icon name="link" size={11} /> Выбрать задачи
              </button>
              {isTaskLinkMenuOpen && activeDiagram && (
                <div role="group" aria-label="Привязка схемы к задачам" style={{ position: "absolute", zIndex: 40, left: 0, top: "calc(100% + 6px)", width: "min(520px, calc(100vw - 32px))", maxHeight: "min(65vh, 560px)", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", padding: 12, border: "1px solid var(--ui-border)", borderRadius: "calc(8px * var(--ui-radius))", background: "light-dark(#ffffff, #24242a)", boxShadow: "0 12px 30px #0008" }}>
                  <strong style={{ display: "block", fontSize: "calc(11px * var(--text-scale, 1))", marginBottom: 7 }}>Показывать схему в задачах</strong>
                  {tasks.map((item) => (
                    <div key={item.id}><label style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0, width: "100%", maxWidth: "100%", boxSizing: "border-box", padding: "10px 6px", fontSize: "calc(12px * var(--text-scale, 1))", cursor: "pointer", borderBottom: "1px solid #373740" }}>
                      <input style={{ flex: "0 0 16px", width: 16, height: 16, marginTop: 1 }} type="checkbox" checked={activeDiagram.taskIds.includes(item.id)} onChange={() => confirm.ask("link-" + item.id, (activeDiagram.taskIds.includes(item.id) ? "Отвязать схему от задачи?" : "Связать схему с задачей?"), () => onToggleTaskLink(activeDiagram.id, item.id))} />
                      <span style={{ minWidth: 0, display: "grid", gap: 3 }}><strong style={{ display: "block", color: "var(--accent-text)" }}>NDS–{item.id.toString().padStart(3, "0")} · {item.title}</strong><small style={{ color: "var(--ui-muted)" }}>{item.status} · срок: {item.deadline || "не указан"}</small></span>
                    </label>{confirm.here("link-" + item.id)}</div>
                  ))}
                  <button type="button" className="button full" style={{ marginTop: 7 }} onClick={() => setIsTaskLinkMenuOpen(false)}>Готово</button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="diagram-editor-layout" data-inspector={inspectorOpen}>
          <div className="diagram-editor-main">
            <div className="diagram-tools">
              <section className="diagram-device-palette" aria-label="Устройства для добавления">
                <h3>Устройства</h3>
                <div className="diagram-device-tools">
                  <div className="diagram-build-modes" role="group" aria-label="Режимы построения">
                    <button type="button" style={buttonStyle} disabled={!activeDiagram}
                      aria-pressed={connectMode} onClick={toggleConnection}>
                      <Icon name="link" size={15} /> Соединить
                    </button>
                    <button type="button" style={buttonStyle} disabled={!activeDiagram}
                      aria-pressed={drawMode} onClick={toggleSketch}>
                      <Icon name="pen" size={15} /> Рисовать
                    </button>
                  </div>
                  {deviceLibrary.map((device) => (
                    <span className="diagram-device-choice" key={device.type}>
                      <button style={buttonStyle} disabled={!activeDiagram} onClick={() => confirm.ask("device", "Добавить «" + device.type + "»?", () => addDevice(device.type))}>
                        <Icon name={device.icon} size={16} /> {device.type}
                      </button>
                    </span>
                  ))}
                </div>
                {confirm.here("device")}
              </section>
            </div>

            {drawMode && activeDiagram && <DeviceSketchTools sketch={sketch} types={deviceTypes} onAdd={addDevice} />}
            {connectMode && (
              <div style={{ color: "var(--accent-text)", fontSize: "calc(11px * var(--text-scale, 1))", margin: "0 0 8px" }}>
                {connectionEnd ? "Выберите интерфейсы в свойствах." : connectionStart ? "Выберите второе устройство для соединения." : "Выберите первое устройство на холсте."}
              </div>
            )}

            {activeDiagram && checks && <section className="diagram-check-results" aria-label="Результаты проверки схемы">
              <div className="network-actions">
                <strong role="status">{checks.length
                  ? "Успешно: " + checks.filter((check) => probeSucceeded(check.result)).length + " из " + checks.length
                  : "Добавьте команды в настройках устройства."}</strong>
                {checkIndex !== null && <button className="button" onClick={() => setCheckIndex(null)}>Все пути</button>}
                <button className="button" onClick={() => { setBatch(undefined); traffic.stop(); }}>Скрыть результаты</button>
              </div>
              {checks.length > 0 && <ul>{checks.map((check, index) => (
                <li key={index}>
                  <button className="button" aria-pressed={checkIndex === index} data-check-state={probeSucceeded(check.result) ? "ok" : "failed"}
                    onClick={() => { setCheckIndex(index); traffic.start([check]); }}>
                    {probeSucceeded(check.result) ? "✓ " : "✕ "}{check.label}
                  </button>
                </li>
              ))}</ul>}
              {selectedCheck && <ProbeDetails result={selectedCheck.result} nodes={activeDiagram.nodes} />}
            </section>}
            <div aria-label="Обозначения сетевых соединений" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 13px", margin: "0 0 9px", color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>
              <span style={{ color: "light-dark(#5c6370, #85858e)", fontWeight: 700, letterSpacing: ".04em" }}>ЛИНИИ:</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 19, height: 4, borderRadius: "calc(4px * var(--ui-radius))", background: "#d99a3d", boxShadow: "0 0 0 1px #171c21" }} /> Ethernet
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ display: "inline-grid", gap: 2 }}>
                  <i style={{ display: "block", width: 19, height: 2, borderRadius: 2, background: "#bb82f2" }} />
                  <i style={{ display: "block", width: 19, height: 2, borderRadius: 2, background: "#79c9ed" }} />
                </span> Оптоволокно
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ color: "#78bce8", fontSize: "calc(14px * var(--text-scale, 1))", lineHeight: 1 }}>⌁</span> Wi-Fi
              </span>
            </div>

            <div
              ref={canvasRef}
              className="diagram-viewport"
              data-grid={canvasPreferences.showGrid}
              data-playing={Boolean(traffic.frame)}
              data-probe-success={probeResult ? probeResult.request.ok && (!probeResult.reply || probeResult.reply.ok) : undefined}
              aria-label="Холст сетевой схемы"
              tabIndex={0}
              onPointerDown={(event) => startDrag(event)}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              onLostPointerCapture={finishDrag}
              onKeyDown={(event) => {
                if (event.key === "Escape" && drawMode) {
                  event.preventDefault();
                  closeSketch();
                  return;
                }
                if (!shortcuts || event.currentTarget !== event.target || !activeDiagram || event.ctrlKey || event.metaKey || event.altKey) return;
                if (["+", "=", "-", "0"].includes(event.key)) {
                  event.preventDefault();
                  if (event.key === "0") fitDiagram();
                  else zoomBy(Math.pow(1.2, (event.key === "-" ? -1 : 1) * canvasPreferences.zoom));
                  return;
                }
                const direction = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
                if (!direction) return;
                event.preventDefault();
                updateActiveDiagram((diagram) => ({
                  ...diagram,
                  view: { ...view, x: view.x + direction[0] * 60 * canvasPreferences.pan, y: view.y + direction[1] * 60 * canvasPreferences.pan },
                }));
              }}
              style={{ backgroundSize: (canvasPreferences.gridSize * view.scale) + "px " + (canvasPreferences.gridSize * view.scale) + "px", backgroundPosition: view.x + "px " + view.y + "px" }}
            >
              <div className="diagram-world" style={{
                width: worldWidth,
                height: worldHeight,
                transform: "translate(" + view.x + "px, " + view.y + "px) scale(" + view.scale + ")",
              }}>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible" }}>
                {activeDiagram?.connections.map((connection) => {
                  const from = nodePositions.get(connection.from);
                  const to = nodePositions.get(connection.to);
                  if (!from || !to) return null;
                  const middleX = (from.x + to.x) / 2;
                  const middleY = (from.y + to.y) / 2;
                  const deltaX = to.x - from.x;
                  const deltaY = to.y - from.y;
                  const lineLength = Math.hypot(deltaX, deltaY) || 1;
                  const perpendicularX = (-deltaY / lineLength) * 0.85;
                  const perpendicularY = (deltaX / lineLength) * 0.85;
                  const isSelected = selectedConnectionId === connection.id;
                  return (
                    <g key={connection.id} data-connection="" opacity={connection.enabled === false ? 0.36 : 1} onClick={() => { setSelectedConnectionId(connection.id); setSelectedNodeId(null); }} style={{ pointerEvents: "auto", cursor: "pointer" }}>
                      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="transparent" strokeWidth="1.5" />
                      {connection.connectionType === "Ethernet" ? (
                        <>
                          {/* Ethernet: одна медная жила в тёмной оболочке и металлические RJ-45 штекеры. */}
                          <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#171c21" strokeWidth={isSelected ? 0.55 : 0.4} strokeLinecap="round" />
                          <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={isSelected ? "#ffe0a2" : "#d99a3d"} strokeWidth={isSelected ? 0.25 : 0.2} strokeLinecap="round" />
                          {[from, to].map((point, index) => {
                            const other = index === 0 ? to : from;
                            const angle = Math.atan2(other.y - point.y, other.x - point.x) * 180 / Math.PI;
                            return (
                              <g key={index} transform={`translate(${point.x} ${point.y}) rotate(${angle}) scale(0.12)`}>
                                <path d="M-1.8 -2.8 H3.9 L6.2 -1.35 V1.35 L3.9 2.8 H-1.8 Z" fill="#d1d7dc" stroke="#333c43" strokeWidth=".9" />
                                <path d="M2.0 -1.65 V1.65 M3.0 -1.65 V1.65 M4.0 -1.4 V1.4 M5.0 -1 V1" stroke="#b47a2b" strokeWidth=".55" />
                              </g>
                            );
                          })}
                        </>
                      ) : connection.connectionType === "Wi-Fi" ? (
                        <>
                          {/* В Packet Tracer беспроводная связь не изображается физическим кабелем. */}
                          <g transform={`translate(${from.x} ${from.y}) scale(0.14)`}>
                            <path d="M-3.8 -2 Q0 -6 3.8 -2 M-6.2 -4.5 Q0 -10.5 6.2 -4.5" fill="none" stroke={isSelected ? "#d7efff" : "#78bce8"} strokeWidth="0.8" strokeLinecap="round" />
                            <circle cx="0" cy="0" r="1.25" fill={isSelected ? "#d7efff" : "#78bce8"} />
                          </g>
                          <g transform={`translate(${to.x} ${to.y}) scale(0.14)`}>
                            <path d="M-3.8 -2 Q0 -6 3.8 -2 M-6.2 -4.5 Q0 -10.5 6.2 -4.5" fill="none" stroke={isSelected ? "#d7efff" : "#78bce8"} strokeWidth="0.8" strokeLinecap="round" />
                            <circle cx="0" cy="0" r="1.25" fill={isSelected ? "#d7efff" : "#78bce8"} />
                          </g>
                          <path d={`M${from.x} ${from.y} Q${middleX} ${middleY - 5} ${to.x} ${to.y}`} fill="none" stroke={isSelected ? "#d7efff" : "#78bce8"} strokeWidth="0.28" strokeDasharray="0.8 2.2" strokeLinecap="round" opacity=".8" />
                          <g transform={`translate(${middleX} ${middleY - 2}) scale(0.14)`}>
                            <path d="M-4.5 1 Q0 -3.5 4.5 1 M-7 -1.5 Q0 -8 7 -1.5" fill="none" stroke={isSelected ? "#d7efff" : "#78bce8"} strokeWidth="0.8" strokeLinecap="round" />
                          </g>
                        </>
                      ) : (
                        <>
                          {/* Оптоволокно: две параллельные световые жилы, отдельная от Ethernet фиолетовая палитра и оптические наконечники. */}
                          <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#23152f" strokeWidth={isSelected ? 0.65 : 0.48} strokeLinecap="round" />
                          <line x1={from.x + perpendicularX} y1={from.y + perpendicularY} x2={to.x + perpendicularX} y2={to.y + perpendicularY} stroke={isSelected ? "#f0ddff" : "#bb82f2"} strokeWidth="0.2" strokeLinecap="round" />
                          <line x1={from.x - perpendicularX} y1={from.y - perpendicularY} x2={to.x - perpendicularX} y2={to.y - perpendicularY} stroke={isSelected ? "#d7f4ff" : "#79c9ed"} strokeWidth="0.2" strokeLinecap="round" />
                          <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={isSelected ? "#f5eaff" : "#8f59c4"} strokeWidth="0.16" strokeLinecap="round" opacity=".9" />
                          {[from, to].map((point, index) => {
                            const other = index === 0 ? to : from;
                            const angle = Math.atan2(other.y - point.y, other.x - point.x) * 180 / Math.PI;
                            return (
                              <g key={index} transform={`translate(${point.x} ${point.y}) rotate(${angle}) scale(0.12)`}>
                                <path d="M-1.8 -2.8 H3.4 L5.4 -1.4 V1.4 L3.4 2.8 H-1.8 Z" fill="#80609e" stroke="#d7b8f2" strokeWidth=".85" />
                                <path d="M3.7 -1.35 H6.2 V1.35 H3.7 Z" fill="#d9c5f0" stroke="#63447f" strokeWidth=".45" />
                                <path d="M4.5 -1.0 V1.0" stroke="#fff0ff" strokeWidth=".6" />
                              </g>
                            );
                          })}
                        </>
                      )}
                      {probeLinks.has(connection.id) && <line className="network-probe-link" data-check-state={probeLinks.get(connection.id)} x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth=".46" />}
                      {traffic.frame?.state === "moving" && traffic.frame.hop.linkId === connection.id && <line
                        className="network-live-link" data-packet-direction={traffic.frame.direction} x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth=".45" />}
                      {canvasPreferences.labels && connection.label && <text x={middleX} y={middleY - 2} textAnchor="middle" fontSize="1.25" fill="var(--ui-text)" stroke="var(--surface-input)" strokeWidth=".35" paintOrder="stroke">{connection.label}</text>}
                    </g>
                  );
                })}
              </svg>

              {activeDiagram?.nodes.map((node) => (
                <button
                  key={node.id}
                  aria-label={node.name || node.type}
                  data-probe-node={probeNodes.has(node.id)}
                  data-check-state={probeNodes.get(node.id)}
                  onClick={() => handleNodeClick(node.id)}
                  onPointerDown={(event) => startDrag(event, node)}
                  onPointerUp={finishDrag}
                  style={{
                    position: "absolute",
                    left: `${node.x}%`,
                    top: `${node.y}%`,
                    transform: "translate(-50%, -50%)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 5,
                    minWidth: 112,
                    padding: "10px 12px",
                    borderRadius: "calc(9px * var(--ui-radius))",
                    border: `1px solid ${selectedNodeId === node.id || connectionStart === node.id ? "var(--accent-border)" : "var(--ui-control-border)"}`,
                    background: selectedNodeId === node.id ? "var(--accent-surface)" : "var(--surface-panel)",
                    color: "light-dark(#272a31, #eeeeee)",
                    cursor: connectMode ? "crosshair" : "grab",
                    boxShadow: selectedNodeId === node.id ? "0 0 0 2px var(--accent-surface)" : "0 5px 16px light-dark(#28384b25, #0005)",
                    touchAction: "none",
                    zIndex: 2,
                  }}
                  title={connectMode ? "Выбрать устройство для соединения" : "Перетащите, чтобы переместить"}
                >
                  <Icon name={iconFor(node.type)} size={25} />
                  {canvasPreferences.labels && <>
                    <strong style={{ fontSize: "calc(11px * var(--text-scale, 1))", fontWeight: 600, maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{node.name}</strong>
                    {node.hostname && <small>{node.hostname}</small>}
                    {node.ip && <span style={{ fontSize: "calc(10px * var(--text-scale, 1))", color: "var(--ui-muted)" }}>{node.ip}</span>}
                  </>}
                </button>
              ))}

                {traffic.frame && <PacketMarker key={traffic.index} frame={traffic.frame} paused={traffic.paused} stepping={traffic.stepping} nodes={nodePositions} />}
              </div>
              {drawMode && activeDiagram && <DeviceSketchLayer key={sketch.revision} sketch={sketch} view={view} />}
              {!drawMode && (!activeDiagram || !activeDiagram.nodes.length) && <p className="diagram-empty" role="status">
                {activeDiagram ? "Добавьте устройство кнопками над холстом" : activeDiagramId ? "Схема не найдена. Выберите другую или создайте новую." : "Выберите схему или создайте новую."}
              </p>}
            </div>

            <div className="diagram-toolbar">
              {traffic.frame ? <div className="diagram-traffic-controls">
                <button className="button" onClick={traffic.togglePause}>{traffic.paused ? "Продолжить" : "Пауза"}</button>
                <button className="button" onClick={traffic.step}>Следующий шаг</button>
                <button className="button" onClick={traffic.stop}>Остановить</button>
                <TrafficProgress frame={traffic.frame} index={traffic.index} total={traffic.total} nodes={nodePositions} />
              </div> : <span className="diagram-topology-count">{activeDiagram?.nodes.length ?? 0} устройств · {activeDiagram?.connections.length ?? 0} соединений</span>}
              {canvasPreferences.coordinates && <span aria-label="Координаты начала видимой области">
                X {Math.round(-view.x / view.scale)} · Y {Math.round(-view.y / view.scale)}
              </span>}
              <span className="diagram-zoom">
                <button style={buttonStyle} disabled={!activeDiagram} aria-label="Уменьшить масштаб" onClick={() => zoomBy(Math.pow(1.2, -canvasPreferences.zoom))}>−</button>
                {Math.round(view.scale * 100)}%
                <button style={buttonStyle} disabled={!activeDiagram} aria-label="Увеличить масштаб" onClick={() => zoomBy(Math.pow(1.2, canvasPreferences.zoom))}>+</button>
                <button style={buttonStyle} disabled={!activeDiagram} onClick={fitDiagram}>Вписать схему</button>
                <button style={buttonStyle} aria-expanded={inspectorOpen} onClick={() => setInspectorOpen((open) => !open)}>Свойства</button>
              </span>
            </div>
          </div>

          <aside hidden={!inspectorOpen} className="diagram-inspector" aria-label="Настройки узла и соединений">
            <header className="diagram-inspector-header"><h3>Настройки</h3><button className="icon-button" aria-label="Закрыть настройки узла" onClick={() => setInspectorOpen(false)}><Icon name="close" size={15} /></button></header>
            <ChangeDetails changes={activeDiagram?.changes} profile={profile} />
            {activeDiagram && connectionStart && connectionEnd && nodePositions.has(connectionStart) && nodePositions.has(connectionEnd)
              ? <CableForm key={connectionStart + "/" + connectionEnd} diagram={activeDiagram} from={nodePositions.get(connectionStart)!}
                  to={nodePositions.get(connectionEnd)!} onConnect={connectPorts} onCancel={cancelConnection} />
              : selectedNode && activeDiagram ? <NodeForm key={selectedNode.id} node={selectedNode} onSave={updateNode} onSaveCommands={saveNodeCommands} onDelete={deleteNode}
                  onRun={runNodeCommand} result={probe?.origin === selectedNode.id ? probeResult : undefined} nodes={activeDiagram.nodes}
                  neighbors={[...new Set(activeDiagram.connections.flatMap((link) => link.from === selectedNode.id ? [link.to] : link.to === selectedNode.id ? [link.from] : []))]
                    .map((id) => { const neighbor = nodePositions.get(id); return neighbor?.hostname || neighbor?.name || id; })} />
                : <p>Выберите устройство, чтобы настроить его интерфейсы.</p>}
            <details className="diagram-cables" open={!selectedNode || selectedConnectionId !== null}>
              <summary>Соединения</summary>
              {activeDiagram?.connections.length ? (
                <div style={{ display: "grid", gap: 8 }}>
                  {activeDiagram.connections.map((connection) => {
                    const from = nodePositions.get(connection.from);
                    const to = nodePositions.get(connection.to);
                    return (
                      <div key={connection.id} onClick={() => { setSelectedConnectionId(connection.id); setSelectedNodeId(null); }} style={{ border: `1px solid ${selectedConnectionId === connection.id ? "var(--accent-border)" : "#414148"}`, borderRadius: "calc(7px * var(--ui-radius))", padding: 8, fontSize: "calc(10px * var(--text-scale, 1))", color: "light-dark(#272a31, #c9c9ce)", cursor: "pointer", background: selectedConnectionId === connection.id ? "var(--accent-surface)" : "transparent" }}>
                        <div style={{ marginBottom: 6 }}>{from?.name ?? "Устройство"} ({portLabel(from, connection.fromPort)}) ↔ {to?.name ?? "Устройство"} ({portLabel(to, connection.toPort)})</div>
                        <label className="hub-checkbox"><input type="checkbox" checked={connection.enabled !== false} onChange={(event) => {
                          const enabled = event.target.checked;
                          updateActiveDiagram((diagram) => ({ ...diagram, connections: diagram.connections.map((item) => item.id === connection.id ? { ...item, enabled } : item) }));
                          notify(enabled ? "Соединение включено" : "Соединение отключено");
                        }} /> Соединение включено</label>
                        <div style={{ display: "grid", gap: 6, marginBottom: 7 }}>
                          <span style={{ color: "light-dark(#4c525f, #a5a5ad)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Тип кабеля / соединения</span>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 5 }}>
                            {([
                              { type: "Ethernet" as const, title: "Медный Ethernet, разъём RJ-45" },
                              { type: "Оптоволокно" as const, title: "Оптоволоконный кабель" },
                              { type: "Wi-Fi" as const, title: "Беспроводное соединение Wi-Fi" },
                            ]).map((choice) => {
                              const active = connection.connectionType === choice.type;
                              return (
                                <button
                                  key={choice.type}
                                  type="button"
                                  title={choice.title}
                                  aria-label={choice.title}
                                  aria-pressed={active}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    updateActiveDiagram((diagram) => ({
                                      ...diagram,
                                      connections: diagram.connections.map((item) => item.id === connection.id ? { ...item, connectionType: choice.type } : item),
                                    }));
                                    if (!active) notify("Изменён тип соединения");
                                  }}
                                  style={{
                                    minWidth: 0,
                                    minHeight: 34,
                                    padding: "5px 3px",
                                    border: `1px solid ${active ? "var(--accent-border)" : "#45454d"}`,
                                    borderRadius: "calc(6px * var(--ui-radius))",
                                    background: active ? "var(--accent-surface)" : "var(--surface-input)",
                                    color: active ? "var(--accent-text)" : "var(--ui-text)",
                                    fontSize: "calc(9px * var(--text-scale, 1))",
                                    lineHeight: 1.2,
                                    fontWeight: active ? 700 : 500,
                                    cursor: "pointer",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {choice.type}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <input
                          style={{ ...inputStyle, marginBottom: 6 }}
                          value={connection.label}
                          placeholder="Дополнительная подпись (например, 1 Gbps)"
                          aria-label="Дополнительная подпись соединения"
                          onFocus={(event) => { originalInputValue.current = event.currentTarget.value; }}
                          onBlur={(event) => {
                            if (event.currentTarget.value !== originalInputValue.current) notify("Изменена подпись соединения");
                          }}
                          onChange={(event) => updateActiveDiagram((diagram) => ({
                            ...diagram,
                            connections: diagram.connections.map((item) => item.id === connection.id ? { ...item, label: event.target.value } : item),
                          }))}
                        />
                        {confirm.here("cable-" + connection.id, <button
                          style={{ ...buttonStyle, width: "100%", padding: "5px 7px", color: "light-dark(#8b3535, #e6aaaa)", borderColor: "#704e4e" }}
                          onClick={() => confirm.ask("cable-" + connection.id, "Удалить выбранную связь?", () => {
                            updateActiveDiagram((diagram) => ({ ...diagram, connections: diagram.connections.filter((item) => item.id !== connection.id) }));
                            setSelectedConnectionId(null);
                            notify("Связь удалена");
                          })}
                        >
                          Удалить связь
                        </button>)}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p style={{ color: "light-dark(#4c525f, #92929a)", fontSize: "calc(11px * var(--text-scale, 1))" }}>Пока нет соединений.</p>
              )}
            </details>
          </aside>
        </div>
      </section>
    </div>
  );
}
