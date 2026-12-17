import { createLog } from '../visits';
function setup() {
  const rows: Record<string, string> = {};
  const db = {
    getAllKeys: async () => Object.keys(rows),
    getMany: async () => rows,
    setItem: async (k: string, v: string) => {
      rows[k] = v;
    },
  };
  const send = jest.fn(async () => {});
  const start = () => createLog(db, send);
  return { start, send, db };
}
const draft = {
  shop: 'Market',
  outcome: 'No sale',
  note: 'Return Friday',
} as const;
test('a failed visit survives restart, waits and syncs once', async () => {
  jest.useFakeTimers();
  try {
    const { start, send } = setup();
    const log = start();
    const v = await log.save(draft);
    send.mockRejectedValueOnce(Error('offline'));
    await log.sync(v);
    const reopened = start();
    const [row] = await reopened.load();
    expect(row).toMatchObject({
      ...draft,
      id: v.id,
      synced: false,
      failures: 1,
    });
    await reopened.sync(row);
    expect(send).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    await Promise.all([reopened.sync(row), reopened.sync(row, true)]);
    const [saved] = await start().load();
    expect(saved.synced).toBe(true);
    await reopened.sync(saved);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});
test('manual retry bypasses backoff without losing another save', async () => {
  const { start, send } = setup();
  const log = start();
  send.mockRejectedValueOnce(Error());
  await log.sync(await log.save(draft));
  const [failed] = await log.load();
  await Promise.all([
    log.sync(failed, true),
    log.save({ ...draft, shop: 'Cafe' }),
  ]);
  expect(await start().load()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ shop: 'Cafe', synced: false }),
      expect.objectContaining({ shop: 'Market', synced: true }),
    ]),
  );
});
test('storage failure rejects save before any upload', async () => {
  const { db, start, send } = setup();
  db.setItem = async () => {
    throw Error('full');
  };
  await expect(start().save(draft)).rejects.toThrow('full');
  expect(send).not.toHaveBeenCalled();
});
