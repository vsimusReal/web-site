import { api, numericId, newNumericId, report, getFile, useServerList } from "./api";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icons";
import { useInlineConfirm } from "./inlineConfirm";
import NetworkEditor from "./NetworkEditor";
import { formatDate, formatTimestamp, type NotificationEvent, type Preferences } from "./preferences";
import { ChangeDetails, recordChange, type Account, type ChangeMetadata } from "./activity";
import { checkUpload } from "./fileSafety";
import type { PublishNotification } from "./notifications";

import { toggleDiagramLink, type NetworkDiagram } from "./diagrams";

type Resource = {
  serverId?: string;
  id: number;
  name: string;
  type: string;
  size: number;
  body?: string;
  description?: string;
  url?: string;
  changes?: ChangeMetadata;
};
type TaskComment = { id: string; author: string; text: string; at: number };
type Task = {
  id: number;
  title: string;
  description: string;
  deadline: string;
  createdAt: string;
  assigned: number[];
  status: string;
  resources: Resource[];
  comments?: TaskComment[];
  changes?: ChangeMetadata;
};
const makeDiagramId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export type WorkspaceMember = { name: string; role: string; initials: string; color: string };
const statuses = ["Выполнено", "В процессе", "На проверке", "Не делается", "Не выполнено"];
const statusColors = ["var(--status-success)", "var(--accent-text)", "var(--status-review)", "var(--ui-muted)", "var(--muted-danger)"];
const taskFilterInputStyle: CSSProperties = { width: "100%", minWidth: 0, boxSizing: "border-box", padding: "7px 6px", border: "1px solid var(--ui-border)", borderRadius: "calc(6px * var(--ui-radius))", background: "var(--surface-input)", color: "var(--ui-text)", font: "inherit", fontSize: "calc(10px * var(--text-scale, 1))", colorScheme: "inherit" };
const resourceIcon = (type: string): IconName =>
  type === "NET"
    ? "grid"
    : type === "NOTE"
      ? "note"
      : type === "IMG"
        ? "shapes"
        : type === "XLS"
          ? "grid"
          : "folder";
const sizeLabel = (bytes: number) =>
  bytes >= 1048576
    ? `${(bytes / 1048576).toFixed(1)} МБ`
    : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
function MiniNetwork() {
  return (
    <svg viewBox="0 0 280 100" fill="none" className="mini-network">
      <path d="M88 50h56V22h63M144 50v29h63M88 50H36v29" stroke="var(--accent-border)" strokeWidth="1.2" />
      <path d="M88 50H36v29" stroke="#888ba0" strokeDasharray="3 3" />
      <rect x="60" y="31" width="54" height="38" rx="6" fill="var(--accent-surface)" stroke="var(--accent-border)" />
      <ellipse cx="87" cy="46" rx="13" ry="5" stroke="var(--accent-text)" />
      <path d="M74 46v9c0 7 26 7 26 0v-9m-19-1 6 3-3-4m10 1-5 3 2-4" stroke="var(--accent-text)" />
      <rect x="207" y="9" width="35" height="26" rx="4" fill="#2d2d33" stroke="#666975" />
      <path d="M216 15h17m-17 6h17m-17 6h10" stroke="#adb1ba" />
      <rect x="207" y="66" width="35" height="26" rx="4" fill="#2d2d33" stroke="#666975" />
      <path d="M216 72h17v10h-17zm8 10v4m-5 0h10" stroke="#adb1ba" />
      <path d="M24 78q0-12 10-9 6-10 13 1 12 1 7 12H25Z" stroke="#7d8391" />
      <text x="121" y="16" fill="var(--ui-muted)" fontSize="5" fontFamily="monospace">
        ETHERNET / 1 Gbps
      </text>
      <circle cx="144" cy="50" r="2" fill="var(--accent-fill)" />
    </svg>
  );
}
export default function TaskWorkspace({
  workspaceName,
  taskTitles,
  workspaceId,
  serverId, workspaceRole,
  initialMemberIds,
  ownerName,
  account,
  workspaceChanges,
  onWorkspaceChange,
  diagramId,
  preferences,
  visible: workspaceVisible,
  draftReset,
  onPublish,
  onNotifications,
  unread,
  onOpenDiagram,
  onBack,
  onSettings,
  onCountChange,
  onMembersChange,
}: {
  workspaceName: string;
  taskTitles: string[];
  workspaceId: number;
  serverId: string; workspaceRole: string;
  initialMemberIds: number[];
  ownerName: string;
  account: Account;
  workspaceChanges?: ChangeMetadata;
  onWorkspaceChange: () => void;
  diagramId?: string;
  preferences: Preferences;
  visible: boolean;
  draftReset: number;
  onPublish: PublishNotification;
  onNotifications: () => void;
  unread: number;
  onOpenDiagram: (id?: string, replace?: boolean) => void;
  onBack: () => void;
  onSettings: () => void;
  onCountChange: (id: number, count: number) => void;
  onMembersChange: (id: number, directory: Record<number, WorkspaceMember>) => void;
}) {
  const confirm = useInlineConfirm();
  const prefix = "nodus-workspace-" + workspaceId;
  const base = '/workspaces/'+serverId;
  const statusToApi: Record<string,string> = {"Выполнено":"done","В процессе":"in_progress","На проверке":"review","Не делается":"todo","Не выполнено":"todo"};
  const [tasks,setStoredTasks,tasksLoaded] = useServerList<Task>(base+'/tasks', r=>{
    let data:any={};try{const parsed=JSON.parse(r.content);data=parsed&&typeof parsed==="object"&&!Array.isArray(parsed)?parsed:{description:r.content};}catch{data={description:r.content}};
    if(data.netforge===1)data={description:data.description||"",deadline:data.due||"",comments:[],resources:[],assigned:[]};
    return {description:'',deadline:'',createdAt:r.created_at.slice(0,10),assigned:[],resources:[],...data,id:typeof data.id==="number"&&Number.isSafeInteger(data.id)?data.id:numericId(r.id),title:r.title,status:data.status && statusToApi[data.status]===r.status?data.status:({done:'Выполнено',in_progress:'В процессе',review:'На проверке',todo:'Не выполнено'} as Record<string,string>)[r.status]};
  }, t=>({title:t.title,status:statusToApi[t.status]||'todo',content:JSON.stringify({...t,resources:t.resources.map(r=>({...r,url:undefined}))})}));
  function setTasks(update: (current: Task[]) => Task[]) {
    if(workspaceRole!=="owner"){report("Только владелец может изменять задачи");return;}
    setStoredTasks((current) => {
      const previous = new Map(current.map((item) => [item.id, item]));
      return update(current).map((item) => {
        const before = previous.get(item.id);
        if (before && (before === item ||
          (before.title === item.title && before.description === item.description && before.deadline === item.deadline &&
           before.status === item.status && before.comments === item.comments &&
           before.assigned.length === item.assigned.length && before.assigned.every((id, index) => id === item.assigned[index]) &&
           before.resources.length === item.resources.length && before.resources.every((resource, index) => resource === item.resources[index])))) return before;
        return { ...item, changes: recordChange(account, before?.changes, !before) };
      });
    });
  }

  useEffect(() => {
    onCountChange(workspaceId, tasks.filter((task) => task.status !== "Выполнено" && task.status !== "Не делается").length);
  }, [tasks, workspaceId, prefix, onCountChange]);


  const [selectedTaskId, setTaskId] = useState<number>();
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  useEffect(() => {
    if (workspaceVisible) setTaskPickerOpen(preferences.workspace.entryView === "tasks");
  }, [workspaceVisible, preferences.workspace.entryView]);
  const task = tasks.find((item) => item.id === selectedTaskId) ?? tasks[0];
  const taskId = task?.id;
  const [cardDiagrams,setDiagrams,diagramsLoaded] = useServerList<NetworkDiagram>(base+'/diagrams',r=>({id:r.id,nodes:[],connections:[],taskIds:[],...r.data,title:r.title}),d=>({title:d.title,data:d}));
  const [cardActiveDiagramId, setCardActiveDiagramId] = useState("");
  const [cardEditingTitle, setCardEditingTitle] = useState(false);
  const [cardTitleDraft, setCardTitleDraft] = useState("");
  const [cardListEditingDiagramId, setCardListEditingDiagramId] = useState<string | null>(null);
  const [diagramTaskMenuId, setDiagramTaskMenuId] = useState<string | null>(null);
  const cardDiagramClickTimer = useRef<number | null>(null);
  const cardActiveDiagram = cardDiagrams.find((diagram) => diagram.id === cardActiveDiagramId) ?? cardDiagrams[0];

  useEffect(() => {
    setCardListEditingDiagramId(null);
    setDiagramTaskMenuId(null);
    setSharedTaskMenuId(null);
    setFileTaskMenuId(null);
    setTaskLinkMenuPosition(null);
    return () => {
      if (cardDiagramClickTimer.current !== null) window.clearTimeout(cardDiagramClickTimer.current);
      cardDiagramClickTimer.current = null;
    };
  }, [taskId, diagramId]);

  function openDiagram(id = cardActiveDiagram?.id ?? "") {
    setMenu(false);
    setModal(null);
    setTaskPickerOpen(false);
    onOpenDiagram(id);
  }
  const createCardDiagram = () => {
    const nextDiagram: NetworkDiagram = {
      id: makeDiagramId(),
      title: `Новая схема ${cardDiagrams.length + 1}`,
      nodes: [],
      connections: [],
      taskIds: taskId === undefined ? [] : [taskId],
    };
    nextDiagram.changes = recordChange(account, undefined, true);
    setDiagrams((current) => [...current, nextDiagram]);
    setCardActiveDiagramId(nextDiagram.id);
    openDiagram(nextDiagram.id);
    setCardEditingTitle(false);
    setCardListEditingDiagramId(null);
    notify("Новая сетевая схема создана", false, "diagrams");
  };

  const renameCardDiagram = (title: string, diagramId = cardActiveDiagram?.id) => {
    const previous = cardDiagrams.find((diagram) => diagram.id === diagramId);
    if (!previous || !title.trim() || title.trim() === previous.title) return;
    setDiagrams((current) => current.map((diagram) => diagram.id === diagramId
      ? { ...diagram, title: title.trim(), changes: recordChange(account, diagram.changes) } : diagram));
    notify("Изменено название сетевой схемы", false, "diagrams");
  };

  const scheduleCardDiagramOpen = (diagramId: string) => {
    if (cardDiagramClickTimer.current) window.clearTimeout(cardDiagramClickTimer.current);
    cardDiagramClickTimer.current = window.setTimeout(() => {
      setDiagramTaskMenuId(null);
      setCardActiveDiagramId(diagramId);
      setCardEditingTitle(false);
      setCardListEditingDiagramId(null);
      openDiagram(diagramId);
      cardDiagramClickTimer.current = null;
    }, 400);
  };

  const beginCardListRename = (diagram: NetworkDiagram) => {
    if (cardDiagramClickTimer.current) window.clearTimeout(cardDiagramClickTimer.current);
    cardDiagramClickTimer.current = null;
    setDiagramTaskMenuId(null);
    setCardActiveDiagramId(diagram.id);
    setCardEditingTitle(false);
    setCardTitleDraft(diagram.title || "");
    setCardListEditingDiagramId(diagram.id);
  };

  function toggleDiagramTaskLink(diagramId: string, targetTaskId: number) {
    const diagram = cardDiagrams.find((item) => item.id === diagramId);
    const target = tasks.find((item) => item.id === targetTaskId);
    if (!diagram || !target) return;
    const action = diagram.taskIds.includes(targetTaskId) ? "Отвязать схему от задачи" : "Привязать схему к задаче";
    setDiagrams((current) => current.map((item) => item.id === diagramId ? { ...toggleDiagramLink(item, targetTaskId), changes: recordChange(account, item.changes) } : item));
    notify(action + " «" + target.title + "»", false, "diagrams");
  }
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [deadlineFrom, setDeadlineFrom] = useState("");
  const [deadlineTo, setDeadlineTo] = useState("");
  const [taskStatusFilter, setTaskStatusFilter] = useState("Все статусы");
  const [taskRoleFilter, setTaskRoleFilter] = useState("Все роли");
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState("Все участники");
  const [showSharedContent, setShowSharedContent] = useState(true);
  const updateTask = (patch: Partial<Task>) =>
    setTasks((ts) => ts.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
  const [menu, setMenu] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  useEffect(() => { confirm.clear(); }, [taskId, diagramId, modal, workspaceVisible]);
  const [toast, setToast] = useState("");
  const [filter, setFilter] = useState("Все материалы");
  const [rules,setRules]=useState('');
  useEffect(()=>{let alive=true;api(base).then(w=>{if(alive)setRules(w.rules||'');}).catch(report);return()=>{alive=false;};},[base]);
  const [draftRules, setDraftRules] = useState(rules);
  const [memberDirectory,setMembers]=useState<Record<number,WorkspaceMember>>({});
  const memberIds=useRef(new Map<number,string>());
  async function loadMembers(){const rows=await api<any[]>(base+'/members');memberIds.current.clear();setMembers(Object.fromEntries(rows.map(r=>{const id=numericId(r.user_id);memberIds.current.set(id,r.user_id);return [id,{name:r.username,role:r.role==='owner'?'Владелец':'Участник',initials:r.username.slice(0,2).toUpperCase(),color:'blue'}]})));}
  useEffect(()=>{void loadMembers().catch(report);},[base]);
  useEffect(() => onMembersChange(workspaceId, memberDirectory), [workspaceId, memberDirectory, onMembersChange]);
  const members = Object.entries(memberDirectory).map(([id, person]) => ({
    ...person,
    name: person.name,
    initials: person.initials,
    id: Number(id),
  }));
  const ownerInitials = members.find((member) => member.role === "Владелец")?.initials;

  const [shared,setSharedState,notesLoaded]=useServerList<Resource>(base+'/notes',r=>{
    let content=r.content;let id=numericId(r.id);try{const v=JSON.parse(content);if(v.nodusNote===1){id=v.id;content=v.text;}}catch{};
    return {id,serverId:r.id,name:r.title,type:'NOTE',size:new Blob([content]).size,description:content};
  },r=>({id:r.serverId,title:r.name,content:r.description??r.body??''}));
  function setShared(update:(items:Resource[])=>Resource[]){setSharedState(update);return true;}
  const [files,setFiles]=useState<Resource[]>([]);
  const decodeFile=(r:any):Resource=>({id:numericId(r.id),serverId:r.id,name:r.name,size:r.size,type:r.content_type?.startsWith('image/')?'IMG':r.name.match(/\.xlsx?$/i)?'XLS':r.name.split('.').pop()?.toUpperCase()||'FILE'});
  useEffect(()=>{let alive=true;api<any[]>(base+'/files').then(rows=>{if(alive)setFiles(rows.map(decodeFile));}).catch(report);return()=>{alive=false;};},[base]);
  const [resource, setResource] = useState<Resource | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [deadline, setDeadline] = useState("");
  const [assigned, setAssigned] = useState<number[]>([]);
  const [taskError, setTaskError] = useState("");
  // Файлы, выбранные из общего хранилища в форме создания задачи.
  const [selectedFileIds, setSelectedFileIds] = useState<number[]>([]);
  const [contentTaskIds, setContentTaskIds] = useState<number[]>([]);
  const [sharedTaskMenuId, setSharedTaskMenuId] = useState<number | null>(null);
  // Какая строка общего хранилища сейчас показывает список задач.
  const [fileTaskMenuId, setFileTaskMenuId] = useState<number | null>(null);
  const [taskLinkMenuPosition, setTaskLinkMenuPosition] = useState<{ top: number; left: number; width: number } | null>(null);

  function toggleTaskLinkMenu(kind: "shared" | "file" | "diagram", id: number | string, button: HTMLButtonElement) {
    const isOpen = kind === "shared"
      ? sharedTaskMenuId === id
      : kind === "file"
        ? fileTaskMenuId === id
        : diagramTaskMenuId === id;

    setSharedTaskMenuId(null);
    setFileTaskMenuId(null);
    setDiagramTaskMenuId(null);

    if (isOpen) {
      setTaskLinkMenuPosition(null);
      return;
    }

    const rect = button.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    const menuHeight = Math.min(520, window.innerHeight * 0.6);
    const top = rect.bottom + menuHeight + 12 <= window.innerHeight - 8
      ? rect.bottom + 6
      : Math.max(8, rect.top - menuHeight - 6);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));

    setTaskLinkMenuPosition({ top, left, width });
    if (kind === "shared") setSharedTaskMenuId(id as number);
    if (kind === "file") setFileTaskMenuId(id as number);
    if (kind === "diagram") setDiagramTaskMenuId(id as string);
  }
  const [invite, setInvite] = useState("");
  const repoInput = useRef<HTMLInputElement>(null);
  const sharedInput = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModal(null);
        setMenu(false);
        setStatusOpen(false);
        setTaskPickerOpen(false);
        setSharedTaskMenuId(null);
        setFileTaskMenuId(null);
        setDiagramTaskMenuId(null);
        setTaskLinkMenuPosition(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      urls.current.forEach(URL.revokeObjectURL);
      clearTimeout(toastTimer.current);
    };
  }, []);
  useEffect(() => {
    if (draftReset === 0) return;
    setModal(null);
    setTitle("");
    setBody("");
    setDeadline("");
    setInvite("");
    setCommentDraft("");
    setAssigned([]);
    setTaskError("");
    setSelectedFileIds([]);
    setContentTaskIds([]);
  }, [draftReset]);

  function notify(message: string, important = false, event: NotificationEvent = "workspace") {
    if (!important && event !== "mentions") onWorkspaceChange();
    if (!important && !onPublish(event, message, workspaceName)) return;
    showFeedback(message);
  }

  function showFeedback(message: string) {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }
  function openModal(name: string, linkedTaskId?: number) {
    setMenu(false);
    setStatusOpen(false);
    setModal(name);
    if (name === "task" || name === "content") {
      setTitle("");
      setBody("");
      setDeadline("");
      const assignment = name === "task" ? preferences.workspace.assignees : "none";
      const previous = tasks.reduce<Task | undefined>((latest, item) => !latest || item.id > latest.id ? item : latest, undefined);
      const candidates = assignment === "owner" ? members.filter(m=>m.role==="Владелец").map(m=>m.id) : assignment === "previous" ? previous?.assigned ?? [] : [];
      setAssigned(candidates.filter((id) => Boolean(memberDirectory[id])));
      setTaskError("");
    }
    if (name === "task") setSelectedFileIds([]);
    if (name === "comments") setCommentDraft("");
    if (name === "content") setContentTaskIds(linkedTaskId === undefined ? [] : [linkedTaskId]);
    if (name === "rules") setDraftRules(rules);
    if (name === "invite") setInvite("");
  }
  useEffect(() => {
    if (!workspaceVisible || !preferences.accessibility.shortcuts || modal || diagramId !== undefined) return;
    function onShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      if (event.code === "KeyN") openModal("task");
      else if (event.code === "KeyG") openDiagram();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [workspaceVisible, preferences.accessibility.shortcuts, modal, diagramId, openModal, openDiagram]);

  function publishMention(text: string, taskTitle: string) {
    const handle = preferences.profile.handle.toLowerCase();
    const mentions = [...text.matchAll(/(?:^|[\s(])@([a-zA-Z0-9_]{2,24})\b/g)];
    if (handle && mentions.some((match) => match[1].toLowerCase() === handle)) {
      notify("Вас упомянули в задаче «" + taskTitle + "»", false, "mentions");
    }
  }

  function addComment(target: Task) {
    const text = commentDraft.trim();
    if (!text) return;
    const comment: TaskComment = { id: globalThis.crypto?.randomUUID?.() ?? (Date.now() + "-" + Math.random()), at: Date.now(), text, author: ownerName };
    updateTask({ comments: [...(target.comments ?? []), comment] });
    setCommentDraft("");
    notify("Добавлен комментарий к задаче «" + target.title + "»", false, "comments");
    publishMention(text, target.title);
  }

  function openResource(r: Resource) {
    if (r.type === "NET") {
      openDiagram();
      return;
    }
    const current = shared.find((item) => item.id === r.id) ?? files.find(f=>f.id===r.id) ?? r;
    if(current.type==="IMG" && current.serverId && !current.url){void getFile(base+"/files/"+current.serverId+"/download").then(url=>{urls.current.push(url);setResource(old=>old?.id===current.id?{...old,url}:old);}).catch(report);}
    setResource(current);
    setTitle(current.name);
    setBody(current.description ?? current.body ?? "");
    openModal("resource");
  }
  async function upload(list: FileList | null, location: "repo" | "shared") {
    if (!list?.length) return;
    const selection = Array.from(list);
    if (selection.length > 20) {
      showFeedback("Выберите до 20 файлов за одну загрузку.");
      return;
    }
    const taskAtUpload = location === "repo" ? taskId : undefined;
    const accepted: { file: File; checked: Awaited<ReturnType<typeof checkUpload>> }[] = [];
    const rejected: string[] = [];
    for (const file of selection) {
      try {
        const checked = await checkUpload(file);
        accepted.push({ file, checked });
      } catch (error) {
        rejected.push(file.name + " — " + (error instanceof Error ? error.message : "не удалось прочитать"));
      }
    }
    const rejectedMessage = rejected.length ? "Загрузка заблокирована: " + rejected.join("; ") : "";
    if (!accepted.length) {
      if (rejectedMessage) showFeedback(rejectedMessage);
      return;
    }
    const notes: Resource[] = [];
    const documents: Resource[] = [];
    for(const {file,checked} of accepted){
      try {
        if(checked.type==='NOTE'){const serverId=crypto.randomUUID();notes.push({id:numericId(serverId),serverId,type:'NOTE',name:file.name.replace(/\.txt$/i,'')||'Заметка',description:checked.text,size:file.size});}
        else {const form=new FormData();form.append('file',file);documents.push(decodeFile(await api(base+'/files','POST',form)));}
      }catch(e){report(e);}
    }
    if (notes.length) {
      if (!setShared((current) => [...current, ...notes])) {
        for (const document of documents) if (document.url) URL.revokeObjectURL(document.url);
        return;
      }
      setShowSharedContent(true);
      if (taskAtUpload !== undefined) setFilter("Заметки");
      openResource(notes[0]);
    }
    if (documents.length) setFiles((current) => [...current, ...documents]);
    if (taskAtUpload !== undefined) setTasks((current) => current.map((item) =>
      item.id === taskAtUpload ? { ...item, resources: [...item.resources, ...documents, ...notes] } : item));
    notify("Добавлено материалов: " + accepted.length);
    if (rejectedMessage) showFeedback(rejectedMessage);
  }

  function toggleFileTaskLink(file: Resource, targetTaskId: number) {
    const target = tasks.find((item) => item.id === targetTaskId);
    if (!target) return;
    const unlink = target.resources.some((item) => item.id === file.id);
    confirm.ask("file-link-" + file.id + "-" + targetTaskId, (unlink ? "Отвязать материал от задачи" : "Привязать материал к задаче") + " «" + target.title + "»?", () => setTasks((currentTasks) =>
      currentTasks.map((currentTask) => {
        if (currentTask.id !== targetTaskId) return currentTask;
        const alreadyLinked = currentTask.resources.some((item) => item.id === file.id);
        return {
          ...currentTask,
          resources: alreadyLinked
            ? currentTask.resources.filter((item) => item.id !== file.id)
            : [...currentTask.resources, file],
        };
      }),
    ));
  }
  function toggleSharedMaterialTaskLink(material: Resource, targetTaskId: number) {
    const target = tasks.find((item) => item.id === targetTaskId);
    if (!target) return;
    const unlink = target.resources.some((item) => item.id === material.id);
    confirm.ask("note-link-" + material.id + "-" + targetTaskId, (unlink ? "Отвязать материал от задачи" : "Привязать материал к задаче") + " «" + target.title + "»?", () => setTasks((currentTasks) => currentTasks.map((currentTask) => {
      if (currentTask.id !== targetTaskId) return currentTask;
      const alreadyLinked = currentTask.resources.some((item) => item.id === material.id);
      return {
        ...currentTask,
        resources: alreadyLinked
          ? currentTask.resources.filter((item) => item.id !== material.id)
          : [...currentTask.resources, { ...material }],
      };
    })));
  }

  function deleteSharedMaterial(material: Resource) {
    if (!setShared((current) => current.filter((item) => item.id !== material.id))) return;
    setTasks((currentTasks) => currentTasks.map((currentTask) => ({
      ...currentTask,
      resources: currentTask.resources.filter((item) => item.id !== material.id),
    })));
    setSharedTaskMenuId(null);
    if (resource?.id === material.id) {
      setResource(null);
      setModal(null);
    }
    notify(`Материал «${material.name}» удалён из общего содержания`);
  }

  function addTask(candidate: Task) {
    if(workspaceRole!=="owner")return "Только владелец может создавать задачи.";
    const assigned = [...new Set(candidate.assigned)].filter((id) => Object.prototype.hasOwnProperty.call(memberDirectory, id));
    if (!assigned.length) return "Выберите хотя бы одного участника рабочего пространства.";
    if (!candidate.title || !candidate.description || !candidate.deadline) return "Заполните название, описание и срок задачи.";
    setTasks((current) => [...current, { ...candidate, assigned }]);
    return "";
  }

  function deleteTask(target: Task) {
    setTasks((current) => current.filter((item) => item.id !== target.id));
    setDiagrams((current) => current.map((item) => item.taskIds.includes(target.id) ? { ...toggleDiagramLink(item, target.id), changes: recordChange(account, item.changes) } : item));
    setStatusOpen(false);
    notify("Задача удалена");
  }

  async function removeMember(id: number) {
    const person = memberDirectory[id];
    if (!person || person.role === "Владелец") return;
    if (tasks.some((item) => item.assigned.length === 1 && item.assigned.includes(id))) {
      notify("Сначала назначьте другого участника на задачи этого участника", true);
      return;
    }
    try { await api(base+"/members/"+memberIds.current.get(id),"DELETE");await loadMembers(); }catch(e){report(e);return;}
    setTasks((current) => current.map((item) => ({ ...item, assigned: item.assigned.filter((assignedId) => assignedId !== id) })));
    setAssigned((current) => current.filter((assignedId) => assignedId !== id));
    if (taskAssigneeFilter === String(id)) setTaskAssigneeFilter("Все участники");
    notify("Участник удалён");
  }

  function toggleAssignment(target: Task, id: number) {
    const removing = target.assigned.includes(id);
    if (removing && target.assigned.length === 1) {
      notify("В задаче должен остаться хотя бы один участник", true);
      return;
    }
    const action = removing ? "Снять назначение участника" : "Назначить участника";
    confirm.ask("assign-" + id, action + " «" + (id === 0 ? ownerName : memberDirectory[id].name) + "»?", () => {
    updateTask({ assigned: removing ? target.assigned.filter((item) => item !== id) : [...target.assigned, id] });
    notify(action + " в задаче «" + target.title + "»", false, "assignments");
    });
  }

  function toggleContentTaskSelection(targetTaskId: number) {
    setContentTaskIds((current) => current.includes(targetTaskId)
      ? current.filter((id) => id !== targetTaskId)
      : [...current, targetTaskId]);
  }
  async function download(r:Resource){try{const serverFile=files.find(f=>f.id===r.id);if(!serverFile?.serverId)throw new Error('Файл не найден');const url=await getFile(base+'/files/'+serverFile.serverId+'/download');const a=document.createElement('a');a.href=url;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){report(e);}}
  const total = files.reduce((a, f) => a + f.size, 0);
  // Репозиторий показывает общий набор материалов пространства, а не подменяет его при смене задачи.
  // Привязанные к выбранной задаче элементы подсвечиваются; остальные остаются видимыми.
  const allRepositoryResources = Array.from(new Map([...files, ...(task?.resources ?? []), ...shared].map((item) => [item.id, item])).values());
  const visible = allRepositoryResources.filter(
    (r) =>
      filter === "Все материалы" ||
      (filter === "Файлы" && !["NET", "NOTE", "IMG"].includes(r.type)) ||
      (filter === "Изображения" && r.type === "IMG") ||
      (filter === "Заметки" && r.type === "NOTE") ||
      (filter === "Схемы" && r.type === "NET"),
  );
  const filteredTasks = tasks.filter((item) => {
    const matchesCreated = (!createdFrom || (item.createdAt ?? "") >= createdFrom) && (!createdTo || (item.createdAt ?? "") <= createdTo);
    const matchesDeadline = (!deadlineFrom || item.deadline >= deadlineFrom) && (!deadlineTo || item.deadline <= deadlineTo);
    const matchesStatus = taskStatusFilter === "Все статусы" || item.status === taskStatusFilter;
    const matchesAssignee = taskAssigneeFilter === "Все участники" || item.assigned.includes(Number(taskAssigneeFilter));
    const matchesRole = taskRoleFilter === "Все роли" || item.assigned.some((index) => memberDirectory[index]?.role === taskRoleFilter);
    return matchesCreated && matchesDeadline && matchesStatus && matchesAssignee && matchesRole;
  });
  const toastMessage = toast && (
    <div className="toast" role="status">
      <Icon name="check" size={16} />
      {toast}
      <button aria-label="Закрыть уведомление" onClick={() => setToast("")}><Icon name="close" size={14} /></button>
    </div>
  );
  if (!tasksLoaded || !diagramsLoaded || !notesLoaded) return <div className="app-shell"><button onClick={onBack}>← Рабочие пространства</button><p>Загрузка данных сервера… При ошибке перезагрузите страницу.</p></div>;
  if (diagramId !== undefined) {
    return (
      <div className="diagram-page">
        <header className="diagram-page-breadcrumbs breadcrumbs">
          <button className="back-to-hub" onClick={() => onOpenDiagram()}>← {workspaceName}</button>
          <Icon name="chevron" size={13} />
          <strong>{cardDiagrams.find((item) => item.id === diagramId)?.title || "Сетевые схемы"}</strong>
          <button className="button diagram-notifications" onClick={onNotifications}>Уведомления{unread > 0 && " · " + unread}</button>
        </header>
        <NetworkEditor
          workspaceServerId={serverId}
          diagrams={cardDiagrams}
          setDiagrams={setDiagrams}
          activeDiagramId={diagramId}
          onSelectDiagram={(id, replace) => {
            setCardActiveDiagramId(id);
            onOpenDiagram(id, replace);
          }}
          onToggleTaskLink={toggleDiagramTaskLink}
          taskId={taskId}
          tasks={tasks}
          notify={(message) => notify(message, false, "diagrams")}
          canvasPreferences={preferences.canvas}
          account={account}
          profile={preferences.profile}
          shortcuts={preferences.accessibility.shortcuts}
        />
        {toastMessage}
      </div>
    );
  }
  return (
    <div className="app-shell tasks-shell">
      <aside className="sidebar">
        <button className="workspace-logo" title="Nodus Workspace" onClick={onBack}>
          <span>n</span>
          <i />
        </button>
        <div className="sidebar-nav">
          {(
            [
              { icon: "grid", name: "Задачи" },
              { icon: "shapes", name: "Сетевые схемы" },
              { icon: "folder", name: "Общее содержание" },
              { icon: "users", name: "Участники" },
            ] as { icon: IconName; name: string }[]
          ).map((n, i) => (
            <button
              key={n.name}
              title={n.name}
              aria-label={n.name}
              className={`nav-button ${i === 0 ? "active" : ""}`}
              onClick={() => {
                setMenu(false);
                if (i === 0) setTaskPickerOpen(true);
                else if (i === 1) openDiagram();
                else if (i === 2) {
                  setShowSharedContent(true);
                  requestAnimationFrame(() => document.getElementById("shared-content")?.scrollIntoView({
                    behavior: preferences.accessibility.reducedMotion ? "instant" : "smooth", block: "nearest",
                  }));
                }
                else document.getElementById("members")?.scrollIntoView({ behavior: preferences.accessibility.reducedMotion ? "instant" : "smooth", block: "center" });
              }}
            >
              <Icon name={n.icon} size={21} />
            </button>
          ))}
          <div className="nav-divider" />
          <div className="create-anchor">
            <button
              aria-label="Создать"
              aria-expanded={menu}
              className={`nav-button quick-add ${menu ? "is-open" : ""}`}
              onClick={() => setMenu(!menu)}
            >
              <Icon name={menu ? "close" : "plus"} size={22} />
            </button>
            {menu && (
              <div className="create-menu">
                <div className="create-menu-heading">
                  <span>СОЗДАТЬ В ПРОСТРАНСТВЕ</span>
                  <kbd>+</kbd>
                </div>
                {(
                  [
                    {
                      id: "task",
                      icon: "grid",
                      title: "Задача",
                      desc: "Новая задача и её репозиторий",
                    },
                    {
                      id: "rules",
                      icon: "shield",
                      title: "Правила",
                      desc: "Общие регламенты команды",
                    },
                    {
                      id: "content",
                      icon: "note",
                      title: "Содержание",
                      desc: "Материалы для всех участников",
                    },
                  ] as { id: string; icon: IconName; title: string; desc: string }[]
                ).map((item, i) => (
                  <button key={item.id} onClick={() => openModal(item.id)}>
                    <span className={`create-item-icon item-${i}`}>
                      <Icon name={item.icon} size={19} />
                    </span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.desc}</small>
                    </span>
                    <Icon name="chevron" size={13} />
                  </button>
                ))}
                <div className="create-menu-footer">
                  <Icon name="shield" size={12} />
                  Вы создаёте как владелец пространства
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="sidebar-bottom">
          <button className="nav-button" title="Помощь" onClick={() => openModal("help")}>
            <Icon name="help" size={20} />
          </button>
          <button
            className="profile-mini"
            title={ownerName + (workspaceRole === "owner" ? " · Владелец" : " · Участник")}
            onClick={onSettings}
          >
            {ownerName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}
            <span />
          </button>
          <button
            className="nav-button"
            title="Настройки пространства"
            onClick={onSettings}
          >
            <Icon name="settings" size={19} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <span className="workspace-mark">N</span>
            <button
              className="back-to-hub"
              onClick={onBack}
              aria-label="Вернуться к рабочим пространствам"
            >
              <span>←</span> Рабочие пространства
            </button>
            <Icon name="chevron" size={13} />
            <span>{workspaceName}</span>
            <Icon name="chevron" size={13} />
            <strong>Задачи</strong>

          </div>
          <div className="topbar-right">
            <span className="save-status">
              <i />
              Локальное сохранение
            </span>
            <span className="header-divider" />
            <span className="owner-label">
              <Icon name="shield" size={13} />
              Владелец
            </span>
            <button className="button" onClick={onNotifications}>Уведомления{unread > 0 && " · " + unread}</button>
            <button className="icon-button" title="Настройки" onClick={onSettings}>
              <Icon name="settings" />
            </button>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <div className="eyebrow">ВАШЕ КОМАНДНОЕ ПРОСТРАНСТВО</div>
              <h1>
                От задачи к результату<span>.</span>
              </h1>
              <p>Все материалы, решения и команда — в одном пространстве.</p>
              <ChangeDetails changes={workspaceChanges} profile={preferences.profile} />
            </div>
            <div className="heading-actions">
              <div style={{ position: "relative" }}>
                <button className="button" aria-haspopup="dialog" aria-expanded={taskPickerOpen} onClick={() => setTaskPickerOpen((open) => !open)}>
                  <Icon name="grid" size={14} />
                  Все задачи
                  <span className="task-total">{tasks.length.toString().padStart(2, "0")}</span>
                </button>
                {taskPickerOpen && (
              <div
                role="dialog"
                aria-label="Поиск и фильтрация задач"
                style={{
                  position: "absolute",
                  zIndex: 50,
                  top: "calc(100% + 8px)",
                  right: 0,
                  left: "auto",
                  width: "min(390px, calc(100vw - 40px))",
                  maxHeight: "min(72vh, 620px)",
                  overflowY: "auto",
                  padding: 6,
                  border: "1px solid color-mix(in srgb, var(--accent-fill) 22%, transparent)",
                  borderRadius: "calc(10px * var(--ui-radius))",
                  background: "var(--accent-surface)",
                  boxShadow: "0 14px 36px rgba(0,0,0,.38)",
                }}
              >
                <div style={{ padding: "8px 10px", color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))", letterSpacing: "0.09em", textTransform: "uppercase" }}>
                  Задачи рабочего пространства · {filteredTasks.length} из {tasks.length}
                </div>
                <div style={{ display: "grid", gap: 7, padding: "4px 8px 10px", borderBottom: "1px solid var(--ui-border)" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Создана с<input type="date" value={createdFrom} onChange={(event) => setCreatedFrom(event.target.value)} style={taskFilterInputStyle} /></label>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Создана по<input type="date" value={createdTo} onChange={(event) => setCreatedTo(event.target.value)} style={taskFilterInputStyle} /></label>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Срок с<input type="date" value={deadlineFrom} onChange={(event) => setDeadlineFrom(event.target.value)} style={taskFilterInputStyle} /></label>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Срок по<input type="date" value={deadlineTo} onChange={(event) => setDeadlineTo(event.target.value)} style={taskFilterInputStyle} /></label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Статус<select value={taskStatusFilter} onChange={(event) => setTaskStatusFilter(event.target.value)} style={taskFilterInputStyle}><option>Все статусы</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
                    <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Роль участника<select value={taskRoleFilter} onChange={(event) => setTaskRoleFilter(event.target.value)} style={taskFilterInputStyle}><option>Все роли</option>{Array.from(new Set(members.map((member) => member.role))).map((role) => <option key={role}>{role}</option>)}</select></label>
                  </div>
                  <label style={{ display: "grid", gap: 3, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>Назначенный участник<select value={taskAssigneeFilter} onChange={(event) => setTaskAssigneeFilter(event.target.value)} style={taskFilterInputStyle}><option>Все участники</option>{members.map((member) => <option key={member.id} value={String(member.id)}>{member.name}</option>)}</select></label>
                  <button type="button" onClick={() => { setCreatedFrom(""); setCreatedTo(""); setDeadlineFrom(""); setDeadlineTo(""); setTaskStatusFilter("Все статусы"); setTaskRoleFilter("Все роли"); setTaskAssigneeFilter("Все участники"); }} style={{ justifySelf: "start", border: 0, background: "transparent", color: "var(--accent-text)", fontSize: "calc(10px * var(--text-scale, 1))", cursor: "pointer", padding: "3px 0" }}>Сбросить фильтры</button>
                </div>
                {filteredTasks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTaskId(item.id);
                      setTaskPickerOpen(false);
                      setStatusOpen(false);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      width: "100%",
                      padding: "10px",
                      border: 0,
                      borderRadius: "calc(7px * var(--ui-radius))",
                      background: item.id === taskId ? "color-mix(in srgb, var(--accent-fill) 12%, transparent)" : "transparent",
                      color: item.id === taskId ? "var(--accent-text)" : "var(--ui-text)",
                      font: "inherit",
                      fontSize: "calc(13px * var(--text-scale, 1))",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.title}
                    </span>
                    <span style={{ flexShrink: 0, display: "grid", justifyItems: "end", gap: 2, color: "var(--ui-muted)", fontSize: "calc(10px * var(--text-scale, 1))" }}>
                      <span>Создана: {item.createdAt ? formatDate(item.createdAt, preferences.profile) : "—"}</span>
                      <span>Срок: {item.deadline ? formatDate(item.deadline, preferences.profile) : "не задан"} · {item.status}</span>
                    </span>
                  </button>
                ))}
                {filteredTasks.length === 0 && <div style={{ padding: 14, color: "var(--ui-muted)", fontSize: "calc(11px * var(--text-scale, 1))", textAlign: "center" }}>По заданным условиям задачи не найдены.</div>}
              </div>
            )}
              </div>
              <button className="button light" onClick={() => openModal("task")}>
                <Icon name="plus" size={15} />
                Новая задача
              </button>
            </div>
          </div>
          <div className="bento-grid">
            {task ? <section className="task-repository">
              <div className="repository-heading">
                <div className="repository-label">
                  <span className="repo-symbol">
                    <Icon name="folder" size={17} />
                  </span>
                  <span>РЕПОЗИТОРИЙ ЗАДАЧИ</span>
                </div>
                <div className="status-anchor">
                  <button
                    className="status-button"
                    style={{ "--task-status-color": statusColors[statuses.indexOf(task.status)] } as CSSProperties}
                    aria-expanded={statusOpen}
                    onClick={() => {
                      setStatusOpen(!statusOpen);
                      setMenu(false);
                    }}
                  >
                    <i style={{ background: statusColors[statuses.indexOf(task.status)] }} />
                    {task.status}
                    <Icon name="chevron" size={11} />
                  </button>
                  {statusOpen && (
                    <div className="status-menu">
                      <span>СТАТУС ЗАДАЧИ</span>
                      {statuses.map((s, i) => (
                        <button
                          key={s}
                          onClick={() => {
                            updateTask({ status: s });
                            setStatusOpen(false);
                            if (task.status !== s) notify("«" + task.title + "» · " + s, false, "statuses");
                          }}
                        >
                          <i style={{ background: statusColors[i] }} />
                          <span>
                            {s}
                            {s === "На проверке" && <small>Доступно всем участникам</small>}
                          </span>
                          {task.status === s && <Icon name="check" size={14} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="task-summary">
                <h2>{task.title}</h2>
                {confirm.here("task-delete", <button className="icon-button" aria-label="Удалить задачу" title="Удалить задачу" onClick={() => confirm.ask("task-delete", "Удалить задачу и снять её привязки?", () => deleteTask(task))}>
                  <Icon name="trash" size={15} />
                </button>)}
                <p>{task.description}</p>
                <ChangeDetails changes={task.changes} profile={preferences.profile} />
                <button className="button task-comments-button" onClick={() => openModal("comments")}>Комментарии ({task.comments?.length ?? 0})</button>
                <div className="task-metadata">
                  <span>
                    <Icon name="note" size={13} />
                    Срок:{" "}
                    <strong>
                      {formatDate(task.deadline, preferences.profile)}
                    </strong>
                  </span>
                  <i />
                  <span>
                    <span className="tiny-avatar purple">{ownerInitials}</span>{ownerName}{" "}
                    <small>автор</small>
                  </span>
                  <i />
                  <span className="task-assignees">
                    {task.assigned.map((i) => (
                      <span
                        key={i}
                        className={`tiny-avatar ${memberDirectory[i]?.color}`}
                        title={i === 0 ? ownerName : memberDirectory[i]?.name}
                      >
                        {i === 0 ? ownerInitials : memberDirectory[i]?.initials}
                      </span>
                    ))}
                    <small>{task.assigned.length} исполнителя</small>
                  </span>
                </div>
              </div>
              <div className="repository-toolbar">
                <div className="resource-tabs">
                  {["Все материалы", "Файлы", "Изображения", "Заметки", "Схемы"].map((f) => (
                    <button
                      key={f}
                      className={filter === f ? "active" : ""}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                      {f === "Все материалы" && <span>{allRepositoryResources.length}</span>}
                    </button>
                  ))}
                </div>
                <div className="repository-actions">
                  <button className="button note-create-button" onClick={() => openModal("content", task.id)}>
                    <Icon name="note" size={13} /> Новая заметка
                  </button>
                  <button className="button attach-button" onClick={() => repoInput.current?.click()}>
                    <Icon name="plus" size={13} /> Добавить файлы
                  </button>
                </div>
                <input
                  hidden
                  ref={repoInput}
                  aria-label="Файлы репозитория задачи"
                  type="file"
                  multiple
                  onChange={(e) => {
                    void upload(e.target.files, "repo");
                    e.target.value = "";
                  }}
                />
              </div>
              <div className="resources-grid">
                {visible.map((r) => {
                  const linkedToCurrentTask = task.resources.some((linked) => linked.id === r.id);
                  const linkedTaskNames = tasks.filter((item) => item.resources.some((linked) => linked.id === r.id)).map((item) => item.title);
                  return (
                  <button
                    key={r.id}
                    className={`resource-card resource-${r.type.toLowerCase()}`}
                    onClick={() => openResource(r)}
                    style={{ border: linkedToCurrentTask ? "1px solid var(--accent-border)" : "1px solid #3b3b43", background: linkedToCurrentTask ? "var(--accent-surface)" : "var(--surface-panel)", opacity: linkedToCurrentTask ? 1 : 0.72, boxShadow: linkedToCurrentTask ? "0 0 0 1px color-mix(in srgb, var(--accent-fill) 10%, transparent), 0 5px 18px rgba(0,0,0,.14)" : "none" }}
                  >
                    <div className="resource-preview">
                      {r.url && r.type === "IMG" ? (
                        <img src={r.url} alt={r.name} />
                      ) : r.type === "IMG" ? (
                        <div className="image-placeholder">
                          <Icon name="shapes" size={30} />
                          <span>Предпросмотр изображения</span>
                        </div>
                      ) : r.type === "NET" ? (
                        <MiniNetwork />
                      ) : r.type === "XLS" ? (
                        <div className="sheet-preview">
                          <div>
                            Оборудование<span>Кол-во</span>
                            <span>Статус</span>
                          </div>
                          <div>
                            Cisco ISR 4331<span>1</span>
                            <span>Подобрано</span>
                          </div>
                          <div>
                            Catalyst 9200<span>2</span>
                            <span>В работе</span>
                          </div>
                        </div>
                      ) : r.type === "NOTE" ? (
                        <div className="inline-note">
                          {(r.description ?? r.body ?? "Описание заметки").slice(0, 110)}
                        </div>
                      ) : (
                        <div className="pdf-preview">
                          <span>{r.type}</span>
                          <div>
                            <i />
                            <i />
                            <i />
                          </div>
                        </div>
                      )}
                      <span className="preview-type">
                        {r.type === "NET" ? "CISCO" : r.type === "NOTE" ? "ЗАМЕТКА" : r.type}
                      </span>
                    </div>
                    <div className="resource-caption">
                      <Icon name={resourceIcon(r.type)} size={13} />
                      <span>
                        <strong>{r.name}</strong>
                        <small>
                          {r.type === "NET" ? "Сетевая схема" : sizeLabel(r.size) + " · материал пространства"}
                        </small>
                        <small style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 4, color: linkedToCurrentTask ? "var(--accent-text)" : "var(--ui-muted)" }}>
                          <Icon name={linkedToCurrentTask ? "check" : "link"} size={10} />
                          {linkedToCurrentTask ? "Привязан к текущей задаче" : linkedTaskNames.length ? `Связан с другой задачей: ${linkedTaskNames.join(", ")}` : "Не привязан к задачам"}
                        </small>
                      </span>
                      <Icon name="chevron" size={12} />
                    </div>
                  </button>
                  );
                })}
                <button className="resource-add" onClick={() => repoInput.current?.click()}>
                  <span>
                    <Icon name="upload" size={18} />
                  </span>
                  <strong>Добавить материалы</strong>
                  <small>Файлы, таблицы, изображения · до 20 МБ</small>
                </button>
              </div>
              <div className="repository-footer">
                <span>
                  <Icon name="shield" size={11} />
                  Материалы доступны участникам задачи
                </span>
                <span>
                  <i className="green-dot" />
                  Рабочее пространство задачи
                </span>
              </div>
            </section> : (
              <section className="task-repository workspace-empty">
                <h2>В пространстве пока нет задач</h2>
                <p>Создайте задачу и выберите её участников.</p>
              </section>
            )}
            <aside className="task-side-panel">
              <section className="rules-panel">
                <div className="section-title">
                  <span className="title-icon">
                    <Icon name="shield" size={17} />
                  </span>
                  <h2>Правила пространства</h2>
                  <button
                    className="icon-button"
                    title="Редактировать правила"
                    onClick={() => openModal("rules")}
                  >
                    <Icon name="pen" size={14} />
                  </button>
                </div>
                <div className="pinned-label">
                  <span />
                  ЗАКРЕПЛЕНО ДЛЯ ВСЕХ
                </div>
                <p className="rules-intro">Единые правила. Слаженная работа.</p>
                <ol className="rules-list">
                  {rules
                    .split("\n")
                    .filter(Boolean)
                    .map((r, i) => (
                      <li key={i}>
                        <span>{(i + 1).toString().padStart(2, "0")}</span>
                        <p>{r}</p>
                      </li>
                    ))}
                </ol>
                <div className="rules-author">
                  <span className="tiny-avatar purple">{ownerInitials}</span>
                  <span>Добавлено владельцем пространства</span>
                  <Icon name="check" size={12} />
                </div>
              </section>
              <section className="task-members-panel" id="members">
                <div className="section-title">
                  <span className="title-icon">
                    <Icon name="users" size={17} />
                  </span>
                  <h2>Участники</h2>
                  <span className="count">{members.length.toString().padStart(2, "0")}</span>
                  <button
                    className="icon-button"
                    title="Добавить участника"
                    onClick={() => openModal("invite")}
                  >
                    <Icon name="plus" size={16} />
                  </button>
                </div>
                <p className="members-hint">
                  <span className="assigned-legend">
                    <Icon name="check" size={9} />
                  </span>
                  {task ? "Назначены на эту задачу · " + task.assigned.length : "Участники рабочего пространства"}
                </p>
                <div className="task-members-list">
                  {members.map(({ id: i, ...p }) => (
                    <div className={`member ${p.role === "Владелец" ? "active" : ""}`} key={i}>
                      <span className={`avatar ${p.color}`}>
                        {p.initials}
                        <i className={i === 3 ? "offline" : ""} />
                      </span>
                      <span className="member-info">
                        <strong>
                          {p.name}
                          
                        </strong>
                        <span>{p.role}</span>
                      </span>
                      {task && confirm.here("assign-" + i, <button
                        className={"assign-check " + (task.assigned.includes(i) ? "checked" : "")}
                        aria-label={(task.assigned.includes(i) ? "Снять назначение: " : "Назначить: ") + p.name}
                        aria-pressed={task.assigned.includes(i)}
                        onClick={() => toggleAssignment(task, i)}
                      >
                        {task.assigned.includes(i) && <Icon name="check" size={12} />}
                      </button>)}
                      {workspaceRole === "owner" && p.role !== "Владелец" && confirm.here("member-" + i, <button className="icon-button" aria-label={"Удалить участника " + p.name} onClick={() => confirm.ask("member-" + i, "Удалить участника и снять его назначения?", () => removeMember(i))}>
                        <Icon name="trash" size={13} />
                      </button>)}
                    </div>
                  ))}
                </div>
                <button className="invite-button" onClick={() => openModal("invite")}>
                  <Icon name="plus" size={14} />
                  Добавить по логину / email
                </button>
                <div className="panel-bottom">
                  <span>
                    <i className="green-dot" />
                    Приватное пространство
                  </span>
                  <span>OWNER VIEW</span>
                </div>
              </section>
            </aside>
            {showSharedContent && <section className="bottom-card shared-content" id="shared-content">
              <div className="section-title">
                <span className="title-icon">
                  <Icon name="note" size={17} />
                </span>
                <h2>Общее содержание</h2>
                <button
                  className="icon-button"
                  title="Новая заметка"
                  aria-label="Новая заметка"
                  onClick={() => openModal("content")}
                >
                  <Icon name="plus" size={16} />
                </button>
                <button className="icon-button" title="Скрыть общее содержание" aria-label="Скрыть общее содержание" onClick={() => setShowSharedContent(false)}>
                  <Icon name="close" size={14} />
                </button>
              </div>
              <p className="module-description">База знаний, доступная всей команде</p>
              <div className="shared-materials" style={{ display: "grid", gap: 8 }}>
                {shared.map((r) => {
                  const linkedTasks = tasks.filter((item) => item.resources.some((linked) => linked.id === r.id));
                  return (
                    <div key={r.id} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", alignItems: "center", gap: 6, padding: "7px 8px", border: linkedTasks.some((item) => item.id === taskId) ? "1px solid var(--accent-border)" : "1px solid #373740", borderRadius: "calc(7px * var(--ui-radius))", background: linkedTasks.some((item) => item.id === taskId) ? "var(--accent-surface)" : "var(--surface-input)", opacity: linkedTasks.some((item) => item.id === taskId) ? 1 : .72 }}>
                      <button type="button" onClick={() => openResource(r)} style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 9, padding: 0, border: 0, background: "transparent", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                        <span className={`material-icon file-${r.type.toLowerCase()}`}><Icon name={resourceIcon(r.type)} size={16} /></span>
                        <span style={{ minWidth: 0, display: "grid", gap: 2 }}>
                          <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</strong>
                          <small style={{ color: "light-dark(#4c525f, #92929d)" }}>{r.type === "NOTE" ? "Статья" : r.type} · от владельца</small>
                        </span>
                        <Icon name="chevron" size={12} />
                      </button>
                      <div style={{ position: "relative" }}>
                        <button type="button" className="icon-button" title="Привязать материал к задачам" aria-expanded={sharedTaskMenuId === r.id} onClick={(event) => toggleTaskLinkMenu("shared", r.id, event.currentTarget)}>
                          <Icon name="link" size={14} />
                        </button>
                        {sharedTaskMenuId === r.id && createPortal(
                          <div role="group" aria-label={`Задачи для материала ${r.name}`} style={{ position: "fixed", zIndex: 1000, top: taskLinkMenuPosition?.top ?? 12, left: taskLinkMenuPosition?.left ?? 12, width: taskLinkMenuPosition?.width ?? 360, maxWidth: "calc(100vw - 24px)", maxHeight: "min(60vh, 520px)", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", padding: 12, border: "1px solid var(--ui-border)", borderRadius: "calc(8px * var(--ui-radius))", background: "var(--surface-panel)", boxShadow: "0 12px 30px #0008" }}>
                            <strong style={{ display: "block", fontSize: "calc(11px * var(--text-scale, 1))", marginBottom: 7 }}>Привязать к задачам</strong>
                            {tasks.map((item) => (
                              <div key={item.id}><label style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0, width: "100%", boxSizing: "border-box", padding: "10px 6px", fontSize: "calc(12px * var(--text-scale, 1))", cursor: "pointer", borderBottom: "1px solid #373740" }}>
                                <input style={{ flex: "0 0 16px", width: 16, height: 16, marginTop: 1 }} type="checkbox" checked={item.resources.some((linked) => linked.id === r.id)} onChange={() => toggleSharedMaterialTaskLink(r, item.id)} />
                                <span style={{ minWidth: 0, display: "grid", gap: 3 }}><strong style={{ display: "block", color: "var(--accent-text)" }}>{item.title}</strong><small style={{ color: "var(--ui-muted)" }}>{item.status} · срок: {item.deadline || "не указан"}</small></span>
                              </label>{confirm.here("note-link-" + r.id + "-" + item.id)}</div>
                            ))}
                            <button type="button" className="button full" style={{ marginTop: 7 }} onClick={() => { setSharedTaskMenuId(null); setTaskLinkMenuPosition(null); }}>Готово</button>
                          </div>,
                          document.body
                        )}
                      </div>
                      {confirm.here("note-" + r.id, <button
                        type="button"
                        className="icon-button"
                        title="Удалить материал из общего содержания"
                        aria-label={`Удалить материал ${r.name}`}
                        onClick={() => confirm.ask("note-" + r.id, "Удалить материал и отвязать его от задач?", () => deleteSharedMaterial(r))}
                        style={{ color: "var(--muted-danger)", borderColor: "#704e4e" }}
                      >
                        <Icon name="trash" size={14} />
                      </button>)}
                      {linkedTasks.length > 0 ? (
                        <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {linkedTasks.map((item) => (
                            <span key={item.id} title={`Материал привязан к задаче: ${item.title}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(10px * var(--ui-radius))", padding: "2px 7px", fontSize: "calc(9px * var(--text-scale, 1))" }}>
                              <Icon name="link" size={9} /> {item.title}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <small style={{ gridColumn: "1 / -1", color: "light-dark(#5c6370, #85858e)", fontSize: "calc(9px * var(--text-scale, 1))" }}>Пока не привязано ни к одной задаче</small>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="module-bottom-note">
                <Icon name="users" size={11} />
                Видно всем участникам пространства
              </div>
            </section>}
            <section className="bottom-card network-module">
              <div className="section-title">
                <span className="title-icon">
                  <Icon name="grid" size={17} />
                </span>
                <h2>Сетевые схемы</h2>
                <span className="ai-chip">
                  <Icon name="spark" size={9} />
                  ML
                </span>
              </div>
              <div className="network-module-title">
                {cardEditingTitle && cardActiveDiagram ? (
                  <input
                    autoFocus
                    value={cardTitleDraft}
                    onChange={(event) => setCardTitleDraft(event.target.value)}
                    onBlur={(event) => { renameCardDiagram(event.currentTarget.value); setCardEditingTitle(false); }}
                    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setCardEditingTitle(false); }}
                    aria-label="Название сетевой схемы"
                    style={{ minWidth: 0, width: "70%", background: "light-dark(#f4f5f7, #19191e)", color: "light-dark(#272a31, #e8e8e8)", border: "1px solid var(--ui-control-border)", borderRadius: "calc(5px * var(--ui-radius))", padding: "5px 7px", font: "inherit" }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => scheduleCardDiagramOpen(cardActiveDiagram?.id ?? "")}
                    onDoubleClick={() => { if (cardDiagramClickTimer.current !== null) window.clearTimeout(cardDiagramClickTimer.current); if (cardActiveDiagram) { setCardTitleDraft(cardActiveDiagram.title); setCardEditingTitle(true); } }}
                    title={cardActiveDiagram ? "Открыть схему, двойной щелчок — переименовать" : "Открыть редактор схем"}
                    style={{ border: 0, padding: 0, background: "transparent", color: "light-dark(#4c525f, #bbbbc6)", font: "inherit", textAlign: "left", cursor: "pointer", minWidth: 0, maxWidth: "78%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {cardActiveDiagram?.title ?? "Сетевая инфраструктура"} {cardActiveDiagram && <span aria-hidden="true" style={{ color: "var(--ui-muted)" }}>✎</span>}
                  </button>
                )}
                <span>v.2.4</span>
              </div>
              <div style={{ display: "flex", gap: 7, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
                {confirm.here("create-diagram", <button
                  type="button"
                  onClick={() => confirm.ask("create-diagram", "Создать новую сетевую схему?", createCardDiagram)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(6px * var(--ui-radius))", padding: "6px 9px", fontSize: "calc(11px * var(--text-scale, 1))", cursor: "pointer" }}
                >
                  <Icon name="plus" size={12} /> Создать новую схему
                </button>)}
              </div>

              <div
                aria-label="Схемы этой задачи"
                style={{
                  display: "grid",
                  gap: 5,
                  marginTop: 10,
                  padding: "8px 9px",
                  border: "1px solid light-dark(#cbd0d8, #3d3d45)",
                  borderRadius: "calc(7px * var(--ui-radius))",
                  background: "light-dark(#ffffff, #202026)",
                  maxHeight: 245,
                  overflowY: "auto",
                  overflowX: "hidden",
                  overscrollBehavior: "contain",
                  scrollbarWidth: "thin",
                  scrollbarColor: "var(--ui-control-border) #202026",
                }}
              >
                <div style={{ color: "light-dark(#4c525f, #8f929b)", fontSize: "calc(9px * var(--text-scale, 1))", letterSpacing: ".08em", fontWeight: 700 }}>
                  ВСЕ СЕТЕВЫЕ СХЕМЫ · СВЯЗАННЫЕ С ЗАДАЧЕЙ ВЫДЕЛЕНЫ
                </div>
                {cardDiagrams.length ? cardDiagrams.map((diagram) => {
                  const linkedToCurrentTask = taskId !== undefined && diagram.taskIds.includes(taskId);
                  return (
                  <div
                    key={diagram.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 5,
                      minWidth: 0,
                      padding: "4px 5px",
                      borderRadius: "calc(6px * var(--ui-radius))",
                      border: linkedToCurrentTask ? "1px solid var(--accent-border)" : "1px solid transparent",
                      background: linkedToCurrentTask ? "var(--accent-surface)" : "transparent",
                      opacity: linkedToCurrentTask ? 1 : .65,
                    }}
                  >
                    {cardListEditingDiagramId === diagram.id ? (
                      <input
                        autoFocus
                        value={cardTitleDraft}
                        onChange={(event) => setCardTitleDraft(event.target.value)}
                        onBlur={(event) => { renameCardDiagram(event.currentTarget.value, diagram.id); setCardListEditingDiagramId(null); }}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                          if (event.key === "Escape") {
                            setCardListEditingDiagramId(null);
                          }
                        }}
                        aria-label={`Переименовать схему ${diagram.title || "Без названия"}`}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          width: "100%",
                          padding: "7px 8px",
                          border: "1px solid var(--accent-border)",
                          borderRadius: "calc(5px * var(--ui-radius))",
                          background: "light-dark(#f4f5f7, #19191e)",
                          color: "var(--accent-text)",
                          font: "inherit",
                          fontSize: "calc(11px * var(--text-scale, 1))",
                          outline: "none",
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => scheduleCardDiagramOpen(diagram.id)}
                        onDoubleClick={() => beginCardListRename(diagram)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flex: 1,
                          minWidth: 0,
                          padding: "7px 8px",
                          border: `1px solid ${diagram.id === cardActiveDiagram?.id ? "var(--accent-border)" : "transparent"}`,
                          borderRadius: "calc(5px * var(--ui-radius))",
                          background: diagram.id === cardActiveDiagram?.id ? "var(--accent-surface)" : "transparent",
                          color: diagram.id === cardActiveDiagram?.id ? "var(--accent-text)" : "var(--ui-text)",
                          textAlign: "left",
                          fontSize: "calc(11px * var(--text-scale, 1))",
                          cursor: "pointer",
                        }}
                        title="Нажмите один раз, чтобы открыть; два раза — чтобы переименовать"
                      >
                        <Icon name="folder" size={13} />
                        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                          {diagram.title || "Без названия"}
                        </span>
                        {diagram.id === cardActiveDiagram?.id && <Icon name="check" size={13} />}
                      </button>
                    )}
                    <div style={{ position: "relative", flex: "0 0 auto" }}>
                      <button
                        type="button"
                        onClick={(event) => toggleTaskLinkMenu("diagram", diagram.id, event.currentTarget)}
                        aria-label={`Выбрать задачи для схемы ${diagram.title || "Без названия"}`}
                        title="Привязать схему к задачам"
                        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(5px * var(--ui-radius))", padding: "7px 8px", cursor: "pointer" }}
                      >
                        <Icon name="link" size={12} />
                      </button>
                      {diagramTaskMenuId === diagram.id && createPortal(
                        <div
                          role="group"
                          aria-label={`Задачи для схемы ${diagram.title}`}
                          style={{
                            position: "fixed",
                            zIndex: 1000,
                            top: taskLinkMenuPosition?.top ?? 12,
                            left: taskLinkMenuPosition?.left ?? 12,
                            width: taskLinkMenuPosition?.width ?? 360,
                            maxWidth: "calc(100vw - 24px)",
                            maxHeight: "min(60vh, 520px)",
                            overflowX: "hidden",
                            overflowY: "auto",
                            overscrollBehavior: "contain",
                            padding: 10,
                            border: "1px solid var(--ui-border)",
                            borderRadius: "calc(8px * var(--ui-radius))",
                            background: "var(--surface-panel)",
                            boxShadow: "0 12px 30px #0008",
                          }}
                        >
                          <strong style={{ display: "block", fontSize: "calc(11px * var(--text-scale, 1))", marginBottom: 8 }}>
                            Привязать схему к задачам
                          </strong>
                          {tasks.map((item) => (
                            <div key={item.id}><label
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "9px 5px",
                                borderBottom: "1px solid #373740",
                                fontSize: "calc(11px * var(--text-scale, 1))",
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={diagram.taskIds.includes(item.id)}
                                onChange={() => confirm.ask("diagram-link-" + diagram.id + "-" + item.id, diagram.taskIds.includes(item.id) ? "Отвязать схему от задачи?" : "Привязать схему к задаче?", () => toggleDiagramTaskLink(diagram.id, item.id))}
                              />
                              <span style={{ minWidth: 0, display: "grid", gap: 3 }}>
                                <strong style={{ color: "var(--accent-text)" }}>{item.title}</strong>
                                <small style={{ color: "var(--ui-muted)" }}>{item.status} · срок: {item.deadline || "не указан"}</small>
                              </span>
                            </label>{confirm.here("diagram-link-" + diagram.id + "-" + item.id)}</div>
                          ))}
                          <button
                            type="button"
                            className="button full"
                            style={{ marginTop: 8 }}
                            onClick={() => { setDiagramTaskMenuId(null); setTaskLinkMenuPosition(null); }}
                          >
                            Готово
                          </button>
                        </div>,
                        document.body
                      )}
                    </div>
                    {linkedToCurrentTask && confirm.here("diagram-unlink-" + diagram.id, <button
                      type="button"
                      onClick={() => { if (taskId !== undefined) confirm.ask("diagram-unlink-" + diagram.id, "Отвязать схему от текущей задачи?", () => toggleDiagramTaskLink(diagram.id, taskId)); }}
                      aria-label={`Убрать схему ${diagram.title || "Без названия"} из задачи`}
                      title="Убрать схему из текущей задачи"
                      style={{
                        flex: "0 0 auto",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "1px solid #704e4e",
                        background: "light-dark(#ffffff, #302729)",
                        color: "var(--muted-danger)",
                        borderRadius: "calc(5px * var(--ui-radius))",
                        padding: "7px 9px",
                        cursor: "pointer",
                      }}
                    >
                      <Icon name="trash" size={12} />
                    </button>)}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, width: "100%", padding: "0 3px 4px" }}>
                      {tasks.filter((item) => diagram.taskIds.includes(item.id)).map((item) => (
                        <span key={item.id} title={`Схема привязана к задаче: ${item.title}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(10px * var(--ui-radius))", padding: "2px 7px", fontSize: "calc(9px * var(--text-scale, 1))" }}>
                          <Icon name="link" size={9} /> {item.title}
                        </span>
                      ))}
                    </div>
                  </div>
                  );
                }) : (
                  <span style={{ color: "light-dark(#5c6370, #85858e)", fontSize: "calc(11px * var(--text-scale, 1))", padding: "5px 2px" }}>
                    В рабочем пространстве пока нет схем
                  </span>
                )}
              </div>
              <div className="network-module-meta">
                <span>
                  <i className="green-dot" />{cardActiveDiagram ? `${cardActiveDiagram.nodes.length} объектов · ${cardActiveDiagram.connections.length} соединения` : "Схемы ещё не созданы"}
                </span>
                <span>CISCO LIBRARY</span>
              </div>
            </section>
            <section className="bottom-card files-card" id="files"
              onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
              onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); void upload(event.dataTransfer.files, "shared"); } }}>
              <div className="section-title">
                <span className="title-icon">
                  <Icon name="folder" size={17} />
                </span>
                <h2>Общее хранилище</h2>
                <span className="small-tag">S3</span>
              </div>
              <div className="file-list">
                {files.map((f) => {
                  const linkedTasks = tasks.filter((item) => item.resources.some((linked) => linked.id === f.id));
                  return (
                  <div className="file-row" key={f.id} style={{ border: linkedTasks.some((item) => item.id === taskId) ? "1px solid var(--accent-border)" : "1px solid transparent", background: linkedTasks.some((item) => item.id === taskId) ? "var(--accent-surface)" : "transparent", borderRadius: "calc(8px * var(--ui-radius))", opacity: linkedTasks.some((item) => item.id === taskId) ? 1 : .68 }}>
                    <button
                      className={`file-icon file-${f.type.toLowerCase()}`}
                      onClick={() => openResource(f)}
                    >
                      {f.type === "IMG" ? "PNG" : f.type}
                    </button>
                    <div className="file-info">
                      <strong>{f.name}</strong>
                      <span>{sizeLabel(f.size)}</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4, maxWidth: "100%" }}>
                        {linkedTasks.length > 0 ? linkedTasks.map((item) => (
                          <span
                            key={item.id}
                            title={`Файл привязан к задаче: ${item.title}`}
                            style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid var(--accent-border)", background: "var(--accent-surface)", color: "var(--accent-text)", borderRadius: "calc(10px * var(--ui-radius))", padding: "2px 7px", fontSize: "calc(9px * var(--text-scale, 1))", lineHeight: 1.35, whiteSpace: "normal" }}
                          >
                            <Icon name="link" size={9} /> {item.title}
                          </span>
                        )) : (
                          <small style={{ color: "light-dark(#5c6370, #85858e)", fontSize: "calc(9px * var(--text-scale, 1))" }}>Не привязано к задачам</small>
                        )}
                      </div>
                    </div>
                    <button
                      className="icon-button"
                      title={`Скачать ${f.name}`}
                      onClick={() => download(f)}
                    >
                      <Icon name="download" size={14} />
                    </button>
                    <div style={{ position: "relative" }}>
                      <button
                        className="icon-button"
                        title={linkedTasks.length ? `Привязан к задачам: ${linkedTasks.map((item) => item.title).join(", ")}` : "Связать файл с задачами"}
                        aria-expanded={fileTaskMenuId === f.id}
                        onClick={(event) => toggleTaskLinkMenu("file", f.id, event.currentTarget)}
                      >
                        <Icon name="link" size={14} />
                      </button>
                      {fileTaskMenuId === f.id && (
                        <div
                          role="group"
                          aria-label={`Задачи для файла ${f.name}`}
                          style={{
                            position: "fixed",
                            zIndex: 1000,
                            top: taskLinkMenuPosition?.top ?? 12,
                            left: taskLinkMenuPosition?.left ?? 12,
                            width: taskLinkMenuPosition?.width ?? 360,
                            maxWidth: "calc(100vw - 24px)",
                            maxHeight: "min(60vh, 520px)",
                            overflowX: "hidden",
                            overflowY: "auto",
                            overscrollBehavior: "contain",
                            padding: 10,
                            border: "1px solid var(--ui-border)",
                            borderRadius: "calc(8px * var(--ui-radius))",
                            background: "var(--surface-panel)",
                            boxShadow: "0 12px 30px #0008",
                          }}
                        >
                          <strong style={{ display: "block", fontSize: "calc(11px * var(--text-scale, 1))", marginBottom: 8 }}>
                            Привязать к задачам
                          </strong>
                          {tasks.map((t) => (
                            <div key={t.id}><label
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "9px 5px",
                                borderBottom: "1px solid #373740",
                                fontSize: "calc(11px * var(--text-scale, 1))",
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={t.resources.some((item) => item.id === f.id)}
                                onChange={() => toggleFileTaskLink(f, t.id)}
                              />
                              <span style={{ minWidth: 0, display: "grid", gap: 3 }}><strong style={{ color: "var(--accent-text)" }}>{t.title}</strong><small style={{ color: "var(--ui-muted)" }}>{t.status} · срок: {t.deadline || "не указан"}</small></span>
                            </label>{confirm.here("file-link-" + f.id + "-" + t.id)}</div>
                          ))}
                          <button
                            type="button"
                            className="button full"
                            style={{ marginTop: 8 }}
                            onClick={() => { setFileTaskMenuId(null); setTaskLinkMenuPosition(null); }}
                          >
                            Готово
                          </button>
                        </div>
                      )}
                    </div>
                    {confirm.here("file-" + f.id, <button
                      className="icon-button delete"
                      title={`Удалить ${f.name} из общего хранилища`}
                      onClick={() => {
                        const linked = tasks.some((t) => t.resources.some((item) => item.id === f.id));
                        if (linked) {
                          notify("Сначала снимите привязку файла ко всем задачам", true);
                          return;
                        }
                        confirm.ask("file-" + f.id, "Удалить файл из общего хранилища?", async () => {
                          try{await api(base+"/files/"+f.serverId,"DELETE");}catch(e){report(e);return;}
                          setFiles((currentFiles) => currentFiles.filter((item) => item.id !== f.id));
                          notify("Файл удалён");
                        });
                      }}
                    >
                      <Icon name="trash" size={13} />
                    </button>)}
                  </div>
                  );
                })}
              </div>
              <div className="storage-label">
                <span>
                  {sizeLabel(total)} <span>из 100 МБ</span>
                </span>
                <span>{(total / 1048576).toFixed(1)}%</span>
              </div>
              <div className="progress-track">
                <i style={{ width: `${Math.min(100, total / 1048576)}%` }} />
              </div>
              <input
                ref={sharedInput}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  void upload(e.target.files, "shared");
                  e.target.value = "";
                }}
              />
              <button
                className="button full upload-button"
                onClick={() => sharedInput.current?.click()}
              >
                <Icon name="upload" size={14} />
                Загрузить файл<span>до 20 МБ</span>
              </button>
            </section>
          </div>
          <footer className="page-footer">
            <span>
              NODUS <i>/</i> Пространство для связанных идей
            </span>
            <span>
              <Icon name="shield" size={10} />
              Режим владельца<i>·</i>
              <button onClick={() => openModal("help")}>Помощь и поддержка ↗</button>
            </span>
          </footer>
        </main>
      </div>
      {toastMessage}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-heading">
              <div>
                <span className="eyebrow">{workspaceName.toUpperCase()} / ВЛАДЕЛЕЦ</span>
                <h2 id="dialog-title">
                  {
                    (
                      {
                        task: "Новая задача",
                        comments: "Комментарии к задаче",

                        rules: "Правила пространства",
                        content: "Новая заметка",
                        invite: "Пригласить участника",
                        resource: resource?.name || "Материал",
                        help: "Ваше рабочее пространство",


                      } as Record<string, string>
                    )[modal]
                  }
                </h2>
              </div>
              <button
                className="icon-button"
                aria-label="Закрыть окно"
                onClick={() => setModal(null)}
              >
                <Icon name="close" />
              </button>
            </div>
            {modal === "task" ? (
              <form
                className="task-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  function createTask() {
                  const id = newNumericId();
                  const error = addTask({
                    id,
                    title: title.trim(),
                    description: body.trim(),
                    deadline,
                    assigned,
                    status: "Не выполнено",
                    createdAt: new Date().toISOString().slice(0, 10),
                    resources: files.filter((file) => selectedFileIds.includes(file.id)),
                  });
                  if (error) {
                    setTaskError(error);
                    return;
                  }

                  setTaskId(id);
                  setFilter("Все материалы");
                  setFileTaskMenuId(null);
                  setModal(null);
                  notify("Создана задача «" + title.trim() + "»", false, "workspace");
                  notify("Назначены участники задачи «" + title.trim() + "»", false, "assignments");
                  publishMention(body, title.trim());
                  }
                  if (preferences.workspace.confirmTaskCreation) confirm.ask("task-create", "Создать задачу с выбранными участниками?", createTask);
                  else createTask();
                }}
              >
                <p>Соберите команду, задайте сроки и добавьте контекст.</p>
                <label>
                  <span>01</span>Название
                  <input
                    required
                    autoFocus={preferences.workspace.autofocus}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Что нужно сделать?"
                    maxLength={100}
                  />
                </label>
                <label>
                  <span>02</span>Содержание
                  <textarea
                    required
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Опишите задачу и ожидаемый результат…"
                    rows={3}
                  />
                </label>
                <label>
                  <span>03</span>Сроки
                  <input
                    required
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                  />
                </label>
                <fieldset aria-describedby={!assigned.length ? "assignee-help" : undefined}>
                  <legend>
                    <span>04</span>Назначенные участники · обязательно
                  </legend>
                  <div className="assignee-options">
                    {members.map(({ id: i, ...p }) => (
                      <label key={p.name}>
                        <input
                          type="checkbox"
                          checked={assigned.includes(i)}
                          onChange={() =>
                            setAssigned(
                              assigned.includes(i)
                                ? assigned.filter((n) => n !== i)
                                : [...assigned, i],
                            )
                          }
                        />
                        <span className={`tiny-avatar ${p.color}`}>{p.initials}</span>
                        {p.name}
                      </label>
                    ))}
                  </div>
                  {!assigned.length && <p id="assignee-help" className="hub-form-error">Выберите хотя бы одного участника.</p>}
                </fieldset>
                {taskError && <p role="alert" className="hub-form-error">{taskError}</p>}
                <fieldset>
                  <legend>
                    <span>05</span>Материалы из общего хранилища
                  </legend>
                  <p style={{ margin: "6px 0 10px", color: "light-dark(#4c525f, #92929d)", fontSize: "calc(11px * var(--text-scale, 1))" }}>
                    Выберите существующие файлы этого рабочего пространства. Новые файлы с компьютера здесь не загружаются.
                  </p>
                  {files.length === 0 ? (
                    <p className="modal-notice">В общем хранилище пока нет файлов.</p>
                  ) : (
                    <div className="assignee-options">
                      {files.map((file) => (
                        <label key={file.id}>
                          <input
                            type="checkbox"
                            checked={selectedFileIds.includes(file.id)}
                            onChange={() =>
                              setSelectedFileIds((currentIds) =>
                                currentIds.includes(file.id)
                                  ? currentIds.filter((id) => id !== file.id)
                                  : [...currentIds, file.id],
                              )
                            }
                          />
                          <span className={`tiny-avatar ${file.type === "PDF" ? "rose" : file.type === "XLS" ? "blue" : "sand"}`}>
                            {file.type}
                          </span>
                          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{file.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <p style={{ marginTop: 8, color: "light-dark(#4c525f, #92929d)", fontSize: "calc(10px * var(--text-scale, 1))" }}>
                    Выбрано файлов: {selectedFileIds.length}
                  </p>
                </fieldset>
                <div className="form-footer">
                  <span>
                    <Icon name="folder" size={13} />
                    Репозиторий создастся автоматически
                  </span>
                  {confirm.here("task-create", <button type="submit" className="button light" disabled={assigned.length === 0}>
                    <Icon name="plus" size={14} />
                    Создать задачу
                  </button>)}
                </div>
              </form>
            ) : modal === "comments" && task ? (
              <div className="task-comments">
                <h3>{task.title}</h3>
                {task.comments?.length ? <ul>{task.comments.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.author}</strong>
                    <time dateTime={new Date(entry.at).toISOString()}>{formatTimestamp(entry.at, preferences.profile)}</time>
                    <p>{entry.text}</p>
                    {confirm.here("comment-" + entry.id, <button className="button" onClick={() => confirm.ask("comment-" + entry.id, "Удалить этот комментарий?", () => {
                      updateTask({ comments: task.comments?.filter((item) => item.id !== entry.id) });
                      notify("Удалён комментарий к задаче «" + task.title + "»", false, "comments");
                    })}>Удалить комментарий</button>)}
                  </li>
                ))}</ul> : <p>Комментариев пока нет.</p>}
                <form onSubmit={(event) => {
                  event.preventDefault();
                  addComment(task);
                }}>
                  <label>Комментарий
                    <textarea value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} rows={3} maxLength={1000} required />
                  </label>
                  <button className="button light" disabled={!commentDraft.trim()}>Добавить комментарий</button>
                </form>
              </div>
            ) : modal === "rules" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const before = rules.split("\n").filter(Boolean);
                  const after = new Set(draftRules.split("\n").filter(Boolean));
                  async function saveRules() {
                    try{await api(base,"PATCH",{rules:draftRules});}catch(e){report(e);return;}
                    setRules(draftRules);
                    setModal(null);
                    notify("Правила обновлены для пространства");
                  }
                  if (before.some((rule) => !after.has(rule))) confirm.ask("rules", "Применить изменения в общих правилах?", saveRules);
                  else saveRules();
                }}
              >
                <p>Каждое правило — с новой строки. Видно всем участникам.</p>
                <textarea
                  rows={8}
                  required
                  value={draftRules}
                  onChange={(e) => setDraftRules(e.target.value)}
                />
                {confirm.here("rules", <button className="button light full">Сохранить правила</button>)}
              </form>
            ) : modal === "content" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!title.trim()) return;
                  if (new Blob([body]).size > 256 * 1024) { showFeedback("Заметка должна занимать до 256 КБ."); return; }
                  const noteId=crypto.randomUUID();
                  const newMaterial: Resource = {
                    id: numericId(noteId), serverId:noteId,
                    name: title.trim(),
                    type: "NOTE",
                    size: new Blob([body]).size,
                    description: body,
                    changes: recordChange(account, undefined, true),
                  };
                  if (!setShared((current) => [...current, newMaterial])) return;
                  setShowSharedContent(true);
                  if (contentTaskIds.length) {
                    setTasks((currentTasks) => currentTasks.map((item) => contentTaskIds.includes(item.id)
                      ? { ...item, resources: item.resources.some((linked) => linked.id === newMaterial.id) ? item.resources : [...item.resources, { ...newMaterial }] }
                      : item));
                  }
                  setModal(null);
                  if (taskId !== undefined && contentTaskIds.includes(taskId)) setFilter("Заметки");
                  notify(contentTaskIds.length
                    ? `Материал добавлен и привязан к задачам: ${contentTaskIds.map((id) => tasks.find((item) => item.id === id)?.title ?? "задача").join(", ")}`
                    : "Материал добавлен в общее содержание");
                }}
              >
                <label>
                  Название
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Название заметки"
                    autoFocus
                  />
                </label>
                <label>
                  Содержание
                  <textarea
                    required
                    rows={6}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Инструкции, ссылки, полезные материалы…"
                  />
                </label>
                <details className="note-task-links"><summary>Привязать к задачам</summary><fieldset style={{ margin: "12px 0", padding: 12, border: "1px solid var(--ui-border)", borderRadius: "calc(8px * var(--ui-radius))", maxHeight: 320, overflow: "auto", overscrollBehavior: "contain" }}>
                  <legend style={{ padding: "0 5px", color: "light-dark(#272a31, #c5c5cc)", fontSize: "calc(12px * var(--text-scale, 1))" }}>Привязать материал к задачам</legend>
                  {tasks.map((item) => (
                    <label key={item.id} style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, width: "100%", maxWidth: "100%", boxSizing: "border-box", padding: "9px 4px", fontSize: "calc(12px * var(--text-scale, 1))", cursor: "pointer", borderBottom: "1px solid #373740" }}>
                      <input style={{ flex: "0 0 16px", width: 16, height: 16 }} type="checkbox" checked={contentTaskIds.includes(item.id)} onChange={() => toggleContentTaskSelection(item.id)} />
                      <span><strong style={{ color: "var(--accent-text)" }}>{item.title}</strong></span>
                    </label>
                  ))}
                </fieldset></details>
                <button className="button light full">Сохранить заметку</button>
              </form>
            ) : modal === "invite" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = invite.trim();
                  if (!name) return;
                  if (members.some((member) => member.name.toLowerCase() === name.toLowerCase())) {
                    notify("Этот участник уже есть в пространстве", true);
                    return;
                  }
                  confirm.ask("invite", "Добавить участника «" + name + "»?", () => {
                  void (async()=>{try{await api(base+'/members','POST',{identifier:name});await loadMembers();setInvite('');setModal(null);notify('Участник добавлен');}catch(e){report(e);}})();
                  });
                }}
              >
                <p>Участника можно назначить на задачу после добавления.</p>
                <input
                  required
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  aria-label="Логин или email участника"
                  placeholder="Логин или email"
                  autoFocus
                />
                <div className="modal-notice">
                  Добавляется существующий зарегистрированный пользователь.
                </div>
                {confirm.here("invite", <button className="button light full">Добавить участника</button>)}
              </form>
            ) : modal === "resource" && resource ? (
              <>
                {resource.type === "NOTE" ? (
                  <>
                    <ChangeDetails changes={resource.changes} profile={preferences.profile} />
                    <input aria-label="Название заметки" value={title} onChange={(e) => setTitle(e.target.value)} />
                    <label>Описание заметки<textarea aria-label="Описание заметки" autoFocus rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></label>
                    <button
                      className="button light full"
                      onClick={() => {
                        if (!title.trim()) return;
                        if (new Blob([body]).size > 256 * 1024) { showFeedback("Заметка должна занимать до 256 КБ."); return; }
                        const patch = (r: Resource) => r.id === resource.id
                          ? { ...r, name: title.trim(), description: body, body: undefined, size: new Blob([body]).size, changes: recordChange(account, r.changes) }
                          : r;
                        if (!setShared((current) => current.map(patch))) return;
                        setTasks((currentTasks) => currentTasks.map((item) => ({
                          ...item,
                          resources: item.resources.map(patch),
                        })));
                        setModal(null);
                        notify("Заметка сохранена");
                      }}
                    >
                      Сохранить заметку
                    </button>
                  </>
                ) : resource.type === "IMG" ? (
                  <div className="large-resource-preview">
                    {resource.url ? (
                      <img src={resource.url} alt={resource.name} />
                    ) : (
                      <div className="image-placeholder">
                        <Icon name="shapes" size={30} />
                        <span>Предпросмотр изображения</span>
                      </div>
                    )}
                  </div>
                ) : resource.type === "XLS" && !resource.url ? (
                  <div className="demo-table">
                    <p>Спецификация оборудования</p>
                    <table>
                      <thead>
                        <tr>
                          <th>Оборудование</th>
                          <th>Кол-во</th>
                          <th>Статус</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Cisco ISR 4331</td>
                          <td>1</td>
                          <td>Подобрано</td>
                        </tr>
                        <tr>
                          <td>Catalyst 9200</td>
                          <td>2</td>
                          <td>В работе</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="resource-detail">
                    <Icon name={resourceIcon(resource.type)} size={45} />
                    <p>
                      {resource.name} · {sizeLabel(resource.size)}
                    </p>
                    <div className="modal-notice">
                      {resource.url
                        ? "Файл доступен для скачивания."
                        : "Демонстрационный материал. Загрузите собственный файл, чтобы работать с его содержимым."}
                    </div>
                  </div>
                )}
                {resource.type !== "NOTE" && resource.url && (
                  <button className="button light full" onClick={() => download(resource)}>
                    <Icon name="download" size={15} />
                    Скачать файл
                  </button>
                )}
              </>
            ) : (
              <>
                <p>
                  Создавайте задачи, прикрепляйте материалы и назначайте исполнителей. Статус «На проверке» доступен участникам.
                </p>
                <div className="modal-notice">
                  Данные пространства сохраняются в этом браузере. Загруженные файлы доступны в текущей сессии.
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
