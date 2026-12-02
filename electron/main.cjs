'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, statSync, renameSync } = require('node:fs');
const path = require('node:path');
const { captureScreens } = require('./qa.cjs');
const { isTrustedUrl } = require('./trusted-url.cjs');

app.setName('FlutterForge');

function desktopLog(event, detail = '') {
  try {
    const directory = app.getPath('logs');
    mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'desktop-startup.log');
    if (existsSync(file) && statSync(file).size > 1024 * 1024) renameSync(file, `${file}.previous`);
    appendFileSync(file, `${new Date().toISOString()} ${event} ${detail}\n`, { mode: 0o600 });
  } catch { /* Diagnostics must not prevent startup. */ }
}
app.on('child-process-gone', (_event, details) => desktopLog('child-process-gone', `${details.type}: ${details.reason} (${details.exitCode})`));
app.on('quit', (_event, code) => desktopLog('quit', String(code)));


const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const isDev = !app.isPackaged;

let mainWindow = null;
let serverProcess = null;
let serverUrl = null;
let ownsServer = false;
let quitting = false;
let cloudGateway = null;

/** Resolve the harness server entry, preferring the unpacked copy in a build. */
function serverEntry() {
  const appPath = app.getAppPath();
  const unpacked = appPath.replace(/app\.asar$/, 'app.asar.unpacked');
  const candidates = [
    path.join(unpacked, 'dist-server', 'index.js'),
    path.join(appPath, 'dist-server', 'index.js'),
    path.join(unpacked, 'server', 'index.js'),
    path.join(appPath, 'server', 'index.js'),
    path.join(unpacked, 'server', 'index.ts'),
    path.join(appPath, 'server', 'index.ts'),
  ];
  return candidates.find((candidate) => existsSync(candidate)) || candidates[candidates.length - 1];
}

/** Resolve the built renderer directory. */
function webDir() {
  const appPath = app.getAppPath();
  const unpacked = appPath.replace(/app\.asar$/, 'app.asar.unpacked');
  const candidates = [
    path.join(appPath, 'dist'),
    path.join(unpacked, 'dist'),
  ];
  return candidates.find((candidate) => existsSync(candidate)) || path.join(appPath, 'dist');
}

async function isServerUp(url) {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1200) });
    return response.ok;
  } catch {
    return false;
  }
}

// ── BYOK vault ────────────────────────────────────────────────────────────────
// Keys live only in the main process and on disk (OS-encrypted when available).
// The renderer sees masked values; the engine receives keys over loopback.

const VAULT_FILE = 'credentials.vault';
const VAULT_PROVIDERS = new Set(['openrouter', 'deepseek']);

function vaultPath() {
  return path.join(app.getPath('userData'), VAULT_FILE);
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function maskKey(key) {
  if (typeof key !== 'string' || key.length <= 12) return '••••••••';
  return `${key.slice(0, 6)}…${key.slice(-4)}`;
}

function readVault() {
  const empty = { version: 1, providers: {} };
  const file = vaultPath();
  if (!existsSync(file)) return empty;
  try {
    const raw = readFileSync(file);
    const text = encryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    const parsed = JSON.parse(text);
    return {
      version: 1,
      providers: parsed && typeof parsed.providers === 'object' && parsed.providers ? parsed.providers : {},
    };
  } catch (error) {
    console.error('[vault] Could not read stored credentials:', error instanceof Error ? error.message : String(error));
    return empty;
  }
}

function writeVault(vault) {
  const payload = JSON.stringify(vault);
  if (encryptionAvailable()) {
    writeFileSync(vaultPath(), safeStorage.encryptString(payload), { mode: 0o600 });
    return 'os-encrypted';
  }
  throw new Error('OS credential encryption is unavailable. Unlock your keychain before saving API keys.');
}

function vaultStatus() {
  const vault = readVault();
  const describe = (provider) => {
    const entry = vault.providers[provider];
    return entry && typeof entry.key === 'string' && entry.key
      ? { configured: true, masked: maskKey(entry.key), updatedAt: entry.updatedAt || null, source: 'vault' }
      : { configured: false, masked: null, updatedAt: null, source: null };
  };
  return {
    storage: encryptionAvailable() ? 'os-encrypted' : 'plaintext-file',
    credentials: { openrouter: describe('openrouter'), deepseek: describe('deepseek') },
  };
}

function validateVaultKey(provider, key) {
  if (!VAULT_PROVIDERS.has(provider)) throw new Error('Unknown credential provider.');
  const trimmed = typeof key === 'string' ? key.trim() : '';
  if (trimmed.length < 8 || trimmed.length > 300) throw new Error('API keys must be 8–300 characters.');
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) throw new Error('The key contains characters that are not allowed.');
  return trimmed;
}

async function pushCredentialToServer(provider, key) {
  if (!serverUrl) return false;
  try {
    const response = await fetch(`${serverUrl}/api/credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, key }),
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function removeCredentialFromServer(provider) {
  if (!serverUrl) return false;
  try {
    const response = await fetch(`${serverUrl}/api/credentials/${provider}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function syncVaultToServer() {
  const vault = readVault();
  for (const provider of VAULT_PROVIDERS) {
    const key = vault.providers[provider]?.key;
    if (typeof key === 'string' && key) await pushCredentialToServer(provider, key);
  }
}

/**
 * Start the local engine server. In a packaged app it serves the built UI and
 * the harness API from one origin; in development Vite serves the UI and
 * proxies /api to this server.
 */
function startServer({ port = 8787 } = {}) {
  return new Promise((resolve, reject) => {
    const entry = serverEntry();
    if (!existsSync(entry)) {
      reject(new Error(`Harness server entry not found at ${entry}`));
      return;
    }

    const spawnArgs = entry.endsWith('.ts') ? ['--import', 'tsx/esm', entry] : [entry];
    const child = spawn(process.execPath, spawnArgs, {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        ...(isMac ? { PATH: [...new Set([...(process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':'), '/opt/homebrew/bin', '/usr/local/bin', '/Applications/Docker.app/Contents/Resources/bin'])].join(':') } : {}),
        PORT: String(port),
        HOST: '127.0.0.1',
        FLUTTERFORGE_WEB_DIR: webDir(),
        ...(app.isPackaged
          ? { FLUTTERFORGE_DATA_DIR: process.env.FLUTTERFORGE_DATA_DIR || path.join(app.getPath('userData'), '.flutterforge') }
          : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    serverProcess = child;
    ownsServer = true;
    let settled = false;
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(new Error(`Harness server did not start within 30s.\n${stdout}\n${stderr}`.slice(-2000)));
    }, 30_000);

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout = (stdout + text).slice(-8000);
      const match = stdout.match(/flutterforge server: (http:\/\/\S+)/);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        serverUrl = match[1];
        console.log(`[desktop] engine ready at ${serverUrl}`);
        resolve(serverUrl);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
      process.stderr.write(`[harness] ${chunk}`);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      if (serverProcess === child) serverProcess = null;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Harness server exited (code ${code}).\n${stderr}`.slice(-2000)));
      } else if (!quitting) {
        console.error(`[harness] server exited unexpectedly (code ${code})`);
      }
    });
  });
}

function applyProductionCsp() {
  if (isDev) return;
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https: wss: http://127.0.0.1:* http://localhost:*",
    "worker-src 'self' blob:",
    "frame-src 'self' http://127.0.0.1:* http://localhost:* https:",
  ].join('; ');
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

async function ensureServer() {
  if (isDev) {
    // Reuse a developer-started `npm run server` when one is already listening.
    if (await isServerUp('http://127.0.0.1:8787')) {
      serverUrl = 'http://127.0.0.1:8787';
      ownsServer = false;
      return serverUrl;
    }
    return startServer({ port: 8787 });
  }
  // A stable loopback origin preserves desktop sessions across relaunches.
  return startServer({ port: 17878 });
}

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu:action', action);
  }
}

function buildMenu() {
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: () => sendMenuAction('new-project') },
        { label: 'Dashboard', accelerator: 'CmdOrCtrl+Shift+D', click: () => sendMenuAction('dashboard') },
        { type: 'separator' },
        { label: 'Export Project…', accelerator: 'CmdOrCtrl+Shift+E', click: () => sendMenuAction('export') },
        { label: 'Open Project Folder', click: () => sendMenuAction('open-folder') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Workspace',
      submenu: [
        { label: 'AI Builder', accelerator: 'CmdOrCtrl+1', click: () => sendMenuAction('ai-builder') },
        { label: 'Preview', accelerator: 'CmdOrCtrl+2', click: () => sendMenuAction('preview') },
        { label: 'Files', accelerator: 'CmdOrCtrl+3', click: () => sendMenuAction('files') },
        { label: 'Code', accelerator: 'CmdOrCtrl+4', click: () => sendMenuAction('code') },
        { label: 'Terminal', accelerator: 'CmdOrCtrl+5', click: () => sendMenuAction('terminal') },
        { type: 'separator' },
        { label: 'Dependencies', click: () => sendMenuAction('dependencies') },
        { label: 'Versions', click: () => sendMenuAction('versions') },
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: () => sendMenuAction('settings') },
        { label: 'Export', click: () => sendMenuAction('export') },
        { type: 'separator' },
        { label: 'Toggle Bottom Panel', accelerator: 'CmdOrCtrl+J', click: () => sendMenuAction('toggle-bottom-panel') },
      ],
    },
    {
      label: 'Chat',
      submenu: [
        { label: 'New Chat', accelerator: 'CmdOrCtrl+Shift+N', click: () => sendMenuAction('new-chat') },
        { label: 'Focus Composer', accelerator: 'CmdOrCtrl+L', click: () => sendMenuAction('focus-composer') },
        { type: 'separator' },
        { label: 'Retry Last Response', click: () => sendMenuAction('retry-last') },
        { label: 'Copy Last Response', click: () => sendMenuAction('copy-last') },
        { label: 'Stop Generation', accelerator: 'CmdOrCtrl+.', click: () => sendMenuAction('stop-generation') },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' },
        { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' }, { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [])],
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'Keyboard shortcuts',
          click: () => sendMenuAction('shortcuts'),
        },
        {
          label: 'DeepSeek Harness documentation',
          click: () => shell.openExternal('https://github.com/deepseek-ai/deepseek-harness'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    icon: path.join(isDev ? path.join(app.getAppPath(), 'public') : webDir(), 'app-logo.png'),
    width: 1440,
    height: 920,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b0b0f',
    title: 'FlutterForge',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 18 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => { mainWindow.show(); desktopLog('window-ready'); });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    desktopLog('renderer-exit', `${details.reason} (${details.exitCode})`);
    if (!quitting) dialog.showErrorBox('FlutterForge window stopped', 'The workspace renderer stopped. Quit and reopen FlutterForge. Your saved project files are preserved.');
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = [serverUrl, ...(isDev ? [DEV_URL] : [])];
    if (!isTrustedUrl(url, allowed)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  const target = isDev ? DEV_URL : serverUrl ? `${serverUrl}/dashboard` : null;
  if (!target) throw new Error('No renderer URL resolved.');
  mainWindow.loadURL(target).catch((error) => {
    desktopLog('renderer-load-failed', error.code || 'unknown');
    dialog.showErrorBox('FlutterForge could not load', 'The local workspace could not load. Quit and reopen the app. Startup diagnostics are in the application logs folder.');
    console.error('[desktop] failed to load renderer:', error);
  });

  if (process.env.FLUTTERFORGE_SMOKE === '1' && process.argv.includes('--flutterforge-smoke-test')) {
    mainWindow.webContents.once('did-finish-load', () => {
      runSmokeTest(mainWindow).catch((error) => {
        console.error('[smoke] failed:', error);
        app.exit(1);
      });
    });
  }

  return mainWindow;
}

/**
 * Headless-ish CI check: wait for React, capture a screenshot, print a small
 * JSON summary, then quit. Enabled only with FLUTTERFORGE_SMOKE=1.
 */
async function runSmokeTest(window) {
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const forcedTheme = process.env.FLUTTERFORGE_SMOKE_THEME;
  if (forcedTheme === 'dark' || forcedTheme === 'light') {
    await window.webContents.executeJavaScript(`localStorage.setItem('ff-theme', '${forcedTheme}');`);
    await new Promise((resolve) => {
      window.webContents.once('did-finish-load', resolve);
      window.webContents.reloadIgnoringCache();
    });
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  const info = await window.webContents.executeJavaScript(`(async () => {
    let health = null;
    try {
      health = await fetch('/api/harness/health').then((response) => response.json());
    } catch (error) {
      health = { error: String(error) };
    }
    return {
      title: document.title,
      rootChildren: document.getElementById('root')?.childElementCount ?? 0,
      text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 240),
      theme: document.documentElement.getAttribute('data-theme'),
      desktopBridge: Boolean(window.flutterforgeDesktop),
      qaBridge: Boolean(window.flutterforgeDesktop?.qa?.capture),
      vaultBridge: Boolean(window.flutterforgeDesktop?.vault?.setKey),
      health,
    };
  })()`);
  const target = process.env.FLUTTERFORGE_SMOKE_OUT || path.join(process.cwd(), '.tmp', 'desktop-smoke.png');
  try {
    const image = await window.webContents.capturePage();
    writeFileSync(target, image.toPNG());
  } catch (error) {
    console.error('[smoke] screenshot failed:', error);
  }
  console.log(`[smoke] ${JSON.stringify({ ...info, screenshot: target, serverUrl, isDev })}`);
  app.quit();
}

function registerIpc() {
  ipcMain.handle('desktop:info', () => ({
    isDesktop: true,
    platform: process.platform,
    arch: process.arch,
    version: app.getVersion(),
    isDev,
    serverUrl,
    engine: 'local',
  }));

  ipcMain.handle('desktop:pick-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose where FlutterForge should keep generated apps',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  const isWorkspacePath = (target) => {
    const resolved = path.resolve(target);
    const roots = [
      process.env.FLUTTERFORGE_WORKSPACES,
      path.join(app.getPath('userData'), '.flutterforge', 'workspaces'),
      path.join(app.getAppPath(), '.flutterforge', 'workspaces'),
    ].filter(Boolean).map((root) => path.resolve(root));
    return roots.some((root) => resolved === root || resolved.startsWith(`${root}${path.sep}`));
  };
  const isTrustedRenderer = (event) => {
    const frameUrl = event.senderFrame?.url || '';
    return isTrustedUrl(frameUrl, [serverUrl, ...(isDev ? [DEV_URL] : [])]);
  };

  const checkUpdates = require('./updates.cjs').createUpdateChecker({ current: app.getVersion(), platform: process.platform, arch: process.arch });
  ipcMain.handle('desktop:check-updates', event => {
    if (!isTrustedRenderer(event)) return null;
    return checkUpdates();
  });
  ipcMain.handle('desktop:open-update', async event => {
    if (!isTrustedRenderer(event)) return false;
    const update = await checkUpdates();
    if (!update) return false;
    await shell.openExternal(update.url);
    return true;
  });

  ipcMain.handle('desktop:open-path', async (event, target) => {
    if (!isTrustedRenderer(event)) return { ok: false, error: 'Untrusted renderer.' };
    if (typeof target !== 'string' || target.trim() === '') return { ok: false, error: 'Invalid path.' };
    const resolved = path.resolve(target);
    if (!isWorkspacePath(resolved)) return { ok: false, error: 'Only FlutterForge workspace paths can be opened.' };
    if (!existsSync(resolved)) return { ok: false, error: 'Path does not exist.' };
    const error = await shell.openPath(resolved);
    return error ? { ok: false, error } : { ok: true };
  });

  ipcMain.handle('desktop:show-item', (event, target) => {
    if (!isTrustedRenderer(event)) return false;
    if (typeof target !== 'string' || target.trim() === '') return false;
    const resolved = path.resolve(target);
    if (!isWorkspacePath(resolved)) return false;
    shell.showItemInFolder(resolved);
    return true;
  });

  ipcMain.handle('desktop:harness-health', async () => {
    if (!serverUrl) return { ok: false, error: 'Harness server is not running.' };
    try {
      const response = await fetch(`${serverUrl}/api/harness/health`, { signal: AbortSignal.timeout(3000) });
      return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  let qaInFlight = false;
  ipcMain.handle('qa:capture', async (event, payload) => {
    if (!isTrustedRenderer(event)) return { ok: false, error: 'Untrusted renderer.' };
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid capture request.' };
    if (qaInFlight) return { ok: false, error: 'A visual QA sweep is already running.' };
    qaInFlight = true;
    try {
      return await captureScreens({
        url: typeof payload.url === 'string' ? payload.url : '',
        baseUrl: serverUrl || undefined,
        projectId: typeof payload.projectId === 'string' ? payload.projectId : 'project',
        outputRoot: path.join(app.getPath('userData'), 'qa'),
      });
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      qaInFlight = false;
    }
  });

  ipcMain.handle('vault:status', (event) => {
    if (!isTrustedRenderer(event)) return { ok: false, error: 'Untrusted renderer.' };
    return { ok: true, ...vaultStatus() };
  });

  ipcMain.handle('vault:set-key', async (event, provider, key) => {
    if (!isTrustedRenderer(event)) return { ok: false, error: 'Untrusted renderer.' };
    try {
      const trimmed = validateVaultKey(provider, key);
      const vault = readVault();
      vault.providers[provider] = { key: trimmed, updatedAt: new Date().toISOString() };
      const storage = writeVault(vault);
      const synced = await pushCredentialToServer(provider, trimmed);
      return { ok: true, storage, synced, ...vaultStatus() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('vault:remove-key', async (event, provider) => {
    if (!isTrustedRenderer(event)) return { ok: false, error: 'Untrusted renderer.' };
    try {
      if (!VAULT_PROVIDERS.has(provider)) return { ok: false, error: 'Unknown credential provider.' };
      const vault = readVault();
      delete vault.providers[provider];
      const storage = writeVault(vault);
      const synced = await removeCredentialFromServer(provider);
      return { ok: true, storage, synced, ...vaultStatus() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

function stopServer() {
  if (cloudGateway) { void cloudGateway.close(); cloudGateway = null; }
  if (!serverProcess || !ownsServer) return;
  quitting = true;
  const child = serverProcess;
  serverProcess = null;
  try {
    if (isWindows) spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { windowsHide: true });
    else child.kill('SIGTERM');
  } catch {
    // best effort
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  desktopLog('second-instance-handoff');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else if (app.isReady() && serverUrl) {
      createWindow();
    }
  });

  app.whenReady().then(async () => {
    desktopLog('starting', `${app.getVersion()} ${process.arch}`);
    app.setAboutPanelOptions({
      applicationName: 'FlutterForge',
      applicationVersion: app.getVersion(),
      copyright: 'FlutterForge — DeepSeek Harness engine',
    });
    try {
      await ensureServer();
      await syncVaultToServer();
      applyProductionCsp();
      registerIpc();
      buildMenu();
      createWindow();
    } catch (error) {
      dialog.showErrorBox(
        'FlutterForge could not start',
        `${error instanceof Error ? error.message : String(error)}\n\nCheck that port 17878 is available and the bundled engine files are present. Docker is required for Flutter generation.`,
      );
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        if (serverUrl) {
          createWindow();
          return;
        }
        ensureServer().then(createWindow).catch((error) => {
          console.error('[desktop] activate failed:', error);
        });
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});

app.on('before-quit', () => {
  quitting = true;
  stopServer();
});

process.on('exit', stopServer);
