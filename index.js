
const express = require("express");
const mineflayer = require("@wp2508/mineflayer");
log(`Mineflayer version: ${
  require("@wp2508/mineflayer/package.json").version
}`);

const app = express();
app.use(express.json());
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;
const MC_HOST = process.env.MC_HOST;
const MC_PORT = Number(process.env.MC_PORT || 25565);
const MC_PASSWORD = process.env.MC_PASSWORD;

const usernames = ["Llief", "Stranders", "Sulie"];
const bots = {};
const states = {};
const logs = [];
const sessions = new Map();

for (const name of usernames) {
  states[name] = {
    status: "Belum terhubung",
    connected: false,
    loggedIn: false,
    busy: false
  };
}

function log(message) {
  const entry = `${new Date().toLocaleTimeString("id-ID")} - ${message}`;
  logs.unshift(entry);
  if (logs.length > 60) logs.pop();
  console.log(entry);
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Login dashboard
app.post("/api/login", (req, res) => {
  if (!DASHBOARD_PASSWORD) {
    return res.status(500).json({
      error: "Password dashboard belum dikonfigurasi."
    });
  }

  if (req.body.password !== DASHBOARD_PASSWORD) {
    return res.status(401).json({ error: "Password salah." });
  }

  const token = require("crypto").randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 12 * 60 * 60 * 1000);

  res.json({ token });
});

// Perlindungan seluruh API selain login
function protect(req, res, next) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  const expiry = sessions.get(token);

  if (!token || !expiry || expiry < Date.now()) {
    sessions.delete(token);
    return res.status(401).json({ error: "Sesi berakhir. Silakan login lagi." });
  }

  next();
}

app.use("/api", (req, res, next) => {
  if (req.path === "/login") return next();
  protect(req, res, next);
});

// Status bot
app.get("/api/status", (req, res) => {
  res.json({ bots: states });
});

// Log aktivitas
app.get("/api/logs", (req, res) => {
  res.json({ logs });
});

function createBot(username) {
  if (bots[username] && states[username].connected) {
    return bots[username];
  }

  if (!MC_HOST || !MC_PASSWORD) {
    throw new Error("MC_HOST atau MC_PASSWORD belum diatur.");
  }

  const bot = mineflayer.createBot({
    host: MC_HOST,
    port: MC_PORT,
    username,
    auth: "offline"
  });

  bots[username] = bot;
  states[username] = {
    status: "Menghubungkan...",
    connected: false,
    loggedIn: false,
    busy: true
  };

  bot.on("connect", () => {
  log(`${username}: TCP connection established.`);
});

bot.on("login", () => {
  log(`${username}: Minecraft login event received.`);
});

bot.on("kicked", (reason) => {
  log(`${username}: KICKED: ${JSON.stringify(reason)}`);
});
  
  bot.once("spawn", () => {
    states[username].connected = true;
    states[username].status = "Terhubung";
    log(`${username} berhasil masuk ke server.`);
  });

bot.on("end", (reason) => {
  log(`${username} disconnect reason: ${reason || "Tidak ada alasan dari server"}`);

  states[username] = {
    status: "Terputus",
    connected: false,
    loggedIn: false,
    busy: false
  };

  log(`${username} terputus.`);
  if (bots[username] === bot) bots[username] = null;
});

  bot.on("error", error => {
  log(`${username} ERROR: ${error.stack || error.message}`);
});

  bot.on("messagestr", message => {
    if (message) log(`[${username}] ${message}`);
  });

  return bot;
}

async function loginBot(username) {
  if (!usernames.includes(username)) throw new Error("Nama bot tidak dikenal.");
  if (states[username].busy) throw new Error(`${username} sedang diproses.`);
  if (states[username].loggedIn) throw new Error(`${username} sudah login.`);

  states[username].busy = true;

  try {
    const bot = createBot(username);

    if (!states[username].connected) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("Waktu tunggu koneksi habis.")),
          30000
        );

        bot.once("spawn", () => {
          clearTimeout(timeout);
          resolve();
        });

        bot.once("end", () => {
          clearTimeout(timeout);
          reject(new Error("Koneksi terputus sebelum masuk server."));
        });
      });
    }

    bot.chat(`/login ${MC_PASSWORD}`);
    log(`${username} mengirim perintah login.`);
    await delay(5000);

    bot.chat("/move tycoon");
    log(`${username} mengirim perintah move tycoon.`);
    await delay(6000);

    bot.chat("/is");
    log(`${username} mengirim perintah /is.`);

    states[username].loggedIn = true;
    states[username].status = "Online";
  } catch (error) {
    states[username].status = "Gagal: " + error.message;
    log(`${username}: ${error.message}`);
    throw error;
  } finally {
    states[username].busy = false;
  }
}

async function loginAll() {
  for (const username of usernames) {
    try {
      await loginBot(username);
    } catch (error) {
      log(`Login ${username} gagal, lanjut ke bot berikutnya.`);
    }
  }
}

async function fixgens(username) {
  const bot = bots[username];

  if (!bot || !states[username].loggedIn) {
    throw new Error(`${username} belum online.`);
  }

  if (states[username].busy) {
    throw new Error(`${username} sedang menjalankan proses lain.`);
  }

  states[username].busy = true;

  try {
    const windowPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        bot.removeListener("windowOpen", onWindow);
        reject(new Error("GUI tidak muncul dalam 10 detik."));
      }, 10000);

      function onWindow(window) {
        clearTimeout(timeout);
        resolve(window);
      }

      bot.once("windowOpen", onWindow);
    });

    bot.chat("/fixgens");
    log(`${username} menjalankan /fixgens.`);

    const window = await windowPromise;

    if (!window.slots || window.slots.length <= 13) {
      throw new Error("Slot GUI yang diminta tidak tersedia.");
    }

    await bot.clickWindow(13, 0, 0);
    log(`${username} mengeklik slot 14 GUI.`);
  } finally {
    states[username].busy = false;
  }
}

async function runForAll(action) {
  for (const username of usernames) {
    try {
      await action(username);
    } catch (error) {
      log(`${username}: ${error.message}`);
    }
  }
}

function sendIsChat(username) {
  const bot = bots[username];
  if (!bot || !states[username].loggedIn) {
    throw new Error(`${username} belum online.`);
  }

  bot.chat("/is chat");
  log(`${username} menjalankan /is chat.`);
}

function disconnect(username) {
  const bot = bots[username];

  if (bot) {
    bot.quit();
    bots[username] = null;
  }

  states[username] = {
    status: "Terputus",
    connected: false,
    loggedIn: false,
    busy: false
  };

  log(`${username} diputuskan.`);
}

// Perintah dashboard
app.post("/api/command", (req, res) => {
  const { action, target } = req.body;

  if (target !== "all" && !usernames.includes(target)) {
    return res.status(400).json({ error: "Target bot tidak valid." });
  }

  const run = async () => {
    if (action === "login") {
      if (target === "all") await loginAll();
      else await loginBot(target);
    } else if (action === "fixgens") {
      if (target === "all") await runForAll(fixgens);
      else await fixgens(target);
    } else if (action === "is-chat") {
      if (target === "all") {
        for (const name of usernames) {
          try { sendIsChat(name); }
          catch (error) { log(error.message); }
        }
      } else {
        sendIsChat(target);
      }
    } else if (action === "disconnect") {
      if (target === "all") usernames.forEach(disconnect);
      else disconnect(target);
    } else {
      throw new Error("Perintah tidak dikenal.");
    }
  };

  run().catch(error => log(error.message));
  res.json({ message: `Perintah ${action} untuk ${target} diterima.` });
});

// Halaman utama dan health check
app.get("/health", (req, res) => res.send("OK"));

app.listen(PORT, "0.0.0.0", () => {
  log(`Dashboard berjalan pada port ${PORT}.`);
});

// Tutup koneksi bot saat Render mematikan instance
process.on("SIGTERM", () => {
  usernames.forEach(name => {
    if (bots[name]) bots[name].quit();
  });
  process.exit(0);
});
