const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { contextIsolation: true } });
  await w.loadURL("http://localhost:5173");
  await w.webContents.executeJavaScript(`new Promise((resolve) => {
    const emailInput = document.querySelector("#bsi-email");
    const passInput = document.querySelector("#bsi-password");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(emailInput, "shell_fix2_1798525784741@example.com");
    emailInput.dispatchEvent(new Event("input", { bubbles: true }));
    setter.call(passInput, "ShellPass@123");
    passInput.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("form.bsi-form-box").requestSubmit();
    const check = setInterval(() => {
      if (document.querySelector(".bp-shell")) { clearInterval(check); setTimeout(resolve, 400); }
    }, 100);
  })`);
  const shots = [
    { name: "portal_1024.png", width: 1024, height: 900, theme: "light" },
    { name: "portal_1280.png", width: 1280, height: 900, theme: "light" },
    { name: "portal_landscape_844x390.png", width: 844, height: 390, theme: "light" },
    { name: "portal_dark_1440.png", width: 1440, height: 900, theme: "dark" }
  ];
  for (const s of shots) {
    w.setContentSize(s.width, s.height);
    await w.webContents.executeJavaScript("document.documentElement.setAttribute('data-theme', " + JSON.stringify(s.theme) + ")");
    await new Promise(r => setTimeout(r, 250));
    const img = await w.webContents.capturePage();
    fs.writeFileSync(path.join("/Users/ishant/My Studio/screenshots-1c", s.name), img.toPNG());
  }
  console.log("1C_FIX_SCREENSHOTS_OK");
  app.quit();
});