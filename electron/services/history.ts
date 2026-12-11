import Store from 'electron-store';

const store = new Store();

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  date: string;
  outputPath: string;
  subtitleCount: number;
}

const HISTORY_KEY = 'extraction-history';

export function handleGetHistory(): HistoryEntry[] {
  const history = store.get(HISTORY_KEY) as HistoryEntry[] | undefined;
  return history || [];
}

export function handleSaveHistoryEntry(entry: HistoryEntry): { success: boolean } {
  const history = handleGetHistory();
  // Remove any existing entry with the same id
  const filtered = history.filter((h) => h.id !== entry.id);
  filtered.unshift(entry);
  // Keep last 100 entries
  const trimmed = filtered.slice(0, 100);
  store.set(HISTORY_KEY, trimmed);
  return { success: true };
}

export function handleDeleteHistoryEntry(id: string): { success: boolean } {
  const history = handleGetHistory();
  const filtered = history.filter((h) => h.id !== id);
  store.set(HISTORY_KEY, filtered);
  return { success: true };
}

export function handleUpdateHistoryEntry(id: string, updates: Partial<HistoryEntry>): { success: boolean } {
  const history = handleGetHistory();
  const idx = history.findIndex((h) => h.id === id);
  if (idx >= 0) {
    history[idx] = { ...history[idx], ...updates };
    store.set(HISTORY_KEY, history);
  }
  return { success: true };
}
