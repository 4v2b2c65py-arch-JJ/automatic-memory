# Nazarrik Dreamstream

A local browser experience that combines:
- a live "dream layer" stream (auto-cycling AI-generated scenes)
- a playable 3D Nazarick domain mode where **Nazarrik (Overlord)** is autonomous

Built to run from this folder with package install/cache kept on the `F:` drive.

## What this is (and isn't)
- **Is:** an original Three.js 3D world + live dream-scene streamer UI.
- **Is not:** a copyrighted game asset rip. World/models are original procedural meshes molded from Leviathan novel/realm dataset signals.

## "Real free brains / APIs" used
- **Pollinations Image API** (free, no key): generates the live dream scene image each layer.
  - Endpoint used by the app: `https://image.pollinations.ai/prompt/...`
- **Local scene brain (no key):** the server composes Nazarrik/Overlord prompts, narration, and layer metadata.
- **Browser Speech Synthesis (free, local):** optional narration voice.

No paid API keys required.

## Run (F: drive install)
From PowerShell:

```powershell
cd F:\brainglass
npm install --cache F:\brainglass\.npm-cache --no-audit --no-fund
npm start
```

Then open: http://localhost:3030

> Note: `.npmrc` in this folder pins npm cache to `F:\brainglass\.npm-cache` so installs stay on F:.

## Controls
### Stream
- **Summon Next Layer**: fetch/generate next dream scene
- **Auto-Stream**: toggles live cycling
- **Layer slider**: pick dream depth
- **Audio**: toggles ambient drone + narration
- **N**: next layer

### Nazarick Domain Mode (Nazarrik Overlord)
- Click **Enter Nazarick Domain** (or open Title/Loader and enter)
- **WASD**: move
- **Mouse**: turn (click viewport to lock pointer)
- **Click / Space**: fire
- **Shift**: sprint
- **R**: resurrect after death
- **Esc**: release pointer / exit mode (when unlocked)

## Project layout
- `server.js` - Express server + `/api/scene` dream-brain endpoint
- `public/index.html` - UI
- `public/css/style.css` - styling
- `public/js/app.js` - stream/client logic
- `public/js/world.js` - Three.js Nazarick domain world (chunk streaming, LOD, measured layout, autonomous Nazarrik)

## Notes
- Image generation depends on internet access to Pollinations.
- If audio doesn't start, click once in the page (browser autoplay policy).
