import { api, numericId, report, hasSession, setToken, sessionEpoch } from "./api";
import { useCallback, useEffect, useState } from "react";
import { Icon, type IconName } from "./Icons";
import AuthPage from "./AuthPage";
import TaskWorkspace, { type WorkspaceMember } from "./TaskWorkspace";
import Settings, { useAppearance } from "./Settings";
import { ChangeDetails, recordChange, type Account, type ChangeMetadata } from "./activity";
import AdvancedSettings from "./AdvancedSettings";
import NotificationCenter, { useNotifications } from "./notifications";
import { formatDate, normalizePreferences, preferencesKey as globalKey, type Preferences } from "./preferences";
import { readLocal, useLocalState, writeLocal } from "./localState";
import { readRoute, workspacePath } from "./routes";

type Space = {
  serverId?: string;
  role?: string;
  id: number;
  name: string;
  description: string;
  icon: IconName;
  tone: string;
  updated: string;
  createdAt: string;
  retentionDays: number;
  taskTitles: string[];
  memberIds: number[];
  changes?: ChangeMetadata;
};
const getExpiryDate = (createdAt: string, retentionDays: number) => {
  if (!retentionDays) return null;
  const date = new Date(`${createdAt}T12:00:00`);
  date.setDate(date.getDate() + retentionDays);
  return date;
};
type Profile = { id: string; username: string; email: string };

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checking, setChecking] = useState(hasSession);
  const [offline, setOffline] = useState(false);
  const [appearance] = useState(() => normalizePreferences(readLocal(globalKey, null)));
  useAppearance(appearance);

  useEffect(() => {
    const endSession = () => {
      setProfile(null);
      setChecking(false);
      setOffline(false);
    };
    window.addEventListener("nodus-session-ended", endSession);
    return () => window.removeEventListener("nodus-session-ended", endSession);
  }, []);

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const epoch = sessionEpoch();
    api<Profile>("/profile", "GET", undefined, controller.signal)
      .then(user => {
        if (controller.signal.aborted || epoch !== sessionEpoch()) return;
        setProfile(user);
        setChecking(false);
      })
      .catch(() => {
        if (controller.signal.aborted || epoch !== sessionEpoch()) return;
        setChecking(false);
        setOffline(true);
      });
    return () => controller.abort();
  }, [checking]);

  if (checking) return <main role="status">Открываем NODUS…</main>;
  if (offline) return <main role="alert">Не удалось подключиться к NODUS. <button onClick={() => {
    setOffline(false);
    setChecking(true);
  }}>Повторить</button></main>;
  if (!profile) return <AuthPage onLogin={() => setChecking(true)} />;
  return <Dashboard key={profile.id} user={profile} onExit={() => setProfile(null)} />;
}

function Dashboard({user, onExit}: {user: Profile; onExit: () => void}) {
  const login = user.email;
  const preferencesKey = globalKey + ":" + user.id;
  function accountPreferences(raw: unknown) {
    const saved = normalizePreferences(raw ?? readLocal(globalKey, null));
    if (!raw && saved.profile.email.toLowerCase() !== login.toLowerCase()) {
      saved.profile = normalizePreferences(null).profile;
    }
    if (!raw && saved.profile.name === "Александр Морозов") saved.profile.name = "";
    saved.profile.name ||= user.username;
    saved.profile.email ||= login;
    return saved;
  }
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [route, setRoute] = useState(readRoute);
  const active = spaces.some((space) => space.id === route.workspaceId) ? route.workspaceId : null;

  const [visited, setVisited] = useLocalState<number[]>("nodus-recent-workspaces", []);
  const [mounted, setMounted] = useState<number[]>(() => route.workspaceId === null ? [] : [route.workspaceId]);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [memberDirectories, setMemberDirectories] = useState<Record<number, Record<number, WorkspaceMember>>>({});
  const [section, setSection] = useState("spaces");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(false);
  const [sort, setSort] = useState(false);
  const [modal, setModal] = useState<"create" | "retention" | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [preferences, setPreferences] = useState(() => accountPreferences(readLocal<unknown>(preferencesKey, null)));
  const [syncStatus, setSyncStatus] = useState("");
  const [draftReset, setDraftReset] = useState(0);
  const notifications = useNotifications(preferences.notifications, true, login);
  const owner = preferences.profile.name || user.username;
  const account: Account = { name: owner, login: login || preferences.profile.handle || undefined };
  const localDate = (value: string) => formatDate(value, preferences.profile);
  const ownerInitials = owner.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== preferencesKey && event.key !== null) return;
      setPreferences(accountPreferences(readLocal<unknown>(preferencesKey, null)));
      setSyncStatus("Получены настройки из другой вкладки.");
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function savePreferences(next: Preferences, base: Preferences) {
    try {
      const raw = localStorage.getItem(preferencesKey);
      let current: unknown = null;
      try { current = raw ? JSON.parse(raw) : null; } catch { /* Recover malformed stored JSON. */ }
      const stored = accountPreferences(current);
      const groups = ["profile", "notifications", "workspace", "canvas", "accessibility", "appearance"] as const;
      const changed = groups.filter((key) => JSON.stringify(base[key]) !== JSON.stringify(next[key]));
      if (changed.some((key) => JSON.stringify(stored[key]) !== JSON.stringify(base[key]))) {
        setPreferences(stored);
        setSyncStatus("Настройки изменились в другой вкладке. Сбросьте черновик и внесите изменения заново.");
        return false;
      }
      const merged = normalizePreferences({ ...stored, ...Object.fromEntries(changed.map((key) => [key, next[key]])) });
      localStorage.setItem(preferencesKey, JSON.stringify(merged));
      setPreferences(merged);
      setSyncStatus("");
      return true;
    } catch {
      setSyncStatus("Ошибка сохранения. Проверьте доступ браузера к локальному хранилищу и повторите.");
      return false;
    }
  }

  function touchWorkspace(id: number) {
    setSpaces((current) => current.map((space) => space.id === id
      ? { ...space, changes: recordChange(account, space.changes) } : space));
  }

  function clearCache() {
    try {
      localStorage.removeItem("nodus-last-workspace");
      localStorage.removeItem("nodus-recent-workspaces");
      setVisited([]);
      setRecent(false);
      setDraftReset((current) => current + 1);
      return true;
    } catch {
      return false;
    }
  }
  useAppearance(preferences);
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftRetentionDays, setDraftRetentionDays] = useState("365");
  const [retentionSpaceId, setRetentionSpaceId] = useState<number | null>(null);
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [retentionFilter, setRetentionFilter] = useState("all");
  const [expiryFilter, setExpiryFilter] = useState("all");
  const countChanged = useCallback((id: number, count: number) =>
    setCounts((current) => current[id] === count ? current : { ...current, [id]: count }), [setCounts]);
  const membersChanged = useCallback((id: number, directory: Record<number, WorkspaceMember>) => {
    setMemberDirectories((current) => current[id] === directory ? current : { ...current, [id]: directory });
  }, []);
  const workspaceMembers = (space: Space) => memberDirectories[space.id] ?? {};
  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (active === null) return;
    setVisited((ids) => ids[0] === active ? ids : [active, ...ids.filter((id) => id !== active)]);
    setMounted((ids) => ids.includes(active) ? ids : [...ids, active]);
    writeLocal("nodus-last-workspace", active);
  }, [active, setVisited]);
  function navigate(id: number | null, diagramId?: string, replace = false) {
    const path = workspacePath(id, diagramId);
    if (window.location.pathname !== path) {
      if (replace) window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
    }
    setRoute({ workspaceId: id, diagramId });
  }
  function openSettings() {
    setSection("settings");
    navigate(null);
  }
  function openNotifications() {
    setSection("notifications");
    navigate(null);
  }
  function signOut() {
    setToken("");
    onExit();
    navigate(null, undefined, true);
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModal(null);
        setProfileOpen(false);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  function enter(id: number) {
    navigate(id, preferences.workspace.entryView === "diagrams" ? "" : undefined);
    setProfileOpen(false);
  }
  function create() {
    setDraftName("");
    setDraftDescription("");
    setDraftRetentionDays("365");
    setModal("create");
  }
  const shown = spaces
    .filter((s) => {
      const expiry = getExpiryDate(s.createdAt, s.retentionDays);
      const daysLeft = expiry ? Math.ceil((expiry.getTime() - Date.now()) / 86400000) : null;
      const matchesRecent = !recent || visited.includes(s.id);
      const matchesSearch = `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase());
      const matchesCreatedFrom = !createdFrom || s.createdAt >= createdFrom;
      const matchesCreatedTo = !createdTo || s.createdAt <= createdTo;
      const matchesRetention = retentionFilter === "all" || String(s.retentionDays) === retentionFilter;
      const matchesExpiry = expiryFilter === "all" ||
        (expiryFilter === "soon" && daysLeft !== null && daysLeft >= 0 && daysLeft <= 30) ||
        (expiryFilter === "expired" && daysLeft !== null && daysLeft < 0) ||
        (expiryFilter === "unlimited" && s.retentionDays === 0);
      return matchesRecent && matchesSearch && matchesCreatedFrom && matchesCreatedTo && matchesRetention && matchesExpiry;
    })
    .sort((a, b) => (sort ? a.name.localeCompare(b.name) : 0));
  const taskCount = spaces.reduce((n, s) => n + (counts[s.id] ?? s.taskTitles.length), 0);
  const loadSpaces = async () => {
    const epoch=sessionEpoch();
    try {
      const rows = await api<any[]>('/workspaces');
      if(epoch!==sessionEpoch())return;

      setSpaces(rows.map((w):Space=>({id:numericId(w.id),serverId:w.id,role:w.role,name:w.name,description:w.description||'',icon:'grid',tone:'lime',updated:'',createdAt:w.created_at.slice(0,10),retentionDays:w.retention_days||0,taskTitles:[],memberIds:[]})));
      await Promise.all(rows.map(async w=>{
        try{const [ms,ts]=await Promise.all([api<any[]>('/workspaces/'+w.id+'/members'),api<any[]>('/workspaces/'+w.id+'/tasks')]);
          if(epoch!==sessionEpoch())return;
          membersChanged(numericId(w.id),Object.fromEntries(ms.map(m=>[numericId(m.user_id),{name:m.username,role:m.role==='owner'?'Владелец':'Участник',initials:m.username.slice(0,2).toUpperCase(),color:'blue'}])));
          countChanged(numericId(w.id),ts.filter(t=>t.status!=='done').length);
        }catch(e){report(e);}
      }));
    } catch(e){if(epoch===sessionEpoch()){report(e);}}
  };
  useEffect(() => { void loadSpaces(); }, []);
  const team=Object.entries(Object.assign({}, ...Object.values(memberDirectories)) as Record<number,WorkspaceMember>);
  return (
    <>
      <div hidden={active !== null} className="hub-screen">
        <aside className="hub-sidebar">
          <a
            className="hub-brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setSection("spaces");
            }}
          >
            <span className="hub-logomark">
              n<i />
            </span>
            <span>
              NODUS<small>OWNER WORKSPACE</small>
            </span>
          </a>
          <div className="hub-nav-label">УПРАВЛЕНИЕ</div>
          <nav className="hub-navigation">
            {(
              [
                { id: "spaces", icon: "grid", name: "Рабочие пространства" },
                { id: "team", icon: "users", name: "Команда" },
                { id: "settings", icon: "settings", name: "Настройки профиля" },
                { id: "notifications", icon: "note", name: "Центр уведомлений" },
                { id: "appearance", icon: "spark", name: "Оформление" },
              ] as { id: string; icon: IconName; name: string }[]
            ).map((n) => (
              <button
                key={n.id}
                className={section === n.id ? "active" : ""}
                aria-label={n.id === "notifications" && notifications.unread ? n.name + " · " + notifications.unread : n.name}
                onClick={() => {
                  setSection(n.id);
                  setProfileOpen(false);
                }}
              >
                <Icon name={n.icon} size={18} />
                <span>{n.name}</span>
                {n.id === "spaces" && <small>{spaces.length.toString().padStart(2, "0")}</small>}
                {n.id === "notifications" && notifications.unread > 0 && <small>{notifications.unread}</small>}
              </button>
            ))}
          </nav>
          <div className="hub-sidebar-note">
            <h3>Место для больших идей.</h3>
            <p>Объединяйте задачи, материалы и людей в одном пространстве.</p>
            <span className="hub-note-line" />
          </div>
          <div className="hub-sidebar-bottom">
            <span className="hub-secure">
              <Icon name="shield" size={13} />
              Личное пространство владельца
            </span>
            <div className="hub-profile-anchor">
              <button
                className="hub-profile"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen(!profileOpen)}
              >
                <span className="avatar purple">
                  {ownerInitials}
                </span>
                <span>
                  <strong>{owner}</strong>
                  <small>{preferences.profile.role || "Мой профиль"}</small>
                </span>
                <Icon name="chevron" size={13} />
              </button>
              {profileOpen && (
                <div className="hub-profile-menu">
                  <span>ТЕКУЩИЙ ПРОФИЛЬ</span>
                  <div>
                    <span className="avatar purple">{ownerInitials}</span>
                    <strong>
                      {owner}
                      <small>{login}</small>
                    </strong>
                    <Icon name="check" size={14} />
                  </div>
                  {preferences.profile.bio && <p className="hub-profile-bio">{preferences.profile.bio}</p>}
                  <button
                    onClick={() => {
                      setSection("settings");
                      setProfileOpen(false);
                    }}
                  >
                    <Icon name="settings" size={15} />
                    Настройки профиля
                  </button>
                  <button onClick={signOut}>
                    <Icon name="logout" size={15} />
                    Выйти
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        <div className="hub-body">
          <header className="hub-topbar">
            <div className="breadcrumbs">
              <Icon name="grid" size={16} />
              <strong>
                {section === "spaces"
                  ? "Рабочие пространства"
                  : section === "team"
                    ? "Команда"
                    : section === "appearance" ? "Оформление" : section === "notifications" ? "Центр уведомлений" : "Настройки профиля"}
              </strong>
            </div>
            <div className="hub-topbar-end">
              <span>
                <i className="green-dot" />
                Личный кабинет
              </span>
              <span className="tiny-avatar purple">{ownerInitials}</span>
            </div>
          </header>
          <main className="hub-main">
            {section === "spaces" ? (
              <>
                <div className="hub-heading">
                  <div className="hub-greeting">
                    <span className="eyebrow">ВАШИ ИДЕИ. ВАША КОМАНДА. ВАШЕ ПРОСТРАНСТВО.</span>
                    <h1>
                      С возвращением, {owner.split(" ")[0]}
                      <span>.</span>
                    </h1>
                    <p>Всё, над чем вы работаете, начинается здесь.</p>
                  </div>
                  <button className="button light hub-create-button" onClick={create}>
                    <Icon name="plus" size={16} />
                    Создать пространство
                  </button>
                </div>
                <section className="hub-overview" aria-label="Обзор владельца">
                  <div>
                    <span className="overview-icon">
                      <Icon name="grid" size={18} />
                    </span>
                    <span>
                      <strong>{spaces.length.toString().padStart(2, "0")}</strong>
                      <small>рабочих пространств</small>
                    </span>
                  </div>
                  <div>
                    <span className="overview-icon">
                      <Icon name="check" size={18} />
                    </span>
                    <span>
                      <strong>{taskCount.toString().padStart(2, "0")}</strong>
                      <small>активных задач</small>
                    </span>
                  </div>
                  <div>
                    <span className="overview-icon">
                      <Icon name="users" size={18} />
                    </span>
                    <span>
                      <strong>04</strong>
                      <small>участника команды</small>
                    </span>
                  </div>
                  <div className="hub-overview-caption">
                    <Icon name="link" size={21} />
                    <span>
                      Отдельные пространства.
                      <br />
                      <strong>Одна слаженная команда.</strong>
                    </span>
                  </div>
                </section>
                <div className="hub-grid-toolbar">
                  <div className="hub-filter-tabs">
                    <button className={!recent ? "active" : ""} onClick={() => setRecent(false)}>
                      Все пространства <span>{spaces.length}</span>
                    </button>
                    <button className={recent ? "active" : ""} onClick={() => setRecent(true)}>
                      Недавно открытые
                    </button>
                  </div>
                  <div className="hub-search-tools">
                    <label className="hub-search">
                      <Icon name="search" size={16} />
                      <input
                        aria-label="Поиск пространств"
                        placeholder="Найти пространство…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      {query && (
                        <button aria-label="Очистить поиск" onClick={() => setQuery("")}>
                          <Icon name="close" size={13} />
                        </button>
                      )}
                    </label>
                    <button
                      className={`hub-sort ${sort ? "active" : ""}`}
                      title={sort ? "Показать в исходном порядке" : "Сортировать по названию"}
                      onClick={() => setSort(!sort)}
                    >
                      <Icon name="settings" size={16} />
                    </button>
                  </div>
                </div>
                <div className="hub-advanced-filters">
                  <label>Создано с<input type="date" value={createdFrom} onChange={(e) => setCreatedFrom(e.target.value)} /></label>
                  <label>Создано до<input type="date" value={createdTo} onChange={(e) => setCreatedTo(e.target.value)} /></label>
                  <label>Срок хранения<select value={retentionFilter} onChange={(e) => setRetentionFilter(e.target.value)}><option value="all">Любой срок</option><option value="30">30 дней</option><option value="90">90 дней</option><option value="180">180 дней</option><option value="365">1 год</option><option value="0">Бессрочно</option></select></label>
                  <label>Состояние срока<select value={expiryFilter} onChange={(e) => setExpiryFilter(e.target.value)}><option value="all">Любое</option><option value="soon">Истекает за 30 дней</option><option value="expired">Срок истёк</option><option value="unlimited">Бессрочное хранение</option></select></label>
                  <button type="button" onClick={() => { setCreatedFrom(""); setCreatedTo(""); setRetentionFilter("all"); setExpiryFilter("all"); }}>Сбросить</button>
                </div>
                <div className="workspace-cards">
                  {shown.map((space) => {
                    const members = Object.entries(workspaceMembers(space));
                    return <article className={`space-card tone-${space.tone}`} key={space.id} onClick={() => enter(space.id)}>
                      <div className="space-card-top">
                        <span className="space-project-icon">
                          <Icon name={space.icon} size={23} />
                        </span>
                        <span className="space-owner-badge">
                          <Icon name="shield" size={10} />
                          {space.role === "owner" ? "Владелец" : "Участник"}
                        </span>
                      </div>
                      <h2><a href={workspacePath(space.id)} onClick={(event) => {
                        event.stopPropagation();
                        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                        event.preventDefault();
                        enter(space.id);
                      }}>{space.name}</a></h2>
                      <p>{space.description}</p>
                      <div className="space-task-count">
                        <span className="space-active-dot" />
                        <strong>{counts[space.id] ?? space.taskTitles.length}</strong>
                        <span>активных задач</span>
                        <span className="space-task-lines">
                          {[9, 17, 12, 23, 17, 28, 20, 25, 32].map((h, i) => (
                            <i key={i} style={{ height: h }} />
                          ))}
                        </span>
                      </div>
                      <div className="space-members">
                        <div className="space-avatar-stack">
                          {members.map(([id, member]) => (
                            <span
                              className={`avatar ${member.color}`}
                              key={id}
                              title={id === "0" ? owner : member.name}
                            >
                              {id === "0" ? ownerInitials : member.initials}
                            </span>
                          ))}
                        </div>
                        <span>{members.length} участника</span>
                      </div>
                      <div className="space-retention-meta">
                        <span>Создано: <strong>{localDate(space.createdAt)}</strong></span>
                        <span>Хранение: <strong>{space.retentionDays ? `${space.retentionDays} дней` : "бессрочно"}</strong></span>
                        <span>До: <strong>{getExpiryDate(space.createdAt, space.retentionDays) ? localDate(getExpiryDate(space.createdAt, space.retentionDays)!.toISOString().slice(0, 10)) : "без ограничения"}</strong></span>
                      </div>
                      <ChangeDetails changes={space.changes} profile={preferences.profile} />
                      <div className="space-card-footer">
                        <span>
                          <i />
                          {space.updated}
                        </span>
                        <div className="space-card-actions">
                          <button disabled={space.role!=="owner"} className="retention-edit-button" onClick={(event) => { event.stopPropagation(); setRetentionSpaceId(space.id); setDraftRetentionDays(String(space.retentionDays)); setModal("retention"); }}>Срок хранения</button>
                        </div>
                      </div>
                    </article>;
                  })}
                  {!query && !recent && (
                    <button className="new-space-card" onClick={create}>
                      <span>
                        <Icon name="plus" size={25} />
                      </span>
                      <strong>Новое пространство</strong>
                      <p>
                        Для следующего проекта,
                        <br />
                        команды или большой идеи.
                      </p>
                      <small>
                        СОЗДАЙТЕ ЧТО-ТО ВАЖНОЕ <span>↗</span>
                      </small>
                    </button>
                  )}
                </div>
                {shown.length === 0 && (
                  <div className="hub-empty">
                    <Icon name={recent ? "folder" : "search"} size={32} />
                    <h2>
                      {recent ? "Здесь появятся открытые пространства" : "Пространства не найдены"}
                    </h2>
                    <p>
                      {recent
                        ? "Откройте любое пространство во вкладке «Все пространства»."
                        : "Попробуйте другое название или очистите поиск."}
                    </p>
                    <button
                      className="button"
                      onClick={() => {
                        setRecent(false);
                        setQuery("");
                      }}
                    >
                      Показать все пространства
                    </button>
                  </div>
                )}
                <div className="hub-bottom-hint">
                  <Icon name="shield" size={13} />
                  <span>Вы видите пространства, в которых состоите.</span>
                  <span>Рабочие материалы сохраняются на сервере.</span>
                </div>
              </>
            ) : section === "team" ? (
              <>
                <div className="hub-heading">
                  <div className="hub-greeting">
                    <span className="eyebrow">ЛЮДИ, С КОТОРЫМИ ВСЁ ПОЛУЧАЕТСЯ</span>
                    <h1>
                      Ваша команда<span>.</span>
                    </h1>
                    <p>Участники ваших рабочих пространств.</p>
                  </div>
                </div>
                <div className="hub-team-grid">
                  {team.map(([i,p]) => (
                    <article className="hub-team-card" key={p.name}>
                      <span className={`avatar ${p.color}`}>{p.initials}</span>
                      <h2>{p.name}</h2>
                      <span className="role">{p.role}</span>
                      <p></p>
                      <small>
                        {spaces.filter((s) => Boolean(workspaceMembers(s)[Number(i)])).length} рабочих пространств
                      </small>
                    </article>
                  ))}
                </div>
              </>
            ) : section === "notifications" ? (
              <NotificationCenter entries={notifications.entries} profile={preferences.profile} markRead={notifications.markRead} />
            ) : (
              <>
                <div className="hub-heading">
                  <div className="hub-greeting">
                    <span className="eyebrow">ВАШ ЛИЧНЫЙ КАБИНЕТ</span>
                    <h1>
                      {section === "appearance" ? "Настройки оформления" : "Настройки профиля"}<span>.</span>
                    </h1>
                    <p>Настройте пространство под себя.</p>
                  </div>
                </div>
                {section === "appearance" && (
                  <AdvancedSettings area="appearance" value={preferences} workspaces={spaces} onSave={savePreferences}
                    onClearCache={clearCache} onSignOut={signOut} onClearStatus={() => setSyncStatus("")} syncStatus={syncStatus}
                    themePanel={<Settings value={preferences.appearance} onChange={(patch) => {
                      savePreferences({ ...preferences, appearance: { ...preferences.appearance, ...patch } }, preferences);
                    }} />} />
                )}
              </>
            )}
            <div hidden={section !== "settings"}>
              <AdvancedSettings
                area="profile"
                value={preferences}
                workspaces={spaces}
                onSave={savePreferences}
                onClearCache={clearCache}
                onSignOut={signOut}
                onClearStatus={() => setSyncStatus("")}
                syncStatus={syncStatus}
              />
            </div>
            <footer className="hub-footer">
              <span>
                NODUS <i>/</i> Пространство для связанных идей
              </span>
              <span>
                <i className="green-dot" />
                Ваши проекты под контролем
              </span>
            </footer>
          </main>
        </div>
        {modal && (
          <div className="modal-backdrop" onClick={() => setModal(null)}>
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="hub-dialog"
              className="modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-heading">
                <h2 id="hub-dialog">
                  {modal === "create" ? "Новое рабочее пространство" : "Срок хранения пространства"}
                </h2>
                <button
                  aria-label="Закрыть окно"
                  className="icon-button"
                  onClick={() => setModal(null)}
                >
                  <Icon name="close" />
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (modal !== "retention" && !draftName.trim()) return;
                  if (modal === "create") {
                    if (!draftName.trim() || spaces.some((s) => s.name.toLowerCase() === draftName.trim().toLowerCase())) return;
                    try { const created=await api('/workspaces','POST',{name:draftName.trim(),description:draftDescription});await api('/workspaces/'+created.workspace.id,'PATCH',{retention_days:Number(draftRetentionDays)});await loadSpaces(); } catch(e){report(e);return;}
                    setQuery("");
                    setRecent(false);
                  } else if (modal === "retention" && retentionSpaceId !== null) {
                    try { const space=spaces.find(s=>s.id===retentionSpaceId);await api("/workspaces/"+space?.serverId,"PATCH",{retention_days:Number(draftRetentionDays)});await loadSpaces(); }catch(e){report(e);return;}
                  }
                  setModal(null);
                }}
              >
                {modal !== "retention" && <label>
                  Название пространства
                  <input
                    autoFocus
                    required
                    maxLength={60}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Например, Product Engineering"
                  />
                </label>}
                {modal === "create" && (
                  <>
                    <label>
                      Описание
                      <textarea
                        rows={3}
                        value={draftDescription}
                        onChange={(e) => setDraftDescription(e.target.value)}
                        placeholder="Над чем будет работать команда?"
                      />
                    </label>
                    <label>
                      Срок хранения данных
                      <select value={draftRetentionDays} onChange={(e) => setDraftRetentionDays(e.target.value)}>
                        <option value="30">30 дней</option>
                        <option value="90">90 дней</option>
                        <option value="180">180 дней</option>
                        <option value="365">1 год</option>
                        <option value="0">Бессрочно</option>
                      </select>
                    </label>
                    {spaces.some(
                      (s) => s.name.toLowerCase() === draftName.trim().toLowerCase(),
                    ) && <p className="hub-form-error">Пространство с таким названием уже есть.</p>}
                  </>
                )}
                {modal === "retention" && (
                  <label>
                    Новый срок хранения
                    <select value={draftRetentionDays} onChange={(e) => setDraftRetentionDays(e.target.value)}>
                      <option value="30">30 дней</option>
                      <option value="90">90 дней</option>
                      <option value="180">180 дней</option>
                      <option value="365">1 год</option>
                      <option value="0">Бессрочно</option>
                    </select>
                  </label>
                )}
                <div className="modal-notice">
                  {modal === "create"
                    ? "Вы станете владельцем пространства. Участников можно добавить на странице задач."
                    : "Срок хранения рассчитывается от даты создания пространства. Это настройка демонстрационного интерфейса."}{" "}
                  Изменения сохраняются в этом браузере.
                </div>
                <button className="button light full" type="submit">
                  {modal === "create" ? "Создать пространство" : "Сохранить срок"}
                </button>
              </form>
            </section>
          </div>
        )}
      </div>
      {spaces
        .filter((s) => active === s.id || mounted.includes(s.id))
        .map((space) => (
          <div key={space.id} hidden={active !== space.id}>
            <TaskWorkspace
              workspaceName={space.name}
              taskTitles={space.taskTitles}
              workspaceId={space.id}
              serverId={space.serverId!}
              workspaceRole={space.role || "member"}
              initialMemberIds={space.memberIds}
              ownerName={owner}
              account={account}
              workspaceChanges={space.changes}
              onWorkspaceChange={() => touchWorkspace(space.id)}
              diagramId={active === space.id ? route.diagramId : undefined}
              preferences={preferences}
              visible={active === space.id}
              draftReset={draftReset}
              onPublish={notifications.publish}
              onNotifications={openNotifications}
              unread={notifications.unread}
              onOpenDiagram={(diagramId, replace) => navigate(space.id, diagramId, replace)}
              onBack={() => { setSection("spaces"); navigate(null); }}
              onSettings={openSettings}
              onCountChange={countChanged}
              onMembersChange={membersChanged}
            />
          </div>
        ))}
    </>
  );
}
