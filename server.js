const express = require("express");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3030;
const LEVIATHAN_ROOT = process.env.LEVIATHAN_ROOT || "F:\\leviathan";

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public"), { maxAge: 0, etag: false }));
app.use("/vendor/three", express.static(path.join(__dirname, "node_modules", "three", "build"), { maxAge: 0, etag: false }));

const lore = {
  name: "Nazarrik",
  title: "The Overlord of Nazarick",
  motifs: [
    "obsidian citadel floating above a sea of ash",
    "cathedral of bone with red eclipse",
    "endless throne room made of broken halos",
    "fog-choked battlefield of fallen seraphs",
    "void forge where demons hammer stars",
    "crimson moon over a ruined empire",
    "labyrinth of mirrors showing forsaken futures",
    "storm of black wings around a burning crown"
  ],
  moods: ["ominous", "triumphant", "fever-dream", "mythic", "apocalyptic", "eldritch", "sovereign"],
  camera: ["slow cinematic push-in", "wide establishing shot", "low-angle heroic shot", "drifting aerial shot", "first-person dream drift"]
};

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function safeReadJson(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return { ok: true, path: filePath, data: JSON.parse(raw), bytes: Buffer.byteLength(raw), raw };
  } catch (err) {
    return { ok: false, path: filePath, error: err.message, bytes: 0, raw: "" };
  }
}

function listFiles(dir, predicate) {
  try {
    return fs.readdirSync(dir)
      .filter((n) => predicate(n))
      .map((n) => path.join(dir, n))
      .sort((a,b)=>a.localeCompare(b, undefined, {numeric:true}));
  } catch { return []; }
}

function validateDatasetShape(obj, kind) {
  const issues = [];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    issues.push(`${kind}: root must be an object`);
    return issues;
  }
  const rules = {
    shade: ["shade_package", "data_path_preset", "routes", "digital_archive", "checksum_rule", "disk_types", "auto_registry", "ip_blocks", "image_feed"],
    volume: ["disk", "gguf", "volume_write_bytes", "action"],
    registry: ["registry_key", "vault_preset", "checksum_blob", "rollback", "auto"],
    realm: ["realm_id", "name", "terrain", "regions", "map_pretext"]
  };
  for (const key of (rules[kind] || [])) {
    if (!(key in obj)) issues.push(`${kind}: missing ${key}`);
  }
  if (kind === "shade") {
    if (!Array.isArray(obj.routes)) issues.push("shade: routes must be array");
    if (typeof obj.digital_archive === "string" && !/^[a-f0-9]{32,64}$/i.test(obj.digital_archive)) issues.push("shade: digital_archive should be hex hash");
    if (typeof obj.data_path_preset !== "string" || !obj.data_path_preset.endsWith(".gguf")) issues.push("shade: data_path_preset should point to .gguf");
  }
  if (kind === "volume") {
    if (typeof obj.volume_write_bytes !== "number" || obj.volume_write_bytes <= 0) issues.push("volume: volume_write_bytes must be positive number");
    if (!obj.disk || typeof obj.disk !== "object") issues.push("volume: disk must be object");
  }
  if (kind === "registry") {
    if (typeof obj.rollback !== "boolean") issues.push("registry: rollback must be boolean");
    if (typeof obj.auto !== "boolean") issues.push("registry: auto must be boolean");
    if (typeof obj.checksum_blob === "string" && !/^[a-f0-9]{32,64}$/i.test(obj.checksum_blob)) issues.push("registry: checksum_blob should be hex hash");
  }
  if (kind === "realm") {
    if (!Array.isArray(obj.regions) || obj.regions.length === 0) issues.push("realm: regions must be non-empty array");
  }
  return issues;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function readGgufSignals(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    const head = buf.subarray(0, Math.min(buf.length, 64));
    const magic = head.subarray(0, 4).toString("utf8").replace(/[^\x20-\x7e]/g, "");
    const sample = [];
    const step = Math.max(1, Math.floor(buf.length / 128));
    for (let i = 0; i < buf.length && sample.length < 128; i += step) sample.push(buf[i]);
    const sum = sample.reduce((a,b)=>a+b,0);
    return { ok: true, size: buf.length, magic, sample, sum, headHex: head.subarray(0,16).toString("hex") };
  } catch (err) {
    return { ok: false, error: err.message, size: 0, sample: [], sum: 0, magic: "", headHex: "" };
  }
}

function loadLeviathanModel() {
  const gnuDir = path.join(LEVIATHAN_ROOT, "alien ware", "gnu 3.4");
  const realmPath = path.join(LEVIATHAN_ROOT, "games", "site reference", "unity", "landscapes", "realms", "nazarick.json");

  const realm = safeReadJson(realmPath);
  const shadeFiles = listFiles(gnuDir, (n) => n.endsWith("_shade.json"));
  const volumeFiles = listFiles(gnuDir, (n) => n.endsWith("_volume.json"));
  const registryFiles = listFiles(gnuDir, (n) => n.endsWith("_registry.json"));
  const ggufFiles = listFiles(gnuDir, (n) => /\.gguf$/i.test(n) && /^\d+\.gguf$/i.test(n));

  const sampleShade = shadeFiles[0] ? safeReadJson(shadeFiles[0]) : { ok:false, error:"no shade files" };
  const sampleVolume = volumeFiles[0] ? safeReadJson(volumeFiles[0]) : { ok:false, error:"no volume files" };
  const sampleRegistry = registryFiles[0] ? safeReadJson(registryFiles[0]) : { ok:false, error:"no registry files" };

  const syntax = {
    checkedAt: new Date().toISOString(),
    sourceRoot: LEVIATHAN_ROOT,
    files: {
      realm: realm.path,
      shadeCount: shadeFiles.length,
      volumeCount: volumeFiles.length,
      registryCount: registryFiles.length,
      ggufCount: ggufFiles.length
    },
    results: [],
    ok: true
  };

  function record(name, result, kind) {
    if (!result.ok) {
      syntax.ok = false;
      syntax.results.push({ name, ok: false, error: result.error, path: result.path });
      return null;
    }
    const issues = validateDatasetShape(result.data, kind);
    const ok = issues.length === 0;
    if (!ok) syntax.ok = false;
    syntax.results.push({ name, ok, issues, path: result.path });
    return result.data;
  }

  const realmData = record("nazarick.realm", realm, "realm");
  const shadeData = record("gnu34.shade.sample", sampleShade, "shade");
  const volumeData = record("gnu34.volume.sample", sampleVolume, "volume");
  const registryData = record("gnu34.registry.sample", sampleRegistry, "registry");

  // Parse all dataset jsons (novel dataset syntax pass).
  let parsedCount = 0;
  let parseErrors = 0;
  let novelBytes = 0;
  const allDatasetFiles = [...shadeFiles, ...volumeFiles, ...registryFiles];
  for (const f of allDatasetFiles) {
    try { const raw = fs.readFileSync(f, "utf8"); JSON.parse(raw); parsedCount++; novelBytes += Buffer.byteLength(raw); }
    catch { parseErrors++; syntax.ok = false; }
  }
  syntax.datasetParse = { total: allDatasetFiles.length, parsed: parsedCount, errors: parseErrors, bytes: novelBytes };

  // GGUF signal sweep
  let ggufRead = 0;
  let ggufErrors = 0;
  let ggufBytes = 0;
  const ggufSignals = [];
  for (const gf of ggufFiles) {
    const sig = readGgufSignals(gf);
    if (sig.ok && sig.size > 0) {
      ggufRead++; ggufBytes += sig.size;
      ggufSignals.push({ file: path.basename(gf), size: sig.size, magic: sig.magic, headHex: sig.headHex, sum: sig.sum, sample: sig.sample });
    } else {
      ggufErrors++; syntax.ok = false;
    }
  }
  syntax.gguf = { total: ggufFiles.length, read: ggufRead, errors: ggufErrors, bytes: ggufBytes };
  syntax.results.push({ name: "gnu34.gguf.scan", ok: ggufErrors === 0 && ggufRead > 0, issues: ggufErrors ? [`${ggufErrors} gguf files unreadable/empty`] : [], path: gnuDir });

  const regions = (realmData && Array.isArray(realmData.regions) && realmData.regions.length)
    ? realmData.regions
    : ["throne_room", "arena", "gardens", "library", "treasury"];

  const routes = (shadeData && Array.isArray(shadeData.routes) && shadeData.routes.length)
    ? shadeData.routes
    : ["usb", "ssd", "nvme", "sdcard", "network"];

  // Novel-measured layout: region footprint/height is scaled by dataset volume (bytes) and signal richness.
  // This avoids scattered placement by giving each region a measured span on a ring and a coherent district plan.
  const totalSignal = ggufSignals.reduce((a,s)=>a+s.sum,0) || 1;
  const totalBytes = Math.max(1, novelBytes + ggufBytes);
  const regionProfiles = regions.map((region, i) => {
    const signal = ggufSignals[i % Math.max(1, ggufSignals.length)] || { sample: [], sum: i * 1000, size: 0 };
    const relatedShade = shadeFiles[i] ? safeReadJson(shadeFiles[i]) : null;
    const relatedVol = volumeFiles[i] ? safeReadJson(volumeFiles[i]) : null;
    const relatedReg = registryFiles[i] ? safeReadJson(registryFiles[i]) : null;
    const desc = [
      realmData?.name || "Nazarick",
      region,
      relatedShade?.data?.image_feed || "",
      relatedShade?.data?.checksum_rule || "",
      relatedVol?.data?.action || "",
      relatedReg?.data?.vault_preset || ""
    ].join(" ");
    const descBytes = Buffer.byteLength(desc);
    const weight = (signal.size + (relatedShade?.bytes||0) + (relatedVol?.bytes||0) + (relatedReg?.bytes||0) + descBytes);
    const span = 28 + (weight / Math.max(1, (totalBytes / regions.length))) * 28 + ((signal.sum / totalSignal) * 18);
    const depth = 28 + (signal.sample.length / 128) * 16;
    const height = 10 + ((signal.sum % 500) / 500) * 18;
    return { region, index:i, signal, desc, descBytes, weight, span, depth, height };
  });

  const spanTotal = regionProfiles.reduce((a,r)=>a+r.span,0);
  let cursor = -Math.PI / 2; // start at north
  const ringRadius = 78;
  const chunks = regionProfiles.map((p) => {
    const angleSpan = (p.span / spanTotal) * Math.PI * 2;
    const angle = cursor + angleSpan / 2;
    cursor += angleSpan;
    const x = Math.cos(angle) * ringRadius;
    const z = Math.sin(angle) * ringRadius;
    return {
      id: `chunk-${p.index}-${p.region}`,
      region: p.region,
      index: p.index,
      position: { x, y: 0, z },
      rotation: -angle + Math.PI / 2,
      size: { x: p.span, y: p.height, z: p.depth },
      theme: p.region.replace(/_/g, " "),
      elevation: (p.index % 2) * 1.2,
      route: routes[p.index % routes.length],
      lod: { near: 0, mid: 70, far: 150, impostor: 260 },
      stream: { priority: p.index === 0 ? "critical" : "high", preloadRadius: 120, hysteresis: 14 },
      novel: {
        description: p.desc,
        descriptionBytes: p.descBytes,
        weightBytes: p.weight,
        layout: "measured-ring-district"
      },
      signal: {
        gguf: p.signal.file || null,
        bytes: p.signal.size || 0,
        sum: p.signal.sum || 0,
        sample: (p.signal.sample || []).slice(0, 96)
      }
    };
  });

  // Novel-data character profile (derived from Nazarick/Overlord context present in leviathan)
  const nazarrik = {
    name: "Nazarrik",
    title: "The Overlord of Nazarick",
    epithet: "Supreme Ruler of the Great Tomb",
    source: "leviathan novel/world dataset synthesis (nazarick realm + gnu3.4 shade/volume/registry/gguf signals)",
    palette: { armor: "#1a1418", trim: "#d2ab5a", aura: "#b3201a", eye: "#ff4a2a", cloth: "#2a0f18" },
    form: { height: 2.6, shoulders: 1.35, cloak: true, horns: 5, crown: true, weapon: "greatsword_of_ruin", levitation: true },
    traits: ["sovereign presence", "undead overlord silhouette", "crimson abyssal aura", "throne-room dominion", "tactical calm menace"],
    prompt: "Nazarrik Overlord of Nazarick, armored undead sovereign, regal horned crown, crimson aura, dark ornate armor with gold trim, massive rune greatsword, throne-room conqueror, imposing silhouette"
  };

  return {
    name: "Nazarrik Overlord World Model",
    importedFrom: LEVIATHAN_ROOT,
    realm: realmData || { realm_id: "nazarick", name: "The Great Tomb of Nazarick", regions },
    dataset: { shade: shadeData, volume: volumeData, registry: registryData, gguf: { count: ggufSignals.length, bytes: ggufBytes } },
    syntax,
    world: {
      scale: "chunk-streamed-open-world",
      chunkSize: 34,
      streamRadius: 160,
      origin: { x: 0, y: 0, z: 0 },
      layout: { type: "measured-ring-districts", radius: ringRadius, basis: "novel description bytes + gguf/registry signal weight" },
      chunks,
      streaming: {
        technique: ["world-partition chunks", "distance LOD rings", "hysteresis", "camera-priority preload", "impostor far field", "heavy staged asset build"],
        reference: ["Unreal World Partition", "GTA streaming/LOD", "HLOD/proxy meshes", "virtual texturing concept"]
      },
      overlord: nazarrik
    }
  };
}
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "Nazarrik Dreamstream", port: PORT });
});

app.get("/api/scene", (req, res) => {
  const layer = Math.max(1, Math.min(9, Number(req.query.layer) || 1));
  const seed = Date.now() + Math.floor(Math.random() * 99999);
  const motif = pick(lore.motifs);
  const mood = pick(lore.moods);
  const camera = pick(lore.camera);
  const title = `Dream Layer ${layer}: ${motif.replace(/(^|\s)\S/g, s => s.toUpperCase())}`;
  const prompt = [
    "dark fantasy cinematic concept art",
    `${lore.name} ${lore.title} as armored undead sovereign`,
    motif,
    mood + " atmosphere",
    camera,
    "ornate black-gold armor, crimson aura, horned crown, volumetric light, ultra detailed, 4k, dramatic composition, live broadcast frame"
  ].join(", ");
  const narration = `Layer ${layer}. ${lore.name}, ${lore.title}, advances through ${motif}. The Great Tomb answers.`;
  const imageUrl = "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) +
    `?width=1280&height=720&seed=${seed}&nologo=true&model=flux`;
  res.json({ layer, seed, title, prompt, narration, imageUrl, issuedAt: new Date().toISOString() });
});

app.get("/api/leviathan-model", (_req, res) => {
  try {
    const model = loadLeviathanModel();
    res.json(model);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/manifest", (_req, res) => {
  res.json({
    name: "Nazarrik Dreamstream",
    description: "Live dream-layer stream with Nazarrik Overlord 3D world mode.",
    endpoints: ["/api/health", "/api/scene?layer=1", "/api/leviathan-model"],
    brains: {
      image: "Pollinations.ai (free, no key, client-side image generation)",
      text: "Built-in scene composer + local leviathan dataset model import",
      modelImport: "F:\\leviathan (nazarick realm + gnu 3.4 shade/volume/registry/gguf syntax-checked)"
    }
  });
});

app.listen(PORT, () => {
  console.log(`Nazarrik Dreamstream running at http://localhost:${PORT}`);
});
