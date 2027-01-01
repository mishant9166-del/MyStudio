import { app, BrowserWindow, ipcMain, screen, dialog, desktopCapturer, safeStorage, session } from 'electron';
import path from 'path';
import crypto from 'crypto';
import { exec, execFile, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import { pathToFileURL } from 'url';
import {
  verifyOfflineLicenseToken,
  recordOnlineVerification,
  getPersistedLicenseLock,
  setPersistedLicenseLock,
} from './offlineLicense';
import { registerAiIpcHandlers } from './ai/aiService';
import { createFileLogger, type LogLevel } from './logger';
import { registerEditorIpcHandlers } from './editorIpc';
import { registerVoiceoverIpcHandlers } from './voiceoverIpc';
import { registerEndScreenIpcHandlers } from './endScreenIpc';
import { registerEditorExportIpcHandlers } from './editorExportIpc';
import { registerSessionIpcHandlers } from './sessionIpc';
import { registerAudioCacheIpcHandlers } from './audioCacheIpc';
import { registerWhisperIpcHandlers } from './whisperIpc';
import { registerSilenceIpcHandlers } from './silenceIpc';
import {
  loadSceneStateFromDisk,
  saveSceneStateToDisk,
  saveMigrationBackupToDisk,
} from './sceneStorage';
import {
  loadMagicEffectsFromDisk,
  saveMagicEffectsToDisk,
  importMagicEffectFilesToDisk,
  type MagicEffectsLibraryDiskState,
} from './magicEffectsStorage';
import {
  globalMediaAllowlist,
} from './mediaProtocolHelpers';
import {
  registerMediaProtocolHandler,
  registerMediaProtocolPrivileges,
} from './mediaProtocol';
import { runPreLaunchOriginMigration } from './originMigration';
import { hasLegacyLevelDbStorage } from './originMigrationHelpers';
import { isFfmpegStreamingActive, registerFfmpegStreamingIpc } from './streamingIpc';
import {
  createStreamingRecordingWriter,
  discardRecoverableRecording,
  formatDiskError,
  listRecoverableRecordings,
  type StreamingRecordingWriter,
} from './recordingWriter';

const appLogger = createFileLogger(path.join(app.getPath('userData'), 'logs'), {
  fileName: 'mystudio.log',
  maxBytes: 2 * 1024 * 1024,
  mirrorToConsole: true,
});

process.on('uncaughtException', (error) => {
  appLogger.error('main:uncaughtException', error.message, error);
});

process.on('unhandledRejection', (reason) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  appLogger.error('main:unhandledRejection', message, reason);
});

appLogger.info('main', 'MyStudio main process initialized', {
  platform: process.platform,
  nodeVersion: process.version,
  logFile: appLogger.logFilePath,
});

const isDev = process.env.NODE_ENV === 'development';
const isMac = process.platform === 'darwin';
let adminServerProcess: ChildProcess | null = null;
let mainWindowRef: BrowserWindow | null = null;
let overlayWindowRef: BrowserWindow | null = null;
let isMainWindowHidden = false;
let isSavingRecording = false;

interface GeneralRuntimeSettings {
  asyncFrame: boolean;
  keepSources: boolean;
  overlayMode: boolean;
  showLogo: boolean;
  betaDevice: boolean;
  hwAccelMode: string;
  hwBufferMode: string;
  videoDevice: string;
  virtualCameras?: Array<{ id: string; name: string; builtIn?: boolean }>;
}

const GENERAL_SETTINGS_FILE = path.join(app.getPath('userData'), 'general-settings.json');

function readPersistedGeneralSettings(): GeneralRuntimeSettings {
  const defaults: GeneralRuntimeSettings = {
    asyncFrame: false,
    keepSources: false,
    overlayMode: true,
    showLogo: true,
    betaDevice: false,
    hwAccelMode: 'Auto (Use when available)',
    hwBufferMode: 'Double Buffer (recommended)',
    videoDevice: '<System Default>',
  };
  try {
    if (fs.existsSync(GENERAL_SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GENERAL_SETTINGS_FILE, 'utf8'));
      const merged = { ...defaults, ...parsed };
      if (merged.hwBufferMode === 'Double Buffer') {
        merged.hwBufferMode = 'Double Buffer (recommended)';
      }
      return merged;
    }
  } catch {}
  return defaults;
}

function writePersistedGeneralSettings(next: GeneralRuntimeSettings): void {
  try {
    fs.mkdirSync(path.dirname(GENERAL_SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(GENERAL_SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {}
}

let generalSettings: GeneralRuntimeSettings = readPersistedGeneralSettings();
const bootHwAccelMode = generalSettings.hwAccelMode;
const bootVideoDevice = generalSettings.videoDevice;

// Apply GPU / Hardware Acceleration backend before app.whenReady()
if (bootHwAccelMode === 'Disable') {
  app.disableHardwareAcceleration();
} else {
  if (bootHwAccelMode === 'OpenGL (Hardware)') {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'gl');
  } else if (bootHwAccelMode === 'Metal (Hardware)' && isMac) {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'metal');
  } else if (bootHwAccelMode === 'DirectX 11 (Hardware)' && process.platform === 'win32') {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'd3d11');
  }

  if (bootVideoDevice && bootVideoDevice !== '<System Default>') {
    const lowerDev = bootVideoDevice.toLowerCase();
    if (lowerDev.includes('nvidia') || lowerDev.includes('radeon') || lowerDev.includes('amd') || lowerDev.includes('pro')) {
      app.commandLine.appendSwitch('force_high_performance_gpu');
    } else if (lowerDev.includes('intel') || lowerDev.includes('uhd') || lowerDev.includes('iris')) {
      app.commandLine.appendSwitch('force_low_power_gpu');
    }
  }
}

function closeOverlayMiniWindow() {
  if (overlayWindowRef && !overlayWindowRef.isDestroyed()) {
    overlayWindowRef.close();
  }
  overlayWindowRef = null;
}

function createOverlayMiniWindow() {
  if (!generalSettings.overlayMode || !mainWindowRef || mainWindowRef.isDestroyed()) return;
  if (overlayWindowRef && !overlayWindowRef.isDestroyed()) {
    overlayWindowRef.showInactive();
    return;
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  const width = 236;
  const height = 78;
  const x = Math.round(workArea.x + workArea.width - width - 18);
  const y = Math.round(workArea.y + workArea.height - height - 18);

  const overlayWin = new BrowserWindow({
    width,
    height,
    minWidth: width,
    maxWidth: width,
    minHeight: height,
    maxHeight: height,
    useContentSize: true,
    x,
    y,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    ...(isMac ? { type: 'panel' as const } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  if (isMac) {
    overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlayWin.setAlwaysOnTop(true, 'floating');
  }
  overlayWin.setBounds({ x, y, width, height });

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  html, body { width: 100%; height: 100%; background: transparent; overflow: hidden; }
  .card {
    width: 100%; height: 100%; border-radius: 12px;
    background: rgba(17, 24, 39, 0.94); border: 1px solid rgba(56, 189, 248, 0.45);
    color: #f8fafc; padding: 10px 12px; display: flex; flex-direction: column; justify-content: space-between;
    -webkit-app-region: drag;
  }
  .top { display: flex; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: #e2e8f0; }
  .dot { width: 7px; height: 7px; border-radius: 999px; background: #00b4ff; box-shadow: 0 0 6px #00b4ff; }
  .sub { font-size: 10px; color: #94a3b8; }
  .actions { display: flex; gap: 6px; -webkit-app-region: no-drag; }
  a.btn {
    flex: 1; text-align: center; text-decoration: none; font-size: 10.5px; font-weight: 600;
    padding: 5px 8px; border-radius: 7px; cursor: pointer;
  }
  a.restore { background: #00a9eb; color: #ffffff; }
  a.restore:hover { background: #0284c7; }
  a.dismiss { background: rgba(255,255,255,0.09); color: #cbd5e1; }
  a.dismiss:hover { background: rgba(255,255,255,0.16); }
</style>
</head>
<body>
  <div class="card">
    <div class="top">
      <div class="brand"><span class="dot"></span><span>MyStudio</span></div>
      <span class="sub">Overlay Mode</span>
    </div>
    <div class="actions">
      <a class="btn restore" href="https://overlay.mystudio.local/restore">Open Studio</a>
      <a class="btn dismiss" href="https://overlay.mystudio.local/close">Hide</a>
    </div>
  </div>
</body>
</html>`;

  overlayWin.once('ready-to-show', () => {
    if (!overlayWin.isDestroyed()) overlayWin.showInactive();
  });
  overlayWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  overlayWin.webContents.on('will-navigate', (navEvent, url) => {
    navEvent.preventDefault();
    if (url.startsWith('https://overlay.mystudio.local/restore')) {
      closeOverlayMiniWindow();
      if (mainWindowRef && !mainWindowRef.isDestroyed()) {
        if (mainWindowRef.isMinimized()) mainWindowRef.restore();
        mainWindowRef.show();
        mainWindowRef.focus();
      }
    } else if (url.startsWith('https://overlay.mystudio.local/close')) {
      closeOverlayMiniWindow();
    }
  });
  overlayWin.on('closed', () => {
    if (overlayWindowRef === overlayWin) overlayWindowRef = null;
  });
  overlayWindowRef = overlayWin;
}

function applyWindowHiddenState(win: BrowserWindow, hidden: boolean) {
  isMainWindowHidden = hidden;
  if (!win.isDestroyed()) {
    const keepAwake = generalSettings.keepSources || activeStreamWriter !== null || isFfmpegStreamingActive();
    win.webContents.setBackgroundThrottling(hidden ? !keepAwake : false);
    win.webContents.send('window:visibility-change', hidden);
  }
  if (hidden && generalSettings.overlayMode) {
    createOverlayMiniWindow();
  } else if (!hidden) {
    closeOverlayMiniWindow();
  }
}

function ensureAdminServerRunning() {
  if (!isDev || adminServerProcess) return;

  const adminDir = path.join(__dirname, '../../../admin');
  const adminServerPath = path.join(adminDir, 'server.js');
  if (!fs.existsSync(adminServerPath)) return;

  const socket = net.createConnection({ port: 3001, host: '127.0.0.1' });
  socket.once('connect', () => {
    socket.destroy();
  });
  socket.once('error', () => {
    socket.destroy();
    try {
      const child = spawn(process.execPath, [adminServerPath], {
        cwd: adminDir,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      adminServerProcess = child;
      child.stdout?.on('data', (chunk: Buffer) => {
        console.log(`[AdminAuth] ${chunk.toString().trim()}`);
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        console.error(`[AdminAuth] ${chunk.toString().trim()}`);
      });
      child.on('exit', () => {
        if (adminServerProcess === child) {
          adminServerProcess = null;
        }
      });
    } catch (err) {
      console.error('Failed to auto-start admin auth server:', err);
    }
  });
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    titleBarStyle: 'hidden',
    ...(isMac ? {
      trafficLightPosition: { x: 16, y: 14 },
    } : {}),
    ...(process.platform === 'win32' ? {
      titleBarOverlay: (() => {
        const dark = readPersistedAppSession().theme === 'dark';
        return {
          color: dark ? '#191A1D' : '#ffffff',
          symbolColor: dark ? '#C4C6CC' : '#475569',
          height: 32,
        };
      })()
    } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false,
    },
  });

  mainWindow.setMenu(null);

  if (isDev) {
    const loadDevServer = () => {
      mainWindow.loadURL('http://localhost:3000').catch(() => {
        setTimeout(loadDevServer, 500);
      });
    };
    loadDevServer();
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadURL('app://mystudio/index.html');
  }

  mainWindowRef = mainWindow;

  mainWindow.on('close', (event) => {
    if (!isSavingRecording) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Keep Saving', 'Close Anyway'],
      defaultId: 0,
      cancelId: 0,
      title: 'Recording Still Saving',
      message: 'Your recording is still being saved to disk.',
      detail: 'Closing now may leave the final video incomplete. The partial file can be recovered on restart.',
    });
    if (choice !== 1) {
      event.preventDefault();
    }
  });

  // Handle reload shortcut (Ctrl+R on Windows / Cmd+R on Mac)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const isCmdOrCtrl = isMac ? input.meta : input.control;
    if (isCmdOrCtrl && input.key.toLowerCase() === 'r') {
      mainWindow.webContents.reload();
      event.preventDefault();
    }
  });

  // Track fullscreen changes to notify renderer
  mainWindow.on('enter-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-change', true);
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-change', false);
  });

  // Track minimize / hide / restore for Overlay Mode & background capture persistence
  mainWindow.on('minimize', () => applyWindowHiddenState(mainWindow, true));
  mainWindow.on('hide', () => applyWindowHiddenState(mainWindow, true));
  mainWindow.on('restore', () => applyWindowHiddenState(mainWindow, false));
  mainWindow.on('show', () => applyWindowHiddenState(mainWindow, false));
  mainWindow.on('focus', () => {
    if (isMainWindowHidden || overlayWindowRef) {
      applyWindowHiddenState(mainWindow, false);
    }
  });
  mainWindow.on('close', () => closeOverlayMiniWindow());
  mainWindow.on('closed', () => {
    closeOverlayMiniWindow();
    if (mainWindowRef === mainWindow) mainWindowRef = null;
  });

  // Handle hot-reloads and page navigation safely
  mainWindow.webContents.on('did-finish-load', () => {
    if (nativeEngine) {
      try {
        if (activeCameras.size > 0) nativeEngine.stopCamera();
        if (activeScreens.size > 0) nativeEngine.stopScreen();
      } catch (e) {
        console.error("Error stopping native engine on reload:", e);
      }
    }
    activeCameras.clear();
    activeScreens.clear();
  });
}

registerMediaProtocolPrivileges();

app.whenReady().then(async () => {
  // Check legacy file:// storage BEFORE registerMediaProtocolHandler() touches session.defaultSession,
  // so fresh profiles skip backup and migration instead of racing Chromium's empty leveldb init.
  const hadLegacyStorageBeforeSession = hasLegacyLevelDbStorage(app.getPath('userData'));
  const rendererRoot = path.join(__dirname, '../renderer');
  registerMediaProtocolHandler(
    rendererRoot,
    process.env.NODE_ENV === 'development' || !app.isPackaged,
    (level, msg) => {
      if (level === 'error') appLogger.error('protocol', msg);
      else if (level === 'warn') appLogger.warn('protocol', msg);
      else appLogger.info('protocol', msg);
    },
    () => mainWindowRef
  );

  // Back up and migrate legacy file:// localStorage to app://mystudio BEFORE main window loads.
  // If migration fails, show the backup path and close instead of opening with empty data.
  isRunningOriginMigration = true;
  const migration = await runPreLaunchOriginMigration(
    path.join(rendererRoot, 'index.html'),
    appLogger,
    hadLegacyStorageBeforeSession
  );
  isRunningOriginMigration = false;
  if (!migration.ok) {
    app.quit();
    return;
  }
  // Automatically approve media, clipboard, and notification permissions
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return [
      'media',
      'camera',
      'microphone',
      'display-capture',
      'notifications',
      'clipboard-read',
      'clipboard-sanitized-write',
    ].includes(permission);
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (
      [
        'media',
        'camera',
        'microphone',
        'display-capture',
        'notifications',
        'clipboard-read',
        'clipboard-sanitized-write',
      ].includes(permission)
    ) {
      return callback(true);
    }
    callback(false);
  });

  ensureAdminServerRunning();
  registerAiIpcHandlers(getFfmpegPath);

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      if (pendingDisplaySourceId) {
        const targetId = pendingDisplaySourceId;
        pendingDisplaySourceId = null;
        const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] });
        const matched = sources.find(s => s.id === targetId);
        if (matched) {
          return callback({ video: matched });
        }
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      callback(sources[0] ? { video: sources[0] } : {});
    } catch (err) {
      console.error('setDisplayMediaRequestHandler error:', err);
      callback({});
    }
  });
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('will-quit', () => {
  stopVcamLoopbackServer();
  if (adminServerProcess && !adminServerProcess.killed) {
    adminServerProcess.kill();
    adminServerProcess = null;
  }
});

let isRunningOriginMigration = false;

app.on('window-all-closed', () => {
  if (isRunningOriginMigration) return;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Load the N-API C++ Engine
let nativeEngine: any;
try {
  // Determine path based on dev/prod environment
  const enginePath = isDev 
    ? path.join(__dirname, '../../../engine/build/Release/VideoStudioEngine.node')
    : path.join(process.resourcesPath, 'VideoStudioEngine.node');
  
  // Add the directory of the .node file to the PATH so that Windows can find the FFmpeg DLLs sitting next to it
  const engineDir = path.dirname(enginePath);
  process.env.PATH = `${engineDir}${path.delimiter}${process.env.PATH}`;
  
  console.log('Main Process: Loading native C++ engine at', enginePath);
  nativeEngine = require(enginePath);
} catch (e: any) {
  console.error('Failed to load native engine:', e.message);
}

// IPC Handlers
ipcMain.handle('window:toggle-fullscreen', () => {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  if (win) {
    const nextState = !win.isFullScreen();
    win.setFullScreen(nextState);
    return nextState;
  }
  return false;
});

ipcMain.handle('window:is-fullscreen', () => {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  return win ? win.isFullScreen() : false;
});

ipcMain.handle('camera:list', async () => {
  if (nativeEngine && nativeEngine.getCameras) return nativeEngine.getCameras();
  return [];
});

ipcMain.handle('display:list', async () => {
  if (nativeEngine && nativeEngine.getDisplays) return nativeEngine.getDisplays();
  try {
    const displays = screen.getAllDisplays();
    const primaryId = screen.getPrimaryDisplay().id;
    return displays.map((d, index) => ({
      id: d.id.toString(),
      name: `Display ${index + 1} (${d.bounds.width}x${d.bounds.height})`,
      width: d.bounds.width,
      height: d.bounds.height,
      isPrimary: d.id === primaryId
    }));
  } catch {
    return [];
  }
});

ipcMain.handle('screen:get-source-id', async (event, displayId: string) => {
  if (displayId && displayId.startsWith('window:')) {
    return displayId;
  }
  try {
    const sources = await desktopCapturer.getSources({ 
      types: ['screen'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false
    });
    if (!sources || sources.length === 0) return null;
    const matched = sources.find(s => s.display_id === displayId)
                 || sources.find(s => s.id.includes(displayId))
                 || sources[parseInt(displayId, 10)]
                 || sources[0];
    return matched ? matched.id : sources[0].id;
  } catch (err) {
    console.error('Error getting desktopCapturer source id:', err);
    return null;
  }
});

ipcMain.handle('screen:list-windows', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false
    });
    const ignored = new Set(['Program Manager', 'MSCTFIME UI', 'Default IME', 'MYSTUDIO', 'MyStudio']);
    return sources
      .filter(s => s.name && s.name.trim().length > 0 && !ignored.has(s.name.trim()))
      .map(s => ({ id: s.id, name: s.name }));
  } catch (err) {
    console.error('Error listing windows:', err);
    return [];
  }
});

ipcMain.handle('screen:select-area', async () => {
  const targetDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x: dx, y: dy, width: dw, height: dh } = targetDisplay.bounds;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: any) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const areaWin = new BrowserWindow({
      x: dx,
      y: dy,
      width: dw,
      height: dh,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      enableLargerThanScreen: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    areaWin.setAlwaysOnTop(true, 'screen-saver');

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    overflow: hidden; background: rgba(0, 0, 0, 0.35);
    cursor: crosshair; user-select: none; font-family: system-ui, -apple-system, sans-serif;
  }
  #hint {
    position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
    background: rgba(15, 23, 42, 0.9); color: #fff;
    padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 500;
    border: 1px solid rgba(255,255,255,0.18); pointer-events: none;
  }
  #box {
    position: fixed; display: none;
    border: 2px solid #0088FF;
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
    background: transparent; pointer-events: none;
  }
  #dims {
    position: absolute; bottom: -26px; left: 0;
    background: #0088FF; color: #fff; font-size: 11px; font-weight: 600;
    padding: 2px 7px; border-radius: 4px; white-space: nowrap;
  }
</style>
</head>
<body>
  <div id="hint">Drag to select capture area • Press Esc to cancel</div>
  <div id="box"><div id="dims"></div></div>
  <script>
    const box = document.getElementById('box');
    const dims = document.getElementById('dims');
    const hint = document.getElementById('hint');
    let startX = 0, startY = 0, dragging = false;

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') document.title = '__CANCEL__';
    });
    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      document.title = '__CANCEL__';
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      hint.style.display = 'none';
      box.style.display = 'block';
      box.style.left = startX + 'px';
      box.style.top = startY + 'px';
      box.style.width = '0px';
      box.style.height = '0px';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = x + 'px';
      box.style.top = y + 'px';
      box.style.width = w + 'px';
      box.style.height = h + 'px';
      dims.textContent = Math.round(w) + ' × ' + Math.round(h);
    });
    window.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      if (w < 16 || h < 16) {
        document.title = '__CANCEL__';
        return;
      }
      document.title = '__AREA__:' + JSON.stringify({
        x: x / window.innerWidth,
        y: y / window.innerHeight,
        w: w / window.innerWidth,
        h: h / window.innerHeight,
        widthPx: Math.round(w),
        heightPx: Math.round(h)
      });
    });
  </script>
</body>
</html>`;

    areaWin.webContents.on('page-title-updated', (_e, title) => {
      if (title === '__CANCEL__') {
        if (!areaWin.isDestroyed()) areaWin.close();
        finish(null);
      } else if (title.startsWith('__AREA__:')) {
        try {
          const parsed = JSON.parse(title.slice('__AREA__:'.length));
          if (!areaWin.isDestroyed()) areaWin.close();
          finish({
            displayId: targetDisplay.id.toString(),
            areaNorm: { x: parsed.x, y: parsed.y, w: parsed.w, h: parsed.h },
            widthPx: parsed.widthPx,
            heightPx: parsed.heightPx
          });
        } catch {
          if (!areaWin.isDestroyed()) areaWin.close();
          finish(null);
        }
      }
    });

    areaWin.on('closed', () => finish(null));
    areaWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {
      if (!areaWin.isDestroyed()) areaWin.close();
      finish(null);
    });
  });
});

// Capture Router to share physical streams
const activeCameras = new Map<string, Set<string>>(); // deviceId -> set of sourceIds
const activeScreens = new Map<string, Set<string>>(); // displayId -> set of sourceIds
const stopCameraTimeouts = new Map<string, NodeJS.Timeout>();
const stopScreenTimeouts = new Map<string, NodeJS.Timeout>();

const pendingAsyncFrames = new Map<string, {
  sender: Electron.WebContents;
  queue: Array<{ buffer: Buffer; width: number; height: number }>;
  scheduled: boolean;
}>();

function getMaxBufferQueueSize(): number {
  if (generalSettings.hwBufferMode === 'Triple Buffer') return 3;
  if (generalSettings.hwBufferMode === 'Double Buffer (recommended)') return 2;
  return 1;
}

function sendVideoFrameToRenderer(
  sender: Electron.WebContents,
  sourceId: string,
  frameBuffer: Buffer,
  width: number,
  height: number
) {
  if (sender.isDestroyed()) return;
  if (isMainWindowHidden && !generalSettings.keepSources) return;

  const isSingleBuffer = generalSettings.hwBufferMode === 'Single Buffer';
  if (!generalSettings.asyncFrame && isSingleBuffer) {
    sender.send(`video:frame:${sourceId}`, frameBuffer, width, height);
    return;
  }

  const maxQueue = getMaxBufferQueueSize();
  let entry = pendingAsyncFrames.get(sourceId);
  if (!entry) {
    entry = { sender, queue: [], scheduled: false };
    pendingAsyncFrames.set(sourceId, entry);
  }
  entry.sender = sender;

  if (entry.queue.length >= maxQueue) {
    entry.queue.shift();
  }
  entry.queue.push({ buffer: frameBuffer, width, height });

  if (!entry.scheduled) {
    entry.scheduled = true;
    const flushNext = () => {
      const current = pendingAsyncFrames.get(sourceId);
      if (!current || current.queue.length === 0) {
        if (current) current.scheduled = false;
        return;
      }
      const nextFrame = current.queue.shift()!;
      if (!current.sender.isDestroyed() && !(isMainWindowHidden && !generalSettings.keepSources)) {
        current.sender.send(`video:frame:${sourceId}`, nextFrame.buffer, nextFrame.width, nextFrame.height);
      }
      if (current.queue.length > 0) {
        setImmediate(flushNext);
      } else {
        current.scheduled = false;
      }
    };
    setImmediate(flushNext);
  }
}

ipcMain.handle('camera:start', async (event, deviceId: string, sourceId: string) => {
  if (!nativeEngine) return false;
  
  if (stopCameraTimeouts.has(deviceId)) {
    clearTimeout(stopCameraTimeouts.get(deviceId)!);
    stopCameraTimeouts.delete(deviceId);
  }

  if (!activeCameras.has(deviceId)) {
    activeCameras.set(deviceId, new Set([sourceId]));
    
    // Start native capture once; if it returns false, clean up and let renderer use WebRTC fallback
    const ok = nativeEngine.startCamera(deviceId, (frameBuffer: Buffer, width: number, height: number) => {
      // Fan out to all sources using this camera
      const sources = activeCameras.get(deviceId);
      if (sources) {
        for (const sId of sources) {
          sendVideoFrameToRenderer(event.sender, sId, frameBuffer, width, height);
        }
      }
    });
    if (!ok) {
      activeCameras.delete(deviceId);
      return false;
    }
  } else {
    // Already running, just add the source to the fan-out
    activeCameras.get(deviceId)?.add(sourceId);
  }
  return true;
});

ipcMain.handle('camera:stop', async (event, sourceId: string) => {
  pendingAsyncFrames.delete(sourceId);
  if (!nativeEngine) return;
  // Find which camera this source belongs to
  for (const [deviceId, sources] of activeCameras.entries()) {
    if (sources.has(sourceId)) {
      sources.delete(sourceId);
      if (sources.size === 0) {
        // Delay stopping the hardware to prevent thrashing during scene switching
        const timeout = setTimeout(() => {
          if (activeCameras.has(deviceId) && activeCameras.get(deviceId)!.size === 0) {
            try { nativeEngine.stopCamera(); } catch(e) {}
            activeCameras.delete(deviceId);
          }
          stopCameraTimeouts.delete(deviceId);
        }, 1500);
        stopCameraTimeouts.set(deviceId, timeout);
      }
      break;
    }
  }
});

ipcMain.handle('display:start', async (event, displayId: string, sourceId: string) => {
  if (!nativeEngine) return false;
  
  if (!activeScreens.has(displayId)) {
    activeScreens.set(displayId, new Set([sourceId]));
    if (stopScreenTimeouts.has(displayId)) {
      clearTimeout(stopScreenTimeouts.get(displayId)!);
      stopScreenTimeouts.delete(displayId);
    }
    
    nativeEngine.startScreen(displayId, (frameBuffer: Buffer, width: number, height: number) => {
      const sources = activeScreens.get(displayId);
      if (sources) {
        for (const sId of sources) {
          sendVideoFrameToRenderer(event.sender, sId, frameBuffer, width, height);
        }
      }
    });
  } else {
    activeScreens.get(displayId)?.add(sourceId);
  }
  return true;
});

ipcMain.handle('display:stop', async (event, sourceId: string) => {
  pendingAsyncFrames.delete(sourceId);
  if (!nativeEngine) return;
  for (const [displayId, sources] of activeScreens.entries()) {
    if (sources.has(sourceId)) {
      sources.delete(sourceId);
      if (sources.size === 0) {
        const timeout = setTimeout(() => {
          if (activeScreens.has(displayId) && activeScreens.get(displayId)!.size === 0) {
            try { nativeEngine.stopScreen(); } catch(e) {}
            activeScreens.delete(displayId);
          }
          stopScreenTimeouts.delete(displayId);
        }, 1500);
        stopScreenTimeouts.set(displayId, timeout);
      }
      break;
    }
  }
});

ipcMain.handle('powerpoint:select', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'PowerPoint', extensions: ['ppt', 'pptx'] }]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

let pendingDisplaySourceId: string | null = null;

function startOffscreenSlideShow(filePath: string): Promise<void> {
  const escapedPath = filePath.replace(/'/g, "''");
  const script = `
    $ErrorActionPreference = 'Stop'
    function Invoke-WithRetry($scriptBlock) {
      for ($i = 0; $i -lt 15; $i++) {
        try { return & $scriptBlock }
        catch {
          if ($_.Exception.HResult -eq -2147418111 -or $_.Exception.Message -match 'RPC_E_CALL_REJECTED') {
            Start-Sleep -Milliseconds 250
          } else { throw }
        }
      }
      return & $scriptBlock
    }
    $ppt = Invoke-WithRetry {
      try { [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application') }
      catch { New-Object -ComObject PowerPoint.Application }
    }
    Invoke-WithRetry { $ppt.Visible = -1 }
    try {
      while ($ppt.SlideShowWindows.Count -gt 0) {
        $ppt.SlideShowWindows.Item(1).View.Exit()
      }
    } catch {}
    $presentation = Invoke-WithRetry { $ppt.Presentations.Open('${escapedPath}') }
    $settings = $presentation.SlideShowSettings
    $settings.ShowType = 2
    $win = Invoke-WithRetry { $settings.Run() }
    Start-Sleep -Milliseconds 300
    Invoke-WithRetry {
      $win.Width = 960
      $win.Height = 540
      $win.Left = 10000
      $win.Top = 0
    }
    try {
      Invoke-WithRetry { $win.View.PointerType = 3 }
    } catch {}
  `;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-EncodedCommand', encoded], (err, _stdout, stderr) => {
      if (err) {
        console.error('PowerPoint Start Error:', err);
        if (stderr) console.error('PowerPoint Start Stderr:', stderr);
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

ipcMain.handle('powerpoint:start', async (event, sourceId: string, filePath: string) => {
  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';
  
  if (isWin) {
    try {
      await startOffscreenSlideShow(filePath);
    } catch (e) {
      console.error('Failed to start off-screen PowerPoint slideshow:', e);
    }
  } else if (isMac) {
    // Note: Mac uses POSIX paths or Mac paths, AppleScript might need POSIX file conversion
    const appleScript = `
      tell application "Microsoft PowerPoint"
        activate
        open (POSIX file "${filePath}")
        run slide show slide show settings of active presentation
      end tell
    `;
    exec(`osascript -e '${appleScript}'`);
  }

  // Look up the Slide Show window source after startOffscreenSlideShow resolves
  for (let i = 0; i < 20; i++) {
    const sources = await desktopCapturer.getSources({ types: ['window'] });

    const slideShowWindow = sources.find(s =>
      s.name.toLowerCase().includes('slide show') ||
      s.name.toLowerCase().includes('diaporama')
    );

    const pptWindow = slideShowWindow || (i === 19 ? sources.find(s =>
      s.name.toLowerCase().includes('powerpoint') ||
      s.name.toLowerCase().includes(path.basename(filePath).toLowerCase())
    ) : undefined);

    if (pptWindow) {
      console.log("Found PowerPoint window:", pptWindow.name);
      await new Promise(r => setTimeout(r, 800));
      BrowserWindow.getAllWindows()[0]?.focus();
      pendingDisplaySourceId = pptWindow.id;
      return pptWindow.id;
    }

    await new Promise(r => setTimeout(r, 500));
  }
  return null;
});

ipcMain.handle('powerpoint:next', async () => {
  if (process.platform === 'win32') {
    const ps = `$ppt = [System.Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application'); if ($ppt.SlideShowWindows.Count -gt 0) { $ppt.SlideShowWindows.Item(1).View.Next() } elseif ($ppt.ActiveWindow) { $cur = $ppt.ActiveWindow.View.Slide.SlideIndex; $tot = $ppt.ActivePresentation.Slides.Count; if ($cur -lt $tot) { $ppt.ActiveWindow.View.GotoSlide($cur + 1) } }`;
    exec(`powershell -Command "${ps}"`, (err) => {
      if (err) console.error('PowerPoint Next Error:', err.message);
    });
  } else if (process.platform === 'darwin') {
    exec(`osascript -e 'tell application "Microsoft PowerPoint" to go to next slide slide show view of slide show window 1'`);
  }
});

ipcMain.handle('powerpoint:prev', async () => {
  if (process.platform === 'win32') {
    const ps = `$ppt = [System.Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application'); if ($ppt.SlideShowWindows.Count -gt 0) { $ppt.SlideShowWindows.Item(1).View.Previous() } elseif ($ppt.ActiveWindow) { $cur = $ppt.ActiveWindow.View.Slide.SlideIndex; if ($cur -gt 1) { $ppt.ActiveWindow.View.GotoSlide($cur - 1) } }`;
    exec(`powershell -Command "${ps}"`, (err) => {
      if (err) console.error('PowerPoint Prev Error:', err.message);
    });
  } else if (process.platform === 'darwin') {
    exec(`osascript -e 'tell application "Microsoft PowerPoint" to go to previous slide slide show view of slide show window 1'`);
  }
});

ipcMain.handle('powerpoint:stop', async () => {
  if (process.platform === 'win32') {
    const ps = `$ppt = [System.Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application'); if ($ppt.SlideShowWindows.Count -gt 0) { $ppt.SlideShowWindows.Item(1).View.Exit() }`;
    exec(`powershell -Command "${ps}"`, (err) => {
      if (err) console.error('PowerPoint Stop Error:', err.message);
    });
  } else if (process.platform === 'darwin') {
    exec(`osascript -e 'tell application "Microsoft PowerPoint" to exit slide show slide show view of slide show window 1'`);
  }
});

// --- Offscreen YouTube Player Windows ---
const youtubeWindows = new Map<string, BrowserWindow>();

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (url.hostname.includes('youtu.be')) {
      return url.pathname.split('/').filter(Boolean)[0] || null;
    }
    const vParam = url.searchParams.get('v');
    if (vParam) return vParam;
    const parts = url.pathname.split('/').filter(Boolean);
    if (['embed', 'live', 'shorts', 'v'].includes(parts[0]) && parts[1]) {
      return parts[1];
    }
  } catch {}
  return null;
}

ipcMain.handle('youtube:start', async (event, sourceId: string, rawUrl: string) => {
  const videoId = extractYouTubeId(rawUrl);
  if (!videoId) return false;

  const existing = youtubeWindows.get(sourceId);
  if (existing && !existing.isDestroyed()) {
    existing.close();
  }

  const ytWin = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  });

  youtubeWindows.set(sourceId, ytWin);
  ytWin.webContents.setFrameRate(30);
  ytWin.webContents.setBackgroundThrottling(false);

  let lastSent = 0;
  ytWin.webContents.on('paint', (_paintEvent, _dirty, image) => {
    const now = Date.now();
    if (now - lastSent < 33) return;
    lastSent = now;
    if (!event.sender.isDestroyed()) {
      const jpeg = image.toJPEG(90);
      event.sender.send('youtube:frame', sourceId, jpeg);
    }
  });

  let wasAdShowing = false;
  let lastMainTime = 0;
  let recoveryAttempts = 0;
  let lastRecoveryAt = 0;

  const statusTimer = setInterval(() => {
    if (ytWin.isDestroyed() || event.sender.isDestroyed()) return;
    ytWin.webContents.executeJavaScript(`
      (() => {
        const player = document.getElementById('movie_player');
        const adShowing = !!(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
        const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button');
        if (skipBtn && typeof skipBtn.click === 'function') {
          try { skipBtn.click(); } catch {}
        }

        const errorEl = document.querySelector('.ytp-error');
        const hasError = !!(errorEl && getComputedStyle(errorEl).display !== 'none');

        const v = document.querySelector('video');
        if (!v) return hasError ? { hasError: true, adShowing } : null;

        const videoError = !!v.error;
        const liveBadge = document.querySelector('.ytp-live-badge');
        const isLive = !!(
          player?.classList.contains('ytp-live') ||
          (liveBadge && getComputedStyle(liveBadge).display !== 'none')
        );
        const hasSeekable = v.seekable && v.seekable.length > 0;
        const seekStart = hasSeekable ? v.seekable.start(0) : 0;
        const rawEnd = hasSeekable ? v.seekable.end(v.seekable.length - 1) : (Number.isFinite(v.duration) ? v.duration : 0);
        const seekEnd = Number.isFinite(rawEnd) ? rawEnd : 0;
        const isAtLiveEdge = isLive && (
          Boolean(liveBadge && (liveBadge.hasAttribute('disabled') || liveBadge.getAttribute('aria-disabled') === 'true')) ||
          (seekEnd > 0 && (seekEnd - v.currentTime) < 15)
        );
        return {
          currentTime: Number.isFinite(v.currentTime) ? v.currentTime : 0,
          duration: Number.isFinite(v.duration) ? v.duration : 0,
          seekStart: Number.isFinite(seekStart) ? seekStart : 0,
          seekEnd,
          paused: !!v.paused,
          muted: !!v.muted,
          volume: typeof v.volume === 'number' ? v.volume : 1,
          playbackRate: typeof v.playbackRate === 'number' ? v.playbackRate : 1,
          loop: !!v.loop,
          isLive,
          isAtLiveEdge,
          adShowing,
          hasError: hasError || videoError
        };
      })();
    `).then(status => {
      if (!status || ytWin.isDestroyed()) return;

      if (status.adShowing) {
        wasAdShowing = true;
      } else {
        if (wasAdShowing) {
          wasAdShowing = false;
          // Ad just finished — ensure main video resumes playing
          ytWin.webContents.executeJavaScript(`
            (() => {
              const v = document.querySelector('video');
              if (v && v.paused) v.play().catch(() => {});
            })();
          `).catch(() => {});
        }
        if (!status.hasError && !status.isLive && status.currentTime > 0) {
          lastMainTime = status.currentTime;
        }
      }

      if (status.hasError && recoveryAttempts < 3 && Date.now() - lastRecoveryAt > 3000) {
        recoveryAttempts += 1;
        lastRecoveryAt = Date.now();
        const resumeParam = !status.isLive && lastMainTime > 2 ? `&t=${Math.floor(lastMainTime)}s` : '';
        ytWin.loadURL(`https://www.youtube.com/watch?v=${videoId}${resumeParam}`).catch(() => {});
        return;
      }

      if (!status.hasError && status.currentTime > 0 && !event.sender.isDestroyed()) {
        event.sender.send('youtube:status', sourceId, status);
      }
    }).catch(() => {});
  }, 500);

  ytWin.on('closed', () => {
    clearInterval(statusTimer);
    if (youtubeWindows.get(sourceId) === ytWin) {
      youtubeWindows.delete(sourceId);
    }
  });

  ytWin.webContents.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  const injectPlayerCss = () => {
    ytWin.webContents.insertCSS(`
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        overflow: hidden !important;
        background: #000 !important;
      }
      #masthead-container, #secondary, #secondary-inner, #below, #chat, #chat-container,
      ytd-live-chat-frame, #panels, ytd-merch-shelf-renderer,
      .ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
      .ytp-watermark, .ytp-pause-overlay, .ytp-ce-element {
        display: none !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
      #movie_player, .html5-video-player, video.html5-main-video {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        max-width: 100vw !important;
        max-height: 100vh !important;
        z-index: 999999 !important;
        background: #000 !important;
        object-fit: contain !important;
      }
    `).catch(() => {});
    ytWin.webContents.executeJavaScript(`
      (() => {
        const v = document.querySelector('video');
        if (v && v.paused) v.play().catch(() => {});
        const player = document.getElementById('movie_player');
        if (player) {
          try {
            const levels = player.getAvailableQualityLevels ? player.getAvailableQualityLevels() : [];
            const best = (levels && levels.length > 0 && levels[0] !== 'auto') ? levels[0] : 'hd1080';
            if (player.setPlaybackQualityRange) player.setPlaybackQualityRange(best, best);
            if (player.setPlaybackQuality) player.setPlaybackQuality(best);
          } catch {}
        }
      })();
    `).catch(() => {});
  };

  ytWin.webContents.on('dom-ready', injectPlayerCss);
  ytWin.webContents.on('did-finish-load', injectPlayerCss);

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  await ytWin.loadURL(watchUrl).catch(err => console.error('YouTube loadURL error:', err));

  return true;
});

ipcMain.handle('youtube:control', async (_event, sourceId: string, action: string, value?: number | boolean) => {
  const ytWin = youtubeWindows.get(sourceId);
  if (!ytWin || ytWin.isDestroyed()) return;

  const numVal = typeof value === 'number' ? value : 0;
  const boolVal = Boolean(value);

  const scriptMap: Record<string, string> = {
    play: `document.querySelector('video')?.play();`,
    pause: `document.querySelector('video')?.pause();`,
    mute: `(() => { const v = document.querySelector('video'); if (v) v.muted = true; })()`,
    unmute: `(() => { const v = document.querySelector('video'); if (v) v.muted = false; })()`,
    restart: `(() => { const v = document.querySelector('video'); if (v) { v.currentTime = 0; v.play(); } })()`,
    seek: `(() => {
      const v = document.querySelector('video');
      if (!v) return;
      const minT = (v.seekable && v.seekable.length > 0) ? v.seekable.start(0) : 0;
      const maxT = (v.seekable && v.seekable.length > 0) ? Math.max(minT, v.seekable.end(v.seekable.length - 1) - 1) : (Number.isFinite(v.duration) ? v.duration : ${numVal});
      v.currentTime = Math.max(minT, Math.min(maxT, ${numVal}));
    })()`,
    seekRelative: `(() => {
      const v = document.querySelector('video');
      if (!v) return;
      const minT = (v.seekable && v.seekable.length > 0) ? v.seekable.start(0) : 0;
      const maxT = (v.seekable && v.seekable.length > 0) ? Math.max(minT, v.seekable.end(v.seekable.length - 1) - 1) : (Number.isFinite(v.duration) ? v.duration : 0);
      v.currentTime = Math.max(minT, Math.min(maxT, (v.currentTime || 0) + ${numVal}));
    })()`,
    volume: `(() => { const v = document.querySelector('video'); if (v) { v.volume = ${Math.max(0, Math.min(1, numVal))}; v.muted = ${numVal === 0}; } })()`,
    speed: `(() => { const v = document.querySelector('video'); if (v) v.playbackRate = ${numVal || 1}; })()`,
    loop: `(() => { const v = document.querySelector('video'); if (v) v.loop = ${boolVal}; })()`,
    goLive: `(() => {
      const b = document.querySelector('.ytp-live-badge');
      if (b && typeof b.click === 'function') b.click();
      const v = document.querySelector('video');
      if (v) {
        const maxT = (v.seekable && v.seekable.length > 0) ? v.seekable.end(v.seekable.length - 1) : (Number.isFinite(v.duration) ? v.duration : 0);
        if (maxT > 0) v.currentTime = Math.max(0, maxT - 1);
        v.play().catch(() => {});
      }
    })()`,
    skipAd: `(() => {
      const skipBtn = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button');
      if (skipBtn && typeof skipBtn.click === 'function') {
        try { skipBtn.click(); } catch {}
      }
      const player = document.getElementById('movie_player');
      const isAd = !!(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
      if (isAd) {
        const v = document.querySelector('video');
        if (v && Number.isFinite(v.duration) && v.duration > 0) {
          v.currentTime = Math.max(0, v.duration - 0.05);
          v.play().catch(() => {});
        }
      }
    })()`
  };
  const code = scriptMap[action];
  if (code) {
    ytWin.webContents.executeJavaScript(code).catch(() => {});
  }
});

ipcMain.handle('youtube:stop', async (_event, sourceId: string) => {
  const ytWin = youtubeWindows.get(sourceId);
  if (ytWin && !ytWin.isDestroyed()) {
    ytWin.close();
  }
  youtubeWindows.delete(sourceId);
});

const webWindows = new Map<string, BrowserWindow>();

function normalizeWebUrl(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

ipcMain.handle('web:start', async (event, sourceId: string, rawUrl: string) => {
  const targetUrl = normalizeWebUrl(rawUrl);
  if (!targetUrl) return false;

  const existing = webWindows.get(sourceId);
  if (existing && !existing.isDestroyed()) {
    existing.close();
  }

  const webWin = new BrowserWindow({
    width: 1920,
    height: 1080,
    enableLargerThanScreen: true,
    show: false,
    transparent: true,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  });

  webWindows.set(sourceId, webWin);
  webWin.webContents.setFrameRate(30);
  webWin.webContents.setBackgroundThrottling(false);
  webWin.webContents.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  let lastSent = 0;
  let pendingPng: Buffer | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  const sendPng = (png: Buffer) => {
    if (webWin.isDestroyed() || event.sender.isDestroyed()) return;
    lastSent = Date.now();
    event.sender.send('web:frame', sourceId, png);
  };

  webWin.webContents.on('paint', (_paintEvent, _dirty, image) => {
    const png = image.toPNG();
    const elapsed = Date.now() - lastSent;
    if (elapsed >= 33) {
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      pendingPng = null;
      sendPng(png);
    } else {
      pendingPng = png;
      if (!pendingTimer) {
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          if (pendingPng) {
            const toSend = pendingPng;
            pendingPng = null;
            sendPng(toSend);
          }
        }, Math.max(1, 33 - elapsed));
      }
    }
  });

  const emitStatus = (loadingOverride?: boolean, errorMsg?: string) => {
    if (webWin.isDestroyed() || event.sender.isDestroyed()) return;
    const wc = webWin.webContents;
    event.sender.send('web:status', sourceId, {
      url: wc.getURL() || targetUrl,
      title: wc.getTitle() || '',
      canGoBack: wc.canGoBack(),
      canGoForward: wc.canGoForward(),
      muted: wc.isAudioMuted(),
      loading: typeof loadingOverride === 'boolean' ? loadingOverride : wc.isLoading(),
      ...(errorMsg ? { error: errorMsg } : {})
    });
  };

  webWin.webContents.on('did-start-loading', () => emitStatus(true));
  webWin.webContents.on('did-stop-loading', () => {
    emitStatus(false);
    if (!webWin.isDestroyed()) {
      webWin.webContents.capturePage().then(img => {
        if (!img.isEmpty()) sendPng(img.toPNG());
      }).catch(() => {});
    }
  });
  webWin.webContents.on('did-fail-load', (_e, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) {
      emitStatus(false, `${errorDescription} (${errorCode})`);
    }
  });
  webWin.webContents.on('did-navigate', () => emitStatus());
  webWin.webContents.on('did-navigate-in-page', () => emitStatus());
  webWin.webContents.on('page-title-updated', () => emitStatus());

  webWin.on('closed', () => {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pendingPng = null;
    if (webWindows.get(sourceId) === webWin) {
      webWindows.delete(sourceId);
    }
  });

  await webWin.loadURL(targetUrl).catch(err => console.error('Web loadURL error:', err));
  emitStatus(false);
  return true;
});

ipcMain.handle('web:control', async (event, sourceId: string, action: string, value?: string | boolean) => {
  const webWin = webWindows.get(sourceId);
  if (!webWin || webWin.isDestroyed()) return;
  const wc = webWin.webContents;

  if (action === 'reload') {
    wc.reload();
  } else if (action === 'back') {
    if (wc.canGoBack()) wc.goBack();
  } else if (action === 'forward') {
    if (wc.canGoForward()) wc.goForward();
  } else if (action === 'mute') {
    wc.setAudioMuted(true);
  } else if (action === 'unmute') {
    wc.setAudioMuted(false);
  } else if (action === 'navigate' && typeof value === 'string') {
    const nextUrl = normalizeWebUrl(value);
    if (nextUrl) {
      await wc.loadURL(nextUrl).catch(err => console.error('Web navigate error:', err));
    }
  }

  if (!event.sender.isDestroyed()) {
    event.sender.send('web:status', sourceId, {
      url: wc.getURL(),
      title: wc.getTitle(),
      canGoBack: wc.canGoBack(),
      canGoForward: wc.canGoForward(),
      muted: wc.isAudioMuted(),
      loading: wc.isLoading()
    });
  }
});

ipcMain.handle('web:stop', async (_event, sourceId: string) => {
  const webWin = webWindows.get(sourceId);
  if (webWin && !webWin.isDestroyed()) {
    webWin.close();
  }
  webWindows.delete(sourceId);
});

ipcMain.handle('web:input', async (_event, sourceId: string, input: {
  type: string;
  nx?: number;
  ny?: number;
  button?: 'left' | 'right' | 'middle';
  clickCount?: number;
  deltaX?: number;
  deltaY?: number;
  keyCode?: string;
  modifiers?: string[];
}) => {
  const webWin = webWindows.get(sourceId);
  if (!webWin || webWin.isDestroyed() || !input || !input.type) return;
  const wc = webWin.webContents;
  const [cw, ch] = webWin.getContentSize();
  const x = Math.max(0, Math.min(cw - 1, Math.round((input.nx ?? 0) * cw)));
  const y = Math.max(0, Math.min(ch - 1, Math.round((input.ny ?? 0) * ch)));

  try {
    if (input.type === 'mouseDown' || input.type === 'keyDown') {
      wc.focus();
    }
    if (input.type === 'mouseMove') {
      wc.sendInputEvent({ type: 'mouseMove', x, y });
    } else if (input.type === 'mouseDown' || input.type === 'mouseUp') {
      wc.sendInputEvent({
        type: input.type,
        x,
        y,
        button: input.button || 'left',
        clickCount: input.clickCount || 1
      });
    } else if (input.type === 'mouseWheel') {
      wc.sendInputEvent({
        type: 'mouseWheel',
        x,
        y,
        deltaX: input.deltaX || 0,
        deltaY: input.deltaY || 0,
        canScroll: true
      });
    } else if ((input.type === 'keyDown' || input.type === 'keyUp' || input.type === 'char') && input.keyCode) {
      wc.sendInputEvent({
        type: input.type as any,
        keyCode: input.keyCode,
        modifiers: (input.modifiers || []) as any
      });
    }
  } catch {}
});

ipcMain.handle('image:select', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Images & Videos', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'] },
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'] },
      { name: 'Videos', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'] }
    ]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('document:select', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Documents', extensions: ['pdf', 'ppt', 'pptx'] }
    ]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('scenes:load-state', async () => {
  return loadSceneStateFromDisk(app.getPath('userData'));
});

ipcMain.handle('scenes:save-state', async (_event, state: unknown) => {
  return saveSceneStateToDisk(app.getPath('userData'), state);
});

ipcMain.handle('scenes:save-migration-backup', async (_event, rawLegacyJson: string) => {
  return saveMigrationBackupToDisk(app.getPath('userData'), rawLegacyJson);
});

ipcMain.handle('magic-effects:load', async () => {
  return loadMagicEffectsFromDisk(app.getPath('userData'));
});

ipcMain.handle('magic-effects:save', async (_event, state: MagicEffectsLibraryDiskState) => {
  return saveMagicEffectsToDisk(app.getPath('userData'), state);
});

ipcMain.handle('magic-effects:import-dialog', async (_event, targetFolder?: string) => {
  const result = await dialog.showOpenDialog({
    title: 'Import Magic Effect (PNG, WebP, GIF)',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Effects (PNG, WebP, GIF)', extensions: ['png', 'webp', 'gif'] }],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true, effects: [] };
  }
  const effects = importMagicEffectFilesToDisk(
    app.getPath('userData'),
    result.filePaths,
    targetFolder || 'Unordered'
  );
  return { canceled: false, effects };
});

ipcMain.handle('document:read', async (event, filePath: string) => {
  try {
    const buffer = fs.readFileSync(filePath);
    return buffer.toString('base64');
  } catch (e) {
    return null;
  }
});

ipcMain.handle(
  'ai:list-folder-files',
  async (
    _event,
    payload?: { folder?: string; extensions?: string[]; query?: string }
  ) => {
    try {
      const rawFolder = String(payload?.folder || 'downloads').trim();
      const lower = rawFolder.toLowerCase();
      let targetDir = rawFolder;
      if (lower === 'downloads' || lower === 'download') {
        targetDir = app.getPath('downloads');
      } else if (lower === 'desktop') {
        targetDir = app.getPath('desktop');
      } else if (lower === 'documents' || lower === 'docs') {
        targetDir = app.getPath('documents');
      } else if (lower === 'pictures' || lower === 'photos') {
        targetDir = app.getPath('pictures');
      } else if (lower === 'videos' || lower === 'movies') {
        targetDir = app.getPath('videos');
      } else if (lower === 'home' || lower === '~') {
        targetDir = app.getPath('home');
      } else if (!path.isAbsolute(rawFolder)) {
        targetDir = path.join(app.getPath('home'), rawFolder);
      }

      if (!fs.existsSync(targetDir)) {
        return { success: false, error: `Folder not found: ${targetDir}`, folderPath: targetDir, files: [] };
      }

      const extFilter = Array.isArray(payload?.extensions)
        ? payload!.extensions.map((e) => e.toLowerCase().replace(/^\./, '')).filter(Boolean)
        : [];
      const query = String(payload?.query || '').trim().toLowerCase();

      const entries = await fs.promises.readdir(targetDir, { withFileTypes: true });
      const results: Array<{
        name: string;
        path: string;
        ext: string;
        size: number;
        modifiedAt: number;
      }> = [];

      for (const entry of entries) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        const ext = path.extname(entry.name).toLowerCase().replace(/^\./, '');
        if (extFilter.length > 0 && !extFilter.includes(ext)) continue;
        if (query && !entry.name.toLowerCase().includes(query)) continue;
        const fullPath = path.join(targetDir, entry.name);
        try {
          const stat = await fs.promises.stat(fullPath);
          results.push({
            name: entry.name,
            path: fullPath,
            ext,
            size: stat.size,
            modifiedAt: stat.mtimeMs,
          });
        } catch {
          // Skip unreadable entry
        }
      }

      results.sort((a, b) => b.modifiedAt - a.modifiedAt);
      return {
        success: true,
        folderPath: targetDir,
        files: results.slice(0, 50),
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Failed to list folder files',
        folderPath: '',
        files: [],
      };
    }
  }
);

ipcMain.handle('image:read', async (event, filePath: string) => {
  try {
    const ext = path.extname(filePath).toLowerCase().substring(1);
    if (['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'].includes(ext)) {
      return pathToFileURL(filePath).href;
    }
    const buffer = fs.readFileSync(filePath);
    const mimeType = ext === 'jpg' ? 'jpeg' : ext;
    return `data:image/${mimeType};base64,${buffer.toString('base64')}`;
  } catch (e) {
    return null;
  }
});

ipcMain.handle('audio:select-files', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }
    ]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths;
  }
  return [];
});

function getAudioFilesInDir(dirPath: string, maxDepth = 4, currentDepth = 0): string[] {
  if (currentDepth > maxDepth) return [];
  const audioExts = new Set([
    '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.flac', '.opus', '.weba', '.webm', '.aiff', '.aif', '.wma', '.mp4'
  ]);
  let results: string[] = [];
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue; // ignore hidden files/folders
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        results = results.concat(getAudioFilesInDir(fullPath, maxDepth, currentDepth + 1));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (audioExts.has(ext)) {
          results.push(fullPath);
        }
      }
    }
  } catch (e) {
    console.warn(`[audio:select-folder] Failed to read ${dirPath}:`, e);
  }
  return results;
}

ipcMain.handle('audio:select-folder', async () => {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const result = await dialog.showOpenDialog(win, {
    title: 'Select Folder with Audio Files',
    properties: ['openDirectory', 'createDirectory']
  });
  if (!result.canceled && result.filePaths.length > 0) {
    const dirPath = result.filePaths[0];
    const audioFiles = getAudioFilesInDir(dirPath, 4);

    const tracks: { name: string; filePath: string; url: string }[] = [];
    for (const fp of audioFiles) {
      try {
        const buffer = fs.readFileSync(fp);
        const ext = path.extname(fp).toLowerCase().substring(1);
        let mime = 'audio/mpeg';
        if (ext === 'wav') mime = 'audio/wav';
        else if (ext === 'ogg' || ext === 'oga') mime = 'audio/ogg';
        else if (ext === 'm4a' || ext === 'aac' || ext === 'mp4') mime = 'audio/mp4';
        else if (ext === 'flac') mime = 'audio/flac';
        else if (ext === 'opus' || ext === 'webm' || ext === 'weba') mime = 'audio/webm';
        const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
        const name = path.basename(fp);
        tracks.push({ name, filePath: fp, url: dataUrl });
      } catch (err) {
        console.warn('Failed to read audio track:', fp, err);
      }
    }

    return { canceled: false, filePaths: audioFiles, tracks };
  }
  return { canceled: true, filePaths: [], tracks: [] };
});

ipcMain.handle('audio:read-file', async (event, filePath: string) => {
  try {
    const buffer = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase().substring(1);
    let mime = 'audio/mpeg';
    if (ext === 'wav') mime = 'audio/wav';
    else if (ext === 'ogg') mime = 'audio/ogg';
    else if (ext === 'm4a' || ext === 'aac') mime = 'audio/mp4';
    else if (ext === 'flac') mime = 'audio/flac';
    return `data:${mime};base64,${buffer.toString('base64')}`;
  } catch (e) {
    console.error('Failed to read audio file:', e);
    return null;
  }
});

ipcMain.handle('audio:save-playlist', async (event, tracks: { name: string; filePath?: string; url?: string; duration?: number }[]) => {
  const result = await dialog.showSaveDialog({
    title: 'Save Playlist',
    defaultPath: 'songs.m3u',
    filters: [
      { name: 'M3U Playlist (*.m3u)', extensions: ['m3u'] },
      { name: 'Extended M3U Playlist (*.m3u8)', extensions: ['m3u8'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  try {
    let m3uContent = '#EXTM3U\n';
    for (const track of tracks) {
      const title = (track.name || 'Audio Track').replace(/[\r\n]/g, '');
      const duration = track.duration ? Math.round(track.duration) : -1;
      m3uContent += `#EXTINF:${duration},${title}\n`;
      m3uContent += `${track.filePath || track.url}\n`;
    }
    fs.writeFileSync(result.filePath, m3uContent, 'utf-8');
    return { success: true, filePath: result.filePath };
  } catch (err: any) {
    console.error('Failed to save playlist:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('audio:load-playlist', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Load Playlist',
    properties: ['openFile'],
    filters: [
      { name: 'Playlist Files (*.m3u, *.m3u8)', extensions: ['m3u', 'm3u8'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true, tracks: [] };
  }

  const m3uPath = result.filePaths[0];
  const dir = path.dirname(m3uPath);

  try {
    const content = fs.readFileSync(m3uPath, 'utf-8');
    const lines = content.split(/\r?\n/);
    const parsedTracks: { name: string; filePath: string; duration?: number }[] = [];
    let currentTitle: string | null = null;
    let currentDuration: number = -1;

    for (let rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#EXTM3U')) continue;
      if (line.startsWith('#EXTINF:')) {
        const info = line.substring(8);
        const commaIdx = info.indexOf(',');
        if (commaIdx !== -1) {
          const durStr = info.substring(0, commaIdx).trim();
          currentDuration = parseInt(durStr, 10) || -1;
          currentTitle = info.substring(commaIdx + 1).trim();
        } else {
          currentTitle = info.trim();
        }
        continue;
      }
      if (line.startsWith('#')) {
        continue;
      }

      let songPath = line;
      if (!path.isAbsolute(songPath) && !songPath.includes('://')) {
        songPath = path.resolve(dir, songPath);
      }

      if (!fs.existsSync(songPath) && !songPath.includes('://')) {
        const baseName = path.basename(songPath.replace(/\\/g, '/'));
        const localCandidate = path.join(dir, baseName);
        if (fs.existsSync(localCandidate)) {
          songPath = localCandidate;
        }
      }

      const title = currentTitle || path.basename(songPath, path.extname(songPath));
      parsedTracks.push({
        name: title,
        filePath: songPath,
        duration: currentDuration > 0 ? currentDuration : undefined
      });
      currentTitle = null;
      currentDuration = -1;
    }

    const loadedTracks: { name: string; filePath: string; url: string; duration?: number }[] = [];
    for (const item of parsedTracks) {
      try {
        if (fs.existsSync(item.filePath)) {
          const buffer = fs.readFileSync(item.filePath);
          const ext = path.extname(item.filePath).toLowerCase().substring(1);
          let mime = 'audio/mpeg';
          if (ext === 'wav') mime = 'audio/wav';
          else if (ext === 'ogg') mime = 'audio/ogg';
          else if (ext === 'm4a' || ext === 'aac') mime = 'audio/mp4';
          else if (ext === 'flac') mime = 'audio/flac';
          const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
          loadedTracks.push({
            name: item.name,
            filePath: item.filePath,
            url: dataUrl,
            duration: item.duration
          });
        } else if (item.filePath.startsWith('http://') || item.filePath.startsWith('https://') || item.filePath.startsWith('data:')) {
          loadedTracks.push({
            name: item.name,
            filePath: item.filePath,
            url: item.filePath,
            duration: item.duration
          });
        }
      } catch (err) {
        console.warn(`Could not read audio track ${item.filePath}:`, err);
      }
    }

    return { success: true, tracks: loadedTracks, playlistPath: m3uPath };
  } catch (err: any) {
    console.error('Failed to load playlist:', err);
    return { success: false, error: err.message, tracks: [] };
  }
});

// --- Audio IPC Handlers ---

ipcMain.handle('audio:list-inputs', async () => {
  if (nativeEngine && nativeEngine.getAudioInputDevices) return nativeEngine.getAudioInputDevices();
  return [];
});

ipcMain.handle('audio:list-outputs', async () => {
  if (nativeEngine && nativeEngine.getAudioOutputDevices) return nativeEngine.getAudioOutputDevices();
  return [];
});

ipcMain.handle('audio:add-source', async (event, sourceId: string, deviceId: string, isDesktop: boolean) => {
  if (!nativeEngine || !nativeEngine.addAudioSource) return false;
  return nativeEngine.addAudioSource(sourceId, deviceId, isDesktop);
});

ipcMain.handle('audio:remove-source', async (event, sourceId: string) => {
  if (nativeEngine && nativeEngine.removeAudioSource) nativeEngine.removeAudioSource(sourceId);
});

ipcMain.handle('audio:set-volume', async (event, sourceId: string, volumeDb: number) => {
  if (nativeEngine && nativeEngine.setAudioVolume) nativeEngine.setAudioVolume(sourceId, volumeDb);
});

ipcMain.handle('audio:set-mute', async (event, sourceId: string, muted: boolean) => {
  if (nativeEngine && nativeEngine.setAudioMute) nativeEngine.setAudioMute(sourceId, muted);
});

ipcMain.handle('audio:set-solo', async (event, sourceId: string, solo: boolean) => {
  if (nativeEngine && nativeEngine.setAudioSolo) nativeEngine.setAudioSolo(sourceId, solo);
});

ipcMain.handle('audio:set-monitoring', async (event, deviceId: string) => {
  if (!nativeEngine || !nativeEngine.setAudioMonitoring) return false;
  return nativeEngine.setAudioMonitoring(deviceId);
});

// We only want ONE meter callback registered with the native engine, which then broadcasts to all WebContents.
let metersCallbackRegistered = false;

app.whenReady().then(() => {
  if (nativeEngine && nativeEngine.onAudioMeters) {
    nativeEngine.onAudioMeters((meters: any) => {
      BrowserWindow.getAllWindows().forEach(win => {
        win.webContents.send('audio:meters', meters);
      });
    });
    metersCallbackRegistered = true;
  }
});

// --------------------------------------------------------
// APP IPC HANDLERS
// --------------------------------------------------------
ipcMain.handle('app:open-external', async (event, url: string) => {
  const { shell } = require('electron');
  await shell.openExternal(url);
});

let cachedGpuDevices: string[] | null = null;

function vendorNameFromId(vendorId?: number): string {
  switch (vendorId) {
    case 0x106b: return 'Apple GPU';
    case 0x10de: return 'NVIDIA GPU';
    case 0x1002: return 'AMD Radeon GPU';
    case 0x8086: return 'Intel Graphics';
    case 0x1414: return 'Microsoft Basic Render';
    default: return vendorId ? `GPU (0x${vendorId.toString(16)})` : '';
  }
}

async function detectGraphicsDevices(): Promise<string[]> {
  if (cachedGpuDevices && cachedGpuDevices.length > 0) return cachedGpuDevices;

  const found: string[] = [];
  const pushUnique = (name: string) => {
    const clean = name.trim();
    if (clean && !found.some(existing => existing.replace(/ \(default\)$/i, '') === clean.replace(/ \(default\)$/i, ''))) {
      found.push(clean);
    }
  };

  try {
    if (isMac) {
      const profilerOut = await new Promise<string>((resolve) => {
        exec('system_profiler SPDisplaysDataType -json', { timeout: 2500 }, (err, stdout) => {
          resolve(err ? '' : stdout);
        });
      });
      if (profilerOut) {
        const parsed = JSON.parse(profilerOut);
        const items = Array.isArray(parsed?.SPDisplaysDataType) ? parsed.SPDisplaysDataType : [];
        items.forEach((item: any, idx: number) => {
          const model = item?.sppci_model || item?._name;
          if (model && model !== 'spdisplays_display') {
            pushUnique(idx === 0 ? `${model} (default)` : model);
          }
        });
      }
    } else if (process.platform === 'win32') {
      const psOut = await new Promise<string>((resolve) => {
        exec('powershell -NoProfile -Command "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name"', { timeout: 2500 }, (err, stdout) => {
          resolve(err ? '' : stdout);
        });
      });
      psOut.split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach((name, idx) => {
        pushUnique(idx === 0 ? `${name} (default)` : name);
      });
    }
  } catch {}

  if (found.length === 0) {
    try {
      const gpuInfo: any = await app.getGPUInfo('basic');
      const devices = Array.isArray(gpuInfo?.gpuDevice) ? gpuInfo.gpuDevice : [];
      const cpuModel = os.cpus()?.[0]?.model?.trim() || '';

      devices.forEach((dev: any, idx: number) => {
        let label = '';
        if (isMac && dev?.vendorId === 0x106b && cpuModel) {
          label = cpuModel;
        } else if (dev?.driverVendor && dev?.driverVendor !== 'ANGLE') {
          label = dev.driverVendor;
        } else {
          label = vendorNameFromId(dev?.vendorId);
        }
        if (label) {
          const isDefault = Boolean(dev?.active) || idx === 0;
          pushUnique(isDefault ? `${label} (default)` : label);
        }
      });

      if (found.length === 0 && isMac && cpuModel.startsWith('Apple')) {
        pushUnique(`${cpuModel} (default)`);
      }
    } catch {}
  }

  cachedGpuDevices = found;
  return found;
}

ipcMain.handle('app:get-graphics-info', async () => {
  const devices = await detectGraphicsDevices();
  const featureStatus = app.getGPUFeatureStatus();

  let activeStatusLabel = 'Enabled';
  if (bootHwAccelMode === 'Disable' || featureStatus?.gpu_compositing?.includes('disabled')) {
    activeStatusLabel = 'Disabled (Software)';
  } else if (bootHwAccelMode === 'OpenGL (Hardware)') {
    activeStatusLabel = 'Enabled (OpenGL)';
  } else if (bootHwAccelMode === 'Metal (Hardware)' || isMac) {
    activeStatusLabel = 'Enabled (Metal)';
  } else if (bootHwAccelMode === 'DirectX 11 (Hardware)' || process.platform === 'win32') {
    activeStatusLabel = 'Enabled (DirectX 11)';
  } else {
    activeStatusLabel = 'Enabled (OpenGL)';
  }

  const availableAccelModes = isMac
    ? ['Auto (Use when available)', 'Disable', 'OpenGL (Hardware)', 'Metal (Hardware)']
    : process.platform === 'win32'
      ? ['Auto (Use when available)', 'Disable', 'OpenGL (Hardware)', 'DirectX 11 (Hardware)']
      : ['Auto (Use when available)', 'Disable', 'OpenGL (Hardware)'];

  return {
    platform: process.platform,
    activeStatusLabel,
    availableAccelModes,
    devices,
    bootHwAccelMode,
    bootVideoDevice,
    restartRequired:
      generalSettings.hwAccelMode !== bootHwAccelMode ||
      generalSettings.videoDevice !== bootVideoDevice,
  };
});

const PERSISTED_SESSION_FILE = path.join(app.getPath('userData'), 'app-session.json');

interface PersistedAppSession {
  user?: { name: string; email?: string; phone?: string; user_id?: string } | null;
  theme?: 'light' | 'dark';
  language?: string;
  deviceId?: string;
}

function readPersistedAppSession(): PersistedAppSession {
  try {
    if (fs.existsSync(PERSISTED_SESSION_FILE)) {
      return JSON.parse(fs.readFileSync(PERSISTED_SESSION_FILE, 'utf8')) || {};
    }
  } catch {}
  return {};
}

function writePersistedAppSession(next: PersistedAppSession): void {
  try {
    fs.mkdirSync(path.dirname(PERSISTED_SESSION_FILE), { recursive: true });
    fs.writeFileSync(PERSISTED_SESSION_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {}
}

ipcMain.handle('app:get-persisted-session', async () => {
  return readPersistedAppSession();
});

ipcMain.handle('app:save-persisted-session', async (_event, patch: Partial<PersistedAppSession>) => {
  const current = readPersistedAppSession();
  const next = { ...current, ...patch };
  writePersistedAppSession(next);
  if (
    process.platform === 'win32' &&
    patch.theme &&
    mainWindowRef &&
    !mainWindowRef.isDestroyed() &&
    typeof mainWindowRef.setTitleBarOverlay === 'function'
  ) {
    try {
      const dark = patch.theme === 'dark';
      mainWindowRef.setTitleBarOverlay({
        color: dark ? '#191A1D' : '#ffffff',
        symbolColor: dark ? '#C4C6CC' : '#475569',
        height: 32,
      });
    } catch {}
  }
  return next;
});

ipcMain.handle('app:get-general-settings', async () => {
  return generalSettings;
});

ipcMain.handle('app:relaunch', async () => {
  app.relaunch();
  app.exit(0);
});

ipcMain.handle('app:set-general-settings', async (_event, next: Partial<GeneralRuntimeSettings>) => {
  generalSettings = { ...generalSettings, ...next };
  writePersistedGeneralSettings(generalSettings);
  if (mainWindowRef && !mainWindowRef.isDestroyed()) {
    mainWindowRef.webContents.setBackgroundThrottling(
      isMainWindowHidden ? !generalSettings.keepSources : false
    );
  }
  if (!generalSettings.overlayMode) {
    closeOverlayMiniWindow();
  }
  return {
    ...generalSettings,
    restartRequired:
      generalSettings.hwAccelMode !== bootHwAccelMode ||
      generalSettings.videoDevice !== bootVideoDevice,
  };
});

// --------------------------------------------------------
// RECORDING IPC HANDLERS
// --------------------------------------------------------

ipcMain.handle('app:get-pictures-path', () => {
  try {
    const picturesPath = app.getPath('pictures');
    const myStudioPath = path.join(picturesPath, 'MyStudio');
    if (!fs.existsSync(myStudioPath)) {
      fs.mkdirSync(myStudioPath, { recursive: true });
    }
    return myStudioPath;
  } catch (e) {
    const fallback = path.join(os.homedir(), 'Pictures', 'MyStudio');
    if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
});

ipcMain.handle('app:get-videos-path', () => {
  try {
    const videosPath = app.getPath('videos');
    const myStudioPath = path.join(videosPath, 'MyStudio');
    if (!fs.existsSync(myStudioPath)) {
      fs.mkdirSync(myStudioPath, { recursive: true });
    }
    return myStudioPath;
  } catch (e) {
    const fallback = path.join(os.homedir(), process.platform === 'darwin' ? 'Movies' : 'Videos', 'MyStudio');
    if (!fs.existsSync(fallback)) fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
});

ipcMain.handle('recording:select-folder', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory']
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('app:has-native-engine', () => !!nativeEngine);

let fallbackRecordStream: fs.WriteStream | null = null;

ipcMain.handle('recording:start', async (event, pathStr: string, settingsStr: string) => {
  try {
    const dir = path.dirname(pathStr);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (e) {
    console.error("Failed to create recording directory:", e);
  }

  // Disabled: nativeEngine.startRecording bypasses compositor Virtual Background & Auto-Framing.
  // All recordings must go through recording:stream-start (compositor canvas).
  try {
    fallbackRecordStream = fs.createWriteStream(pathStr);
    return true;
  } catch (err) {
    console.error('Fallback recording start error:', err);
    return false;
  }
});

ipcMain.handle('recording:write-chunk', async (event, chunkBuffer: Uint8Array) => {
  if (fallbackRecordStream) {
    fallbackRecordStream.write(Buffer.from(chunkBuffer));
    return true;
  }
  return false;
});

ipcMain.handle('recording:stop', async () => {
  if (nativeEngine && nativeEngine.stopRecording) {
    nativeEngine.stopRecording();
  }
  if (fallbackRecordStream) {
    fallbackRecordStream.end();
    fallbackRecordStream = null;
  }
});

ipcMain.handle('recording:pause', async () => {
  if (nativeEngine && nativeEngine.pauseRecording) {
    nativeEngine.pauseRecording();
  }
});

ipcMain.handle('recording:resume', async () => {
  if (nativeEngine && nativeEngine.resumeRecording) {
    nativeEngine.resumeRecording();
  }
});

function getFfmpegPath(): string {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const resBundled = isDev
    ? path.join(__dirname, '../../resources/ffmpeg/bin', binName)
    : path.join(process.resourcesPath, 'ffmpeg', 'bin', binName);
  if (fs.existsSync(resBundled)) return resBundled;

  if (process.platform !== 'win32') {
    for (const candidate of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  return 'ffmpeg';
}

function getLgplH264EncoderChain(preferred: string): string[] {
  const base =
    process.platform === 'darwin'
      ? ['h264_videotoolbox', 'libopenh264']
      : ['h264_qsv', 'h264_nvenc', 'h264_amf', 'h264_mf', 'libopenh264'];
  const ordered = [preferred, ...base];
  return Array.from(new Set(ordered.filter(Boolean)));
}

ipcMain.handle('recording:save-frontend', async (_event, fullPath: string, buffer: ArrayBuffer, settings?: any) => {
  const tempPath = fullPath + '.temp.webm';
  try {
    const outDir = path.dirname(fullPath);
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    fs.writeFileSync(tempPath, Buffer.from(buffer));

    const ffmpegPath = getFfmpegPath();
    const ext = path.extname(fullPath).toLowerCase();
    const vBitrate = settings?.videoBitrateKbps ? `${settings.videoBitrateKbps}k` : '3000k';
    const aBitrate = settings?.audioBitrateKbps ? `${settings.audioBitrateKbps}k` : '128k';
    const fps = settings?.fps || 30;

    const hwAccelDisabled = generalSettings.hwAccelMode === 'Disable';
    let preferredCodec = hwAccelDisabled ? 'libopenh264' : 'h264_mf';
    if (!hwAccelDisabled) {
      if (isMac && (!settings?.videoEncoder || settings.videoEncoder === 'auto' || settings.videoEncoder.includes('Hardware'))) {
        preferredCodec = 'h264_videotoolbox';
      } else if (process.platform === 'win32' && settings?.videoEncoder) {
        if (settings.videoEncoder.includes('NVidia')) preferredCodec = 'h264_nvenc';
        else if (settings.videoEncoder.includes('Intel')) preferredCodec = 'h264_qsv';
        else if (settings.videoEncoder.includes('AMD')) preferredCodec = 'h264_amf';
      }
    }

    const scaleFilter =
      settings?.resolution?.width && settings?.resolution?.height
        ? `scale=${settings.resolution.width}:${settings.resolution.height}`
        : null;

    const runFfmpeg = (args: string[]): Promise<{ ok: boolean; stderr: string }> =>
      new Promise((resolve) => {
        execFile(ffmpegPath, args, { windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, _stdout, stderr) => {
          resolve({ ok: !err, stderr: String(stderr || '') });
        });
      });

    if (ext === '.gif') {
      const gifArgs = [
        '-y',
        '-i',
        tempPath,
        '-vf',
        `fps=${fps},scale=720:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-loop',
        '0',
        fullPath,
      ];
      const gifRes = await runFfmpeg(gifArgs);
      try { fs.unlinkSync(tempPath); } catch {}
      if (!gifRes.ok) {
        appLogger.error('recording:save-frontend', 'GIF encode failed', gifRes.stderr.slice(-400));
      }
      return gifRes.ok;
    }

    const buildArgs = (codec: string): string[] => {
      const args = ['-y', '-i', tempPath, '-c:v', codec, '-pix_fmt', 'yuv420p', '-b:v', vBitrate];
      if (settings?.bitrateType === 'CBR') {
        args.push('-maxrate', vBitrate, '-bufsize', vBitrate);
      } else if (settings?.bitrateType === 'VBR' && settings?.maxBitrateKbps) {
        args.push('-maxrate', `${settings.maxBitrateKbps}k`, '-bufsize', `${(settings.videoBitrateKbps || 3000) * 2}k`);
      }
      if (scaleFilter) {
        args.push('-vf', scaleFilter);
      }
      args.push('-c:a', 'aac', '-b:a', aBitrate, fullPath);
      return args;
    };

    const candidates = hwAccelDisabled
      ? ['libopenh264', 'h264_mf']
      : getLgplH264EncoderChain(preferredCodec);

    const errors: string[] = [];
    for (const codec of candidates) {
      const res = await runFfmpeg(buildArgs(codec));
      if (res.ok) {
        try { fs.unlinkSync(tempPath); } catch {}
        appLogger.info('recording:save-frontend', `Saved recording using ${codec}`, { fullPath });
        return true;
      }
      errors.push(`${codec}: ${res.stderr.trim().split(/\r?\n/).slice(-1)[0] || 'failed'}`);
    }

    const summary = `No working H.264 encoder found for LGPL FFmpeg. Attempted: ${errors.join(' | ')}`;
    appLogger.error('recording:save-frontend', summary);
    throw new Error(summary);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    appLogger.error('recording:save-frontend', `Failed to save frontend recording: ${msg}`, e);
    return false;
  }
});

ipcMain.handle('recording:update-layout', async (event, layoutJson: string) => {
  if (nativeEngine && nativeEngine.updateRecordingLayout) {
    try {
      const scene = JSON.parse(layoutJson);
      const layouts = (scene.sources || []).map((source: any) => ({
        id: source.id,
        x: Math.round(source.transform.x),
        y: Math.round(source.transform.y),
        width: Math.round(source.transform.width),
        height: Math.round(source.transform.height),
        zIndex: source.zIndex || 0
      }));
      nativeEngine.updateRecordingLayout(layouts);
    } catch (e) {
      console.error('Failed to parse layout:', e);
    }
  }
});

// --------------------------------------------------------
// STREAMING IPC HANDLERS
// --------------------------------------------------------
const STREAMING_SETTINGS_PATH = path.join(os.homedir(), '.videostudio_streaming.json');

ipcMain.handle('streaming:save-settings', async (event, settings: any) => {
  try {
    // Encrypt stream key before saving
    if (settings.streamKey && safeStorage.isEncryptionAvailable()) {
      settings.encryptedStreamKey = safeStorage.encryptString(settings.streamKey).toString('base64');
      delete settings.streamKey; // Do not save raw key
    } else if (settings.streamKey) {
      // Fallback if encryption unavailable (should not happen on modern Windows)
      settings.encryptedStreamKey = Buffer.from(settings.streamKey).toString('base64');
      delete settings.streamKey;
    }
    fs.writeFileSync(STREAMING_SETTINGS_PATH, JSON.stringify(settings));
    return true;
  } catch (e) {
    console.error('Failed to save streaming settings:', e);
    return false;
  }
});

ipcMain.handle('streaming:load-settings', async () => {
  try {
    if (fs.existsSync(STREAMING_SETTINGS_PATH)) {
      const settings = JSON.parse(fs.readFileSync(STREAMING_SETTINGS_PATH, 'utf8'));
      // Decrypt stream key before sending to UI, but we should just send a masked version or keep it empty
      // so React doesn't store the raw key in state unnecessarily.
      const hasKey = !!settings.encryptedStreamKey;
      delete settings.encryptedStreamKey;
      return { ...settings, hasKey };
    }
  } catch (e) {
    console.error('Failed to load streaming settings:', e);
  }
  return null;
});

ipcMain.handle('streaming:start', async () => {
  // Disabled: nativeEngine.startStreaming bypasses compositor Virtual Background & Auto-Framing.
  // All streaming must go through streaming:ffmpeg-start + streaming:ffmpeg-chunk (compositor canvas).
  console.error('Legacy streaming:start is disabled; use streaming:ffmpeg-start instead.');
  return false;
});

ipcMain.handle('streaming:stop', async () => {
  if (nativeEngine && nativeEngine.stopStreaming) {
    nativeEngine.stopStreaming();
    return true;
  }
  return false;
});

// --------------------------------------------------------
// VIRTUAL CAMERA IPC HANDLERS
// --------------------------------------------------------
const activeVirtualCameraIds = new Set<string>();
let cachedNativeVcamDriver: boolean | null = null;
let vcamHttpServer: http.Server | null = null;
let vcamHttpPort: number | null = null;
const vcamClients = new Set<http.ServerResponse>();
let latestVcamJpegFrame: Buffer | null = null;

async function detectNativeVirtualCameraDriver(): Promise<boolean> {
  if (cachedNativeVcamDriver !== null) return cachedNativeVcamDriver;
  if (!nativeEngine || !nativeEngine.startVirtualCamera) {
    cachedNativeVcamDriver = false;
    return false;
  }

  if (process.platform === 'win32') {
    const regFound = await new Promise<boolean>((resolve) => {
      exec('reg query "HKCR\\CLSID" /s /f "VideoStudioVirtualCam" /d', { timeout: 2500 }, (err, stdout) => {
        resolve(!err && Boolean(stdout && stdout.includes('VideoStudioVirtualCam')));
      });
    });
    cachedNativeVcamDriver = regFound;
    return regFound;
  }

  if (isMac) {
    const dalInstalled =
      fs.existsSync('/Library/CoreMediaIO/Plug-Ins/DAL/MyStudioCamera.plugin') ||
      fs.existsSync('/Library/CoreMediaIO/Plug-Ins/DAL/VideoStudioCamera.plugin');
    if (dalInstalled) {
      cachedNativeVcamDriver = true;
      return true;
    }
    const extInstalled = await new Promise<boolean>((resolve) => {
      exec('system_profiler SPCameraDataType', { timeout: 2500 }, (err, stdout) => {
        resolve(!err && /MyStudio|VideoStudio/i.test(stdout || ''));
      });
    });
    cachedNativeVcamDriver = extInstalled;
    return extInstalled;
  }

  cachedNativeVcamDriver = false;
  return false;
}

function stopVcamLoopbackServer() {
  for (const res of vcamClients) {
    try { res.end(); } catch {}
  }
  vcamClients.clear();
  latestVcamJpegFrame = null;
  if (vcamHttpServer) {
    try { vcamHttpServer.close(); } catch {}
    vcamHttpServer = null;
    vcamHttpPort = null;
  }
}

async function ensureVcamLoopbackServer(): Promise<number | null> {
  if (vcamHttpServer && vcamHttpPort) return vcamHttpPort;

  const startOnPort = (port: number) =>
    new Promise<number>((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const reqUrl = req.url || '/';
        if (reqUrl.startsWith('/vcam/')) {
          res.writeHead(200, {
            'Content-Type': 'multipart/x-mixed-replace; boundary=mystudioframe',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          });
          vcamClients.add(res);
          if (latestVcamJpegFrame) {
            try {
              res.write(`--mystudioframe\r\nContent-Type: image/jpeg\r\nContent-Length: ${latestVcamJpegFrame.length}\r\n\r\n`);
              res.write(latestVcamJpegFrame);
              res.write('\r\n');
            } catch {}
          }
          req.on('close', () => {
            vcamClients.delete(res);
          });
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'active',
          activeCameraIds: Array.from(activeVirtualCameraIds),
        }));
      });

      srv.once('error', (err) => reject(err));
      srv.listen(port, '127.0.0.1', () => {
        const addr = srv.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        vcamHttpServer = srv;
        vcamHttpPort = boundPort;
        resolve(boundPort);
      });
    });

  try {
    return await startOnPort(17420);
  } catch {
    try {
      return await startOnPort(0);
    } catch {
      return null;
    }
  }
}

ipcMain.handle('vcam:get-status', async () => {
  const nativeDriverInstalled = await detectNativeVirtualCameraDriver();
  const betaModeEnabled = Boolean(generalSettings.betaDevice);
  const ready = true;
  const streamBaseUrl = vcamHttpPort ? `http://127.0.0.1:${vcamHttpPort}/vcam` : null;
  const detail = nativeDriverInstalled
    ? 'Native virtual camera driver ready'
    : 'Local virtual camera stream ready';

  return {
    platform: process.platform,
    nativeDriverInstalled,
    betaModeEnabled,
    ready,
    activeCameraIds: Array.from(activeVirtualCameraIds),
    streamBaseUrl,
    detail,
  };
});

ipcMain.handle('vcam:start', async (_event, cameraId = 'vcam-1') => {
  const configuredName = generalSettings.virtualCameras?.find(c => c.id === cameraId)?.name
    || generalSettings.virtualCameras?.[0]?.name
    || 'MyStudio Virtual Webcam';
  if (nativeEngine && nativeEngine.setVirtualCameraName) {
    try { nativeEngine.setVirtualCameraName(configuredName); } catch {}
  }

  let nativeStarted = false;
  if (nativeEngine && nativeEngine.startVirtualCamera) {
    try { nativeStarted = Boolean(nativeEngine.startVirtualCamera()); } catch {}
  }

  const nativeDriverInstalled = await detectNativeVirtualCameraDriver();
  const port = await ensureVcamLoopbackServer();

  if (nativeStarted || port) {
    activeVirtualCameraIds.add(cameraId);
    return {
      success: true,
      mode: nativeDriverInstalled ? 'native' : 'bridge',
      streamUrl: port ? `http://127.0.0.1:${port}/vcam/${encodeURIComponent(cameraId)}.mjpg` : null,
    };
  }

  return {
    success: false,
    mode: 'unavailable',
    reason: 'Failed to start Virtual Camera.',
  };
});

ipcMain.handle('vcam:rename', async (_event, name: string) => {
  if (nativeEngine && nativeEngine.setVirtualCameraName && typeof name === 'string') {
    try { nativeEngine.setVirtualCameraName(name); } catch {}
  }
  return true;
});

ipcMain.handle('vcam:stop', async (_event, cameraId?: string) => {
  if (cameraId) {
    activeVirtualCameraIds.delete(cameraId);
  } else {
    activeVirtualCameraIds.clear();
  }

  if (activeVirtualCameraIds.size === 0) {
    if (nativeEngine && nativeEngine.stopVirtualCamera) {
      try { nativeEngine.stopVirtualCamera(); } catch {}
    }
    stopVcamLoopbackServer();
  }
  return true;
});

ipcMain.on('vcam:push-raw-frame', (_event, rgbaBytes: Uint8Array, width: number, height: number) => {
  if (activeVirtualCameraIds.size === 0 || !rgbaBytes || width <= 0 || height <= 0) return;
  if (nativeEngine && nativeEngine.pushVirtualCameraFrame) {
    try {
      const buf = Buffer.isBuffer(rgbaBytes) ? rgbaBytes : Buffer.from(rgbaBytes);
      nativeEngine.pushVirtualCameraFrame(buf, width, height);
    } catch {}
  }
});

ipcMain.on('vcam:push-frame', (_event, jpegBytes: Uint8Array) => {
  if (activeVirtualCameraIds.size === 0 || !jpegBytes || jpegBytes.length === 0) return;
  const buf = Buffer.isBuffer(jpegBytes) ? jpegBytes : Buffer.from(jpegBytes);
  latestVcamJpegFrame = buf;
  if (vcamClients.size === 0) return;

  const header = `--mystudioframe\r\nContent-Type: image/jpeg\r\nContent-Length: ${buf.length}\r\n\r\n`;
  for (const res of vcamClients) {
    if (res.writableEnded || res.destroyed) {
      vcamClients.delete(res);
      continue;
    }
    try {
      res.write(header);
      res.write(buf);
      res.write('\r\n');
    } catch {
      vcamClients.delete(res);
    }
  }
});

// --------------------------------------------------------
// FILTERS IPC HANDLERS
// --------------------------------------------------------
ipcMain.handle('filters:update', async (event, sourceId: string, filters: any[]) => {
  if (nativeEngine && nativeEngine.updateSourceFilters) {
    return nativeEngine.updateSourceFilters(sourceId, filters);
  }
  return false;
});

// --------------------------------------------------------
// SNAPSHOTS
// --------------------------------------------------------
ipcMain.handle('app:save-snapshot', async (event, dataUrl: string, folderPath: string, prefix: string, copyPaths: string[] = []) => {
  try {
    const base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
    const buffer = Buffer.from(base64Data, 'base64');

    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }

    let maxCount = 0;
    const pathsToCheck = [folderPath, ...(copyPaths || [])];
    
    for (const dirPath of pathsToCheck) {
      if (!fs.existsSync(dirPath)) continue;
      try {
        const files = fs.readdirSync(dirPath);
        const prefixLower = prefix.toLowerCase();
        for (const file of files) {
          const fileLower = file.toLowerCase();
          if (fileLower.startsWith(prefixLower) && fileLower.endsWith('.png')) {
            const remainder = fileLower.substring(prefixLower.length, fileLower.length - 4);
            if (remainder.startsWith(' ') && /^\d+$/.test(remainder.substring(1))) {
              const num = parseInt(remainder.substring(1), 10);
              if (num > maxCount) maxCount = num;
            }
          }
        }
      } catch (e) {
        console.error("Failed to read snapshot directory:", dirPath, e);
      }
    }
    
    const fileName = `${prefix} ${maxCount + 1}.png`;
    const mainFilePath = path.join(folderPath, fileName);
    fs.writeFileSync(mainFilePath, buffer);

    if (copyPaths && copyPaths.length > 0) {
      for (const copyPath of copyPaths) {
        if (!fs.existsSync(copyPath)) {
          fs.mkdirSync(copyPath, { recursive: true });
        }
        const copyFilePath = path.join(copyPath, fileName);
        fs.writeFileSync(copyFilePath, buffer);
      }
    }
    return fileName;
  } catch (err) {
    console.error("Failed to save snapshot:", err);
    return false;
  }
});

ipcMain.handle('app:list-snapshots', async (event, folderPath: string, prefix: string) => {
  try {
    if (!fs.existsSync(folderPath)) {
      return [];
    }

    const files = fs.readdirSync(folderPath);
    const snapshots = files
      .filter(file => {
        const fileLower = file.toLowerCase();
        // Snapshots from this app are always saved as "<Prefix> <Number>.png"
        return fileLower.endsWith('.png') && / \d+\.png$/.test(fileLower);
      })
      .map(file => {
        const filePath = path.join(folderPath, file);
        const stats = fs.statSync(filePath);
        return {
          name: file,
          path: filePath,
          mtimeMs: stats.mtimeMs
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs) // newest first
      .map(({ name, path }) => ({ name, path }));

    return snapshots;
  } catch (err) {
    console.error("Failed to list snapshots:", err);
    return [];
  }
});

ipcMain.handle('app:delete-snapshot', async (event, filePath: string) => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch(e) {
    console.error("Failed to delete snapshot:", e);
  }
  return false;
});

ipcMain.handle('app:rename-snapshot', async (event, oldPath: string, newName: string) => {
  try {
    if (fs.existsSync(oldPath)) {
      const folderPath = path.dirname(oldPath);
      if (!newName.toLowerCase().endsWith('.png')) {
         newName += '.png';
      }
      const newPath = path.join(folderPath, newName);
      fs.renameSync(oldPath, newPath);
      return { success: true, newPath, newName };
    }
  } catch(e) {
    console.error("Failed to rename snapshot:", e);
  }
  return { success: false };
});

const { shell } = require('electron');

ipcMain.handle('app:list-recordings', async (event, folderPath: string, prefix: string) => {
  try {
    if (!fs.existsSync(folderPath)) {
      return [];
    }

    const files = fs.readdirSync(folderPath);
    const recordings = files
      .filter(file => {
        const fileLower = file.toLowerCase();
        return ['.mp4', '.mkv', '.mov', '.flv', '.gif'].some(ext => fileLower.endsWith(ext));
      })
      .map(file => {
        const filePath = path.join(folderPath, file);
        const stats = fs.statSync(filePath);
        return {
          name: file,
          path: filePath,
          mtimeMs: stats.mtimeMs
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs) // newest first
      .map(({ name, path }) => ({ name, path }));

    return recordings;
  } catch (err) {
    console.error("Failed to list recordings:", err);
    return [];
  }
});

ipcMain.handle('app:delete-recording', async (event, filePath: string) => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch(e) {
    console.error("Failed to delete recording:", e);
  }
  return false;
});

ipcMain.handle('app:rename-recording', async (event, oldPath: string, newName: string) => {
  try {
    if (fs.existsSync(oldPath)) {
      const folderPath = path.dirname(oldPath);
      if (!newName.toLowerCase().endsWith('.mp4')) {
         newName += '.mp4';
      }
      const newPath = path.join(folderPath, newName);
      fs.renameSync(oldPath, newPath);
      return { success: true, newPath, newName };
    }
  } catch(e) {
    console.error("Failed to rename recording:", e);
  }
  return { success: false };
});



ipcMain.handle('app:open-recording', async (event, filePath: string) => {
  try {
    if (fs.existsSync(filePath)) {
      await shell.openPath(filePath);
      return true;
    }
  } catch(e) {
    console.error("Failed to open recording:", e);
  }
  return false;
});

ipcMain.handle('app:get-video-thumbnail', async (event, filePath: string) => {
  try {
    if (fs.existsSync(filePath)) {
      const ffmpegPath = getFfmpegPath();

      return new Promise((resolve) => {
        execFile(
          ffmpegPath,
          ['-i', filePath, '-ss', '00:00:00.000', '-vframes', '1', '-vf', 'scale=320:-1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
          { encoding: 'buffer', maxBuffer: 1024 * 1024 * 10, windowsHide: true },
          (error, stdout, stderr) => {
          let durationStr = "00:00";
          if (stderr) {
            const stderrStr = stderr.toString('utf8');
            const match = stderrStr.match(/Duration:\s(\d+:\d+:\d+)/);
            if (match) {
               const parts = match[1].split(':');
               if (parts[0] === "00") {
                 durationStr = `${parts[1]}:${parts[2]}`;
               } else {
                 durationStr = match[1];
               }
            }
          }

          if ((error && (!stdout || stdout.length === 0)) || !stdout || stdout.length === 0) {
            console.error('Failed to generate thumbnail for:', filePath);
            resolve(null);
          } else {
            const base64 = stdout.toString('base64');
            resolve({ dataUrl: `data:image/png;base64,${base64}`, durationStr });
          }
        });
      });
    }
  } catch(e) {
    console.error("Failed to extract video thumbnail:", e);
  }
  return null;
});

// --------------------------------------------------------
// CUSTOM ALBUMS IPC HANDLERS
// --------------------------------------------------------
const getAlbumsBasePath = () => {
  return path.join(app.getPath('pictures'), 'MyStudio', 'Albums');
};

ipcMain.handle('app:create-album', async (event, albumName: string) => {
  try {
    const albumPath = path.join(getAlbumsBasePath(), albumName);
    if (!fs.existsSync(albumPath)) {
      fs.mkdirSync(albumPath, { recursive: true });
      return true;
    }
  } catch(e) { console.error(e); }
  return false;
});

ipcMain.handle('app:list-albums', async () => {
  try {
    const basePath = getAlbumsBasePath();
    if (!fs.existsSync(basePath)) return [];
    return fs.readdirSync(basePath, { withFileTypes: true })
      .filter(dirent => dirent.isDirectory())
      .map(dirent => ({ name: dirent.name, path: path.join(basePath, dirent.name) }));
  } catch(e) { console.error(e); return []; }
});

ipcMain.handle('app:rename-album', async (event, oldName: string, newName: string) => {
  try {
    const basePath = getAlbumsBasePath();
    const oldPath = path.join(basePath, oldName);
    const newPath = path.join(basePath, newName);
    if (fs.existsSync(oldPath)) {
      fs.renameSync(oldPath, newPath);
      return true;
    }
  } catch(e) { console.error(e); }
  return false;
});

ipcMain.handle('app:delete-album', async (event, albumName: string) => {
  try {
    const albumPath = path.join(getAlbumsBasePath(), albumName);
    if (fs.existsSync(albumPath)) {
      fs.rmSync(albumPath, { recursive: true, force: true });
      return true;
    }
  } catch(e) { console.error(e); }
  return false;
});

ipcMain.handle('app:add-media-to-album', async (event, albumName: string) => {
  try {
    const { dialog } = require('electron');
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media', extensions: ['jpg', 'jpeg', 'png', 'mp4', 'webm', 'mkv'] }
      ]
    });
    if (!result.canceled && result.filePaths.length > 0) {
      const albumPath = path.join(getAlbumsBasePath(), albumName);
      if (!fs.existsSync(albumPath)) fs.mkdirSync(albumPath, { recursive: true });
      for (const filePath of result.filePaths) {
        const destPath = path.join(albumPath, path.basename(filePath));
        fs.copyFileSync(filePath, destPath);
      }
      return true;
    }
  } catch(e) { console.error(e); }
  return false;
});

ipcMain.handle('app:list-album-media', async (event, albumName: string) => {
  try {
    const albumPath = path.join(getAlbumsBasePath(), albumName);
    if (!fs.existsSync(albumPath)) return [];
    
    const files = fs.readdirSync(albumPath);
    const media = files.map(file => {
      const filePath = path.join(albumPath, file);
      const ext = path.extname(file).toLowerCase();
      const stats = fs.statSync(filePath);
      
      let type: 'image' | 'video' | 'unknown' = 'unknown';
      if (['.jpg', '.jpeg', '.png'].includes(ext)) type = 'image';
      if (['.mp4', '.webm', '.mkv'].includes(ext)) type = 'video';
      
      return { name: file, path: filePath, type, mtimeMs: stats.mtimeMs };
    }).filter(m => m.type !== 'unknown').sort((a, b) => b.mtimeMs - a.mtimeMs);
    
    return media;
  } catch(e) { console.error(e); return []; }
});

ipcMain.handle('log:write', async (_event, level: LogLevel, source: string, message: string, detail?: unknown) => {
  const normalizedLevel: LogLevel = level === 'ERROR' || level === 'WARN' ? level : 'INFO';
  return appLogger.log(normalizedLevel, String(source || 'renderer'), String(message || ''), detail);
});

ipcMain.handle('log:get-path', async () => {
  return appLogger.logFilePath;
});

registerEditorIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
registerVoiceoverIpcHandlers(getFfmpegPath, appLogger);
registerEndScreenIpcHandlers(appLogger);
registerEditorExportIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
registerSessionIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
registerAudioCacheIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
registerWhisperIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
registerSilenceIpcHandlers(getFfmpegPath, appLogger, () => mainWindowRef);
const getSavedStreamKey = (): string => {
  try {
    if (!fs.existsSync(STREAMING_SETTINGS_PATH)) return '';
    const settings = JSON.parse(fs.readFileSync(STREAMING_SETTINGS_PATH, 'utf8'));
    if (settings.streamKey) return String(settings.streamKey);
    if (settings.encryptedStreamKey) {
      const buf = Buffer.from(settings.encryptedStreamKey, 'base64');
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(buf);
      }
      return buf.toString('utf8');
    }
  } catch {}
  return '';
};

registerFfmpegStreamingIpc(getFfmpegPath, appLogger, () => mainWindowRef, getSavedStreamKey);

// --------------------------------------------------------
// PER-SOURCE WEBFRAMEMAIN & OPTIONAL DESKTOP LOOPBACK AUDIO
// --------------------------------------------------------
let pendingAudioCaptureTarget:
  | { kind: 'frame'; sourceId: string }
  | { kind: 'desktop-loopback' }
  | null = null;
let displayMediaHandlerInstalled = false;

function ensureDisplayMediaAudioHandler(): void {
  if (displayMediaHandlerInstalled) return;
  displayMediaHandlerInstalled = true;
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    const target = pendingAudioCaptureTarget;
    pendingAudioCaptureTarget = null;

    if (!target) {
      callback({});
      return;
    }

    if (target.kind === 'desktop-loopback') {
      // Optional Desktop Audio loopback (off by default)
      callback({ audio: 'loopback' });
      return;
    }

    const win = youtubeWindows.get(target.sourceId) ?? webWindows.get(target.sourceId);
    if (!win || win.isDestroyed()) {
      callback({});
      return;
    }

    // enableLocalEcho: false ensures the hidden window's audio is NOT echoed to speakers
    // (preventing double playback and double capture when loopback is also enabled).
    callback({
      video: win.webContents.mainFrame,
      audio: win.webContents.mainFrame,
      enableLocalEcho: false,
    });
  });
}

ipcMain.handle('audio:prepare-source-capture', async (_event, target: { kind: 'frame'; sourceId: string } | { kind: 'desktop-loopback' }) => {
  ensureDisplayMediaAudioHandler();
  pendingAudioCaptureTarget = target;
  return { ok: true };
});

// --------------------------------------------------------
// CRASH-SAFE STREAMING RECORDING WRITER & RECOVERY
// --------------------------------------------------------
const RECORDING_RECOVERY_DIR = path.join(app.getPath('userData'), 'recording-recovery');
let activeStreamWriter: StreamingRecordingWriter | null = null;

function sendRecordingSaveProgress(payload: { status: string; percent?: number; encoder?: string; error?: string }) {
  if (mainWindowRef && !mainWindowRef.isDestroyed()) {
    mainWindowRef.webContents.send('recording:save-progress', payload);
  }
}

async function transcodePartialToFinal(
  inputPath: string,
  fullPath: string,
  settings?: any
): Promise<{ ok: boolean; encoder?: string; error?: string }> {
  const ffmpegPath = getFfmpegPath();
  const ext = path.extname(fullPath).toLowerCase();
  const vBitrate = settings?.videoBitrateKbps ? `${settings.videoBitrateKbps}k` : '3000k';
  const aBitrate = settings?.audioBitrateKbps ? `${settings.audioBitrateKbps}k` : '128k';
  const fps = settings?.fps || 30;
  const hwAccelDisabled = generalSettings.hwAccelMode === 'Disable';

  let preferredCodec = hwAccelDisabled ? 'libopenh264' : 'h264_mf';
  if (!hwAccelDisabled && process.platform === 'win32' && settings?.videoEncoder) {
    if (settings.videoEncoder.includes('NVidia')) preferredCodec = 'h264_nvenc';
    else if (settings.videoEncoder.includes('Intel')) preferredCodec = 'h264_qsv';
    else if (settings.videoEncoder.includes('AMD')) preferredCodec = 'h264_amf';
  }

  // Probe input duration once for accurate save progress %
  const probeDurUs = await new Promise<number>((resolve) => {
    execFile(ffmpegPath, ['-hide_banner', '-i', inputPath], { windowsHide: true }, (_err, _out, stderr) => {
      const m = String(stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+)(?:\.(\d+))?/);
      if (!m) return resolve(0);
      const frac = Number((m[4] || '').padEnd(6, '0').slice(0, 6));
      resolve((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1_000_000 + frac);
    });
  });

  const runFfmpegWithProgress = (args: string[], codec: string): Promise<{ ok: boolean; stderr: string }> =>
    new Promise((resolve) => {
      let stderrBuf = '';
      let stdoutBuf = '';
      const child = spawn(ffmpegPath, args, { windowsHide: true });
      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf8');
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice('out_time_us='.length));
            if (Number.isFinite(us) && probeDurUs > 0) {
              const pct = Math.max(0, Math.min(99, Math.round((us / probeDurUs) * 100)));
              sendRecordingSaveProgress({ status: 'saving', encoder: codec, percent: pct });
            }
          }
        }
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        if (stderrBuf.length > 6000) stderrBuf = stderrBuf.slice(-3000);
      });
      child.on('error', (err) => resolve({ ok: false, stderr: err.message }));
      child.on('close', (code) => resolve({ ok: code === 0, stderr: stderrBuf }));
    });

  if (ext === '.gif') {
    sendRecordingSaveProgress({ status: 'saving', encoder: 'gif', percent: 0 });
    const res = await runFfmpegWithProgress([
      '-hide_banner', '-nostats', '-y', '-i', inputPath,
      '-vf', `fps=${fps},scale=720:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
      '-loop', '0', '-progress', 'pipe:1', fullPath,
    ], 'gif');
    return res.ok ? { ok: true, encoder: 'gif' } : { ok: false, error: res.stderr.slice(-300) };
  }

  const scaleFilter =
    settings?.resolution?.width && settings?.resolution?.height
      ? `scale=${settings.resolution.width}:${settings.resolution.height}`
      : null;

  const candidates = hwAccelDisabled
    ? ['libopenh264', 'h264_mf']
    : getLgplH264EncoderChain(preferredCodec);

  const errors: string[] = [];
  for (const codec of candidates) {
    sendRecordingSaveProgress({ status: 'saving', encoder: codec, percent: 0 });
    const args = ['-hide_banner', '-nostats', '-y', '-i', inputPath, '-c:v', codec, '-pix_fmt', 'yuv420p', '-b:v', vBitrate];
    if (scaleFilter) args.push('-vf', scaleFilter);
    args.push('-c:a', 'aac', '-b:a', aBitrate, '-movflags', '+faststart', '-progress', 'pipe:1', fullPath);
    const res = await runFfmpegWithProgress(args, codec);
    if (res.ok) {
      sendRecordingSaveProgress({ status: 'done', encoder: codec, percent: 100 });
      return { ok: true, encoder: codec };
    }
    errors.push(`${codec}: ${res.stderr.trim().split(/\r?\n/).slice(-1)[0] || 'failed'}`);
  }
  sendRecordingSaveProgress({ status: 'error', error: errors.join(' | ') });
  return { ok: false, error: `No working H.264 encoder found: ${errors.join(' | ')}` };
}

ipcMain.handle('recording:stream-start', async (_event, fullPath: string, settings?: any) => {
  try {
    if (activeStreamWriter) {
      await activeStreamWriter.close();
      activeStreamWriter = null;
    }
    const id = `rec-${Date.now()}`;
    activeStreamWriter = createStreamingRecordingWriter({
      id,
      targetPath: fullPath,
      recoveryDir: RECORDING_RECOVERY_DIR,
      settings,
    });
    appLogger.info('recording:stream-start', 'Started disk-streamed recording', { id, fullPath });
    return { ok: true, id, partialPath: activeStreamWriter.partialPath };
  } catch (err) {
    const msg = formatDiskError(err);
    appLogger.error('recording:stream-start', msg, err);
    return { ok: false, error: msg };
  }
});

ipcMain.handle('recording:stream-chunk', async (_event, chunk: Uint8Array) => {
  if (!activeStreamWriter) {
    return { ok: false, error: 'No active recording stream.' };
  }
  const res = await activeStreamWriter.writeChunk(chunk);
  if (!res.ok) {
    appLogger.error('recording:stream-chunk', res.error || 'Chunk write failed');
  }
  return res;
});

ipcMain.handle('recording:stream-stop', async (_event, settings?: any) => {
  const writer = activeStreamWriter;
  activeStreamWriter = null;
  if (!writer) {
    return { ok: false, error: 'No active recording stream to finalize.' };
  }
  try {
    await writer.close();
    if (writer.getBytesWritten() === 0) {
      writer.cleanupMeta();
      return { ok: false, error: 'Recording produced 0 bytes.' };
    }
    isSavingRecording = true;
    const res = await transcodePartialToFinal(writer.partialPath, writer.targetPath, settings);
    isSavingRecording = false;
    if (res.ok) {
      try { fs.unlinkSync(writer.partialPath); } catch {}
      writer.cleanupMeta();
      const allowRes = globalMediaAllowlist.register(writer.targetPath);
      if (!allowRes.ok) {
        appLogger.warn('recording:stream-stop', `Could not allowlist recording "${writer.targetPath}": ${allowRes.reason}`);
      }
      appLogger.info('recording:stream-stop', `Finalized recording with ${res.encoder}`, {
        targetPath: writer.targetPath,
      });
      return { ok: true, fullPath: writer.targetPath, encoder: res.encoder };
    }
    // Keep partialPath intact so the user never loses their recording!
    appLogger.error('recording:stream-stop', res.error || 'Transcode failed; partial file preserved', {
      partialPath: writer.partialPath,
    });
    return {
      ok: false,
      partialPath: writer.partialPath,
      error: `${res.error}. Raw partial file preserved at "${writer.partialPath}".`,
    };
  } catch (err) {
    const msg = formatDiskError(err);
    isSavingRecording = false;
    appLogger.error('recording:stream-stop', msg, err);
    return { ok: false, partialPath: writer.partialPath, error: msg };
  }
});

ipcMain.handle('recording:list-recoverable', async () => {
  return listRecoverableRecordings(RECORDING_RECOVERY_DIR);
});

ipcMain.handle('recording:recover-partial', async (_event, id: string) => {
  const items = listRecoverableRecordings(RECORDING_RECOVERY_DIR);
  const item = items.find((x) => x.id === id);
  if (!item) return { ok: false, error: 'Recoverable recording not found.' };

  const recoveredPath = item.targetPath.replace(/\.[^.]+$/, '') + ' (Recovered).mp4';
  const res = await transcodePartialToFinal(item.partialPath, recoveredPath, item.settings);
  if (res.ok) {
    discardRecoverableRecording(RECORDING_RECOVERY_DIR, id);
    appLogger.info('recording:recover-partial', `Recovered recording to ${recoveredPath}`);
    return { ok: true, fullPath: recoveredPath };
  }
  return {
    ok: false,
    error: `Could not recover into MP4 (${res.error}). Partial file remains at "${item.partialPath}".`,
  };
});

ipcMain.handle('recording:discard-partial', async (_event, id: string) => {
  discardRecoverableRecording(RECORDING_RECOVERY_DIR, id);
  return { ok: true };
});

ipcMain.handle(
  'license:verify-offline-token',
  async (_event, token: string, expectedUserId: string, expectedDeviceId: string) => {
    return verifyOfflineLicenseToken(token, {
      expectedUserId,
      expectedDeviceId,
      stateDir: app.getPath('userData'),
    });
  }
);

ipcMain.handle('license:record-online-verification', async (_event, serverTimeMs?: number) => {
  recordOnlineVerification(app.getPath('userData'), serverTimeMs);
  return { ok: true };
});

ipcMain.handle('license:get-persisted-lock', async () => {
  return getPersistedLicenseLock(app.getPath('userData'));
});

ipcMain.handle('license:set-persisted-lock', async (_event, lock: { user_id: string; reason: string } | null) => {
  setPersistedLicenseLock(app.getPath('userData'), lock);
  return { ok: true };
});
