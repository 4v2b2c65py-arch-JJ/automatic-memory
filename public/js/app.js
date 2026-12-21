import { NazarrikWorld } from "./world.js";

const el = (id) => document.getElementById(id);

const dreamImage = el("dreamImage");
const sceneTitle = el("sceneTitle");
const narrationText = el("narrationText");
const promptBox = el("promptBox");
const dreamLog = el("dreamLog");
const layerBadge = el("layerBadge");
const seedBadge = el("seedBadge");
const layerInput = el("layerInput");
const layerValue = el("layerValue");
const overlayText = el("overlayText");
const viewport = el("viewport");
const clockEl = el("clock");

const btnNext = el("btnNext");
const btnAuto = el("btnAuto");
const btnDomain = el("btnDomain");
const btnTitle = el("btnTitle");
const btnMute = el("btnMute");
const btnEnterDomain = el("btnEnterDomain");
const btnHideTitle = el("btnHideTitle");

const autoState = el("autoState");
const muteState = el("muteState");
const modeLabel = el("modeLabel");
const healthBar = el("healthBar");
const waveValue = el("waveValue");
const worldMsg = el("worldMsg");
const worldCorner = el("worldCorner");
const hudChunk = el("hudChunk");
const hudRange = el("hudRange");
const modelStatus = el("modelStatus");

const titleScreen = el("titleScreen");
const titleLore = el("titleLore");
const statModel = el("statModel");
const statSyntax = el("statSyntax");
const statLayout = el("statLayout");
const statChunks = el("statChunks");

const loadPlayer = el("loadPlayer");
const loadTex = el("loadTex");
const loadMap = el("loadMap");
const loadRange = el("loadRange");
const loadPlayerPct = el("loadPlayerPct");
const loadTexPct = el("loadTexPct");
const loadMapPct = el("loadMapPct");
const loadRangePct = el("loadRangePct");
const loadPlayerNote = el("loadPlayerNote");
const loadTexNote = el("loadTexNote");
const loadMapNote = el("loadMapNote");
const loadRangeNote = el("loadRangeNote");

// Chat / NPC comm elements
const chatLog = el("chatLog");
const chatInput = el("chatInput");
const btnChatSend = el("btnChatSend");
const serverIpDisplay = el("serverIpDisplay");
const btnFetchIP = el("btnFetchIP");
const btnCopyIP = el("btnCopyIP");
const btnMyIP = el("btnMyIP");
const myIpDisplay = el("myIpDisplay");

const state = {
  layer: 1,
  auto: true,
  muted: false,
  domain: false,
  timer: null,
  audio: null,
  lastScene: null,
  model: null
};

function log(msg) {
  const li = document.createElement("div");
  const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  li.className = "entry system";
  li.textContent = `[${t}] ${msg}`;
  if (chatLog) chatLog.prepend(li);
  while (chatLog && chatLog.children.length > 60) chatLog.removeChild(chatLog.lastChild);
}

function chat(msg, type = "system") {
  if (!chatLog) return;
  const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const div = document.createElement("div");
  div.className = `entry ${type}`;
  div.textContent = `[${t}] ${msg}`;
  chatLog.prepend(div);
  while (chatLog.children.length > 80) chatLog.removeChild(chatLog.lastChild);
}

function npcSpeak(text) {
  chat(text, "npc");
  if (!state.muted && ("speechSynthesis" in window)) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.9; u.pitch = 0.6; u.volume = 0.9;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v => /en/i.test(v.lang) && /male|david|mark|george|daniel/i.test(v.name)) || voices.find(v => /en/i.test(v.lang));
    if (preferred) u.voice = preferred;
    window.speechSynthesis.speak(u);
  }
}

function npcReply(msg) {
  const m = msg.toLowerCase();
  let reply = "The Overlord does not answer mortals lightly.";
  if (m.includes("hello") || m.includes("hi ") || m.includes("greet")) reply = "Greetings, servant. The Great Tomb observes you.";
  else if (m.includes("where") || m.includes("location")) reply = "You walk the measured districts beyond the throne axis.";
  else if (m.includes("base") || m.includes("home")) reply = "A base is a tether in the void. Save one, and I shall recall it.";
  else if (m.includes("scan") || m.includes("see")) reply = "The lidar reveals what eyes cannot. Use it wisely.";
  else if (m.includes("help")) reply = "Commands: hello, where, base, scan, teleport. The Overlord listens.";
  else if (m.includes("ip") || m.includes("connect") || m.includes("server")) reply = "The server strap shows the public address. Use My IP (WebRTC) for your own connect address. Share it with your kin.";
  chat(reply, "npc");
}

async function fetchPublicIP() {
  if (!serverIpDisplay) return;
  serverIpDisplay.textContent = "Fetching...";
  try {
    const res = await fetch("https://api.ipify.org?format=json", { cache: "no-store" });
    const data = await res.json();
    serverIpDisplay.textContent = data.ip || "unknown";
    chat(`Public IP strap: ${data.ip}`, "system");
  } catch (e) {
    serverIpDisplay.textContent = "unavailable";
    chat(`IP fetch failed: ${e.message}`, "system");
  }
}

// Client-side WebRTC/STUN public-IP lookup (webrtc-ip approach).
// Resolves the player's own public IP so they can share it for GM connections.
async function getMyIPWebRTC() {
  const stun = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];
  const pc = new RTCPeerConnection({ iceServers: stun.map(url => ({ urls: url })) });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      try { pc.close(); } catch {}
      reject(new Error("WebRTC IP lookup timed out"));
    }, 6000);
    let resolved = false;
    const onCandidate = () => {
      try {
        pc.getStats().then(stats => {
          stats.forEach(s => {
            if (resolved) return;
            if (s.type === "candidate" && s.candidate && s.candidate.includes("typ srflx")) {
              const m = s.candidate.match(/raddr\s+([\d.]+)/);
              const addr = m ? m[1] : null;
              if (addr) { resolved = true; clearTimeout(timeout); pc.close(); resolve(addr); }
            }
          });
          if (!resolved) {
            // fallback: gather local candidates from iceGatheringState change handled below
          }
        }).catch(() => {});
      } catch {}
    };
    pc.onicecandidate = (e) => {
      if (resolved || !e.candidate) return;
      const cand = e.candidate.candidate;
      if (cand.includes("typ srflx")) {
        const m = cand.match(/raddr\s+([\d.]+)/);
        if (m) { resolved = true; clearTimeout(timeout); pc.close(); resolve(m[1]); }
      }
    };
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === "complete" && !resolved) {
        // try stats once more
        try { pc.getStats().then(stats => {
          stats.forEach(s => {
            if (resolved) return;
            if (s.type === "localcandidate" && s.address && !s.address.startsWith("192.168.") && !s.address.startsWith("10.") && !s.address.startsWith("172.")) {
              resolved = true; clearTimeout(timeout); pc.close(); resolve(s.address);
            }
          });
        }).catch(() => { clearTimeout(timeout); pc.close(); reject(new Error("No public WebRTC candidate")); }); } catch { clearTimeout(timeout); pc.close(); reject(new Error("No public WebRTC candidate")); }
      }
    };
    pc.createDataChannel("ip");
    pc.createOffer().then(o => pc.setLocalDescription(o)).catch(() => {
      clearTimeout(timeout); pc.close(); reject(new Error("WebRTC createOffer failed"));
    });
  });
}

async function fetchMyIP() {
  if (!myIpDisplay) return;
  myIpDisplay.textContent = "my ip: Resolving...";
  try {
    const ip = await getMyIPWebRTC();
    myIpDisplay.textContent = `my ip: ${ip}`;
    chat(`My public IP (WebRTC): ${ip}`, "system");
  } catch (e) {
    myIpDisplay.textContent = "my ip: unavailable";
    chat(`My IP lookup failed: ${e.message}`, "system");
  }
}

function setClock() { clockEl.textContent = new Date().toLocaleTimeString([], { hour12: false }); }
setInterval(setClock, 1000);
setClock();

function setLoad(which, pct, note) {
  const p = Math.max(0, Math.min(100, Math.floor(pct)));
  const map = {
    player: [loadPlayer, loadPlayerPct, loadPlayerNote],
    tex: [loadTex, loadTexPct, loadTexNote],
    map: [loadMap, loadMapPct, loadMapNote],
    range: [loadRange, loadRangePct, loadRangeNote]
  };
  const row = map[which];
  if (!row) return;
  row[0].style.width = p + "%";
  row[1].textContent = p + "%";
  if (note) row[2].textContent = note;
}

function showTitle(show) { titleScreen.classList.toggle("hidden", !show); }

function speak(text) {
  if (state.muted || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.95; u.pitch = 0.7; u.volume = 0.8;
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find(v => /en/i.test(v.lang) && /male|david|mark|george|daniel/i.test(v.name)) || voices.find(v => /en/i.test(v.lang));
  if (preferred) u.voice = preferred;
  window.speechSynthesis.speak(u);
}

function ensureAudio() {
  if (state.audio) return state.audio;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  const master = ctx.createGain(); master.gain.value = 0.05; master.connect(ctx.destination);
  const osc1 = ctx.createOscillator(); osc1.type = "sawtooth"; osc1.frequency.value = 55;
  const osc2 = ctx.createOscillator(); osc2.type = "triangle"; osc2.frequency.value = 110;
  const filter = ctx.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 900; filter.Q.value = 2;
  const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 0.12;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 180;
  lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
  osc1.connect(filter); osc2.connect(filter); filter.connect(master);
  osc1.start(); osc2.start(); lfo.start();
  state.audio = { ctx, master };
  return state.audio;
}

async function setAudio(on) {
  const a = ensureAudio();
  if (!a) return;
  if (a.ctx.state === "suspended") { try { await a.ctx.resume(); } catch {} }
  a.master.gain.setTargetAtTime(on ? 0.05 : 0.0, a.ctx.currentTime, 0.08);
}

async function fetchScene(layer) {
  const res = await fetch(`/api/scene?layer=${encodeURIComponent(layer)}`);
  if (!res.ok) throw new Error(`Scene API failed: ${res.status}`);
  return res.json();
}

function preloadImage(url, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => { img.onload = null; img.onerror = null; reject(new Error("Image load timed out")); }, timeoutMs);
    img.onload = () => { clearTimeout(timer); resolve(url); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("Image load failed")); };
    img.src = url;
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c]));
}

function drawFallbackBackdrop(scene) {
  const c = document.createElement("canvas");
  c.width = 1280; c.height = 720;
  const g = c.getContext("2d");
  const hue = (scene.seed % 30) + 5;
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, `hsl(${hue}, 30%, 8%)`);
  grad.addColorStop(0.5, `hsl(${(hue+10)%360}, 45%, 18%)`);
  grad.addColorStop(1, "#0a0808");
  g.fillStyle = grad; g.fillRect(0,0,c.width,c.height);
  for (let i=0;i<120;i++){
    const x=Math.random()*c.width, y=Math.random()*c.height*0.8, r=20+Math.random()*220;
    const rg=g.createRadialGradient(x,y,0,x,y,r);
    rg.addColorStop(0,`rgba(255,${60+Math.random()*60|0},${40+Math.random()*30|0},${0.08+Math.random()*0.08})`);
    rg.addColorStop(1,"rgba(0,0,0,0)");
    g.fillStyle=rg; g.fillRect(x-r,y-r,r*2,r*2);
  }
  g.font = "700 54px Cinzel, serif";
  g.fillStyle = "rgba(242,214,168,0.9)";
  g.textAlign = "center";
  g.fillText("NAZARRIK DREAMSTREAM", c.width/2, c.height*0.45);
  g.font = "400 24px 'IBM Plex Mono', monospace";
  g.fillStyle = "rgba(235,220,200,0.75)";
  g.fillText(scene.title || "Dream Layer", c.width/2, c.height*0.45 + 50);
  g.fillText("Image source unavailable - stream metadata active", c.width/2, c.height*0.45 + 90);
  dreamImage.src = c.toDataURL("image/jpeg", 0.85);
}

async function loadScene(layer = state.layer, announce = true) {
  overlayText.textContent = "Summoning dream layer...";
  try {
    const scene = await fetchScene(layer);
    state.lastScene = scene;
    sceneTitle.textContent = scene.title;
    narrationText.textContent = scene.narration;
    promptBox.value = scene.prompt;
    layerBadge.textContent = `LAYER ${scene.layer}`;
    seedBadge.textContent = `SEED ${scene.seed}`;
    layerInput.value = String(scene.layer);
    layerValue.textContent = String(scene.layer);

    dreamImage.classList.remove("loaded");
    try {
      await preloadImage(scene.imageUrl);
      dreamImage.src = scene.imageUrl;
      requestAnimationFrame(() => dreamImage.classList.add("loaded"));
      overlayText.textContent = "Stream live. Walk the 3D world — player discovery is the Nazarick domain.";
    } catch (imgErr) {
      drawFallbackBackdrop(scene);
      dreamImage.classList.add("loaded");
      overlayText.textContent = "Dream metadata live (image source unavailable). Domain mode is available.";
      log(`<strong>Image</strong> ${escapeHtml(imgErr.message || "unavailable")} (fallback backdrop).`);
    }

    log(`<strong>L${scene.layer}</strong> ${escapeHtml(scene.narration)}`);
    if (announce) speak(scene.narration);
  } catch (err) {
    console.error(err);
    narrationText.textContent = `Dream signal unstable: ${err.message || "error"}. Retrying on next cycle...`;
    overlayText.textContent = "Signal unstable. Check that server is running on localhost:3030.";
    log(`<strong>Signal</strong> ${escapeHtml(err.message || "error")}`);
  }
}

function scheduleAuto() {
  clearInterval(state.timer);
  if (state.auto) {
    state.timer = setInterval(() => {
      const drift = Math.random() < 0.35 ? (Math.random() < 0.5 ? -1 : 1) : 0;
      state.layer = Math.max(1, Math.min(9, state.layer + drift));
      loadScene(state.layer, false);
    }, 12000);
  }
}

function setAuto(on) {
  state.auto = on;
  autoState.textContent = on ? "ON" : "OFF";
  btnAuto.classList.toggle("active", on);
  scheduleAuto();
  log(on ? "<strong>Auto-Stream</strong> enabled." : "<strong>Auto-Stream</strong> paused.");
}

function setMute(muted) {
  state.muted = muted;
  muteState.textContent = muted ? "OFF" : "ON";
  btnMute.classList.toggle("active", !muted);
  if (muted) window.speechSynthesis?.cancel();
  setAudio(!muted);
  log(muted ? "<strong>Audio</strong> muted." : "<strong>Audio</strong> armed.");
}

// Domain engine (3D world)
const domain = new NazarrikWorld(el("worldCanvas"), {
  onState: ({ hp, wave }) => {
    healthBar.style.width = `${Math.max(0, hp)}%`;
    waveValue.textContent = String(wave ?? 1);
  },
  onLog: (msg) => {
    log(`<strong>WORLD</strong> ${escapeHtml(msg)}`);
    worldCorner.innerHTML = `<b>NAZARICK DOMAIN</b><br>${escapeHtml(msg).slice(0, 120)}<br>WASD move • Mouse look • Click strike`;
  },
  onWorld: (info) => {
    if (!info) return;
    if (info.type === "loading") {
      setLoad("map", info.pct ?? 0, info.text || "Building map...");
      if ((info.pct ?? 0) > 10) setLoad("tex", Math.min(100, (info.pct ?? 0) + 10), "Baking texture maps...");
      if ((info.pct ?? 0) > 20) setLoad("range", Math.min(100, (info.pct ?? 0)), "Setting stream range / LOD...");
    }
    if (info.type === "world" || info.type === "tick") {
      const s = info.stream || {};
      statChunks.textContent = `${s.loaded ?? 0}/${s.total ?? 0} (visible ${s.visible ?? 0})`;
      hudChunk.textContent = `Chunks: ${s.loaded ?? 0}/${s.total ?? 0} visible ${s.visible ?? 0}`;
      hudRange.textContent = `Range: ${s.radius ?? "--"}m LOD ring`;
      setLoad("map", Math.max(30, info.pct ?? 0), `Chunks loaded ${s.loaded ?? 0}/${s.total ?? 0}`);
      setLoad("range", Math.max(40, info.pct ?? 0), `Stream radius ${s.radius ?? "--"} / LOD active`);
      if ((s.loaded ?? 0) > 0) setLoad("tex", 100, "Texture maps baked and bound.");
    }
    if (info.type === "ready") {
      setLoad("player", 100, "Nazarrik rig + player controls ready.");
      setLoad("tex", 100, "Texture maps ready.");
      setLoad("map", 100, "Nazarick chunks placed by measured layout.");
      setLoad("range", 100, "Range/LOD streaming ready.");
      worldMsg.textContent = "NAZARRIK AWAITS";
      // Auto-engage domain as player discovery: walking around IS the domain,
      // not a gated zone. No backend blocking — player enters by moving.
      if (!state.domain) setDomain(true);
    }
  }
});

function setDomain(on) {
  state.domain = on;
  viewport.classList.toggle("domain", on);
  btnDomain.classList.toggle("active", on);
  btnDomain.textContent = on ? "Exit Nazarick Domain" : "Enter Nazarick Domain";
  modeLabel.textContent = on ? "NAZARICK 3D" : "DREAMSTREAM";
  if (on) {
    showTitle(false);
    domain.start();
    overlayText.textContent = "Domain active: WASD move, mouse look, click/space strike, Shift sprint, R recover.";
    viewport.classList.add("show-overlay");
    worldMsg.textContent = "NAZARRIK DOMAIN ONLINE";
    setTimeout(() => viewport.classList.remove("show-overlay"), 1800);
    log("<strong>Mode</strong> Nazarick 3D domain engaged. Nazarrik is autonomous.");
  } else {
    domain.stop();
    overlayText.textContent = "Dreamstream restored.";
    log("<strong>Mode</strong> Returned to dreamstream.");
  }
}

async function loadLeviathanModel() {
  try {
    modelStatus.textContent = "Importing F:\\leviathan model and checking dataset syntax...";
    modelStatus.className = "model-status";
    setLoad("player", 15, "Loading Nazarrik model profile...");
    setLoad("tex", 10, "Preparing texture map pipeline...");
    setLoad("map", 5, "Reading Nazarick realm + novel datasets...");
    setLoad("range", 5, "Measuring layout ranges...");

    const res = await fetch("/api/leviathan-model", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const model = await res.json();
    state.model = model;
    const s = model.syntax || {};
    const w = model.world || {};
    const chunks = w.chunks || [];
    const lines = [];
    lines.push(`Model: ${model.name || "unknown"}`);
    lines.push(`Source: ${model.importedFrom || "n/a"}`);
    lines.push(`Realm: ${(model.realm && model.realm.name) || "n/a"} (${chunks.length} chunks)`);
    lines.push(`Layout: ${(w.layout && w.layout.basis) || "measured"}`);
    lines.push(`Syntax: ${s.ok ? "PASS" : "WARN"} | JSON ${s.datasetParse ? s.datasetParse.parsed : 0}/${s.datasetParse ? s.datasetParse.total : 0} | GGUF ${s.gguf ? s.gguf.read : 0}/${s.gguf ? s.gguf.total : 0}`);
    if (Array.isArray(s.results)) {
      for (const r of s.results) lines.push(`- ${r.ok ? "ok" : "issue"}: ${r.name}`);
    }
    modelStatus.textContent = lines.join("\n");
    modelStatus.className = "model-status " + (s.ok ? "ok" : "warn");

    statModel.textContent = model.name || "unknown";
    statSyntax.textContent = s.ok ? "PASS (datasets/gguf checked)" : "WARN (see log)";
    statLayout.textContent = (w.layout && w.layout.type) ? `${w.layout.type} (novel description bytes)` : "measured layout";
    statChunks.textContent = `0/${chunks.length}`;
    titleLore.textContent = `Nazarrik, ${((w.overlord && w.overlord.title) || "Overlord of Nazarick")}. Realm imported from Leviathan novel datasets. ` +
      `District sizes are measured by novel/description bytes and GGUF signals to avoid scattered placement.`;

    setLoad("player", 55, "Nazarrik profile imported (autonomous).");
    setLoad("tex", 35, "Texture bake queued for chunk materials.");
    setLoad("map", 20, `Layout measured for ${chunks.length} districts.`);
    setLoad("range", 25, `Stream radius ${w.streamRadius || 160}m.`);
    log(`<strong>Model</strong> Imported Leviathan realm model (${escapeHtml(s.ok ? "syntax PASS" : "syntax WARN")}).`);
  } catch (err) {
    modelStatus.textContent = `Model import failed: ${err.message}. 3D mode will use fallback Nazarick chunks.`;
    modelStatus.className = "model-status warn";
    statModel.textContent = "fallback";
    statSyntax.textContent = "unavailable";
    log(`<strong>Model</strong> Import failed: ${escapeHtml(err.message)}.`);
  }
}

// Controls
btnNext.addEventListener("click", () => loadScene(state.layer, true));
btnAuto.addEventListener("click", () => setAuto(!state.auto));
btnMute.addEventListener("click", async () => { setMute(!state.muted); });
btnDomain.addEventListener("click", () => setDomain(!state.domain));
btnTitle.addEventListener("click", () => showTitle(titleScreen.classList.contains("hidden")));
btnEnterDomain.addEventListener("click", () => setDomain(true));
btnHideTitle.addEventListener("click", () => { showTitle(false); if (state.domain) setDomain(false); });

layerInput.addEventListener("input", (e) => {
  state.layer = Number(e.target.value);
  layerValue.textContent = String(state.layer);
});
layerInput.addEventListener("change", () => { loadScene(state.layer, true); });

viewport.addEventListener("click", () => {
  if (state.domain && document.pointerLockElement !== el("worldCanvas")) {
    el("worldCanvas").requestPointerLock?.();
  }
});

// Teleport destination menu UI wiring
const tpMenu = el("tpMenu");
const tpCancel = el("tpCancel");
if (tpCancel) tpCancel.addEventListener("click", () => { domain._closeTpMenu(); });
document.getElementById("tpGrid")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".tp-btn");
  if (!btn) return;
  const n = Number(btn.dataset.dest);
  if (!Number.isNaN(n)) domain._selectDest(n);
});

// Scan panel UI wiring (robust DOM lookup each click)
const scanPanel = el("scanPanel");
const scanBtn = el("scanBtn");
const scanMinimize = el("scanMinimize");
const scanClose = el("scanClose");
if (scanBtn) scanBtn.addEventListener("click", () => { domain.manualScan(); });
if (scanMinimize) scanMinimize.addEventListener("click", () => {
  const body = scanPanel?.querySelector(".scan-panel-body");
  if (!body) return;
  const hidden = body.classList.toggle("hidden");
  scanMinimize.textContent = hidden ? "+" : "—";
});
if (scanClose) scanClose.addEventListener("click", () => {
  scanPanel.classList.add("hidden");
});

// Script panel wiring
const scriptSrc = el("scriptSrc");
const btnLoadScript = el("btnLoadScript");
const btnRunScript = el("btnRunScript");
const scriptLog = el("scriptLog");
if (btnLoadScript) btnLoadScript.addEventListener("click", async () => {
  const src = scriptSrc?.value?.trim();
  if (!src) { scriptLog.textContent = "No source provided."; return; }
  try {
    let code = src;
    // If it's a pastebin URL, fetch raw content
    if (src.includes("pastebin.com")) {
      const raw = src.replace("pastebin.com/", "pastebin.com/raw/");
      const res = await fetch(raw, { cache: "no-store" });
      if (!res.ok) throw new Error(`Pastebin fetch ${res.status}`);
      code = await res.text();
    }
    domain.loadScript(code, src);
    scriptLog.textContent = `Loaded script from ${src} (${code.length} chars).`;
  } catch (e) {
    scriptLog.textContent = `Load failed: ${e.message}`;
  }
});
if (btnRunScript) btnRunScript.addEventListener("click", () => {
  domain.runScript();
  scriptLog.textContent = "Script executed.";
});

// Player base system wiring
const btnSaveBase = el("btnSaveBase");
const btnListBases = el("btnListBases");
const baseList = el("baseList");
if (btnSaveBase) btnSaveBase.addEventListener("click", () => {
  const b = domain.saveBase();
  scriptLog.textContent = `Base saved: ${b.name} at ${b.x.toFixed(0)},${b.z.toFixed(0)}`;
  renderBaseList();
});
if (btnListBases) btnListBases.addEventListener("click", renderBaseList);

function renderBaseList() {
  if (!baseList) return;
  const bases = domain.getBases();
  if (!bases.length) { baseList.textContent = "No bases saved."; return; }
  baseList.innerHTML = bases.map(b => `
    <div class="base-entry" data-lat="${b.lat}" data-lng="${b.lng}" title="${b.name}">
      ${b.name} — ${b.x.toFixed(0)},${b.z.toFixed(0)} [${b.region}]
    </div>
  `).join("");
  baseList.querySelectorAll(".base-entry").forEach(el => {
    el.addEventListener("click", () => {
      const lat = Number(el.dataset.lat);
      const lng = Number(el.dataset.lng);
      domain.teleportToBase(lat, lng);
      scriptLog.textContent = `TP latched to base at ${lat.toFixed(0)},${lng.toFixed(0)}`;
    });
  });
}

// Item slot clicks (equip/inspect placeholder)
["slot1","slot2","slot3"].forEach((id, i) => {
  const s = el(id);
  if (s) s.addEventListener("click", () => {
    const item = domain.itemSlots[i];
    s.classList.toggle("filled", !!item);
    s.title = item ? `Slot ${i+1}: ${item}` : `Slot ${i+1} empty`;
  });
});

// GM server IP strap wiring
if (btnFetchIP) btnFetchIP.addEventListener("click", fetchPublicIP);
if (btnMyIP) btnMyIP.addEventListener("click", fetchMyIP);
if (btnCopyIP) btnCopyIP.addEventListener("click", () => {
  const ip = myIpDisplay?.textContent && myIpDisplay.textContent.startsWith("my ip: ") ? myIpDisplay.textContent.replace("my ip: ", "") : serverIpDisplay?.textContent;
  if (!ip || ip === "--.--.--.--" || ip === "Fetching..." || ip === "unavailable" || ip === "Resolving...") return;
  navigator.clipboard.writeText(ip).then(() => {
    chat(`IP copied to clipboard: ${ip}`, "system");
  }).catch(() => {});
});

// Manual scan hotkey: press M
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyM" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag !== "INPUT" && tag !== "TEXTAREA") domain.manualScan();
  }
});

// ---- Player name registration ----
const playerNameInput = el("playerName");
const btnRegisterName = el("btnRegisterName");
const playerNameDisplay = el("playerNameDisplay");
let playerName = localStorage.getItem("nazarrik_player_name") || "";
if (playerName && playerNameInput) playerNameInput.value = playerName;
if (playerName && playerNameDisplay) playerNameDisplay.textContent = `Name: ${playerName}`;
if (btnRegisterName && playerNameInput && playerNameDisplay) {
  btnRegisterName.addEventListener("click", () => {
    const name = playerNameInput.value.trim();
    if (!name) return;
    playerName = name;
    localStorage.setItem("nazarrik_player_name", name);
    playerNameDisplay.textContent = `Name: ${name}`;
    chat(`Registered as ${name}`, "system");
  });
}

// ---- User directory + WebRTC P2P messaging ----
const peerNameInput = el("peerName");
const peerIpInput = el("peerIp");
const btnAddPeer = el("btnAddPeer");
const peerList = el("peerList");
let peers = JSON.parse(localStorage.getItem("nazarrik_peers") || "[]");
let peerConns = new Map(); // name -> { pc, dc, offerSdp }

function renderPeerList() {
  if (!peerList) return;
  peerList.innerHTML = "";
  peers.forEach(p => {
    const div = document.createElement("div");
    div.className = `peer-entry ${p.connected ? "connected" : p.connecting ? "connecting" : ""}`;
    const stateKey = p.connected ? "Connected" : p.connecting ? "Connecting…" : "Idle";
    div.innerHTML = `
      <span title="${p.ip}">${p.name} (${p.ip}) <b>${stateKey}</b></span>
      <button class="peer-btn ${p.connected ? "connected" : ""}" data-name="${p.name}">${p.connected ? "Msg" : "Connect"}</button>
      ${!p.offerSdp ? `<button class="peer-btn" data-name="${p.name}" data-action="offer">Offer</button>` : `<button class="peer-btn" data-name="${p.name}" data-action="answer">Answer</button>`}
    `;
    peerList.appendChild(div);
  });
  peerList.querySelectorAll(".peer-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.name;
      const action = btn.dataset.action;
      if (action === "offer") createOffer(name);
      else if (action === "answer") createAnswer(name);
      else connectPeer(name);
    });
  });
}

function savePeers() {
  localStorage.setItem("nazarrik_peers", JSON.stringify(peers));
  renderPeerList();
}

if (btnAddPeer && peerNameInput && peerIpInput) {
  btnAddPeer.addEventListener("click", () => {
    const name = peerNameInput.value.trim();
    const ip = peerIpInput.value.trim();
    if (!name || !ip) return;
    if (peers.find(p => p.name === name)) { chat(`Peer ${name} already added`, "system"); return; }
    peers.push({ name, ip, connected: false, connecting: false });
    peerNameInput.value = ""; peerIpInput.value = "";
    savePeers();
    chat(`Added peer ${name} @ ${ip}`, "system");
  });
}

function getPeer(name) { return peers.find(p => p.name === name); }

async function createOffer(name) {
  const p = getPeer(name); if (!p) return;
  try {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    const dc = pc.createDataChannel("chat");
    dc.onopen = () => { p.connected = true; p.connecting = false; savePeers(); chat(`P2P connected to ${name}`, "system"); };
    dc.onmessage = (e) => chat(`[${name}] ${e.data}`, "npc");
    dc.onclose = () => { p.connected = false; savePeers(); chat(`Disconnected from ${name}`, "system"); };
    pc.onicecandidate = (e) => {
      if (!e.candidate) {
        const sdp = pc.localDescription.sdp;
        p.offerSdp = sdp; p.pc = pc; p.dc = dc; savePeers();
        chat(`Offer SDP for ${name} ready — share it with them`, "system");
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    p.connecting = true; savePeers();
  } catch (e) { chat(`Offer failed for ${name}: ${e.message}`, "system"); }
}

async function setRemoteSdp(name, sdpText) {
  const p = getPeer(name); if (!p) return;
  try {
    const desc = { type: p.offerSdp ? "answer" : "offer", sdp: sdpText };
    await p.pc.setRemoteDescription(desc);
    if (desc.type === "offer") {
      const answer = await p.pc.createAnswer();
      await p.pc.setLocalDescription(answer);
      p.answerSdp = p.pc.localDescription.sdp;
      chat(`Answer SDP for ${name} ready — share it back`, "system");
    }
    p.connected = true; savePeers();
  } catch (e) { chat(`SDP failed for ${name}: ${e.message}`, "system"); }
}

async function createAnswer(name) {
  const p = getPeer(name); if (!p || !p.offerSdp) return;
  try {
    const desc = { type: "offer", sdp: p.offerSdp };
    await p.pc.setRemoteDescription(desc);
    const answer = await p.pc.createAnswer();
    await p.pc.setLocalDescription(answer);
    p.answerSdp = p.pc.localDescription.sdp;
    p.connected = true; savePeers();
    chat(`Answer SDP for ${name} ready — share it back`, "system");
  } catch (e) { chat(`Answer failed for ${name}: ${e.message}`, "system"); }
}

function connectPeer(name) {
  const p = getPeer(name); if (!p) return;
  if (!window.RTCPeerConnection) { chat("WebRTC not supported", "system"); return; }
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  const dc = pc.createDataChannel("chat");
  dc.onopen = () => { p.connected = true; p.connecting = false; p.pc = pc; p.dc = dc; savePeers(); chat(`P2P connected to ${name}`, "system"); };
  dc.onmessage = (e) => chat(`[${name}] ${e.data}`, "npc");
  dc.onclose = () => { p.connected = false; savePeers(); chat(`Disconnected from ${name}`, "system"); };
  pc.onicecandidate = (e) => {
    if (!e.candidate) {
      p.localSdp = pc.localDescription.sdp;
      savePeers();
      chat(`Local SDP for ${name} ready — send them your SDP`, "system");
    }
  };
  pc.createOffer().then(o => pc.setLocalDescription(o)).catch(e => chat(`Connect offer failed: ${e.message}`, "system"));
}

// ---- Global broadcast chat (send to all connected peers) ----
function broadcastChat(msg) {
  peers.forEach(p => {
    if (p.connected && p.dc) p.dc.send(`${playerName || "anon"}: ${msg}`);
  });
}

renderPeerList();

// Wire chat send to also broadcast to P2P peers
const _origBtnChatSend = btnChatSend?.onclick;
if (btnChatSend) {
  const handler = () => {
    const msg = chatInput?.value?.trim();
    if (!msg) return;
    chat(msg, "me");
    broadcastChat(msg);
    chatInput.value = "";
    npcReply(msg);
  };
  btnChatSend.onclick = null;
  btnChatSend.addEventListener("click", handler);
}
if (chatInput) {
  chatInput.removeEventListener("keydown", chatInput._keydownHandler);
  chatInput._keydownHandler = (e) => {
    if (e.code === "Enter") {
      const msg = chatInput.value.trim();
      if (!msg) return;
      chat(msg, "me");
      broadcastChat(msg);
      chatInput.value = "";
      npcReply(msg);
    }
  };
  chatInput.addEventListener("keydown", chatInput._keydownHandler);
}

// Manual SDP paste UI (minimal, in chat)
window.addEventListener("keydown", (e) => {
  if (e.code === "KeyP" && e.ctrlKey && !e.metaKey && !e.altKey) {
    const sdp = prompt("Paste remote SDP (offer/answer):");
    const target = prompt("Target peer name:");
    if (sdp && target) setRemoteSdp(target, sdp);
  }
});




window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && state.domain) {
    if (document.pointerLockElement !== el("worldCanvas")) setDomain(false);
  }
  if (e.code === "KeyN" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag !== "INPUT" && tag !== "TEXTAREA") loadScene(state.layer, true);
  }
});

// Initial boot
log("<strong>System</strong> Nazarrik Dreamstream booted.");
log("<strong>Brain</strong> Local scene composer online.");
log("<strong>Brain</strong> Pollinations image stream ready (free, no key).");
log("<strong>World</strong> Measured district layout + chunk streaming + LOD prepared.");
showTitle(true);
setLoad("player", 5, "Booting player asset loader...");
setLoad("tex", 5, "Booting texture map loader...");
setLoad("map", 2, "Booting world builder...");
setLoad("range", 2, "Booting range/LOD...");
loadLeviathanModel();
setAuto(true);
setMute(false);
loadScene(1, false);

// Aggressive auto-engage domain as player discovery.
// Retries every 2s until the 3D world is active so new players joining
// see the domain already running — no button gate, no backend blocking.
let _domainEngageTries = 0;
const _domainEngage = setInterval(() => {
  if (state.domain || _domainEngageTries > 60) {
    clearInterval(_domainEngage);
    return;
  }
  _domainEngageTries++;
  // World is ready when chunks have loaded or fallback world is in place
  if (domain.worldModel || domain.streamState.total > 0) {
    setDomain(true);
    overlayText.textContent = "Player discovery active — walk the 3D world. WASD move • Mouse look • T teleport.";
    log("<strong>Auto</strong> Domain engaged as player discovery (retry #" + _domainEngageTries + ").");
    if (_domainEngageTries === 1) npcSpeak("Greetings, servant. The Great Tomb observes you. Speak in chat, save a base, and I shall recall it.");
    renderBaseList();
  } else {
    overlayText.textContent = "Loading world assets for player discovery... (#" + _domainEngageTries + ")";
    log("<strong>Auto</strong> Waiting for world assets to load before domain engage (#" + _domainEngageTries + ").");
  }
}, 2000);

// Heartbeat: keep domain active for any player joining, re-engage if it drops.
setInterval(() => {
  if (!state.domain && domain && (domain.worldModel || domain.streamState.total > 0)) {
    setDomain(true);
    log("<strong>Heartbeat</strong> Domain re-engaged for player discovery.");
  }
}, 5000);

const arm = async () => { await setAudio(!state.muted); window.removeEventListener("pointerdown", arm); window.removeEventListener("keydown", arm); };
window.addEventListener("pointerdown", arm);
window.addEventListener("keydown", arm);

