import { log as appLog } from './log';
import type { Reading, Trainer, TrainerStatus } from './trainer';

const FTMS = 0x1826;
const INDOOR_BIKE_DATA = 0x2ad2;
const POWER_RANGE = 0x2ad8;
const CONTROL_POINT = 0x2ad9;
const MACHINE_STATUS = 0x2ada;

const OP = { requestControl: 0x00, setPower: 0x05, start: 0x07, response: 0x80 } as const;
const RESULTS: Record<number, string> = {
  1: 'OK',
  2: 'not supported',
  3: 'invalid value',
  4: 'failed',
  5: 'control not permitted',
};
const RESPONSE_TIMEOUT = 3000;
const STALE_AFTER = 4000;

/** Reads power and cadence. Returns only the fields present in the packet. */
export function parseIndoorBikeData(view: DataView): Partial<Reading> {
  const flags = view.getUint16(0, true);
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const out: Partial<Reading> = {};
  let o = 2;
  if (!has(0)) o += 2; // Speed: bit 0 is inverted
  if (has(1)) o += 2; // Average speed
  if (has(2)) {
    out.cadence = view.getUint16(o, true) / 2;
    o += 2;
  }
  if (has(3)) o += 2; // Average cadence
  if (has(4)) o += 3; // Distance
  if (has(5)) o += 2; // Resistance level
  if (has(6)) out.power = view.getInt16(o, true);
  return out;
}

export function encodeTargetPower(watts: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(3);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, OP.setPower);
  view.setInt16(1, watts, true);
  return bytes;
}

const hex = (view: DataView) =>
  Array.from({ length: view.byteLength }, (_, i) => view.getUint8(i).toString(16).padStart(2, '0')).join(' ');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class FtmsTrainer implements Trainer {
  readonly kind = 'ftms';
  status: TrainerStatus = 'disconnected';
  range: { min: number; max: number } | null = null;
  log: string[] = [];

  private control: BluetoothRemoteGATTCharacteristic | null = null;
  private latest: Reading = { power: 0, cadence: null };
  private latestAt = 0;
  private closed = false;
  private wanted: number | null = null;
  private sent: number | null = null;
  private flushing = false;
  private pending: { op: number; resolve: (result: number) => void } | null = null;

  private constructor(
    private readonly device: BluetoothDevice,
    private readonly onStatus: () => void,
  ) {
    device.addEventListener('gattserverdisconnected', this.handleDisconnect);
  }

  get name() {
    return this.device.name ?? 'Smart trainer';
  }

  /** Must be called from a click handler, otherwise the browser blocks the dialog. */
  static async connect(onStatus: () => void): Promise<FtmsTrainer> {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS] }, { namePrefix: 'KICKR' }, { namePrefix: 'Wahoo' }],
      optionalServices: [FTMS],
    });
    const trainer = new FtmsTrainer(device, onStatus);
    try {
      await trainer.open();
    } catch (e) {
      trainer.disconnect();
      throw e;
    }
    return trainer;
  }

  now() {
    return Date.now();
  }

  reading(): Reading | null {
    return this.status === 'connected' && Date.now() - this.latestAt < STALE_AFTER ? this.latest : null;
  }

  setTarget(watts: number) {
    const { min, max } = this.range ?? { min: 0, max: 2000 };
    this.wanted = Math.round(Math.min(max, Math.max(min, watts)));
    void this.flush();
  }

  disconnect() {
    this.closed = true;
    this.device.removeEventListener('gattserverdisconnected', this.handleDisconnect);
    this.device.gatt?.disconnect();
    this.control = null;
    this.setStatus('disconnected');
  }

  private setStatus(status: TrainerStatus) {
    this.status = status;
    this.onStatus();
  }

  private note(text: string) {
    this.log.push(`${new Date().toISOString().slice(11, 23)}  ${text}`);
    if (this.log.length > 1000) this.log.splice(0, 200);
    // Raw packets (← →) arrive every second and stay in this log only
    if (!/^[←→]/.test(text)) appLog.add('trainer', text);
  }

  private async open() {
    this.note(`Connecting to ${this.name}`);
    const server = await this.device.gatt!.connect();
    const service = await server.getPrimaryService(FTMS);

    const data = await service.getCharacteristic(INDOOR_BIKE_DATA);
    data.addEventListener('characteristicvaluechanged', this.handleData);
    await data.startNotifications();

    const control = await service.getCharacteristic(CONTROL_POINT);
    control.addEventListener('characteristicvaluechanged', this.handleResponse);
    await control.startNotifications();

    try {
      const range = await (await service.getCharacteristic(POWER_RANGE)).readValue();
      this.range = { min: range.getInt16(0, true), max: range.getInt16(2, true) };
      this.note(`Power range ${this.range.min} to ${this.range.max} W`);
    } catch (e) {
      this.note(`Could not read power range: ${message(e)}`);
    }
    try {
      const status = await service.getCharacteristic(MACHINE_STATUS);
      status.addEventListener('characteristicvaluechanged', this.handleMachineStatus);
      await status.startNotifications();
    } catch (e) {
      this.note(`Status messages not available: ${message(e)}`);
    }

    this.control = control;
    this.sent = null;
    const granted = await this.command(Uint8Array.of(OP.requestControl));
    if (granted !== 1) {
      throw new Error('The trainer did not grant control. Is another app still connected?');
    }
    await this.command(Uint8Array.of(OP.start));
    if (this.closed) throw new Error('Connection aborted');
    this.setStatus('connected');
    void this.flush();
  }

  /** Sends a command and waits for the response. Only one at a time. */
  private async command(bytes: Uint8Array<ArrayBuffer>): Promise<number> {
    const control = this.control;
    if (!control) throw new Error('Nicht verbunden');
    const op = bytes[0]!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const response = new Promise<number>((resolve) => {
      this.pending = { op, resolve };
      timer = setTimeout(() => resolve(0), RESPONSE_TIMEOUT);
    });
    try {
      this.note(`→ ${hex(new DataView(bytes.buffer))}`);
      await control.writeValueWithResponse(bytes);
      const result = await response;
      if (result !== 1) {
        this.note(`Command 0x${op.toString(16).padStart(2, '0')}: ${RESULTS[result] ?? 'no response'}`);
      }
      return result;
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }

  /** Always sends only the latest target, intermediate values are dropped. */
  private async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      let failures = 0;
      while (this.status === 'connected' && this.wanted !== null && this.wanted !== this.sent && failures < 3) {
        const watts = this.wanted;
        try {
          const result = await this.command(encodeTargetPower(watts));
          if (result === 1) {
            this.sent = watts;
            failures = 0;
            continue;
          }
          failures++;
          if (result === 5) await this.command(Uint8Array.of(OP.requestControl));
        } catch (e) {
          failures++;
          this.note(`Sending failed: ${message(e)}`);
        }
        await sleep(300);
      }
    } finally {
      this.flushing = false;
    }
  }

  private handleData = (event: Event) => {
    const view = (event.target as BluetoothRemoteGATTCharacteristic).value!;
    const part = parseIndoorBikeData(view);
    this.latest = { ...this.latest, ...part };
    if (part.power !== undefined) this.latestAt = Date.now();
    this.note(`← ${hex(view)}`);
  };

  private handleResponse = (event: Event) => {
    const view = (event.target as BluetoothRemoteGATTCharacteristic).value!;
    this.note(`← Response ${hex(view)}`);
    if (view.byteLength >= 3 && view.getUint8(0) === OP.response && view.getUint8(1) === this.pending?.op) {
      this.pending.resolve(view.getUint8(2));
    }
  };

  private handleMachineStatus = (event: Event) => {
    this.note(`← Status ${hex((event.target as BluetoothRemoteGATTCharacteristic).value!)}`);
  };

  private handleDisconnect = async () => {
    // Disconnects during open() also end up here; the loop below is already running then.
    if (this.closed || this.status !== 'connected') return;
    this.note('Connection lost');
    this.control = null;
    this.setStatus('reconnecting');
    for (let wait = 1000; !this.closed; wait = Math.min(wait * 2, 10_000)) {
      await sleep(wait);
      if (this.closed) return;
      try {
        await this.open();
        return;
      } catch (e) {
        this.note(`Reconnecting failed: ${message(e)}`);
        this.device.gatt?.disconnect();
      }
    }
  };
}
