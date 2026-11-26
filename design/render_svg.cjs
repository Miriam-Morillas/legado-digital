// Rasteriza SVG a PNG con el Chromium de Electron (alternativa a rsvg-convert, que no existe en Windows).
// Uso: electron design/render_svg.cjs <trabajos.json>
// trabajos.json: [{ "svg": "ruta.svg", "size": 64, "out": "ruta.png" }, ...]
// Lo llama design/make_icons.py cuando no encuentra rsvg-convert.
const { app, BrowserWindow } = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");

app.disableHardwareAcceleration();
app.commandLine.appendSwitch("force-device-scale-factor", "1");

app.whenReady().then(async () => {
  const jobs = JSON.parse(readFileSync(process.argv[process.argv.length - 1], "utf8"));
  const win = new BrowserWindow({
    show: false,
    width: 1024,
    height: 1024,
    useContentSize: true,
    transparent: true,
    frame: false,
    webPreferences: { offscreen: true, javascript: false, sandbox: true },
  });
  try {
    for (const job of jobs) {
      const svg = readFileSync(job.svg, "utf8");
      const s = job.size;
      win.setContentSize(s, s);
      const html =
        `<!doctype html><html><head><style>html,body{margin:0;background:transparent;overflow:hidden}` +
        `img{display:block;width:${s}px;height:${s}px}</style></head><body>` +
        `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"></body></html>`;
      await win.loadURL("data:text/html;base64," + Buffer.from(html).toString("base64"));
      await new Promise((r) => setTimeout(r, 80));
      let image = await win.webContents.capturePage({ x: 0, y: 0, width: s, height: s });
      const size = image.getSize();
      if (size.width !== s || size.height !== s) image = image.resize({ width: s, height: s, quality: "best" });
      writeFileSync(job.out, image.toPNG());
    }
  } finally {
    win.destroy();
    app.quit();
  }
});
