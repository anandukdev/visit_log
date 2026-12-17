export const outcomes = [
  'Order placed',
  'Follow up',
  'No sale',
  'Shop closed',
] as const;
export type Draft = {
  shop: string;
  outcome: (typeof outcomes)[number];
  note: string;
};
export type Visit = Draft & {
  id: string;
  time: number;
  synced: boolean;
  failures: number;
  retryAt: number;
};
type Storage = {
  getAllKeys(): Promise<string[]>;
  getMany(keys: string[]): Promise<Record<string, string | null>>;
  setItem(key: string, value: string): Promise<void>;
};

export function createLog(db: Storage, send: (v: Visit) => Promise<void>) {
  const active = new Set<string>();
  async function write(v: Visit) {
    await db.setItem(v.id, JSON.stringify(v));
    return v;
  }
  return {
    async load(): Promise<Visit[]> {
      const keys = await db.getAllKeys();
      if (!keys.length) return [];
      const rows = await db.getMany(keys);
      return keys
        .map(key => {
          const row = JSON.parse(rows[key] ?? 'null');
          if (row?.id !== key) throw Error('Invalid visit');
          return row;
        })
        .sort((a, b) => b.time - a.time);
    },
    save(draft: Draft) {
      const time = Date.now();
      return write({
        ...draft,
        time,
        id: time + '-' + Math.random().toString(36).slice(2),
        synced: false,
        failures: 0,
        retryAt: 0,
      });
    },
    async sync(v: Visit, force = false) {
      if (v.synced || active.has(v.id) || (!force && v.retryAt > Date.now()))
        return;
      active.add(v.id);
      try {
        try {
          await send(v);
        } catch {
          const delay = Math.min(300000, 5000 * 2 ** v.failures);
          return await write({
            ...v,
            failures: v.failures + 1,
            retryAt: Date.now() + delay,
          });
        }
        return await write({ ...v, synced: true, retryAt: 0 });
      } finally {
        active.delete(v.id);
      }
    },
  };
}
