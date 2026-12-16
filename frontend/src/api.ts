import { useEffect, useRef, useState, type SetStateAction } from 'react';
const sessionKey = 'nodus-session';
let token = '';
try {
  token = sessionStorage.getItem(sessionKey) || '';
} catch {
  // Memory-only sessions still work when browser storage is disabled.
}
let epoch = 0;
export const sessionEpoch = () => epoch;
export const hasSession = () => Boolean(token);
export function setToken(value: string) {
  token = value;
  epoch++;
  try {
    if (value) sessionStorage.setItem(sessionKey, value);
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // The in-memory token is already updated.
  }
}
function checkSession(response: Response, requestEpoch: number) {
  if (response.status === 401 && token && requestEpoch === epoch) {
    setToken('');
    window.dispatchEvent(new Event('nodus-session-ended'));
  }
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string,string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const requestEpoch = epoch;
  const r = await fetch('/api' + path, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), signal });
  checkSession(r, requestEpoch);
  if (!r.ok) { const data = await r.json().catch(() => ({})); throw new Error(data.error || `HTTP ${r.status}`); }
  return (r.status === 204 ? undefined : await r.json()) as T;
}
export function numericId(id: string) { let a = 0, b = 0; for (const c of id) { a = (Math.imul(a,31)+c.charCodeAt(0))|0; b = (Math.imul(b,37)+c.charCodeAt(0))|0; } return (a>>>0)*1048576 + ((b>>>0)%1048576); }
export const newNumericId = () => numericId(crypto.randomUUID());
export function report(error: unknown) { window.alert('Ошибка сервера: ' + (error instanceof Error ? error.message : String(error))); }
export async function getFile(path:string) {
  const requestEpoch = epoch;
  const r = await fetch('/api'+path,{headers:{Authorization:`Bearer ${token}`}});
  checkSession(r, requestEpoch);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return URL.createObjectURL(await r.blob());
}
// All updates are serialized; a rejected write reloads the authoritative list.
export function useServerList<T extends {id: string|number}>(path:string, decode:(row:any)=>T, encode:(row:T)=>unknown) {
  const [items,setItems] = useState<T[]>([]);
  const session=useRef(sessionEpoch()).current;
  const current = useRef<T[]>([]), ids = useRef(new Map<T['id'],string>()), ready=useRef(false), busy=useRef(false);
  const codec=useRef({decode,encode}); codec.current={decode,encode};
  const [loaded,setLoaded]=useState(false);
  const reload = async () => { const rows=await api<any[]>(path); if(session!==sessionEpoch())return; ids.current.clear(); const next=rows.map(row=>{const x=codec.current.decode(row);ids.current.set(x.id,row.id);return x;});current.current=next;setItems(next); };
  useEffect(()=>{let alive=true;ready.current=false;setLoaded(false); api<any[]>(path).then(rows=>{if(!alive||session!==sessionEpoch())return;ids.current.clear();const next=rows.map(row=>{const x=codec.current.decode(row);ids.current.set(x.id,row.id);return x;});current.current=next;setItems(next);ready.current=true;setLoaded(true);}).catch(e=>{if(alive)report(e);});return()=>{alive=false;ready.current=false;};},[path]);
  const set = (update:SetStateAction<T[]>) => {
    if(session!==sessionEpoch())return;
    if(!ready.current){report('Данные ещё не загружены');return;}
    const before=current.current;const next=typeof update==='function'?update(before):update;
    current.current=next;setItems(next);
    if(busy.current)return;
    busy.current=true;
    void (async()=>{let saved=before;try{while(saved!==current.current && session===sessionEpoch()){const target=current.current;for(const old of saved){if(session!==sessionEpoch())return;if(!target.some(x=>x.id===old.id)){const id=ids.current.get(old.id);if(id)await api(path+'/'+id,'DELETE');ids.current.delete(old.id);}}for(const item of target){if(session!==sessionEpoch())return;const old=saved.find(x=>x.id===item.id);if(old&&JSON.stringify(codec.current.encode(old))===JSON.stringify(codec.current.encode(item)))continue;const id=ids.current.get(item.id);const row=await api(path+(id?'/'+id:''),id?'PATCH':'POST',codec.current.encode(item));ids.current.set(item.id,row.id);}saved=target;}}catch(e){if(session!==sessionEpoch())return;report(e);try{await reload();}catch(err){ready.current=false;setLoaded(false);report(err);}}finally{busy.current=false;}})();
  };
  return [items,set,loaded] as const;
}
