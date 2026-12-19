import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FtmsTrainer } from '../src/lib/ftms';
import { log } from '../src/lib/log';

type Listener = (e: { target: unknown }) => void;

class Emitter {
  listeners = new Map<string, Listener[]>();
  addEventListener(type: string, l: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]);
  }
  removeEventListener(type: string, l: Listener) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((o) => o !== l));
  }
  emit(type: string) {
    for (const l of this.listeners.get(type) ?? []) l({ target: this });
  }
}

class Characteristic extends Emitter {
  value?: DataView;
  constructor(private readonly onWrite?: (bytes: Uint8Array, c: Characteristic) => void) {
    super();
  }
  startNotifications = async () => this;
  readValue = async () => new DataView(Uint8Array.of(0, 0, 0x08, 0x07, 1, 0).buffer); // 0 to 1800 W
  writeValueWithResponse = async (bytes: Uint8Array) => this.onWrite?.(bytes, this);
  notify(...bytes: number[]) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.emit('characteristicvaluechanged');
  }
}

/** Fake Kickr: responds to commands as described in the FTMS specification. */
class FakeKickr extends Emitter {
  name = 'KICKR CORE 1234';
  writes: string[] = [];
  data = new Characteristic();
  denyNext = false;
  failConnects = 0;
  gatt = {
    connect: async () => {
      if (this.failConnects-- > 0) throw new Error('unreachable');
      this.data = new Characteristic();
      const control = new Characteristic((bytes, c) => {
        this.writes.push([...bytes].join(','));
        const result = this.denyNext && bytes[0] === 5 ? 5 : 1;
        if (result === 5) this.denyNext = false;
        setTimeout(() => c.notify(0x80, bytes[0]!, result), 20);
      });
      const all: Record<number, Characteristic> = { 0x2ad2: this.data, 0x2ad9: control, 0x2ad8: new Characteristic(), 0x2ada: new Characteristic() };
      return { getPrimaryService: async () => ({ getCharacteristic: async (id: number) => all[id]! }) };
    },
    disconnect: () => {},
  };
}

let kickr: FakeKickr;
beforeEach(() => {
  vi.useFakeTimers();
  kickr = new FakeKickr();
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => kickr } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function connect() {
  const pending = FtmsTrainer.connect(() => {});
  await vi.advanceTimersByTimeAsync(100);
  return pending;
}

it('requests control, starts and reads measurements', async () => {
  const t = await connect();
  expect(t.status).toBe('connected');
  expect(t.range).toEqual({ min: 0, max: 1800 });
  expect(kickr.writes).toEqual(['0', '7']);
  expect(t.reading()).toBeNull();
  kickr.data.notify(0x44, 0, 0, 0, 180, 0, 150, 0);
  expect(t.reading()).toEqual({ power: 150, cadence: 90 });
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.reading()).toBeNull();
});

it('sends only the latest target', async () => {
  const t = await connect();
  for (const w of [100, 110, 120, 130]) t.setTarget(w);
  await vi.advanceTimersByTimeAsync(200);
  expect(kickr.writes.slice(2)).toEqual(['5,100,0', '5,130,0']);
});

it('requests control again after losing it', async () => {
  const t = await connect();
  kickr.denyNext = true;
  t.setTarget(100);
  await vi.advanceTimersByTimeAsync(1000);
  expect(kickr.writes.slice(2)).toEqual(['5,100,0', '0', '5,100,0']);
});

it('reconnects after a disconnect and restores the target', async () => {
  const t = await connect();
  t.setTarget(180);
  await vi.advanceTimersByTimeAsync(100);
  kickr.failConnects = 1;
  kickr.writes = [];
  kickr.emit('gattserverdisconnected');
  expect(t.status).toBe('reconnecting');
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.status).toBe('connected');
  expect(kickr.writes).toEqual(['0', '7', '5,180,0']);
});

it('writes events to the app log, but no raw packets', async () => {
  log.clear();
  const t = await connect();
  kickr.data.notify(0x44, 0, 0, 0, 180, 0, 150, 0);
  kickr.emit('gattserverdisconnected');
  await vi.advanceTimersByTimeAsync(5000);
  const lines = log.entries.map((e) => `${e.source}: ${e.text}`);
  expect(lines).toContain('trainer: Connection lost');
  expect(lines.some((l) => l.includes('Power range'))).toBe(true);
  expect(lines.some((l) => /[←→]/.test(l))).toBe(false);
  expect(t.log.some((l) => l.includes('←'))).toBe(true);
});
