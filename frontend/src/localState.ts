import { useEffect, useState } from "react";

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn("Не удалось сохранить данные", key, error);
  }
}

export function useLocalState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    const saved = readLocal<T | null>(key, null);
    if (saved !== null) return saved;
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });
  useEffect(() => writeLocal(key, value), [key, value]);
  return [value, setValue] as const;
}
