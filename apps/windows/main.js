// Windows desktop app: a dedicated window for the live web app.
// Updates to the website show up here automatically; the site's service worker keeps it working offline.
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
const cfg = require('./app-config.json');

const SCOPE = new URL(cfg.scope);
const inApp = (raw) => {
  try { const u = new URL(raw); return u.origin === SCOPE.origin && u.pathname.startsWith(SCOPE.pathname); } catch { return false; }
};
const openOutside = (raw) => { if (/^https?:|^mailto:/.test(raw)) shell.openExternal(raw); };

app.setAppUserModelId(cfg.id); // groups the taskbar icon and notifications under the app's name

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 560,
    title: cfg.name, backgroundColor: cfg.background, autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  win.once('ready-to-show', () => win.show());

  // Links to other sites (job boards, YouTube pages, LinkedIn...) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (inApp(url)) return { action: 'allow' };
    openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (inApp(url) || url.startsWith('file:')) return;
    event.preventDefault();
    openOutside(url);
  });

  // No internet and nothing cached yet: show a friendly retry page.
  win.webContents.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'));
  });

  win.loadURL(cfg.url);
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
