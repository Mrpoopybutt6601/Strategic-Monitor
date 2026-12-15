"use strict";
// Strategic Monitor desktop app: runs the bundled Python server on a private
// local port and shows the dashboard in a locked-down window.
const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const NAME = "Strategic Monitor";
const RES = process.resourcesPath;
const ICON = path.join(RES, "server", "icon.ico");
app.setName(NAME);
app.setPath("userData", path.join(app.getPath("appData"), NAME));
app.setAppUserModelId("local.strategicmonitor.app");

let win = null, server = null, origin = "", quitting = false;

const freePort = () => new Promise((ok, fail) => {
  const s = net.createServer().once("error", fail);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
});

const isUp = port => new Promise(ok => {
  const r = http.request({ host: "127.0.0.1", port, path: "/", method: "HEAD", timeout: 1000 }, res => {
    res.resume(); ok(/StrategicMonitor/.test(res.headers.server || ""));
  });
  r.on("error", () => ok(false)).on("timeout", () => { r.destroy(); ok(false); }).end();
});

async function startServer() {
  const port = await freePort();
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  const log = fs.openSync(path.join(app.getPath("userData"), "server.log"), "w");
  // The server exits by itself when this stdin pipe closes, so it can never be
  // left running, even if the app crashes or is killed.
  server = spawn(path.join(RES, "python", "python.exe"), ["-B", "-u", path.join(RES, "server", "server.py")], {
    env: { ...process.env, PORT: String(port), SM_EXIT_WITH_PARENT: "1", PYTHONIOENCODING: "utf-8" },
    stdio: ["pipe", log, log], windowsHide: true,
  });
  let dead = null;
  server.once("error", e => { dead = e.message; });
  server.once("exit", code => {
    dead = `The data server stopped (code ${code}).`;
    if (win && !quitting) fatal(dead);
  });
  for (let i = 0; i < 120; i++) {
    if (dead) throw new Error(dead);
    if (await isUp(port)) return port;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error("The data server did not start in time.");
}

function fatal(message) {
  quitting = true;
  dialog.showErrorBox(NAME, `${message}\n\nDetails: ${path.join(app.getPath("userData"), "server.log")}`);
  app.quit();
}

function openOutside(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 420, minHeight: 500, title: NAME, icon: ICON,
    backgroundColor: "#16191c", autoHideMenuBar: true, show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false },
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { win = null; });
  // Articles and other outside links open in the normal browser, never in the app.
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: "deny" }; });
  const stay = (e, url) => { if (new URL(url).origin !== origin) { e.preventDefault(); openOutside(url); } };
  win.webContents.on("will-navigate", stay);
  win.webContents.on("will-redirect", stay);
  win.webContents.on("will-attach-webview", e => e.preventDefault());
  win.loadURL(origin + "/");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { quitting = true; });
  app.on("quit", () => { if (server) server.kill(); });
  app.whenReady().then(async () => {
    // The page needs no device access; full screen is for the TV player.
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === "fullscreen"));
    session.defaultSession.setPermissionCheckHandler((_w, permission) => permission === "fullscreen");
    session.defaultSession.setDevicePermissionHandler(() => false);
    session.defaultSession.on("will-download", e => e.preventDefault());   // the app never downloads files
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "File", submenu: [{ role: "quit" }] },
      { label: "Edit", submenu: [{ role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
      { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    ]));
    origin = `http://localhost:${await startServer()}`;
    createWindow();
  }).catch(e => fatal(e.message));
}
