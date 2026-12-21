import * as THREE from "/vendor/three/three.module.js";

function clamp(v,a,b){ return Math.max(a, Math.min(b,v)); }
function lerp(a,b,t){ return a + (b-a)*t; }
function seeded(seed){
  let s = seed >>> 0;
  return () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 4294967296; };
}

export class NazarrikWorld {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.onState = opts.onState || (() => {});
    this.onLog = opts.onLog || (() => {});
    this.onWorld = opts.onWorld || (() => {});

    this.running = false;
    this.keys = {};
    this.last = 0;
    this._shootCd = 0;
    this.flash = 0;
    this.damageFlash = 0;
    this._tpCd = 0;
    this._tpMenuOpen = false;
    this._tpLongPressStart = 0;
    this._tpLongPressed = false;
    this._tpTempPos = null;
    this._tpSelected = null;
    this._tpMarker = null;
    this._tpDests = {
      1: { x: 260, y: 8, z: 0 },
      2: { x: 184, y: 8, z: 184 },
      3: { x: 0, y: 8, z: 260 },
      4: { x: -184, y: 8, z: 184 },
      5: { x: -260, y: 8, z: 0 },
      6: { x: -184, y: 8, z: -184 },
      7: { x: 0, y: 8, z: -260 },
      8: { x: 184, y: 8, z: -184 },
      9: { x: 300, y: 12, z: 300 },
    };
    this.message = "NAZARRIK RISES";
    this.messageT = 2;

    this.raycaster = new THREE.Raycaster();
    this.lidarRay = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(0,0);
    this.clock = new THREE.Clock();

    this.worldModel = null;
    this.chunkRecords = [];
    this.activeChunkCount = 0;
    this.enemyMeshes = [];
    this.enemies = [];
    this.effects = [];
    this.lidarRevealed = new Set();
    this.lidarScan = 0;
    this.nazarrik = null;
    this.streamState = { loaded: 0, total: 0, pending: 0, radius: 120 };
    this._streamGen = new Set();

    this._initRenderer();
    this._initScene();
    this.reset();
    this._bind();
    this._loadModel();
  }

  _initRenderer() {
    // Pixelated fusion render (low-res upscale).
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance" });
    this.pixelScale = 0.45;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.canvas.clientWidth || 960, this.canvas.clientHeight || 540, false);
    this.renderer.setClearColor(0x0a0707, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = false;
    if (this.renderer.domElement) {
      this.renderer.domElement.style.imageRendering = "pixelated";
    }
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x130a0b, 0.0105);

    this.camera = new THREE.PerspectiveCamera(72, (this.canvas.clientWidth || 960) / (this.canvas.clientHeight || 540), 0.1, 420);
    this.camera.position.set(0, 2.4, 20);

    this.ambient = new THREE.AmbientLight(0xcfa8a0, 0.42);
    this.scene.add(this.ambient);

    this.hemi = new THREE.HemisphereLight(0x6a3a3a, 0x0a0808, 0.45);
    this.scene.add(this.hemi);

    this.keyLight = new THREE.DirectionalLight(0xffd6b0, 1.5);
    this.keyLight.position.set(30, 55, 20);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -80;
    this.keyLight.shadow.camera.right = 80;
    this.keyLight.shadow.camera.top = 80;
    this.keyLight.shadow.camera.bottom = -80;
    this.keyLight.shadow.camera.far = 180;
    this.scene.add(this.keyLight);

    this.rim = new THREE.PointLight(0xff4a2a, 3.5, 180, 2);
    this.rim.position.set(-20, 18, -20);
    this.scene.add(this.rim);

    this.fillLight = new THREE.PointLight(0x8a3030, 1.6, 120, 2);
    this.fillLight.position.set(0, 10, 10);
    this.scene.add(this.fillLight);

    // Player POV light: invisible source glued to camera so the player can see
    // structures/textures outside the dark domain border. Follows the player's view.
    this.playerLight = new THREE.PointLight(0xffd6b0, 2.2, 220, 1.5);
    this.playerLight.position.set(0, 1.6, 0);
    this.playerLight.castShadow = false;
    this.camera.add(this.playerLight);

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = "world-group";
    this.scene.add(this.worldGroup);

    this._buildSkyDome();
    this._buildGround();
    this._buildDistantCity();
    this._buildThronePlatform();

    this.weapon = this._buildWeapon();
    this.camera.add(this.weapon);
    this.scene.add(this.camera);
  }

  _makeCanvasTexture(drawFn, size=256) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    drawFn(g, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _buildSkyDome() {
    const tex = this._makeCanvasTexture((g,s) => {
      const grad = g.createLinearGradient(0,0,0,s);
      grad.addColorStop(0, "#12060a");
      grad.addColorStop(0.45, "#3a1416");
      grad.addColorStop(0.7, "#6a2a22");
      grad.addColorStop(1, "#140b0b");
      g.fillStyle = grad; g.fillRect(0,0,s,s);
      for(let i=0;i<1200;i++){
        const x=Math.random()*s, y=Math.random()*s*0.55;
        const a = Math.random()*0.8;
        g.fillStyle = `rgba(255,${180+Math.random()*60|0},${140+Math.random()*60|0},${a})`;
        g.fillRect(x,y,1.5,1.5);
      }
      g.fillStyle = "rgba(255,70,40,0.18)";
      g.beginPath(); g.arc(s*0.72,s*0.36,s*0.08,0,Math.PI*2); g.fill();
    }, 512);
    const skyGeo = new THREE.SphereGeometry(260, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.sky);
  }

  _buildGround() {
    const tex = this._makeCanvasTexture((g,s) => {
      g.fillStyle = "#1a1212"; g.fillRect(0,0,s,s);
      for(let i=0;i<2200;i++){
        const v = 20 + Math.random()*35|0;
        g.fillStyle = `rgba(${v+20},${v-2},${v-2},${0.08+Math.random()*0.12})`;
        g.fillRect(Math.random()*s,Math.random()*s,2+Math.random()*4,2+Math.random()*4);
      }
      g.strokeStyle = "rgba(120,40,30,0.08)";
      for(let i=0;i<60;i++){ g.beginPath(); g.moveTo(Math.random()*s,Math.random()*s); g.lineTo(Math.random()*s,Math.random()*s); g.stroke(); }
    }, 256);
    tex.repeat.set(28,28);
    const floorGeo = new THREE.PlaneGeometry(600, 600, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({ map: tex, color: 0x2a1a1a, roughness: 0.96, metalness: 0.04 });
    this.floor = new THREE.Mesh(floorGeo, floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    const ringGeo = new THREE.RingGeometry(10, 10.35, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x8a2a22, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI/2;
    ring.position.y = 0.03;
    this.scene.add(ring);
  }

  _buildDistantCity() {
    const g = new THREE.Group();
    g.name = "distant-impostors";
    const mat = new THREE.MeshStandardMaterial({ color: 0x221216, roughness: 1, metalness: 0, fog: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x3a1010 });
    for (let i=0;i<80;i++){
      const a = (i/80)*Math.PI*2;
      const r = 150 + Math.random()*45;
      const w = 4 + Math.random()*10;
      const d = 4 + Math.random()*10;
      const h = 10 + Math.random()*40;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
      b.position.set(Math.cos(a)*r, h/2 - 1, Math.sin(a)*r);
      b.rotation.y = a + Math.random()*0.4;
      g.add(b);
      if (Math.random() > 0.7) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(w*0.2, h*0.2, w*0.2), glowMat);
        s.position.set(Math.cos(a)*r, h*0.75, Math.sin(a)*r);
        g.add(s);
      }
    }
    this.scene.add(g);
    this.distantCity = g;
  }

  _buildThronePlatform() {
    const group = new THREE.Group();
    group.name = "throne-platform";
    const stoneTex = this._makeCanvasTexture((g,s)=>{
      g.fillStyle="#2a1a19"; g.fillRect(0,0,s,s);
      for(let i=0;i<800;i++){ const v=30+Math.random()*50|0; g.fillStyle=`rgba(${v+30},${v},${v},0.18)`; g.fillRect(Math.random()*s,Math.random()*s,3,3); }
      g.strokeStyle="rgba(0,0,0,0.25)";
      for(let y=0;y<s;y+=32){ for(let x=0;x<s;x+=64){ g.strokeRect(x + ((y/32)%2)*16, y, 64, 32); } }
    },256);
    stoneTex.repeat.set(2,2);
    const baseMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x3a2422, roughness: 0.86, metalness: 0.12 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x5a1f1b, roughness: 0.5, metalness: 0.35, emissive: 0x140404 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd8b26a, roughness: 0.32, metalness: 0.85, emissive: 0x221200 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(10, 13, 1.6, 12), baseMat);
    base.position.y = 0.8; base.receiveShadow = true; base.castShadow = true; group.add(base);
    const step = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 9, 1.2, 12), baseMat);
    step.position.y = 2.0; step.receiveShadow = true; step.castShadow = true; group.add(step);
    const step2 = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 6.2, 1.0, 10), baseMat);
    step2.position.y = 3.0; step2.receiveShadow = true; step2.castShadow = true; group.add(step2);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8.5, 1.2), accentMat);
      pillar.position.set(Math.cos(a) * 8.0, 5.2, Math.sin(a) * 8.0);
      pillar.castShadow = true; pillar.receiveShadow = true;
      group.add(pillar);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 1.8), goldMat);
      cap.position.set(Math.cos(a) * 8.0, 9.6, Math.sin(a) * 8.0);
      group.add(cap);
      const flame = new THREE.PointLight(0xff5a2a, 0.6, 12, 2);
      flame.position.set(Math.cos(a) * 8.0, 8.8, Math.sin(a) * 8.0);
      group.add(flame);
    }

    // throne
    const throne = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.8, 2.2), new THREE.MeshStandardMaterial({ color: 0x2a1214, roughness: 0.6, metalness: 0.28 }));
    throne.position.set(0, 5.0, -2.2); throne.castShadow = true; throne.receiveShadow = true; group.add(throne);
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.2, 0.6), new THREE.MeshStandardMaterial({ color: 0x3a1416, roughness: 0.5, metalness: 0.3 }));
    back.position.set(0, 7.8, -3.1); back.castShadow = true; group.add(back);
    const crest = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.1, 10, 32), goldMat);
    crest.position.set(0, 9.2, -2.8); group.add(crest);

    // carpet/rune plane
    const rune = new THREE.Mesh(new THREE.CircleGeometry(5.5, 48), new THREE.MeshBasicMaterial({ color: 0x7a1a18, transparent: true, opacity: 0.25 }));
    rune.rotation.x = -Math.PI/2; rune.position.y = 3.55;
    group.add(rune);

    this.scene.add(group);
    this.thronePlatform = group;
  }

  _buildWeapon() {
    const g = new THREE.Group();
    const matDark = new THREE.MeshStandardMaterial({ color: 0x1f1716, roughness: 0.6, metalness: 0.5 });
    const matBlade = new THREE.MeshStandardMaterial({ color: 0x8a2a24, roughness: 0.2, metalness: 0.8, emissive: 0x220606 });
    const matGold = new THREE.MeshStandardMaterial({ color: 0xd8b26a, roughness: 0.3, metalness: 0.85 });

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.07,0.9,8), matDark);
    handle.rotation.x = Math.PI/2;
    handle.position.set(0.3, -0.3, -0.65);
    g.add(handle);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.16), matGold);
    guard.position.set(0.3, -0.3, -1.05);
    g.add(guard);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 1.1), matBlade);
    blade.position.set(0.3, -0.26, -1.65);
    g.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.45, 4), matBlade);
    tip.rotation.x = Math.PI/2;
    tip.position.set(0.3, -0.26, -2.35);
    g.add(tip);
    const sigil = new THREE.Mesh(new THREE.TorusGeometry(0.09,0.02,8,20), matGold);
    sigil.position.set(0.3, -0.23, -1.2);
    sigil.rotation.y = Math.PI/2;
    g.add(sigil);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffa060 }));
    muzzle.position.set(0.3, -0.22, -1.1);
    muzzle.name = "muzzle";
    g.add(muzzle);
    return g;
  }

  _buildNazarrik(overlord) {
    // Nazarrik Overlord: original stylized model (no copyrighted asset rip), built as a higher-detail mesh
    // with armor plates, horned crown, cloak, emissive eyes, and a rune greatsword.
    const cfg = overlord || {};
    const g = new THREE.Group();
    g.name = "nazarrik-overlord";

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1d171b, roughness: 0.38, metalness: 0.72 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x33292f, roughness: 0.32, metalness: 0.8 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd2ab5a, roughness: 0.25, metalness: 0.9, emissive: 0x221400 });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0x2a0f18, roughness: 0.85, metalness: 0.08, side: THREE.DoubleSide });
    const auraMat = new THREE.MeshBasicMaterial({ color: 0xb3201a, transparent: true, opacity: 0.35 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3a1a });

    // pelvis/robe base
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 1.0, 10), armorMat);
    pelvis.position.y = 1.2; pelvis.castShadow = true; g.add(pelvis);

    // legs
    for (const side of [-1,1]) {
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.7, 4, 8), armorMat);
      upper.position.set(side*0.28, 0.75, 0); upper.castShadow = true; g.add(upper);
      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.7, 4, 8), armorMat);
      lower.position.set(side*0.28, 0.1, 0.05); lower.castShadow = true; g.add(lower);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.25, 0.5), plateMat);
      boot.position.set(side*0.28, -0.32, 0.12); boot.castShadow = true; g.add(boot);
      const knee = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), trimMat);
      knee.position.set(side*0.28, 0.42, 0.12); g.add(knee);
    }

    // torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.45, 0.75), armorMat);
    torso.position.y = 2.25; torso.castShadow = true; g.add(torso);
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.25), plateMat);
    chestPlate.position.set(0,2.35,0.33); chestPlate.castShadow = true; g.add(chestPlate);
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.05, 8, 20, Math.PI), trimMat);
    rib.position.set(0,2.45,0.46); rib.rotation.x = Math.PI; g.add(rib);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.1,0), new THREE.MeshBasicMaterial({color:0xff4028}));
    gem.position.set(0,2.1,0.5); g.add(gem);

    // cloak
    const cloakGeo = new THREE.PlaneGeometry(2.2, 3.2, 6, 10);
    const pos = cloakGeo.attributes.position;
    for (let i=0;i<pos.count;i++){
      const y = pos.getY(i);
      const x = pos.getX(i);
      const bend = (1 - (y + 1.6) / 3.2) * 0.55;
      pos.setZ(i, -0.55 - bend*0.9 - Math.abs(x)*0.12);
    }
    cloakGeo.computeVertexNormals();
    const cloak = new THREE.Mesh(cloakGeo, clothMat);
    cloak.position.set(0, 1.95, -0.2);
    cloak.castShadow = true;
    g.add(cloak);

    // shoulders / arms
    for (const side of [-1,1]) {
      const paul = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10, 0, Math.PI*2, 0, Math.PI/1.6), plateMat);
      paul.scale.set(1.15, 0.8, 1.1);
      paul.position.set(side*0.92, 2.9, 0); paul.rotation.z = side*0.2; paul.castShadow = true; g.add(paul);
      const spike1 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.7, 5), trimMat);
      spike1.position.set(side*1.15, 3.25, 0); spike1.rotation.z = side*-0.4; g.add(spike1);
      const spike2 = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.55, 5), trimMat);
      spike2.position.set(side*1.0, 3.28, -0.2); spike2.rotation.z = side*-0.2; spike2.rotation.x = -0.3; g.add(spike2);

      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.72, 4, 8), armorMat);
      upper.position.set(side*1.0, 2.2, 0.05); upper.rotation.z = side*0.18; upper.castShadow = true; g.add(upper);
      const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.15,0.35,8), plateMat);
      bracer.position.set(side*1.05, 1.75, 0.1); bracer.rotation.z = side*0.18; g.add(bracer);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), plateMat);
      hand.position.set(side*1.1, 1.35, 0.18); g.add(hand);
    }

    // neck + head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.22,0.28,8), armorMat);
    neck.position.y = 3.1; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 14), new THREE.MeshStandardMaterial({color:0xd8c6b0, roughness:0.7, metalness:0.05}));
    head.scale.set(0.9,1.05,0.9);
    head.position.y = 3.45; head.castShadow = true; g.add(head);

    // jaw/helm mask
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.62,0.35,0.55), armorMat);
    mask.position.set(0,3.35,0.02); g.add(mask);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.48,0.08,0.1), eyeMat);
    visor.position.set(0,3.48,0.28); g.add(visor);
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.035,8,8), eyeMat); eyeL.position.set(-0.1,3.48,0.31); g.add(eyeL);
    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.035,8,8), eyeMat); eyeR.position.set(0.1,3.48,0.31); g.add(eyeR);

    // horned crown
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.34,0.42,0.2,10), trimMat);
    crown.position.y = 3.82; g.add(crown);
    const hornAngles = [-0.7,-0.35,0,0.35,0.7];
    hornAngles.forEach((ang, i) => {
      const h = 0.55 + Math.abs(i-2)*0.08;
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, h, 6), trimMat);
      horn.position.set(Math.sin(ang)*0.28, 4.05 + Math.abs(i-2)*-0.03, Math.cos(ang)*0.12 - 0.05);
      horn.rotation.z = -ang*0.8;
      horn.rotation.x = -0.25;
      g.add(horn);
    });

    // greatsword (Overlord-style menace)
    const sword = new THREE.Group();
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.06,1.0,8), new THREE.MeshStandardMaterial({color:0x1a1414,roughness:0.7,metalness:0.4}));
    hilt.position.y = 0.5; sword.add(hilt);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.8,0.12,0.18), trimMat);
    guard.position.y = 1.0; sword.add(guard);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.2, 0.08), new THREE.MeshStandardMaterial({color:0x5a2224, roughness:0.18, metalness:0.85, emissive:0x1a0506}));
    blade.position.y = 2.2; sword.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 4), new THREE.MeshStandardMaterial({color:0x6a2626, roughness:0.2, metalness:0.85, emissive:0x1a0506}));
    tip.position.y = 3.45; tip.rotation.y = Math.PI/4; sword.add(tip);
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.08,1.2,0.1), new THREE.MeshBasicMaterial({color:0xff5a3a}));
    rune.position.set(0,2.1,0.0); sword.add(rune);
    sword.position.set(1.35, 0.75, 0.55);
    sword.rotation.z = -0.18;
    sword.rotation.x = -0.35;
    g.add(sword);
    this.nazarrikSword = sword;

    // aura rings
    const aura1 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.06, 8, 64), auraMat);
    aura1.rotation.x = Math.PI/2; aura1.position.y = 0.05; g.add(aura1);
    const aura2 = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.035, 8, 64), new THREE.MeshBasicMaterial({color:0xff7a40, transparent:true, opacity:0.25}));
    aura2.rotation.x = Math.PI/2; aura2.position.y = 0.08; g.add(aura2);
    g.userData.aura1 = aura1;
    g.userData.aura2 = aura2;

    const underLight = new THREE.PointLight(0xff3a1a, 2.8, 26, 2);
    underLight.position.set(0, 2.8, 1.2);
    g.add(underLight);

    g.scale.set(1.5,1.5,1.5);
    g.position.set(0, 3.2, -1.2);
    g.traverse((o)=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; }});
    return g;
  }

  async _loadModel() {
    this._setLoading("Importing Leviathan novel datasets...", 5);
    try {
      const res = await fetch("/api/leviathan-model", { cache: "no-store" });
      if (!res.ok) throw new Error(`model endpoint ${res.status}`);
      const model = await res.json();
      this.worldModel = model;
      const s = model.syntax || {};
      this.onLog(`Leviathan model imported (${s.ok ? "PASS" : "WARN"}). JSON ${s.datasetParse ? s.datasetParse.parsed : 0}/${s.datasetParse ? s.datasetParse.total : 0}, GGUF ${s.gguf ? s.gguf.read : 0}/${s.gguf ? s.gguf.total : 0}.`);
      if (s.results) {
        for (const r of s.results) this.onLog(`Syntax ${r.ok ? "ok" : "issue"}: ${r.name}${r.issues && r.issues.length ? " - " + r.issues.join("; ") : ""}`);
      }
      this._buildWorldFromModel(model);
    } catch (err) {
      console.warn("Model import failed, using fallback world", err);
      this.onLog(`Leviathan import failed (${err.message}). Using fallback Nazarick world.`);
      this._buildFallbackWorld();
    }
  }

  _setLoading(text, pct) {
    this.loadingText = text;
    this.loadingPct = pct;
    this.onWorld({ type: "loading", text, pct, stream: this.streamState, model: this.worldModel });
  }

  _buildFallbackWorld() {
    this._buildWorldFromModel({
      world: {
        chunks: [
          { id:"chunk-0-throne_room", region:"throne_room", index:0, position:{x:0,y:0,z:0}, size:{x:40,y:18,z:40}, elevation:0, signal:{sum:100,sample:[1,2,3,4,5,6]} },
          { id:"chunk-1-arena", region:"arena", index:1, position:{x:55,y:0,z:20}, size:{x:34,y:18,z:34}, elevation:1.8, signal:{sum:200,sample:[5,6,7,8,9]} },
          { id:"chunk-2-gardens", region:"gardens", index:2, position:{x:-20,y:0,z:58}, size:{x:34,y:18,z:34}, elevation:0, signal:{sum:160,sample:[2,4,6,8]} },
          { id:"chunk-3-library", region:"library", index:3, position:{x:-58,y:0,z:-10}, size:{x:34,y:18,z:34}, elevation:1.8, signal:{sum:220,sample:[9,7,5,3]} },
          { id:"chunk-4-treasury", region:"treasury", index:4, position:{x:15,y:0,z:-58}, size:{x:34,y:18,z:34}, elevation:0, signal:{sum:180,sample:[3,1,4,1,5]} }
        ],
        overlord: { name:"Nazarrik", title:"The Overlord of Nazarick" }
      },
      syntax: { ok: false }
    });
  }

  _clearWorldChunks() {
    for (const rec of this.chunkRecords) {
      if (rec.group) {
        this.worldGroup.remove(rec.group);
        rec.group.traverse((o) => {
          if (o.geometry) o.geometry.dispose?.();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach(mm => { mm.map?.dispose?.(); mm.dispose?.(); });
            else { o.material.map?.dispose?.(); o.material.dispose?.(); }
          }
        });
      }
    }
    this.chunkRecords = [];
    if (this.nazarrik) {
      this.scene.remove(this.nazarrik);
      this.nazarrik = null;
    }
  }

  _buildWorldFromModel(model) {
    this._clearWorldChunks();
    const world = model.world || {};
    const chunks = world.chunks || [];
    this.streamState.total = chunks.length;
    this.streamState.loaded = 0;
    this.streamState.pending = chunks.length;
    this.streamState.radius = world.streamRadius || 140;

    // Central anchor / hub
    this._buildCentralHub();

    // Create chunk records but load progressively (streaming)
    chunks.forEach((chunk, i) => {
      const rec = {
        data: chunk,
        index: i,
        loaded: false,
        loading: false,
        group: null,
        lod: "far",
        distance: 9999,
        priority: 0
      };
      this.chunkRecords.push(rec);
    });

    // Build Nazarrik immediately (hero asset)
    this.nazarrik = this._buildNazarrik(world.overlord);
    this.nazarrik.position.set(0, 3.2, -1.2);
    this.scene.add(this.nazarrik);

    // Progressive staged loading to simulate/perform heavy chunk assembly
    this._streamQueue = [...this.chunkRecords].sort((a,b)=>a.index-b.index);
    this._streamBoot();
  }

  _buildCentralHub() {
    const hub = new THREE.Group();
    hub.name = "nazarick-hub";
    // ritual floor
    const floorTex = this._makeCanvasTexture((g,s)=>{
      g.fillStyle="#1a1213"; g.fillRect(0,0,s,s);
      g.strokeStyle="rgba(180,50,40,0.35)"; g.lineWidth=2;
      g.beginPath(); g.arc(s/2,s/2,s*0.42,0,Math.PI*2); g.stroke();
      g.beginPath(); g.arc(s/2,s/2,s*0.28,0,Math.PI*2); g.stroke();
      g.beginPath(); g.arc(s/2,s/2,s*0.12,0,Math.PI*2); g.stroke();
      for(let i=0;i<8;i++){ const a=i/8*Math.PI*2; g.beginPath(); g.moveTo(s/2,s/2); g.lineTo(s/2+Math.cos(a)*s*0.42, s/2+Math.sin(a)*s*0.42); g.stroke(); }
      g.strokeStyle="rgba(216,178,106,0.25)"; g.strokeRect(s*0.2,s*0.2,s*0.6,s*0.6);
    },256);
    floorTex.repeat.set(3,3);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(18, 64), new THREE.MeshStandardMaterial({ map: floorTex, color: 0x3a2222, roughness: 0.8, metalness: 0.15 }));
    disc.rotation.x = -Math.PI/2;
    disc.position.y = 0.04;
    disc.receiveShadow = true;
    hub.add(disc);

    // four obelisks
    for (let i=0;i<4;i++){
      const a = (i/4)*Math.PI*2 + Math.PI/4;
      const ob = new THREE.Mesh(new THREE.BoxGeometry(1.6, 10, 1.6), new THREE.MeshStandardMaterial({color:0x2b1818, roughness:0.6, metalness:0.3}));
      ob.position.set(Math.cos(a)*14, 5, Math.sin(a)*14);
      ob.castShadow = true; ob.receiveShadow = true;
      hub.add(ob);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(1.0,0), new THREE.MeshStandardMaterial({color:0xd2ab5a, roughness:0.25, metalness:0.9, emissive:0x1a1000}));
      cap.position.set(Math.cos(a)*14, 10.6, Math.sin(a)*14);
      hub.add(cap);
    }
    this.worldGroup.add(hub);
  }

  _streamBoot() {
    // Stage 1: immediate nearest chunks (feels responsive), then progressive chunk loading.
    const immediate = this._streamQueue.splice(0, 2);
    for (const rec of immediate) this._loadChunkRecord(rec, "high");

    let i = 0;
    const step = () => {
      if (!this.running && !this._forceStream) {
        // still allow preload even before start so world is ready
      }
      const batch = this._streamQueue.splice(0, 1);
      for (const rec of batch) this._loadChunkRecord(rec, "stream");
      const done = this.chunkRecords.filter(r=>r.loaded).length;
      this.streamState.loaded = done;
      this.streamState.pending = this.chunkRecords.length - done;
      const pct = 10 + Math.floor((done / Math.max(1,this.chunkRecords.length)) * 85);
      this._setLoading(done < this.chunkRecords.length ? `Streaming Nazarick chunks ${done}/${this.chunkRecords.length}...` : "World stream complete", pct);
      if (done < this.chunkRecords.length) {
        // yield between chunk builds so UI doesn't freeze (heavy local loading style)
        this._streamTimer = setTimeout(step, 120);
      } else {
        this._finalizeWorld();
      }
      this._emitWorldState();
      i++;
    };
    this._forceStream = true;
    this._streamTimer = setTimeout(step, 80);
  }

  _finalizeWorld() {
    this._forceStream = false;
    this.message = "NAZARRIK DOMAIN READY // ENTER COMBAT";
    this.messageT = 2.5;
    this._setLoading("World ready", 100);
    this.onLog("Nazarick world stream complete. All region chunks active with LOD/impostor rings.");
  }

  _loadChunkRecord(rec, reason) {
    if (rec.loaded || rec.loading) return;
    rec.loading = true;
    // Build chunk synchronously (local asset assembly) but staged by queue.
    const group = this._buildChunk(rec.data, rec.index);
    rec.group = group;
    rec.loaded = true;
    rec.loading = false;
    rec.lod = "high";
    this.worldGroup.add(group);
    this._emitWorldState();
    if (reason === "stream") {
      // subtle log for heavy-feel loading
      if (rec.index % 2 === 0) this.onLog(`Streamed chunk ${rec.index+1}/${this.streamState.total}: ${rec.data.region}`);
    }
  }

  _emitWorldState() {
    const loaded = this.chunkRecords.filter(r=>r.loaded).length;
    const visible = this.chunkRecords.filter(r=>r.loaded && r.group && r.group.visible).length;
    this.onWorld({
      type: "world",
      text: loaded < this.streamState.total ? "Streaming chunks..." : "World ready",
      pct: Math.floor((loaded / Math.max(1,this.streamState.total))*100),
      stream: {
        loaded,
        total: this.streamState.total,
        visible,
        radius: this.streamState.radius
      },
      model: this.worldModel
    });
  }

  _buildChunk(chunk, index) {
    const g = new THREE.Group();
    g.name = chunk.id || `chunk-${index}`;
    const size = chunk.size || { x: 34, y: 18, z: 34 };
    const pos = chunk.position || { x: 0, y: 0, z: 0 };
    const elev = Number(chunk.elevation || 0);
    const signal = chunk.signal || { sample: [], sum: index * 1000 };
    const rnd = seeded((signal.sum || 0) + index * 99991 + hashSeed(String(chunk.region || "chunk")));
    const region = String(chunk.region || "realm").toLowerCase();

    const baseColor = this._regionColor(region, index);
    const stoneTex = this._makeCanvasTexture((ctx,s)=>{
      ctx.fillStyle = baseColor.base; ctx.fillRect(0,0,s,s);
      for(let i=0;i<1200;i++){
        const v = 15 + (rnd()*55|0);
        ctx.fillStyle = `rgba(${v+35},${v},${v},${0.06 + rnd()*0.12})`;
        ctx.fillRect(rnd()*s, rnd()*s, 2+rnd()*5, 2+rnd()*5);
      }
      ctx.strokeStyle = "rgba(0,0,0,0.22)";
      for(let y=0;y<s;y+=32){ for(let x=0;x<s;x+=64){ ctx.strokeRect(x + ((y/32)%2)*16 + (rnd()*2-1), y, 64, 32); } }
      if (region.includes("garden")) {
        for(let i=0;i<120;i++){ ctx.fillStyle=`rgba(90,30,50,${0.1+rnd()*0.2})`; ctx.beginPath(); ctx.arc(rnd()*s,rnd()*s,2+rnd()*6,0,Math.PI*2); ctx.fill(); }
      }
    }, 256);
    stoneTex.repeat.set(2,2);

    const baseMat = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0xffffff, roughness: 0.92, metalness: 0.08 });
    const accentMat = new THREE.MeshStandardMaterial({ color: baseColor.accent, roughness: 0.55, metalness: 0.28, emissive: baseColor.emissive });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd2ab5a, roughness: 0.35, metalness: 0.82, emissive: 0x1a1000 });

    // Main platform (chunk)
    const baseH = 2.6 + elev;
    const platform = new THREE.Mesh(new THREE.BoxGeometry(size.x, baseH, size.z), baseMat);
    platform.position.set(pos.x, baseH/2, pos.z);
    platform.castShadow = true; platform.receiveShadow = true;
    g.add(platform);

    // Upper deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(size.x*0.86, 0.5, size.z*0.86), accentMat);
    deck.position.set(pos.x, baseH + 0.25, pos.z);
    deck.receiveShadow = true; deck.castShadow = true;
    g.add(deck);

    // Borders / trim
    const rimH = 0.9;
    const rimGeoV = new THREE.BoxGeometry(0.8, rimH, size.z*0.88);
    const rimGeoH = new THREE.BoxGeometry(size.x*0.88, rimH, 0.8);
    [[-1,0,1,0],[1,0,1,0]].forEach(([sx,sz,rx,rz])=>{
      const r = new THREE.Mesh(rimGeoV, accentMat); r.position.set(pos.x + sx*size.x*0.43, baseH + 0.45, pos.z); g.add(r);
    });
    [[0,-1],[0,1]].forEach(([sx,sz])=>{
      const r = new THREE.Mesh(rimGeoH, accentMat); r.position.set(pos.x, baseH + 0.45, pos.z + sz*size.z*0.43); g.add(r);
    });

    // Corner pillars
    const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
    corners.forEach(([cx,cz],i2)=>{
      const h = 4.5 + elev + (i2%2)*1.2 + rnd()*1.5;
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), accentMat);
      p.position.set(pos.x + cx*size.x*0.42, baseH + h/2, pos.z + cz*size.z*0.42);
      p.castShadow = true; p.receiveShadow = true; g.add(p);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.9,0.4,1.9), goldMat);
      cap.position.set(pos.x + cx*size.x*0.42, baseH + h + 0.2, pos.z + cz*size.z*0.42);
      g.add(cap);
    });

    // Region-specific structure (bigger than blocks, game-like)
    this._addRegionStructure(g, region, pos, baseH, size, rnd, accentMat, goldMat);

    // Scatter props from GGUF sample bytes (novel dataset signal -> world detail)
    this._scatterSignalProps(g, region, pos, baseH, size, signal.sample || [], rnd);

    // Local light
    const light = new THREE.PointLight(baseColor.light, 1.1, 55, 2);
    light.position.set(pos.x, baseH + 8, pos.z);
    g.add(light);

    // Label totem
    const totem = new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.18,4.8,8), goldMat);
    totem.position.set(pos.x + size.x*0.25, baseH + 2.4, pos.z + size.z*0.25);
    g.add(totem);
    const banner = new THREE.Mesh(new THREE.BoxGeometry(3.0,1.2,0.12), new THREE.MeshStandardMaterial({color:0x7a1d1a, emissive:0x160304, roughness:0.7}));
    banner.position.set(pos.x + size.x*0.25 + 1.4, baseH + 3.8, pos.z + size.z*0.25);
    g.add(banner);

    // LOD impostor (cheap distant version)
    const impostor = new THREE.Mesh(
      new THREE.BoxGeometry(size.x*0.95, Math.max(4, 4 + elev + (region.includes("library")?6:2)), size.z*0.95),
      new THREE.MeshBasicMaterial({ color: baseColor.impostor })
    );
    impostor.position.set(pos.x, impostor.geometry.parameters.height/2, pos.z);
    impostor.visible = false;
    g.add(impostor);
    g.userData.impostor = impostor;
    g.userData.detailParts = [];
    g.traverse((o)=>{ if(o.isMesh && o !== impostor) g.userData.detailParts.push(o); });

    return g;
  }

  _regionColor(region, index) {
    const map = {
      throne_room: { base:"#2a1a1d", accent:"#5a2022", emissive:"#140405", light:0xff6a4a, impostor:0x3a1a1c },
      arena:       { base:"#241515", accent:"#6a1f1a", emissive:"#1a0504", light:0xff5533, impostor:0x3a1815 },
      gardens:     { base:"#1d1a1a", accent:"#3e2a2a", emissive:"#120607", light:0xd46a7a, impostor:0x2a1a20 },
      library:     { base:"#211b1a", accent:"#4a2f24", emissive:"#120a06", light:0xffc06a, impostor:0x332418 },
      treasury:    { base:"#2a2118", accent:"#6a4a24", emissive:"#1a1204", light:0xffcc66, impostor:0x3a2a14 }
    };
    return map[region] || [{base:"#251818",accent:"#553030",emissive:"#120404",light:0xff6644,impostor:0x2a1818}][0];
  }

  _addRegionStructure(group, region, pos, baseH, size, rnd, accentMat, goldMat) {
    const stone = new THREE.MeshStandardMaterial({ color: 0x3a2e2c, roughness: 0.86, metalness: 0.12 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x211616, roughness: 0.8, metalness: 0.15 });
    const blood = new THREE.MeshStandardMaterial({ color: 0x6a1e1a, roughness: 0.45, metalness: 0.3, emissive: 0x140404 });

    if (region.includes("throne")) {
      const hall = new THREE.Mesh(new THREE.BoxGeometry(size.x*0.62, 10, size.z*0.62), stone);
      hall.position.set(pos.x, baseH + 5, pos.z); hall.castShadow=true; hall.receiveShadow=true; group.add(hall);
      const gate = new THREE.Mesh(new THREE.BoxGeometry(size.x*0.28, 6.5, 1.2), dark);
      gate.position.set(pos.x, baseH + 3.2, pos.z + size.z*0.31); group.add(gate);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.6, 10, 28, Math.PI), goldMat);
      arch.position.set(pos.x, baseH + 6.2, pos.z + size.z*0.31); arch.rotation.y = Math.PI; group.add(arch);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(4.5, 5.5, 6), blood);
      spire.position.set(pos.x, baseH + 12.8, pos.z); spire.rotation.y = Math.PI/6; spire.castShadow=true; group.add(spire);
      // interior columns
      for (let i=0;i<6;i++){
        const a=(i/6)*Math.PI*2;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7,0.9,7,8), accentMat);
        col.position.set(pos.x + Math.cos(a)*6.5, baseH + 3.5, pos.z + Math.sin(a)*6.5);
        col.castShadow=true; group.add(col);
      }
    } else if (region.includes("arena")) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(9.5, 1.4, 10, 36), blood);
      ring.rotation.x = Math.PI/2; ring.position.set(pos.x, baseH + 0.8, pos.z); ring.receiveShadow=true; group.add(ring);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7.2, 1.0, 20), dark);
      inner.position.set(pos.x, baseH + 0.5, pos.z); inner.receiveShadow=true; inner.castShadow=true; group.add(inner);
      for (let i=0;i<8;i++){
        const a=(i/8)*Math.PI*2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7.5, 5), stone);
        spike.position.set(pos.x + Math.cos(a)*10.5, baseH + 4.2, pos.z + Math.sin(a)*10.5);
        spike.castShadow=true; group.add(spike);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8), new THREE.MeshStandardMaterial({color:0x7a6a5f, roughness:0.9}));
        skull.position.set(pos.x + Math.cos(a)*10.5, baseH + 8.3, pos.z + Math.sin(a)*10.5);
        group.add(skull);
      }
    } else if (region.includes("garden")) {
      for (let i=0;i<10;i++){
        const a = rnd()*Math.PI*2;
        const r = 3 + rnd()*9;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.6,4.5,7), new THREE.MeshStandardMaterial({color:0x2b1a16, roughness:1}));
        trunk.position.set(pos.x + Math.cos(a)*r, baseH + 2.25, pos.z + Math.sin(a)*r);
        trunk.castShadow=true; group.add(trunk);
        const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.2 + rnd()*1.2, 4.8, 7), new THREE.MeshStandardMaterial({color:0x3a1620, roughness:0.95, emissive:0x0a0204}));
        canopy.position.set(trunk.position.x, baseH + 6.2, trunk.position.z);
        canopy.castShadow=true; group.add(canopy);
      }
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.5,3.5,0.4,16), new THREE.MeshStandardMaterial({color:0x3a1018, roughness:0.2, metalness:0.3, emissive:0x1a0408}));
      pool.position.set(pos.x, baseH + 0.5, pos.z); group.add(pool);
    } else if (region.includes("library")) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(8, 16, 8), stone);
      tower.position.set(pos.x, baseH + 8, pos.z); tower.castShadow=true; tower.receiveShadow=true; group.add(tower);
      for (let y=0;y<4;y++){
        const band = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.35, 8.6), goldMat);
        band.position.set(pos.x, baseH + 2.5 + y*3.8, pos.z); group.add(band);
      }
      for (let i=0;i<4;i++){
        const a=(i/4)*Math.PI*2;
        const butt = new THREE.Mesh(new THREE.BoxGeometry(1.2, 10, 3.2), dark);
        butt.position.set(pos.x + Math.cos(a)*5.2, baseH + 5, pos.z + Math.sin(a)*5.2);
        butt.rotation.y = a; butt.castShadow=true; group.add(butt);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 4.5, 4), blood);
      roof.position.set(pos.x, baseH + 18.2, pos.z); roof.rotation.y=Math.PI/4; group.add(roof);
    } else if (region.includes("treasury")) {
      const vault = new THREE.Mesh(new THREE.BoxGeometry(12, 6.5, 12), stone);
      vault.position.set(pos.x, baseH + 3.25, pos.z); vault.castShadow=true; vault.receiveShadow=true; group.add(vault);
      const door = new THREE.Mesh(new THREE.CylinderGeometry(2.2,2.2,0.8,16), goldMat);
      door.rotation.x = Math.PI/2; door.position.set(pos.x, baseH + 3.2, pos.z + 6.2); group.add(door);
      for (let i=0;i<8;i++){
        const chest = new THREE.Mesh(new THREE.BoxGeometry(1.4,0.9,1.0), i%2?goldMat:accentMat);
        chest.position.set(pos.x - 4.5 + (i%4)*3, baseH + 0.9, pos.z - 2.5 + Math.floor(i/4)*2.2);
        chest.castShadow=true; group.add(chest);
      }
      for (let i=0;i<10;i++){
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.35,0.08,10), goldMat);
        coin.position.set(pos.x + (rnd()-0.5)*5, baseH + 0.7 + rnd()*0.2, pos.z + (rnd()-0.5)*5);
        coin.rotation.x = Math.random()*0.5;
        group.add(coin);
      }
    } else {
      const monolith = new THREE.Mesh(new THREE.BoxGeometry(4, 12, 4), stone);
      monolith.position.set(pos.x, baseH + 6, pos.z); monolith.castShadow=true; group.add(monolith);
    }
  }

  _scatterSignalProps(group, region, pos, baseH, size, sample, rnd) {
    // Use GGUF bytes as deterministic sculpting noise for prop placement/scale.
    const count = clamp(Math.floor((sample.length || 16) / 2), 10, 40);
    for (let i=0;i<count;i++){
      const v = sample[i % Math.max(1, sample.length)] ?? Math.floor(rnd()*255);
      const a = (v / 255) * Math.PI * 2;
      const r = 2 + (v % 13) + rnd()*4;
      const x = pos.x + Math.cos(a) * Math.min(r, size.x*0.38);
      const z = pos.z + Math.sin(a) * Math.min(r, size.z*0.38);
      const h = 0.5 + ((v % 9) * 0.35);
      const kind = v % 4;
      let mesh;
      if (kind === 0) {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, h, 0.8), new THREE.MeshStandardMaterial({color:0x4a2a28, roughness:0.85}));
      } else if (kind === 1) {
        mesh = new THREE.Mesh(new THREE.ConeGeometry(0.5, h+0.8, 5), new THREE.MeshStandardMaterial({color:0x5a2220, roughness:0.75}));
      } else if (kind === 2) {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.25,0.35,h+0.4,6), new THREE.MeshStandardMaterial({color:0x3a2624, roughness:0.9}));
      } else {
        mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.45,0), new THREE.MeshStandardMaterial({color:0x8a2a24, roughness:0.5, metalness:0.4, emissive:0x120203}));
      }
      mesh.position.set(x, baseH + (mesh.geometry.parameters.height ? mesh.geometry.parameters.height/2 : h/2), z);
      mesh.rotation.y = rnd() * Math.PI;
      mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  reset() {
    this.player = {
      x: 0, y: 2.4, z: 22,
      yaw: Math.PI, pitch: 0,
      hp: 100, dead: false, strikes: 0
    };
    this.enemies = [];
    this.wave = 1;
    this.kills = 0;
    this._shootCd = 0;
    this.flash = 0;
    this.damageFlash = 0;
    this._tpCd = 0;
    this._tpSelected = null;
    this._procEnemyT = 0;
    this.itemSlots = [null, null, null];
    this.scanComfort = 0;
    this.scanCd = 0;
    this.scanPulse = 0;
    this._brainPulse = 0;
    this._fusion = 0;
    this._streamSeed = 1;
    this._streamLayer = 1;
    this._qualityTier = 0;
    this._nazAI = { angle: 0, radius: 18, targetRadius: 18, next: 0, mode: "patrol", watch: true, attention: "stream" };
    this.lidarRevealed = new Set();
    this.lidarScan = 0;
    this._pointerMap = new Map();
    this._pointerKey = "nazarrik_pointer_map";
    this._pointerSyncT = 0;
    this._loadPointerMap();
    this.itemSlots = [null, null, null];
    this.scanPanelOpen = true;
    this.scanComfort = 0;
    this.scanCd = 0;
    this.scanPulse = 0;
    // Player base system
    this.bases = [];
    this._baseKey = "nazarrik_bases";
    this._loadBases();
    // Script system
    this._scriptCode = "";
    this._scriptSource = "";
    // Minimap
    this._miniMapCanvas = null;
    this._miniMapCtx = null;
    this._initMiniMap();
    // Auto-walk + auto-TP state
    this.autoWalk = false;
    this.autoWalkSpeed = 6.0;
    this.autoTpOnVoid = true;
    this.autoTpOnLowHp = true;
    this.autoTpLowHpThreshold = 20;
    this._autoLastVoidWarn = 0;
    this._clearEnemies();
    this.spawnWave();
    this.syncCamera();
    this.emitState();
  }

  _clearEnemies() {
    for (const e of this.enemyMeshes) this.scene.remove(e.mesh);
    this.enemyMeshes = [];
    this.enemies = [];
  }

  _bind() {
    this._onKeyDown = (e) => {
      if (!this.running) return;
      this.keys[e.code] = true;
      if (e.code === "Space") { e.preventDefault(); this.shoot(); }
      if (e.code === "KeyR" && this.player.dead) this.reset();
      if (e.code === "KeyT") {
        e.preventDefault();
        if (!this._tpLongPressed && !this._tpLongPressStart) {
          this._tpLongPressStart = performance.now();
          this._tpLongPressed = false;
        }
      }
      // Destination number keys while menu open
      if (this._tpMenuOpen && e.code >= "Digit1" && e.code <= "Digit9") {
        e.preventDefault();
        const n = Number(e.code.replace("Digit", ""));
        this._selectDest(n);
      }
      // Auto-walk toggle
      if (e.code === "KeyU") { e.preventDefault(); this.autoWalk = !this.autoWalk; this.onLog(`Auto-walk ${this.autoWalk ? "ON" : "OFF"}`); }
    };
    this._onKeyUp = (e) => {
      this.keys[e.code] = false;
      if (e.code === "KeyT") {
        const held = performance.now() - this._tpLongPressStart;
        this._tpLongPressStart = 0;
        if (held >= 500 && !this._tpLongPressed) {
          this._tpLongPressed = true;
          this._openTpMenu();
        } else if (held < 500 && !this._tpMenuOpen) {
          this.teleport();
        }
      }
    };
    this._onMouseMove = (e) => {
      if (!this.running) return;
      if (document.pointerLockElement === this.canvas) {
        this.player.yaw -= e.movementX * 0.0023;
        this.player.pitch -= e.movementY * 0.0018;
        const lim = Math.PI / 2 - 0.06;
        this.player.pitch = Math.max(-lim, Math.min(lim, this.player.pitch));
      }
    };
    this._onMouseDown = () => {
      if (!this.running) return;
      if (document.pointerLockElement !== this.canvas) {
        this.canvas.requestPointerLock?.();
      } else {
        this.shoot();
      }
    };
    this._onResize = () => this._resize();
  }

  attach() {
    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("mousemove", this._onMouseMove);
    window.addEventListener("resize", this._onResize);
    this.canvas.addEventListener("mousedown", this._onMouseDown);
  }

  detach() {
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("mousemove", this._onMouseMove);
    window.removeEventListener("resize", this._onResize);
    this.canvas.removeEventListener("mousedown", this._onMouseDown);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.attach();
    this._resize();
    this.last = performance.now();
    this.message = "NAZARRIK DOMAIN // SLAY FOR THE OVERLORD";
    this.messageT = 2.2;
    this.onLog("3D world active. Streaming Nazarick chunks around player.");
    requestAnimationFrame(this._loop = (t) => this.loop(t));
  }

  stop() { this.running = false; this.detach(); }

  loop(t) {
    if (!this.running) return;
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    this.update(dt);
    this.render(dt);
    requestAnimationFrame(this._loop);
  }

  _resize() {
    const w = this.canvas.clientWidth || 960;
    const h = this.canvas.clientHeight || 540;
    if (!w || !h) return;
    const scale = this.pixelScale || 0.45;
    this.renderer.setSize(Math.max(320, Math.floor(w * scale)), Math.max(180, Math.floor(h * scale)), false);
    this.renderer.domElement.style.width = w + "px";
    this.renderer.domElement.style.height = h + "px";
    this.renderer.domElement.style.imageRendering = "pixelated";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  syncCamera() {
    // Camera follows the player node so movement and teleport actually take effect.
    // Nazarrik remains an autonomous entity in the world (not the camera anchor).
    this.camera.position.set(this.player.x, this.player.y, this.player.z);
    const euler = new THREE.Euler(this.player.pitch, this.player.yaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(euler);
    this._fusion = 0;
  }

  spawnWave() {
    const count = 4 + this.wave * 2;
    for (let i = 0; i < count; i++) this.spawnEnemy();
    this.message = `WAVE ${this.wave} // SLAY FOR NAZARRIK`;
    this.messageT = 2.2;
    this.onLog(`Wave ${this.wave} unleashed (${count} demons).`);
  }

  spawnEnemy() {
    for (let tries = 0; tries < 80; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = 14 + Math.random() * 60;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = Math.hypot(x - this.player.x, z - this.player.z);
      if (d < 12) continue;
      if (Math.abs(x) > 120 || Math.abs(z) > 120) continue;
      const mesh = this._buildDemonMesh();
      mesh.position.set(x, 0, z);
      this.scene.add(mesh);
      const enemy = { mesh, hp: 3 + Math.floor(this.wave/3), speed: 2.6 + Math.random()*1.2 + this.wave*0.05, hitCooldown:0, bob:Math.random()*Math.PI*2, alive:true };
      this.enemies.push(enemy); this.enemyMeshes.push(enemy); return;
    }
  }

  _buildDemonMesh() {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6f2320, roughness: 0.72, metalness: 0.15 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a0e0e, roughness: 0.9, metalness: 0.05 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffa040 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.9, 4, 8), bodyMat);
    torso.position.y = 1.8; torso.castShadow = true; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), bodyMat);
    head.position.y = 2.85; head.castShadow = true; g.add(head);
    const eye1 = new THREE.Mesh(new THREE.SphereGeometry(0.05,8,8), glowMat); eye1.position.set(-0.12,2.9,0.33); g.add(eye1);
    const eye2 = eye1.clone(); eye2.position.x = 0.12; g.add(eye2);
    for (const sx of [-1,1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08,0.55,5), new THREE.MeshStandardMaterial({color:0xd8b26a}));
      horn.position.set(sx*0.2,3.25,0); horn.rotation.z = sx*-0.25; g.add(horn);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.14,0.8,4,8), darkMat); leg.position.set(sx*0.28,0.6,0); leg.castShadow=true; g.add(leg);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1,0.75,4,8), darkMat); arm.position.set(sx*0.75,1.9,0.1); arm.rotation.z = sx*0.35; g.add(arm);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 8, 24), new THREE.MeshBasicMaterial({color:0xff3a20, transparent:true, opacity:0.45}));
    ring.rotation.x = Math.PI/2; ring.position.y = 0.05; g.add(ring);
    g.userData.ring = ring;
    g.userData.hitFlash = 0;
    return g;
  }

  shoot() {
    if (this.player.dead) return;
    if (this._shootCd > 0) return;
    this._shootCd = 0.16;
    this.flash = 0.1;
    this.weapon.position.z = -0.45;
    this.weapon.rotation.x = 0.08;

    this.raycaster.setFromCamera({ x: 0, y: 0 }, this.camera);
    const pickables = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.mesh.traverse(o => { if (o.isMesh) { o.userData.rootEnemy = e.mesh; pickables.push(o); } });
    }
    const hits = this.raycaster.intersectObjects(pickables, false);
    if (hits.length > 0) {
      const root = hits[0].object.userData.rootEnemy;
      const enemy = this.enemies.find(e => e.mesh === root);
      if (enemy && enemy.alive) {
        enemy.hp -= 1;
        enemy.mesh.userData.hitFlash = 0.12;
        if (enemy.hp <= 0) {
          enemy.alive = false;
          this.scene.remove(enemy.mesh);
          this.kills++;
          this.player.strikes = (this.player.strikes || 0) + 1;
          this.onLog(`Hostile banished. Wave ${this.wave} holds.`);
          this._spawnBurst(enemy.mesh.position.clone());
        } else {
          this.player.strikes = (this.player.strikes || 0) + 1;
        }
        this.emitState();
      }
    }
  }

  teleport() {
    if (this.player.dead || !this.running) return;
    if (this._tpCd > 0) return;
    let tx, tz, attempts = 0;
    do {
      tx = (Math.random() - 0.5) * 900;
      tz = (Math.random() - 0.5) * 900;
      attempts++;
    } while (attempts < 60 && this._tooCloseToDanger(tx, tz));
    this.player.x = tx;
    this.player.z = tz;
    this.player.y = 2.4;
    this._tpCd = 4.0;
    this.flash = 0.3;
    this._spawnTeleportEffect(new THREE.Vector3(this.player.x, this.player.y, this.player.z));
    this.onLog("Teleport out // displaced to safety.");
    this.emitState();
  }

  _tooCloseToDanger(x, z) {
    const naz = this.nazarrik;
    if (naz) {
      const d = Math.hypot(x - naz.position.x, z - naz.position.z);
      if (d < 12) return true;
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(x - e.mesh.position.x, z - e.mesh.position.z);
      if (d < 10) return true;
    }
    return false;
  }

  _spawnTeleportEffect(pos) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 2.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xb3201a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    ring.position.copy(pos); ring.position.y = 1.0; ring.rotation.x = -Math.PI / 2;
    ring.userData.life = 0.5; ring.userData.maxLife = 0.5;
    this.scene.add(ring); this.effects.push(ring);
    const ring2 = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 1.0, 24),
      new THREE.MeshBasicMaterial({ color: 0xff7a40, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    ring2.position.copy(pos); ring2.position.y = 1.0; ring2.rotation.x = -Math.PI / 2;
    ring2.userData.life = 0.35; ring2.userData.maxLife = 0.35;
    this.scene.add(ring2); this.effects.push(ring2);
  }

  _spawnBurst(pos) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    ring.position.copy(pos); ring.position.y = 1.2;
    ring.lookAt(this.camera.position);
    ring.userData.life = 0.35; ring.userData.maxLife = 0.35;
    this.scene.add(ring);
    this.effects.push(ring);
  }

  _ensureTpMarker() {
    if (this._tpMarker) return this._tpMarker;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 1.1, 32),
      new THREE.MeshBasicMaterial({ color: 0xd8b26a, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.userData.isTpMarker = true;
    this.scene.add(ring);
    this._tpMarker = ring;
    const pulse = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 1.6, 32),
      new THREE.MeshBasicMaterial({ color: 0xff7a40, transparent: true, opacity: 0.6, side: THREE.DoubleSide })
    );
    pulse.rotation.x = -Math.PI / 2;
    pulse.position.y = 0.03;
    pulse.userData.isTpMarker = true;
    pulse.userData.pulse = true;
    this.scene.add(pulse);
    this._tpMarkerPulse = pulse;
    return ring;
  }

  _openTpMenu() {
    if (this._tpMenuOpen) return;
    this._tpMenuOpen = true;
    this._tpSelected = null;
    this._tpTempPos = { x: this.player.x, y: this.player.y, z: this.player.z };
    const el = (id) => document.getElementById(id);
    const menu = el("tpMenu");
    const temp = el("tpTempPos");
    if (menu) menu.classList.remove("hidden");
    if (temp) temp.textContent = `${this._tpTempPos.x.toFixed(0)}, ${this._tpTempPos.z.toFixed(0)}`;
    this.onLog("Temp pos saved. Pick a destination cord (1-9).");
    this.emitState();
  }

  _closeTpMenu() {
    this._tpMenuOpen = false;
    this._tpSelected = null;
    if (this._tpMarker) { this.scene.remove(this._tpMarker); this._tpMarker = null; }
    if (this._tpMarkerPulse) { this.scene.remove(this._tpMarkerPulse); this._tpMarkerPulse = null; }
    const el = (id) => document.getElementById(id);
    const menu = el("tpMenu");
    if (menu) menu.classList.add("hidden");
    this.onLog("Teleport menu closed.");
  }

  _selectDest(n) {
    if (!this._tpMenuOpen) return;
    const d = this._tpDests[n];
    if (!d) return;
    this._tpSelected = { ...d };
    const floorY = this._findFloorY(d.x, d.z);
    if (floorY !== null) this._tpSelected.y = floorY;
    this._ensureTpMarker();
    if (this._tpMarker) this._tpMarker.position.set(this._tpSelected.x, this._tpSelected.y + 0.05, this._tpSelected.z);
    if (this._tpMarkerPulse) this._tpMarkerPulse.position.set(this._tpSelected.x, this._tpSelected.y + 0.03, this._tpSelected.z);
    const el = (id) => document.getElementById(id);
    const temp = el("tpTempPos");
    if (temp) temp.textContent = `Target ${n}: ${this._tpSelected.x.toFixed(0)}, ${this._tpSelected.z.toFixed(0)} floorY=${this._tpSelected.y.toFixed(1)}`;
    this.onLog(`Destination ${n} lit up // floor found at y=${this._tpSelected.y.toFixed(1)}. TP now.`);
    this._doSelectedTp();
  }

  _findFloorY(x, z) {
    // Raycast straight down to find floor / chunk surface at target cord.
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObjects(this.scene.children, true);
    let best = null;
    for (const h of hits) {
      const o = h.object;
      if (o.userData && o.userData.isTpMarker) continue;
      if (o === this.camera || o === this.weapon) continue;
      if (h.distance < 120) { best = h.distance; break; }
    }
    if (best === null) return null;
    return 60 - best;
  }

  _doSelectedTp() {
    if (!this._tpSelected) return;
    const s = this._tpSelected;
    if (this._tooCloseToDanger(s.x, s.z)) {
      this.onLog("Destination too close to danger // pick another cord.");
      return;
    }
    this.player.x = s.x;
    this.player.z = s.z;
    this.player.y = s.y;
    this._tpCd = 4.0;
    this.flash = 0.4;
    this._spawnTeleportEffect(new THREE.Vector3(this.player.x, this.player.y, this.player.z));
    this._closeTpMenu();
    this.onLog(`TP // moved up from map to ${s.x.toFixed(0)}, ${s.z.toFixed(0)}.`);
    this.emitState();
  }

  update(dt) {
    if (this._shootCd > 0) this._shootCd -= dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.damageFlash > 0) this.damageFlash -= dt;
    if (this._tpCd > 0) this._tpCd -= dt;
    if (this.scanCd > 0) this.scanCd -= dt;
    if (this.scanPulse > 0) this.scanPulse -= dt;
    if (this.messageT > 0) this.messageT -= dt;

    this.weapon.position.z += ( -0.6 - this.weapon.position.z ) * Math.min(1, dt * 10);
    this.weapon.rotation.x += (0 - this.weapon.rotation.x) * Math.min(1, dt * 10);

    if (this.player.dead) {
      if (this.keys["KeyR"]) this.reset();
      this.syncCamera();
      return;
    }

    const moveSpeed = (this.keys["ShiftLeft"] || this.keys["ShiftRight"] ? 16 : 9.5) * dt;
    let mx = 0, mz = 0;
    const forwardX = Math.sin(this.player.yaw);
    const forwardZ = Math.cos(this.player.yaw);
    const rightX = Math.sin(this.player.yaw - Math.PI/2);
    const rightZ = Math.cos(this.player.yaw - Math.PI/2);

    if (this.keys["KeyW"]) { mx -= forwardX * moveSpeed; mz -= forwardZ * moveSpeed; }
    if (this.keys["KeyS"]) { mx += forwardX * moveSpeed; mz += forwardZ * moveSpeed; }
    if (this.keys["KeyA"]) { mx += rightX * moveSpeed; mz += rightZ * moveSpeed; }
    if (this.keys["KeyD"]) { mx -= rightX * moveSpeed; mz -= rightZ * moveSpeed; }
    if (this.keys["ArrowLeft"]) this.player.yaw += 2.0 * dt;
    if (this.keys["ArrowRight"]) this.player.yaw -= 2.0 * dt;

    this.player.x += mx;
    this.player.z += mz;

    // Auto-walk: move forward automatically at current yaw when enabled.
    if (this.autoWalk) {
      const awSpeed = this.autoWalkSpeed * dt;
      this.player.x -= Math.sin(this.player.yaw) * awSpeed;
      this.player.z -= Math.cos(this.player.yaw) * awSpeed;
    }

    const moving = (this.keys["KeyW"]||this.keys["KeyA"]||this.keys["KeyS"]||this.keys["KeyD"]||this.autoWalk);
    const bob = moving ? Math.sin(performance.now() / 120) * 0.055 : Math.sin(performance.now() / 500) * 0.012;
    this.player.y = 2.4 + bob;
    this.syncCamera();

    // Auto-TP events: void entry and low health.
    const dFromCenter = Math.hypot(this.player.x, this.player.z);
    if (this.autoTpOnVoid && dFromCenter > 120 && this._tpCd <= 0 && performance.now() - this._autoLastVoidWarn > 5000) {
      this._autoLastVoidWarn = performance.now();
      this.teleport();
      this.onLog("Auto-TP // void border crossed // displaced to safety.");
    }
    if (this.autoTpOnLowHp && this.player.hp > 0 && this.player.hp <= this.autoTpLowHpThreshold && this._tpCd <= 0) {
      this.teleport();
      this.onLog(`Auto-TP // low hp ${this.player.hp} // displaced to safety.`);
    }

    // Teleport destination marker pulse while menu is open.
    const t = performance.now() * 0.001;
    if (this._tpMenuOpen && this._tpMarker) {
      const s = 1 + Math.sin(t * 4) * 0.12;
      this._tpMarker.scale.set(s, s, s);
      if (this._tpMarkerPulse) {
        const ps = 1 + Math.sin(t * 5 + 1) * 0.18;
        this._tpMarkerPulse.scale.set(ps, ps, ps);
        this._tpMarkerPulse.material.opacity = 0.4 + Math.sin(t * 5) * 0.2;
      }
    }

    this._updateStreaming();
    this._updateEnemies(dt);
    this._updateNazarrik(dt);
    this._updateEffects(dt);
    this._updateLidar(dt);
    this._updatePointerMap(dt);
    this._updateScanComfort(dt);
  }

  _updateStreaming() {
    // Distance-based chunk streaming with hysteresis (World Partition / GTA-like idea in miniature).
    const player = this.player;
    let visible = 0;
    for (const rec of this.chunkRecords) {
      if (!rec.loaded || !rec.group) continue;
      const c = rec.data.position || {x:0,z:0};
      const d = Math.hypot(player.x - c.x, player.z - c.z);
      rec.distance = d;
      // Hysteresis to avoid pop-flap
      const showFar = d < (this.streamState.radius + 18);
      const hideFar = d > (this.streamState.radius + 36);
      const detailOn = d < 95;
      const detailOff = d > 115;

      rec.group.visible = showFar ? true : (hideFar ? false : rec.group.visible);
      if (rec.group.visible) visible++;

      const impostor = rec.group.userData.impostor;
      const details = rec.group.userData.detailParts || [];
      const wantDetail = detailOn ? true : (detailOff ? false : (rec.lod === "high"));
      rec.lod = wantDetail ? "high" : "low";
      if (impostor) impostor.visible = !wantDetail;
      for (const o of details) o.visible = wantDetail;
    }
    this.streamState.visible = visible;

    // INFINITE PROCEDURAL MAP (minecraft-style): once the player leaves the designed
    // Nazarick domain center range, keep producing assets from the designed library
    // outward until the machine hits its limit. Sophisticated precision textures per chunk.
    this._streamProcedural(player);

    this.onWorld({
      type: "tick",
      text: "World streaming",
      pct: Math.floor((this.chunkRecords.filter(r=>r.loaded).length / Math.max(1,this.chunkRecords.length))*100),
      stream: {
        loaded: this.chunkRecords.filter(r=>r.loaded).length,
        total: this.chunkRecords.length,
        visible,
        radius: this.streamState.radius
      },
      model: this.worldModel
    });
  }

  _streamProcedural(player) {
    // Center domain radius (designed Nazariick chunks). Beyond this = procedural library.
    const CENTER = 120;
    const CHUNK = 40;
    const cx = Math.floor(player.x / CHUNK) * CHUNK;
    const cz = Math.floor(player.z / CHUNK) * CHUNK;
    const pad = 2; // generate a 5x5 ring around player chunk
    let count = 0;
    const maxNew = 3; // throttle per frame so we don't choke in one tick
    const hardCap = 260; // machine limit guard

    for (let gx = -pad; gx <= pad && count < maxNew; gx++) {
      for (let gz = -pad; gz <= pad && count < maxNew; gz++) {
        const wx = cx + gx * CHUNK;
        const wz = cz + gz * CHUNK;
        const d = Math.hypot(wx - player.x, wz - player.z);
        if (d < CENTER) continue; // designed domain already handled
        if (d > this.streamState.radius + 60) continue; // too far
        const key = `${wx},${wz}`;
        if (this._streamGen.has(key)) continue;
        if (this.chunkRecords.length >= hardCap) return;
        this._buildProcChunk(wx, wz, key);
        count++;
      }
    }

    // Prune far-away procedural chunks to stay under machine limit
    if (this.chunkRecords.length > hardCap) {
      const far = this.chunkRecords.filter(r => r.procedural && r.distance > this.streamState.radius + 90);
      for (const r of far.slice(0, Math.min(far.length, this.chunkRecords.length - hardCap + 10))) {
        this._disposeProcChunk(r);
      }
    }
  }

  _buildProcChunk(wx, wz, key) {
    const group = new THREE.Group();
    group.name = `proc-${key}`;
    group.userData.procedural = true;
    const size = 34;
    const baseH = 2.6;

    // Sophisticated precision procedural texture (high-frequency detail per chunk)
    const seed = hashSeed(key);
    const rnd = seeded(seed);
    const tex = this._makeProcTexture(rnd, 512);
    tex.repeat.set(4, 4);

    const baseMat = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.94, metalness: 0.06 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x4a2a28, roughness: 0.55, metalness: 0.28, emissive: 0x120404 });

    const platform = new THREE.Mesh(new THREE.BoxGeometry(size, baseH, size), baseMat);
    platform.position.set(wx, baseH/2, wz);
    platform.castShadow = true; platform.receiveShadow = true;
    group.add(platform);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(size*0.84, 0.5, size*0.84), accentMat);
    deck.position.set(wx, baseH + 0.25, wz);
    deck.castShadow = true; deck.receiveShadow = true;
    group.add(deck);

    // Random regional structure variant from library
    const variant = Math.floor(rnd() * 5);
    if (variant === 0) this._procVariantSpire(group, wx, baseH, wz, rnd);
    else if (variant === 1) this._procVariantTower(group, wx, baseH, wz, rnd);
    else if (variant === 2) this._procVariantVault(group, wx, baseH, wz, rnd);
    else if (variant === 3) this._procVariantRing(group, wx, baseH, wz, rnd);
    else this._procVariantMonolith(group, wx, baseH, wz, rnd);

    // Local light
    const light = new THREE.PointLight(0xff6a4a, 1.0, 50, 2);
    light.position.set(wx, baseH + 8, wz);
    group.add(light);

    // Impostor + detail parts for LOD
    const impostor = new THREE.Mesh(
      new THREE.BoxGeometry(size*0.95, 6, size*0.95),
      new THREE.MeshBasicMaterial({ color: 0x2a1818 })
    );
    impostor.position.set(wx, 3, wz);
    impostor.visible = false;
    group.add(impostor);
    group.userData.impostor = impostor;
    group.userData.detailParts = [];
    group.traverse((o)=>{ if(o.isMesh && o !== impostor) group.userData.detailParts.push(o); });

    const rec = {
      data: { id: `proc-${key}`, region: "procedural", position: {x:wx, y:0, z:wz}, size:{x:size,y:baseH,z:size}, elevation:0 },
      index: this.chunkRecords.length,
      loaded: true,
      loading: false,
      group,
      lod: "high",
      distance: 0,
      priority: 0,
      procedural: true
    };
    this.chunkRecords.push(rec);
    this._streamGen.add(key);
    this.worldGroup.add(group);
    this._emitWorldState();
  }

  _makeProcTexture(rnd, size=512) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    // Base tone
    const h = 10 + rnd()*40;
    g.fillStyle = `hsl(${h}, 25%, 12%)`;
    g.fillRect(0,0,size,size);
    // High-frequency precision noise layering (sophisticated texture precision)
    for (let pass = 0; pass < 6; pass++) {
      const scale = 4 + rnd()*40;
      const density = 800 + Math.floor(rnd()*1200);
      for (let i=0;i<density;i++){
        const x = rnd()*size, y = rnd()*size;
        const w = 1 + rnd()*6;
        const v = 10 + rnd()*60;
        g.fillStyle = `rgba(${v+40},${v},${v},${0.04 + rnd()*0.1})`;
        g.fillRect(x,y,w,w);
      }
    }
    // Rune grid overlay
    g.strokeStyle = "rgba(0,0,0,0.3)";
    for (let y=0;y<size;y+=24){
      for (let x=0;x<size;x+=48){
        g.strokeRect(x + (Math.floor(y/24)%2)*24 + (rnd()*4-2), y, 48, 24);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _procVariantSpire(group, x, baseH, z, rnd) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x6a1e1a, roughness: 0.45, metalness: 0.3, emissive: 0x140404 });
    const h = 6 + rnd()*10;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2 + rnd()*2, h, 6), mat);
    spire.position.set(x, baseH + h/2, z);
    spire.rotation.y = rnd()*Math.PI*2;
    spire.castShadow = true; group.add(spire);
  }
  _procVariantTower(group, x, baseH, z, rnd) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a2e2c, roughness: 0.86, metalness: 0.12 });
    const h = 8 + rnd()*8;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4, h, 4), mat);
    tower.position.set(x, baseH + h/2, z);
    tower.castShadow = true; group.add(tower);
  }
  _procVariantVault(group, x, baseH, z, rnd) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b1818, roughness: 0.6, metalness: 0.3 });
    const vault = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 10), mat);
    vault.position.set(x, baseH + 2.5, z);
    vault.castShadow = true; group.add(vault);
  }
  _procVariantRing(group, x, baseH, z, rnd) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a1f1b, roughness: 0.5, metalness: 0.35 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 1, 8, 24), mat);
    ring.rotation.x = Math.PI/2;
    ring.position.set(x, baseH + 0.5, z);
    ring.castShadow = true; group.add(ring);
  }
  _procVariantMonolith(group, x, baseH, z, rnd) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x211616, roughness: 0.8, metalness: 0.15 });
    const h = 10 + rnd()*8;
    const mono = new THREE.Mesh(new THREE.BoxGeometry(3, h, 3), mat);
    mono.position.set(x, baseH + h/2, z);
    mono.castShadow = true; group.add(mono);
  }

  _disposeProcChunk(rec) {
    if (!rec.group) return;
    this.worldGroup.remove(rec.group);
    rec.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose?.();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(mm => { mm.map?.dispose?.(); mm.dispose?.(); });
        else { o.material.map?.dispose?.(); o.material.dispose?.(); }
      }
    });
    const idx = this.chunkRecords.indexOf(rec);
    if (idx >= 0) this.chunkRecords.splice(idx, 1);
    this._streamGen.delete(rec.data.id ? rec.data.id.replace("proc-","") : "");
    this._emitWorldState();
  }

  _updateEnemies(dt) {
    let alive = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      alive++;
      e.bob += dt * 4;
      if (e.hitCooldown > 0) e.hitCooldown -= dt;
      if (e.mesh.userData.hitFlash > 0) e.mesh.userData.hitFlash -= dt;

      const dx = this.player.x - e.mesh.position.x;
      const dz = this.player.z - e.mesh.position.z;
      const dist = Math.hypot(dx, dz) || 1;
      e.mesh.position.x += (dx / dist) * e.speed * dt;
      e.mesh.position.z += (dz / dist) * e.speed * dt;
      e.mesh.position.y = Math.sin(e.bob) * 0.08;
      e.mesh.rotation.y = Math.atan2(dx, dz);

      e.mesh.traverse(o => {
        if (o.isMesh && o.material && o.material.emissive) {
          o.material.emissive.setHex(e.mesh.userData.hitFlash > 0 ? 0x662222 : 0x000000);
        }
      });

      if (dist < 1.9 && e.hitCooldown <= 0) {
        this.player.hp = Math.max(0, this.player.hp - 10);
        e.hitCooldown = 0.8;
        this.damageFlash = 0.28;
        this.emitState();
        if (this.player.hp <= 0) {
          this.player.dead = true;
          this.message = "YOU FELL // PRESS R TO RISE AGAIN";
          this.messageT = 999;
          this.onLog("Nazarrik fell. Press R to resurrect.");
        }
      }
    }

    if (alive === 0 && !this.player.dead) {
      this.wave += 1;
      this.player.hp = Math.min(100, this.player.hp + 15);
      this.spawnWave();
      this.emitState();
    }

    // Random exposure outside center range: as you walk outside the designed domain
    // border, randoms are pulled from the library and spawn around you.
    const CENTER = 120;
    const p = this.player;
    const d = Math.hypot(p.x, p.z);
    if (d > CENTER && this.enemies.length < 8 + Math.floor(d / 200)) {
      if (!this._procEnemyT) this._procEnemyT = 0;
      this._procEnemyT -= dt;
      if (this._procEnemyT <= 0) {
        this._procEnemyT = 1.2 + Math.random() * 1.8;
        const a = Math.random() * Math.PI * 2;
        const r = 14 + Math.random() * 40;
        const x = p.x + Math.cos(a) * r;
        const z = p.z + Math.sin(a) * r;
        const mesh = this._buildDemonMesh();
        mesh.position.set(x, 0, z);
        this.scene.add(mesh);
        const enemy = { mesh, hp: 3 + Math.floor(this.wave/3), speed: 3.0 + Math.random()*1.5 + d*0.002, hitCooldown:0, bob:Math.random()*Math.PI*2, alive:true, procedural:true };
        this.enemies.push(enemy); this.enemyMeshes.push(enemy);
      }
    }
  }

  _updateNazarrik(dt) {
    if (!this.nazarrik) return;
    const t = performance.now() * 0.001;
    if (!this._nazAI) this._nazAI = { angle: 0, radius: 18, targetRadius: 18, next: 0, mode: "patrol" };
    const ai = this._nazAI;
    ai.next -= dt;
    if (ai.next <= 0) {
      ai.next = 2.5 + Math.random() * 3.5;
      ai.targetRadius = 10 + Math.random() * 35;
      ai.mode = Math.random() < 0.25 ? "throne" : "patrol";
      if (ai.mode === "throne") this.onLog("Nazarrik returns to the throne axis.");
    }
    ai.radius += (ai.targetRadius - ai.radius) * Math.min(1, dt * 0.5);
    ai.angle += dt * 0.18;
    const tx = ai.mode === "throne" ? 0 : Math.cos(ai.angle) * ai.radius;
    const tz = ai.mode === "throne" ? -1.2 : Math.sin(ai.angle) * ai.radius;
    this.nazarrik.position.x += (tx - this.nazarrik.position.x) * Math.min(1, dt * 0.8);
    this.nazarrik.position.z += (tz - this.nazarrik.position.z) * Math.min(1, dt * 0.8);
    this.nazarrik.position.y = 3.2 + Math.sin(t * 1.4) * 0.08;
    const dx = this.player.x - this.nazarrik.position.x;
    const dz = this.player.z - this.nazarrik.position.z;
    this.nazarrik.rotation.y = Math.atan2(dx, dz);
    if (this.nazarrik.userData.aura1) { this.nazarrik.userData.aura1.rotation.z = t * 0.8; this.nazarrik.userData.aura1.material.opacity = 0.25 + (Math.sin(t*2)*0.08); }
    if (this.nazarrik.userData.aura2) { this.nazarrik.userData.aura2.rotation.z = -t * 1.1; }
    if (this.nazarrikSword) { this.nazarrikSword.rotation.x = -0.35 + Math.sin(t*1.2)*0.05; }
  }

  _updateLidar(dt) {
    // POV lidar sensor: raycasts from camera in a forward cone, detects structures
    // outside the dark domain border and reveals them so the player can see.
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const origin = new THREE.Vector3();
    cam.getWorldPosition(origin);
    origin.y += 0.2;

    this.lidarScan = (this.lidarScan || 0) + dt;
    const sweep = (Math.sin(this.lidarScan * 6) * 0.5 + 0.5); // 0..1 sweep
    const fovHalf = 0.35; // radians
    const rays = 9;
    const maxDist = 220;
    const hitObjects = new Set();

    for (let i = 0; i < rays; i++) {
      const t = (i / (rays - 1)) * 2 - 1; // -1..1
      const angle = t * fovHalf * sweep; // sweep across FOV
      const rayDir = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
      this.lidarRay.set(origin, rayDir);
      this.lidarRay.far = maxDist;
      const hits = this.lidarRay.intersectObjects(this.scene.children, true);
      if (hits.length > 0) {
        const h = hits[0];
        let obj = h.object;
        while (obj && obj.parent && !obj.userData.isLidarRoot) obj = obj.parent;
        if (obj && obj.isMesh) {
          hitObjects.add(obj);
          this.lidarRevealed.add(obj);
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach(m => { if (m.emissive) m.emissive.setHex(0x4a3a2a); });
            else if (obj.material.emissive) obj.material.emissive.setHex(0x4a3a2a);
          }
        }
      }
    }

    // Dim previously revealed objects that are no longer in sweep (lingering glow)
    this.lidarRevealed.forEach(obj => {
      if (!hitObjects.has(obj) && obj.material) {
        const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (m && m.emissive) m.emissive.setHex(0x000000);
      }
    });
  }

  _updatePointerMap(dt) {
    // Pointer/cursor trigger mapping: raycast from center of screen (crosshair)
    // forward, record what the player is looking at, store for browser to use.
    if (!this.camera) return;
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const origin = new THREE.Vector3();
    cam.getWorldPosition(origin);
    origin.y += 0.2;

    this._pointerRay = this._pointerRay || new THREE.Raycaster();
    this._pointerRay.set(origin, dir);
    this._pointerRay.far = 260;
    const hits = this._pointerRay.intersectObjects(this.scene.children, true);
    if (hits.length > 0) {
      const h = hits[0];
      let obj = h.object;
      while (obj && obj.parent && obj.parent !== this.scene) obj = obj.parent;
      const key = obj.name || `obj-${obj.id}`;
      const pos = h.point;
      const already = this._pointerMap.get(key);
      const record = {
        key,
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
        z: Number(pos.z.toFixed(2)),
        region: obj.userData.region || "procedural",
        objectId: obj.id,
        lastLook: performance.now(),
        count: already ? already.count + 1 : 1
      };
      this._pointerMap.set(key, record);
      if (obj.material) {
        const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (m && m.emissive) m.emissive.setHex(0x2a1a1a);
      }
    }

    this._pointerSyncT = (this._pointerSyncT || 0) + dt;
    if (this._pointerSyncT >= 2.0) {
      this._savePointerMap();
      this._pointerSyncT = 0;
    }
  }

  _savePointerMap() {
    try {
      const data = Array.from(this._pointerMap.values());
      localStorage.setItem(this._pointerKey, JSON.stringify({ updatedAt: Date.now(), points: data }));
    } catch (e) { /* storage unavailable, ignore */ }
  }

  _loadPointerMap() {
    try {
      const raw = localStorage.getItem(this._pointerKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.points)) {
        for (const p of parsed.points) this._pointerMap.set(p.key, p);
      }
    } catch (e) { /* ignore */ }
  }

  manualScan() {
    // Manual area reveal: player clicks SCAN to pulse a wide detection around them,
    // lighting up structures outside the void border so they can see what's there.
    if (this.scanCd > 0 || this.player.dead) return;
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const origin = new THREE.Vector3();
    cam.getWorldPosition(origin);
    origin.y += 0.6;

    this.scanCd = 6.0;      // 6s cooldown between manual scans
    this.scanPulse = 1.0;   // pulse visual lasts 1s
    const radius = 120;     // wide reveal radius
    const hits = [];
    this.scene.traverse((o) => {
      if (!o.isMesh || o.userData.isTpMarker) return;
      const d = o.position.distanceTo(origin);
      if (d <= radius) hits.push({ obj: o, dist: d });
    });
    // Sort nearest first, reveal up to 40 objects per scan
    hits.sort((a, b) => a.dist - b.dist);
    let revealed = 0;
    for (const h of hits) {
      if (revealed >= 40) break;
      const o = h.obj;
      this.lidarRevealed.add(o);
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(m => { if (m.emissive) m.emissive.setHex(0x4a3a2a); });
        else if (o.material.emissive) o.material.emissive.setHex(0x4a3a2a);
      }
      // Record in pointer map too
      const key = o.name || `obj-${o.id}`;
      const already = this._pointerMap.get(key);
      this._pointerMap.set(key, {
        key, x: Number(o.position.x.toFixed(2)), y: Number(o.position.y.toFixed(2)),
        z: Number(o.position.z.toFixed(2)), region: o.userData.region || "procedural",
        objectId: o.id, lastLook: performance.now(), count: already ? already.count + 1 : 1
      });
      revealed++;
    }
    this._savePointerMap();
    const p = this.player;
    const d = Math.hypot(p.x, p.z);
    this.scanComfort = d > 120 ? 0.2 : 0.8; // comfort higher inside designed domain
    this.onLog(`Manual scan // revealed ${revealed} objects within ${radius}m. Comfort ${(this.scanComfort*100).toFixed(0)}%.`);
    this.emitState();
  }

  _updateScanComfort(dt) {
    // Comfort zone: inside the designed domain (120 radius) is comfortable; outside = void.
    const p = this.player;
    const d = Math.hypot(p.x, p.z);
    const target = d > 120 ? 0.15 : 0.85;
    this.scanComfort += (target - this.scanComfort) * Math.min(1, dt * 0.5);
    // Update UI comfort text color
    const el = (id) => document.getElementById(id);
    const cv = el("comfortValue");
    const cc = el("scanComfort");
    if (cv) cv.textContent = (this.scanComfort * 100).toFixed(0) + "%";
    if (cc) cc.className = "scan-comfort" + (this.scanComfort > 0.5 ? " safe" : " void");
    const st = el("scanStatus");
    if (st) st.textContent = this.scanCd > 0 ? `Scan cooldown ${Math.ceil(this.scanCd)}s` : `Ready — comfort ${(this.scanComfort*100).toFixed(0)}%`;
    // Fade emissive on revealed objects over time so they return to dark when out of view
    const fade = dt * 0.3;
    this.lidarRevealed.forEach(o => {
      if (!o || !o.material) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.emissive && m.emissive.getHex() > 0) {
        const cur = m.emissive.getHex();
        const next = Math.max(0, cur - Math.floor(fade * 400000));
        m.emissive.setHex(next);
      }
    });
  }

  // ---- Script system (pastebin / custom vortex assets) ----
  loadScript(code, source) {
    this._scriptCode = code;
    this._scriptSource = source || "inline";
    this.onLog(`Script loaded from ${this._scriptSource} (${code.length} chars).`);
  }

  runScript() {
    if (!this._scriptCode) { this.onLog("No script loaded."); return; }
    try {
      const ctx = {
        player: this.player,
        scene: this.scene,
        world: this,
        THREE,
        spawnBase: (name) => this.saveBase(name),
        tpToBase: (lat, lng) => this.teleportToBase(lat, lng),
        log: (m) => this.onLog(String(m)),
      };
      // Sandboxed-ish execution of user script
      new Function("ctx", this._scriptCode)(ctx);
      this.onLog("Vortex script executed.");
    } catch (e) {
      this.onLog(`Script error: ${e.message}`);
    }
  }

  // ---- Player base system ----
  _loadBases() {
    try {
      const raw = localStorage.getItem(this._baseKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed)) this.bases = parsed;
    } catch (e) { /* ignore */ }
  }

  _saveBases() {
    try {
      localStorage.setItem(this._baseKey, JSON.stringify(this.bases));
    } catch (e) { /* ignore */ }
  }

  saveBase(name) {
    const p = this.player;
    const base = {
      name: name || `Base ${this.bases.length + 1}`,
      x: p.x, y: p.y, z: p.z,
      yaw: p.yaw,
      lat: Number(p.x.toFixed(2)),
      lng: Number(p.z.toFixed(2)),
      region: this.scanComfort > 0.5 ? "domain" : "void",
      createdAt: Date.now(),
    };
    this.bases.push(base);
    this._saveBases();
    return base;
  }

  getBases() {
    return this.bases;
  }

  teleportToBase(lat, lng) {
    const base = this.bases.find(b => b.lat === lat && b.lng === lng);
    if (!base) return false;
    this.player.x = base.x;
    this.player.y = base.y;
    this.player.z = base.z;
    this.player.yaw = base.yaw;
    this._tpCd = 0.5;
    this.flash = 0.4;
    this.scanComfort = base.region === "domain" ? 0.85 : 0.15;
    this._spawnTeleportEffect(new THREE.Vector3(base.x, base.y, base.z));
    this.onLog(`TP latched to base "${base.name}" at ${base.lat},${base.lng}.`);
    this.emitState();
    return true;
  }

  teleportToCoords(x, z) {
    this.player.x = x;
    this.player.z = z;
    this.player.y = 2.4;
    this._tpCd = 0.5;
    this.flash = 0.4;
    this.scanComfort = Math.hypot(x, z) > 120 ? 0.15 : 0.85;
    this._spawnTeleportEffect(new THREE.Vector3(x, this.player.y, z));
    this.onLog(`TP // moved to ${x.toFixed(0)}, ${z.toFixed(0)}.`);
    this.emitState();
    return true;
  }

  // ---- Minimap ----
  _initMiniMap() {
    const canvas = document.getElementById("miniMap");
    if (!canvas) return;
    this._miniMapCanvas = canvas;
    this._miniMapCtx = canvas.getContext("2d");
  }

  _renderMiniMap() {
    if (!this._miniMapCtx) return;
    const ctx = this._miniMapCtx;
    const c = this._miniMapCanvas;
    const cx = c.width / 2;
    const cy = c.height / 2;
    const scale = 0.6; // meters per pixel

    ctx.clearRect(0, 0, c.width, c.height);
    // Border
    ctx.strokeStyle = "#5a3a34";
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#0a0707";
    ctx.fillRect(0, 0, c.width, c.height);

    // Player position (center of minimap)
    const px = cx + (this.player.x * scale);
    const py = cy + (this.player.z * scale);

    // Draw bases as dots
    ctx.fillStyle = "#7fda8a";
    for (const b of this.bases) {
      const bx = cx + (b.x * scale);
      const by = cy + (b.z * scale);
      if (bx >= 0 && bx <= c.width && by >= 0 && by <= c.height) {
        ctx.beginPath(); ctx.arc(bx, by, 3, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Draw player as arrow
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(this.player.yaw - Math.PI / 2);
    ctx.fillStyle = "#ff4a3a";
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4, 4); ctx.lineTo(2, 2); ctx.lineTo(-2, 2); ctx.lineTo(-4, 4);
    ctx.fill();
    ctx.restore();

    // Range ring (comfort zone edge = 120m)
    const ringR = 120 * scale;
    ctx.strokeStyle = this.scanComfort > 0.5 ? "#7fda8a" : "#d94a3a";
    ctx.strokeStyle = this.scanComfort > 0.5 ? "#7fda8a" : "#d94a3a";
    ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;

    // Label
    ctx.fillStyle = "#d8b26a";
    ctx.font = "10px 'IBM Plex Mono', monospace";
    ctx.fillText("OVERLORD MAP", 4, 14);
    ctx.fillText(`(${this.player.x.toFixed(0)},${this.player.z.toFixed(0)})`, 4, 28);
  }

  _updateEffects(dt) {
    this.effects = this.effects.filter((fx) => {
      fx.userData.life -= dt;
      const p = Math.max(0, fx.userData.life / fx.userData.maxLife);
      fx.material.opacity = p;
      fx.scale.multiplyScalar(1 + dt * 2.5);
      if (fx.userData.life <= 0) { this.scene.remove(fx); fx.geometry?.dispose?.(); fx.material?.dispose?.(); return false; }
      return true;
    });
  }

  render() {
    this._resize();
    this.renderer.render(this.scene, this.camera);
    this._renderMiniMap();
    if (this.flash > 0) this.renderer.domElement.style.filter = "brightness(1.35) saturate(0.8)";
    else if (this.damageFlash > 0) this.renderer.domElement.style.filter = "brightness(0.8) sepia(0.6) hue-rotate(-20deg)";
    else this.renderer.domElement.style.filter = "none";
  }

  emitState() {
    this.onState({ hp: this.player.hp, wave: this.wave, dead: this.player.dead });
  }
}
