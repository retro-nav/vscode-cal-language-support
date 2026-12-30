// Drives a running VS Code through the debugging port of its browser, as somebody at the keyboard would.
const DEBUGGER = 'http://127.0.0.1:9222/json';
const PAUSE = 250;
const BETWEEN_LETTERS = 110;

const KEY_CODES: Record<string, number> = {
  Backspace: 8,
  Enter: 13,
  Escape: 27,
  F1: 112,
  F12: 123,
  '.': 190,
};
const MODIFIERS: Record<string, number> = { Alt: 1, Ctrl: 2, Shift: 8 };

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function codeOf(key: string): string {
  if (key === '.') {
    return 'Period';
  }
  return /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
}

async function workbench(): Promise<Target | undefined> {
  try {
    const targets = (await (await fetch(DEBUGGER)).json()) as Target[];
    return targets.find(({ type, url }) => type === 'page' && url.includes('workbench'));
  } catch {
    return undefined; // the port is not open yet
  }
}

export class Editor {
  readonly #socket: WebSocket;
  readonly #answers = new Map<number, () => void>();
  #lastId = 0;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.onmessage = ({ data }) => {
      const { id } = JSON.parse(String(data)) as { id: number };
      this.#answers.get(id)?.();
      this.#answers.delete(id);
    };
  }

  static async connect(seconds = 60): Promise<Editor> {
    for (let second = 0; second < seconds; second++) {
      const target = await workbench();
      if (target) {
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise<void>((done, fail) => {
          socket.onopen = () => done();
          socket.onerror = () => fail(new Error('VS Code refuses the debugger'));
        });
        return new Editor(socket);
      }
      await wait(1000);
    }
    throw new Error(`VS Code has not started in ${seconds} seconds`);
  }

  close() {
    this.#socket.close();
  }

  /** `Shift+F12`, `Ctrl+K`, `Enter` */
  async press(keys: string) {
    const names = keys.split('+');
    const key = names.pop() ?? '';
    const modifiers = names.reduce((sum, name) => sum | (MODIFIERS[name] ?? 0), 0);
    const event = {
      modifiers,
      key,
      code: codeOf(key),
      windowsVirtualKeyCode: KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0),
    };
    const isLineBreak = key === 'Enter' && !modifiers;
    await this.#send('Input.dispatchKeyEvent', {
      type: isLineBreak ? 'keyDown' : 'rawKeyDown',
      ...event,
      ...(isLineBreak ? { text: '\r' } : {}),
    });
    await this.#send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    await wait(PAUSE);
  }

  async insert(text: string) {
    await this.#send('Input.insertText', { text });
    await wait(PAUSE);
  }

  async type(text: string) {
    for (const letter of text) {
      await this.#send('Input.insertText', { text: letter });
      await wait(BETWEEN_LETTERS);
    }
    await wait(PAUSE);
  }

  async click(x: number, y: number) {
    const place = { x, y, button: 'left', clickCount: 1 };
    await this.#send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.#send('Input.dispatchMouseEvent', { type: 'mousePressed', ...place });
    await this.#send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...place });
    await wait(PAUSE);
  }

  async run(command: string) {
    await this.press('F1');
    await wait(500);
    await this.insert(command);
    await wait(700);
    await this.press('Enter');
  }

  async goTo(line: number, column: number) {
    await this.press('Ctrl+G');
    await wait(300);
    await this.insert(`${line}:${column}`); // the box holds a colon already
    await this.press('Enter');
  }

  #send(method: string, params: object): Promise<void> {
    const id = ++this.#lastId;
    return new Promise((done) => {
      this.#answers.set(id, done);
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }
}
