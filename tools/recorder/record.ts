// Records the pictures of the readmes: each scene in a VS Code of its own, on a screen that nobody sees.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Editor, wait } from './editor.ts';
import { SCENES, type Scene } from './scenes.ts';

const OUTPUT = 'dist/recordings';
const SCREEN = ':99';
const WIDTH = 1000;
const HEIGHT = 600;
const TITLE_BAR = 30;
const CROP = `crop=${WIDTH}:${HEIGHT - TITLE_BAR}:0:${TITLE_BAR}`;
const FEW_COLOURS = '[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
const env = { ...process.env, DISPLAY: SCREEN };

function makeProject(scene: Scene): { project: string; user: string } {
  const root = mkdtempSync(join(tmpdir(), 'recording-'));
  const project = join(root, 'harbour');
  const user = join(root, 'user');
  cpSync('tools/recorder/harbour', join(project, 'Objects'), { recursive: true });
  cpSync('tools/recorder/settings.json', join(user, 'User/settings.json'));
  if (scene.ruleFile) {
    writeFileSync(join(project, 'cal-rules.json'), scene.ruleFile);
  }
  return { project, user };
}

function startEditor(scene: Scene): ChildProcess {
  const { project, user } = makeProject(scene);
  const options = [
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=9222',
    `--user-data-dir=${user}`,
    `--extensions-dir=${user}/extensions`,
    `--extensionDevelopmentPath=${resolve('packages/client')}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    '--window-position=0,0',
  ];
  const files = [project, join(project, 'Objects', scene.file)];
  return spawn(process.env.VSCODE_PATH ?? 'code', [...options, ...files], { env, stdio: 'ignore' });
}

function ffmpeg(...options: string[]) {
  const { status, stderr } = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...options], { encoding: 'utf8' });
  if (status !== 0) {
    throw new Error(`ffmpeg: ${stderr}`);
  }
}

async function stop(program: ChildProcess, signal: NodeJS.Signals) {
  const ended = new Promise((done) => program.once('exit', done));
  program.kill(signal);
  await ended;
}

async function film(video: string, play: () => Promise<void>) {
  const screen = ['-f', 'x11grab', '-framerate', '12', '-video_size', `${WIDTH}x${HEIGHT}`, '-draw_mouse', '0'];
  const lossless = ['-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv444p'];
  const camera = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...screen, '-i', SCREEN, ...lossless, video], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  await wait(1000);
  try {
    await play();
  } finally {
    await stop(camera, 'SIGINT');
  }
}

async function record(name: string, scene: Scene) {
  const vscode = startEditor(scene);
  try {
    const editor = await Editor.connect();
    await wait(9000); // the extension starts and reads the harbour
    await editor.press('Escape');
    await editor.press('Ctrl+B');
    await editor.run('Developer: Toggle Screencast Mode');
    await wait(900);
    await editor.goTo(scene.line, scene.column);
    await wait(1500);
    const video = join(tmpdir(), `${name}.mkv`);
    await film(video, () => scene.play(editor));
    editor.close();
    ffmpeg('-i', video, '-vf', `${CROP},fps=10,split[a][b];${FEW_COLOURS}`, join(OUTPUT, `${name}.gif`));
    const sheet = `${CROP},fps=1,scale=640:-1,tile=3x5`;
    ffmpeg('-i', video, '-vf', sheet, '-frames:v', '1', join(OUTPUT, `${name}-sheet.png`));
  } finally {
    await stop(vscode, 'SIGTERM');
  }
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SCENES);
const unknown = names.filter((name) => !Object.hasOwn(SCENES, name));
if (unknown.length > 0) {
  throw new Error(`no scene is called ${unknown.join(', ')}; there are ${Object.keys(SCENES).join(', ')}`);
}
mkdirSync(OUTPUT, { recursive: true });
const screen = spawn('Xvfb', [SCREEN, '-ac', '-screen', '0', `${WIDTH}x${HEIGHT}x24`], { stdio: 'ignore' });
await wait(1000);
try {
  for (const name of names) {
    await record(name, SCENES[name]);
    console.log(`${OUTPUT}/${name}.gif, and ${name}-sheet.png with a picture of every second`);
  }
} finally {
  await stop(screen, 'SIGTERM');
}
