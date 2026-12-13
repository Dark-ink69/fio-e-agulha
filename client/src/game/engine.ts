// Motor de "Fio e Agulha" — metroidvania 2D original em canvas.
// Física, combate de agulha (com quique/pogo), dash de seda, escalar
// parede, seda para curar/lançar, inimigos com padrões próprios, chefe
// com fases, bancos que salvam e mapa que abre ao explorar.

import {
BENCHES,
BOSS,
CHARMS,
ENEMIES,
MERCHANT,
PICKUPS,
PLATFORMS,
SIGNS,
START,
WORLD,
ZONES,
type EnemyKind,
type Plat,
type Zone,
} from "./world";
import { GameAudio } from "./audio";

export interface SaveData {
  bench: string;
  buttons: number;
  maxMasks: number;
  abilities: string[];
  charmsOwned: string[];
  charmsEquipped: string[];
  pickups: string[];
  explored: string[];
  benchesFound: string[];
  bossDefeated: boolean;
  deaths: number;
  playSeconds: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  down: boolean;
  up: boolean;
  jump: boolean;
  attack: boolean;
  dash: boolean;
  silk: boolean;
}

export interface HudState {
  masks: number;
  maxMasks: number;
  silk: number;
  silkMax: number;
  buttons: number;
  hasDash: boolean;
  hasWall: boolean;
}

export interface EngineCallbacks {
  onHud: (hud: HudState) => void;
  onArea: (zone: Zone) => void;
  onToast: (title: string, text: string) => void;
  onSign: (text: string) => void;
  onInteract: (label: string | null) => void;
  onBoss: (name: string | null, frac: number) => void;
  onDeath: () => void;
  onRespawn: () => void;
  onShop: () => void;
  onSave: (save: SaveData) => void;
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  grounded: boolean;
  hitWall: number; // -1 esquerda, 1 direita, 0 nenhum
}

interface Enemy extends Body {
  id: number;
  kind: EnemyKind;
  hp: number;
  maxHp: number;
  dir: number;
  state: string;
  t: number;
  homeX: number;
  homeY: number;
  minX: number;
  maxX: number;
  flash: number;
  dead: boolean;
  seed: number;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  friendly: boolean;
  dmg: number;
  r: number;
  kind: "spit" | "spear" | "rain";
  life: number;
  warn?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  grav: number;
}

interface Floater {
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  t: number;
}

const GRAV = 2150;
const MOVE = 345;
const JUMP_V = 895;
const SILK_COST = 33;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function hexLerp(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(lerp(v, pb[i] ?? v, t)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
const overlap = (
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number,
) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

export function freshSave(): SaveData {
  return {
    bench: "margem",
    buttons: 0,
    maxMasks: 5,
    abilities: [],
    charmsOwned: [],
    charmsEquipped: [],
    pickups: [],
    explored: [],
    benchesFound: ["margem"],
    bossDefeated: false,
    deaths: 0,
    playSeconds: 0,
  };
}

export class Engine {
  input: InputState = {
    left: false, right: false, down: false, up: false,
    jump: false, attack: false, dash: false, silk: false,
  };
  audio = new GameAudio();
  mode: "title" | "play" = "title";
  paused = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: EngineCallbacks;
  private raf = 0;
  private lastTs = 0;
  private time = 0;
  private viewW = 960;
  private viewH = 540;
  private scale = 1;

  // progresso
  private save: SaveData = freshSave();
  private abilities = new Set<string>();
  private pickupsTaken = new Set<string>();
  private explored = new Set<string>();

  // jogador
  private p: Body & {
    face: number; coyote: number; jumpBuf: number; attackT: number; attackCd: number;
    attackDir: string; swingHits: Set<number>; dashT: number; dashCd: number;
    airDash: boolean; iframes: number; healT: number; silkPressT: number;
    silkConsumed: boolean; wallDir: number; sitT: number; runPhase: number;
  } = {
    x: START.x, y: START.y - 54, vx: 0, vy: 0, w: 28, h: 54, grounded: false, hitWall: 0,
    face: 1, coyote: 0, jumpBuf: 0, attackT: 0, attackCd: 0, attackDir: "side",
    swingHits: new Set(), dashT: 0, dashCd: 0, airDash: true, iframes: 0,
    healT: 0, silkPressT: -1, silkConsumed: false, wallDir: 0, sitT: 0, runPhase: 0,
  };
  private masks = 5;
  private silk = 0;
  private lastSafe = { x: START.x, y: START.y - 54 };
  private safeTimer = 0;
  private deadT = 0;
  private cocoon: { x: number; y: number; buttons: number } | null = null;

  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private breakableHp = new Map<string, number>();

  private boss: (Body & {
    hp: number; maxHp: number; state: string; t: number; dir: number;
    flash: number; phase: number; summoned: number;
  }) | null = null;
  private bossActive = false;

  private cam = { x: START.x, y: START.y - 200, shake: 0 };
  private zone: Zone = ZONES[0] ?? ({} as Zone);
  private skyMix = 0;
  private prevZone: Zone = this.zone;
  private interactLabel: string | null = null;
  private interactAction: (() => void) | null = null;
  private prevInput: InputState = { ...this.input };
  private hudCache = "";
  private saveTimer = 0;
  private hitstop = 0;
  private dmgFlash = 0;

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d indisponível");
    this.ctx = ctx;
    this.cb = cb;
    this.resetEnemies();
  }

  // ---------- ciclo de vida ----------
  attach() {
    this.resize();
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      this.raf = requestAnimationFrame(loop);
      let dt = Math.min(0.033, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (this.hitstop > 0) {
        this.hitstop -= dt;
        dt *= 0.12;
      }
      const workStart = performance.now();
      if (!this.paused) {
        this.time += dt;
        if (this.mode === "play") this.update(dt);
        else this.updateTitle(dt);
      }
      this.render();
      this.adaptQuality(performance.now() - workStart);
    };
    this.raf = requestAnimationFrame(loop);
  }

  detach() {
    cancelAnimationFrame(this.raf);
  }

  // Qualidade adaptativa: se atualizar+desenhar demora demais (celular
  // fraco), reduz a resolução interna do canvas em degraus até ficar
  // jogável; se sobra fôlego, volta a subir. Evita o "travou" em
  // aparelho modesto sem piorar quem tem aparelho forte.
  private quality = 1;
  private workAcc = 0;
  private workFrames = 0;
  private adaptQuality(workMs: number) {
    this.workAcc += workMs;
    this.workFrames += 1;
    if (this.workFrames < 75) return;
    const avg = this.workAcc / this.workFrames;
    this.workAcc = 0;
    this.workFrames = 0;
    if (avg > 13 && this.quality > 0.55) {
      this.quality = Math.max(0.55, this.quality - 0.18);
      this.resize(true);
    } else if (avg < 5 && this.quality < 1) {
      this.quality = Math.min(1, this.quality + 0.12);
      this.resize(true);
    }
  }

  resize(force = false) {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth ?? window.innerWidth;
    const h = parent?.clientHeight ?? window.innerHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25) * this.quality;
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    // Realocar o canvas (mudar width/height) limpa e custa caro: só faz
    // quando o tamanho muda de verdade, não a cada aviso de resize.
    if (!force && pxW === this.canvas.width && pxH === this.canvas.height && w === this.viewW && h === this.viewH) {
      return;
    }
    this.canvas.width = pxW;
    this.canvas.height = pxH;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.viewW = w;
    this.viewH = h;
    this.scale = clamp(h / 640, 0.42, 1.35) * dpr;
    this.dpr = dpr;
    this.vignette = null;
    this.skyGrad = null;
  }
  private dpr = 1;
  private vignette: HTMLCanvasElement | null = null;
  private skyGrad: CanvasGradient | null = null;
  private skyGradKey = "";

  loadSave(save: SaveData) {
    this.save = { ...freshSave(), ...save };
    this.abilities = new Set(this.save.abilities);
    this.pickupsTaken = new Set(this.save.pickups);
    this.explored = new Set(this.save.explored);
    this.masks = this.save.maxMasks;
    this.silk = 0;
    this.cocoon = null;
    this.boss = null;
    this.bossActive = false;
    const bench = BENCHES.find((b) => b.id === this.save.bench) ?? BENCHES[0];
    if (bench) {
      this.p.x = bench.x;
      this.p.y = bench.y - this.p.h;
    }
    this.p.vx = 0;
    this.p.vy = 0;
    this.lastSafe = { x: this.p.x, y: this.p.y };
    this.cam.x = this.p.x;
    this.cam.y = this.p.y;
    this.zone = this.zoneAt(this.p.x);
    this.prevZone = this.zone;
    this.resetEnemies();
    this.pushHud(true);
    this.cb.onBoss(null, 0);
  }

  startPlay(save: SaveData | null) {
    this.loadSave(save ?? freshSave());
    this.mode = "play";
    this.paused = false;
    this.cb.onArea(this.zone);
    this.emitSave();
  }

  toTitle() {
    this.mode = "title";
    this.paused = false;
    this.loadSave(this.save);
    this.p.x = START.x + 140;
    this.p.y = START.y - this.p.h;
    this.p.face = 1;
  }

  getSaveData(): SaveData {
    return {
      ...this.save,
      abilities: [...this.abilities],
      pickups: [...this.pickupsTaken],
      explored: [...this.explored],
      playSeconds: Math.floor(this.save.playSeconds),
    };
  }

  private emitSave() {
    this.cb.onSave(this.getSaveData());
  }

  // ---------- derivados ----------
  private get silkMax() {
    let max = 100;
    if (this.pickupsTaken.has("shop-spool")) max += 25;
    if (this.save.charmsEquipped.includes("carretel-fundo")) max += 50;
    return max;
  }
  private get needleDmg() {
    return this.save.charmsEquipped.includes("agulha-afiada") ? 2 : 1;
  }
  private zoneAt(x: number): Zone {
    return ZONES.find((z) => x >= z.x0 && x < z.x1) ?? ZONES[ZONES.length - 1] ?? this.zone;
  }

  private pushHud(force = false) {
    const hud: HudState = {
      masks: this.masks,
      maxMasks: this.save.maxMasks,
      silk: Math.floor(this.silk),
      silkMax: this.silkMax,
      buttons: this.save.buttons,
      hasDash: this.abilities.has("dash"),
      hasWall: this.abilities.has("wall"),
    };
    const key = JSON.stringify(hud);
    if (force || key !== this.hudCache) {
      this.hudCache = key;
      this.cb.onHud(hud);
    }
  }

  // ---------- mundo / colisão ----------
  private solids(): Plat[] {
    return PLATFORMS.filter((pl) => {
      if (pl.kind === "thorn" || pl.kind === "ember") return false;
      if (pl.kind === "breakable") return !this.pickupsTaken.has(pl.id ?? "");
      if (pl.kind === "gate") return this.bossActive;
      return true;
    });
  }

  private moveBody(b: Body, dt: number) {
    const solids = this.solids();
    // X
    b.x += b.vx * dt;
    b.hitWall = 0;
    for (const pl of solids) {
      if (overlap(b.x, b.y, b.w, b.h, pl.x, pl.y, pl.w, pl.h)) {
        if (b.vx > 0) {
          b.x = pl.x - b.w;
          b.hitWall = 1;
        } else if (b.vx < 0) {
          b.x = pl.x + pl.w;
          b.hitWall = -1;
        } else {
          // empurrado para dentro (ex.: portão fechou): sai pelo lado mais perto
          const left = b.x + b.w - pl.x;
          const right = pl.x + pl.w - b.x;
          if (left < right) {
            b.x = pl.x - b.w;
            b.hitWall = 1;
          } else {
            b.x = pl.x + pl.w;
            b.hitWall = -1;
          }
        }
        b.vx = 0;
      }
    }
    // Y
    b.y += b.vy * dt;
    b.grounded = false;
    for (const pl of solids) {
      if (overlap(b.x, b.y, b.w, b.h, pl.x, pl.y, pl.w, pl.h)) {
        if (b.vy > 0) {
          b.y = pl.y - b.h;
          b.grounded = true;
        } else if (b.vy < 0) {
          b.y = pl.y + pl.h;
        } else if (b.y + b.h - pl.y < pl.y + pl.h - b.y) {
          b.y = pl.y - b.h;
          b.grounded = true;
        } else {
          b.y = pl.y + pl.h;
        }
        b.vy = 0;
      }
    }
    b.x = clamp(b.x, -180, WORLD.w - b.w);
  }

  private hazardAt(x: number, y: number, w: number, h: number): Plat | null {
    for (const pl of PLATFORMS) {
      if ((pl.kind === "thorn" || pl.kind === "ember") && overlap(x, y, w, h, pl.x, pl.y + 8, pl.w, pl.h)) {
        return pl;
      }
    }
    return null;
  }

  private resetEnemies() {
    const stats: Record<EnemyKind, { hp: number; w: number; h: number }> = {
      rastejador: { hp: 3, w: 52, h: 30 },
      vespa: { hp: 2, w: 40, h: 36 },
      cuspidor: { hp: 3, w: 44, h: 62 },
      saltador: { hp: 3, w: 42, h: 40 },
      sentinela: { hp: 11, w: 58, h: 86 },
    };
    this.enemies = ENEMIES.map((s, i) => {
      const st = stats[s.kind];
      return {
        id: i, kind: s.kind,
        x: s.x - st.w / 2, y: s.y - st.h, vx: 0, vy: 0, w: st.w, h: st.h,
        grounded: false, hitWall: 0,
        hp: st.hp, maxHp: st.hp, dir: i % 2 === 0 ? 1 : -1,
        state: "idle", t: hash(i * 7) * 2,
        homeX: s.x, homeY: s.y - st.h / 2,
        minX: s.minX ?? s.x - 120, maxX: s.maxX ?? s.x + 120,
        flash: 0, dead: false, seed: i * 13.7,
      };
    });
    this.projectiles = this.projectiles.filter((pr) => pr.friendly);
    this.breakableHp.clear();
  }

  // ---------- partículas / efeitos ----------
  private burst(x: number, y: number, n: number, color: string, speed = 220, size = 4, grav = 500) {
    for (let i = 0; i < n && this.particles.length < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
        life: 0, maxLife: 0.35 + Math.random() * 0.5,
        size: size * (0.5 + Math.random()), color, grav,
      });
    }
  }

  private addButtons(n: number, x: number, y: number) {
    const per = Math.max(1, Math.round(n / 5));
    let left = n;
    while (left > 0) {
      const v = Math.min(per, left);
      left -= v;
      this.floaters.push({
        x, y, vx: (Math.random() - 0.5) * 260, vy: -180 - Math.random() * 160,
        value: v, t: 0,
      });
    }
  }

  // ---------- atualização ----------
  private pressed(key: keyof InputState) {
    return this.input[key] && !this.prevInput[key];
  }
  private released(key: keyof InputState) {
    return !this.input[key] && this.prevInput[key];
  }

  private updateTitle(dt: number) {
    this.cam.x = START.x + 260 + Math.sin(this.time * 0.14) * 190;
    this.cam.y = START.y - 260 + Math.sin(this.time * 0.09) * 40;
    this.updateParticles(dt);
    if (Math.random() < dt * 6) {
      this.particles.push({
        x: this.cam.x + (Math.random() - 0.5) * 1300,
        y: this.cam.y + (Math.random() - 0.5) * 700,
        vx: 14, vy: 22, life: 0, maxLife: 3.5, size: 2.4,
        color: "rgba(236,229,211,0.5)", grav: -6,
      });
    }
  }

  private update(dt: number) {
    this.save.playSeconds += dt;
    this.saveTimer += dt;
    if (this.saveTimer > 25) {
      this.saveTimer = 0;
      this.emitSave();
    }
    const p = this.p;

    if (this.deadT > 0) {
      this.deadT -= dt;
      this.updateParticles(dt);
      if (this.deadT <= 0) this.respawn();
      this.prevInput = { ...this.input };
      return;
    }

    // timers
    p.coyote -= dt;
    p.jumpBuf -= dt;
    p.attackCd -= dt;
    p.dashCd -= dt;
    p.iframes -= dt;
    p.sitT -= dt;
    if (p.attackT > 0) p.attackT -= dt;
    this.dmgFlash = Math.max(0, this.dmgFlash - dt * 2.2);

    const moveDir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const healing = p.healT > 0;

    // --- dash ---
    if (this.pressed("dash") && this.abilities.has("dash") && p.dashCd <= 0 && !healing) {
      if (p.grounded || p.airDash) {
        const manto = this.save.charmsEquipped.includes("manto-leve");
        p.dashT = manto ? 0.21 : 0.16;
        p.dashCd = manto ? 0.32 : 0.62;
        if (!p.grounded) p.airDash = false;
        p.face = moveDir !== 0 ? moveDir : p.face;
        this.audio.dash();
      }
    }

    // --- movimento horizontal ---
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.face * 850;
      p.vy = 0;
      this.particles.push({
        x: p.x + p.w / 2 - p.face * 16, y: p.y + p.h / 2 + (Math.random() - 0.5) * 30,
        vx: -p.face * 60, vy: 0, life: 0, maxLife: 0.32, size: 5,
        color: "rgba(198,47,69,0.55)", grav: 0,
      });
    } else if (healing) {
      p.vx = 0;
    } else {
      const target = moveDir * MOVE;
      const accel = p.grounded ? 2600 : 1900;
      p.vx += clamp(target - p.vx, -accel * dt, accel * dt);
      if (moveDir !== 0) p.face = moveDir;
    }
    if (p.grounded && Math.abs(p.vx) > 30) p.runPhase += dt * Math.abs(p.vx) * 0.045;

    // --- parede (escalar) ---
    const touchingWall = !p.grounded && p.hitWall !== 0 && moveDir === p.hitWall;
    p.wallDir = touchingWall && this.abilities.has("wall") ? p.hitWall : 0;

    // --- pulo ---
    if (this.pressed("jump")) p.jumpBuf = 0.12;
    if (p.jumpBuf > 0 && !healing) {
      if (p.grounded || p.coyote > 0) {
        p.vy = -JUMP_V;
        p.jumpBuf = 0;
        p.coyote = 0;
        this.audio.jump();
        this.burst(p.x + p.w / 2, p.y + p.h, 6, "rgba(236,229,211,0.6)", 120, 3, 300);
      } else if (p.wallDir !== 0) {
        p.vy = -JUMP_V * 0.94;
        p.vx = -p.wallDir * 360;
        p.face = -p.wallDir;
        p.jumpBuf = 0;
        this.audio.jump();
      }
    }
    if (this.released("jump") && p.vy < -330) p.vy = -330;

    // --- gravidade ---
    if (p.dashT <= 0) {
      p.vy += GRAV * dt;
      const maxFall = p.wallDir !== 0 && p.vy > 0 ? 150 : 1050;
      p.vy = Math.min(p.vy, maxFall);
      if (p.wallDir !== 0 && p.vy > 40 && Math.random() < dt * 22) {
        this.particles.push({
          x: p.x + (p.wallDir > 0 ? p.w : 0), y: p.y + 20,
          vx: -p.wallDir * 30, vy: 60, life: 0, maxLife: 0.4, size: 2.6,
          color: "rgba(236,229,211,0.7)", grav: 200,
        });
      }
    }

    const wasGrounded = p.grounded;
    this.moveBody(p, dt);
    if (p.grounded) {
      p.coyote = 0.11;
      p.airDash = true;
      if (!wasGrounded && p.vy >= 0) {
        this.burst(p.x + p.w / 2, p.y + p.h, 5, "rgba(236,229,211,0.45)", 110, 3, 320);
      }
      this.safeTimer += dt;
      if (this.safeTimer > 0.45 && !this.hazardAt(p.x - 6, p.y, p.w + 12, p.h)) {
        this.lastSafe = { x: p.x, y: p.y };
        this.safeTimer = 0;
      }
    }

    // --- ataque ---
    if (this.pressed("attack") && p.attackCd <= 0 && !healing) {
      p.attackT = 0.2;
      p.attackCd = 0.34;
      p.swingHits.clear();
      p.attackDir = !p.grounded && this.input.down ? "down" : this.input.up ? "up" : "side";
      this.audio.swing();
    }
    if (p.attackT > 0.06) this.resolveSwing();

    // --- seda: toque = lança, segurar no chão = curar ---
    if (this.pressed("silk")) {
      p.silkPressT = 0;
      p.silkConsumed = false;
    }
    if (this.input.silk && p.silkPressT >= 0) {
      p.silkPressT += dt;
      if (
        !p.silkConsumed && p.silkPressT > 0.26 && p.grounded &&
        this.silk >= SILK_COST && this.masks < this.save.maxMasks && p.healT <= 0
      ) {
        p.healT = 0.85;
        p.silkConsumed = true;
        this.audio.healTick();
      }
    }
    if (this.released("silk")) {
      if (!p.silkConsumed && p.silkPressT >= 0 && p.silkPressT <= 0.26 && this.silk >= SILK_COST && p.healT <= 0) {
        this.silk -= SILK_COST;
        this.projectiles.push({
          x: p.x + p.w / 2 + p.face * 30, y: p.y + 24,
          vx: p.face * 880, vy: 0, friendly: true, dmg: 2, r: 12,
          kind: "spear", life: 0.85,
        });
        p.vx -= p.face * 130;
        this.audio.spear();
      }
      p.silkPressT = -1;
    }
    if (p.healT > 0) {
      p.healT -= dt;
      const a = this.time * 14;
      this.particles.push({
        x: p.x + p.w / 2 + Math.cos(a) * 30, y: p.y + p.h - ((0.85 - p.healT) / 0.85) * p.h,
        vx: 0, vy: -40, life: 0, maxLife: 0.3, size: 3.4,
        color: "rgba(236,229,211,0.9)", grav: 0,
      });
      if (p.healT <= 0) {
        this.silk -= SILK_COST;
        this.masks = Math.min(this.save.maxMasks, this.masks + 1);
        this.burst(p.x + p.w / 2, p.y + p.h / 2, 16, "rgba(236,229,211,0.9)", 150, 3.4, -60);
        this.audio.pickup();
      }
    }

    // --- perigos ---
    const hazard = this.hazardAt(p.x + 4, p.y + 6, p.w - 8, p.h - 6);
    if (hazard && p.iframes <= 0) {
      this.damagePlayer(1, p.x + p.w / 2 < hazard.x + hazard.w / 2 ? -1 : 1, true);
    }
    if (p.y > WORLD.h + 200) {
      this.damagePlayer(1, 0, true);
    }

    // --- mundo ---
    this.updateEnemies(dt);
    this.updateBoss(dt);
    this.updateProjectiles(dt);
    this.updateFloaters(dt);
    this.updateParticles(dt);
    this.checkPickups();
    this.checkInteract();
    this.checkZoneAndMap();

    // câmera
    const lookX = p.x + p.w / 2 + p.face * 70;
    const lookY = p.y + p.h / 2 - 40;
    this.cam.x = lerp(this.cam.x, lookX, 1 - Math.pow(0.0015, dt));
    this.cam.y = lerp(this.cam.y, lookY, 1 - Math.pow(0.004, dt));
    this.cam.shake = Math.max(0, this.cam.shake - dt * 26);

    this.pushHud();
    this.prevInput = { ...this.input };
  }

  private swingBox() {
    const p = this.p;
    if (p.attackDir === "down") return { x: p.x - 8, y: p.y + p.h - 6, w: p.w + 16, h: 58 };
    if (p.attackDir === "up") return { x: p.x - 8, y: p.y - 56, w: p.w + 16, h: 58 };
    return {
      x: p.face > 0 ? p.x + p.w - 4 : p.x - 62,
      y: p.y - 6, w: 66, h: p.h + 12,
    };
  }

  private resolveSwing() {
    const box = this.swingBox();
    const p = this.p;
    let pogged = false;
    for (const e of this.enemies) {
      if (e.dead || p.swingHits.has(e.id)) continue;
      if (overlap(box.x, box.y, box.w, box.h, e.x, e.y, e.w, e.h)) {
        p.swingHits.add(e.id);
        this.hitEnemy(e, this.needleDmg, p.face);
        if (p.attackDir === "down") pogged = true;
      }
    }
    if (this.boss && this.bossActive && !p.swingHits.has(999)) {
      const b = this.boss;
      if (overlap(box.x, box.y, box.w, box.h, b.x, b.y, b.w, b.h)) {
        p.swingHits.add(999);
        this.hitBoss(this.needleDmg);
        if (p.attackDir === "down") pogged = true;
      }
    }
    // parede quebrável
    for (const pl of PLATFORMS) {
      if (pl.kind !== "breakable" || this.pickupsTaken.has(pl.id ?? "")) continue;
      if (overlap(box.x, box.y, box.w, box.h, pl.x, pl.y, pl.w, pl.h) && !p.swingHits.has(500)) {
        p.swingHits.add(500);
        const id = pl.id ?? "";
        const hp = (this.breakableHp.get(id) ?? 3) - 1;
        this.breakableHp.set(id, hp);
        this.cam.shake = Math.max(this.cam.shake, 4);
        this.burst(pl.x + pl.w / 2, pl.y + pl.h / 2, 10, "#8a94b8", 180, 4);
        this.audio.hit();
        if (hp <= 0) {
          this.pickupsTaken.add(id);
          this.audio.breakWall();
          this.burst(pl.x + pl.w / 2, pl.y + pl.h / 2, 34, "#aab4d4", 300, 5);
          this.cb.onToast("Parede oca", "Algo brilha lá dentro...");
          this.emitSave();
        }
        if (p.attackDir === "down") pogged = true;
      }
    }
    // quique em espinhos/brasas
    if (p.attackDir === "down" && !pogged) {
      const hz = this.hazardAt(box.x, box.y, box.w, box.h);
      if (hz) pogged = true;
    }
    if (pogged) {
      p.vy = -845;
      p.airDash = true;
      this.audio.pogo();
    }
  }

  private gainSilk(n: number) {
    this.silk = clamp(this.silk + n, 0, this.silkMax);
  }

  private hitEnemy(e: Enemy, dmg: number, dir: number) {
    e.hp -= dmg;
    e.flash = 0.14;
    this.gainSilk(12);
    this.audio.hit();
    this.hitstop = Math.max(this.hitstop, 0.035);
    this.burst(e.x + e.w / 2, e.y + e.h / 2, 8, "#ece5d3", 240, 3.6);
    if (e.kind !== "sentinela" && e.kind !== "cuspidor") {
      e.vx += dir * 260;
      if (e.kind === "vespa") e.vy -= 120;
    }
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      this.audio.enemyDie();
      this.burst(e.x + e.w / 2, e.y + e.h / 2, 26, "#c62f45", 300, 4.4);
      this.burst(e.x + e.w / 2, e.y + e.h / 2, 14, "#ece5d3", 200, 3.4);
      const loot: Record<EnemyKind, number> = {
        rastejador: 7, vespa: 6, cuspidor: 9, saltador: 9, sentinela: 24,
      };
      this.addButtons(loot[e.kind], e.x + e.w / 2, e.y + e.h / 2);
    }
  }

  private damagePlayer(dmg: number, dir: number, hazard = false) {
    const p = this.p;
    if (p.iframes > 0 || this.deadT > 0) return;
    if (p.dashT > 0 && !hazard) return;
    this.masks -= dmg;
    p.healT = 0;
    p.iframes = 1.15;
    this.dmgFlash = 1;
    this.cam.shake = Math.max(this.cam.shake, 7);
    this.audio.hurt();
    this.burst(p.x + p.w / 2, p.y + p.h / 2, 18, "#c62f45", 280, 4.2);
    if (this.masks <= 0) {
      this.die();
      return;
    }
    if (hazard) {
      p.x = this.lastSafe.x;
      p.y = this.lastSafe.y;
      p.vx = 0;
      p.vy = 0;
    } else {
      p.vx = dir * 330;
      p.vy = -360;
    }
    this.pushHud(true);
  }

  private die() {
    this.save.deaths += 1;
    this.deadT = 1.6;
    this.audio.death();
    this.burst(this.p.x + this.p.w / 2, this.p.y + this.p.h / 2, 46, "#ece5d3", 340, 4.6);
    this.burst(this.p.x + this.p.w / 2, this.p.y + this.p.h / 2, 30, "#c62f45", 260, 4);
    if (this.save.buttons > 0) {
      this.cocoon = {
        x: this.p.x + this.p.w / 2,
        y: this.p.y + this.p.h / 2,
        buttons: this.save.buttons,
      };
      this.save.buttons = 0;
    }
    if (this.bossActive) {
      this.bossActive = false;
      this.boss = null;
      this.cb.onBoss(null, 0);
    }
    this.cb.onDeath();
    this.emitSave();
    this.pushHud(true);
  }

  private respawn() {
    const bench = BENCHES.find((b) => b.id === this.save.bench) ?? BENCHES[0];
    if (bench) {
      this.p.x = bench.x;
      this.p.y = bench.y - this.p.h;
    }
    this.p.vx = 0;
    this.p.vy = 0;
    this.p.iframes = 1;
    this.masks = this.save.maxMasks;
    this.lastSafe = { x: this.p.x, y: this.p.y };
    this.cam.x = this.p.x;
    this.cam.y = this.p.y;
    this.resetEnemies();
    this.cb.onRespawn();
    this.pushHud(true);
  }

  // ---------- inimigos ----------
  private updateEnemies(dt: number) {
    const p = this.p;
    const pcx = p.x + p.w / 2;
    const pcy = p.y + p.h / 2;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const ecx = e.x + e.w / 2;
      const ecy = e.y + e.h / 2;
      if (Math.abs(ecx - pcx) > 1500 || Math.abs(ecy - pcy) > 1100) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.t += dt;
      const dx = pcx - ecx;
      const dy = pcy - ecy;
      const dist = Math.hypot(dx, dy);

      switch (e.kind) {
        case "rastejador": {
          e.vx = e.dir * 58;
          e.vy += GRAV * dt;
          this.moveBody(e, dt);
          if (e.x < e.minX) e.dir = 1;
          if (e.x + e.w > e.maxX) e.dir = -1;
          if (e.hitWall !== 0) e.dir = -e.hitWall;
          break;
        }
        case "vespa": {
          if (e.state === "idle") {
            const tx = e.homeX + Math.sin(this.time * 0.7 + e.seed) * 90;
            const ty = e.homeY + Math.sin(this.time * 2.1 + e.seed) * 26;
            e.vx = lerp(e.vx, (tx - ecx) * 2.4, dt * 3);
            e.vy = lerp(e.vy, (ty - ecy) * 2.4, dt * 3);
            e.dir = dx >= 0 ? 1 : -1;
            if (dist < 360 && e.t > 0.8) {
              e.state = "windup";
              e.t = 0;
            }
          } else if (e.state === "windup") {
            e.vx *= 0.86;
            e.vy = lerp(e.vy, -70, dt * 6);
            if (e.t > 0.42) {
              e.state = "dive";
              e.t = 0;
              const d = Math.max(1, dist);
              e.vx = (dx / d) * 520;
              e.vy = (dy / d) * 520;
            }
          } else if (e.state === "dive") {
            if (e.t > 0.55) {
              e.state = "return";
              e.t = 0;
            }
          } else {
            e.vx = lerp(e.vx, (e.homeX - ecx) * 2.2, dt * 2.4);
            e.vy = lerp(e.vy, (e.homeY - ecy) * 2.2, dt * 2.4);
            if (Math.hypot(e.homeX - ecx, e.homeY - ecy) < 46) {
              e.state = "idle";
              e.t = 0;
            }
          }
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          break;
        }
        case "cuspidor": {
          e.dir = dx >= 0 ? 1 : -1;
          if (dist < 560 && Math.abs(dy) < 320 && e.t > 2.3) {
            e.t = 0;
            const flight = clamp(Math.abs(dx) / 380, 0.5, 1.3);
            this.projectiles.push({
              x: ecx, y: e.y + 8,
              vx: dx / flight,
              vy: (dy - 26 - 0.5 * 900 * flight * flight) / flight,
              friendly: false, dmg: 1, r: 11, kind: "spit", life: 2.4,
            });
            this.audio.spear();
          }
          break;
        }
        case "saltador": {
          e.vy += GRAV * dt;
          if (e.grounded) {
            e.vx *= 0.7;
            if (dist < 420 && e.t > 1.15) {
              e.t = 0;
              e.dir = dx >= 0 ? 1 : -1;
              e.vx = e.dir * clamp(Math.abs(dx) * 1.5, 170, 380);
              e.vy = -640;
            } else if (e.t > 2.6) {
              e.t = 0;
              e.dir = Math.random() < 0.5 ? -1 : 1;
              e.vx = e.dir * 150;
              e.vy = -480;
            }
          }
          this.moveBody(e, dt);
          if (e.x < e.minX - 60) e.dir = 1;
          if (e.x + e.w > e.maxX + 60) e.dir = -1;
          break;
        }
        case "sentinela": {
          e.vy += GRAV * dt;
          if (e.state === "idle") {
            e.vx = e.dir * 46;
            if (Math.abs(dx) < 330 && Math.abs(dy) < 110) {
              e.state = "windup";
              e.t = 0;
              e.dir = dx >= 0 ? 1 : -1;
            }
          } else if (e.state === "windup") {
            e.vx = 0;
            if (e.t > 0.52) {
              e.state = "charge";
              e.t = 0;
              this.audio.dash();
            }
          } else if (e.state === "charge") {
            e.vx = e.dir * 455;
            if (e.t > 0.72 || e.hitWall !== 0) {
              e.state = "rest";
              e.t = 0;
              if (e.hitWall !== 0) this.cam.shake = Math.max(this.cam.shake, 5);
            }
          } else {
            e.vx = 0;
            if (e.t > 0.9) {
              e.state = "idle";
              e.t = 0;
            }
          }
          this.moveBody(e, dt);
          if (e.state === "idle") {
            if (e.x < e.minX) e.dir = 1;
            if (e.x + e.w > e.maxX) e.dir = -1;
          }
          break;
        }
      }

      // contato
      if (overlap(p.x + 4, p.y + 4, p.w - 8, p.h - 4, e.x + 4, e.y + 4, e.w - 8, e.h - 4)) {
        this.damagePlayer(1, pcx < ecx ? -1 : 1);
      }
    }
  }

  private updateProjectiles(dt: number) {
    const p = this.p;
    const solids = this.solids();
    this.projectiles = this.projectiles.filter((pr) => {
      pr.life -= dt;
      if (pr.life <= 0) return false;
      if (pr.kind === "spit") pr.vy += 900 * dt;
      if (pr.kind === "rain") {
        if ((pr.warn ?? 0) > 0) {
          pr.warn = (pr.warn ?? 0) - dt;
          return true;
        }
        pr.vy += 2600 * dt;
      }
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      for (const pl of solids) {
        if (pr.x > pl.x && pr.x < pl.x + pl.w && pr.y > pl.y && pr.y < pl.y + pl.h) {
          this.burst(pr.x, pr.y, 6, pr.friendly ? "#ece5d3" : "#7fc86b", 140, 3);
          return false;
        }
      }
      if (pr.friendly) {
        for (const e of this.enemies) {
          if (!e.dead && overlap(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, e.x, e.y, e.w, e.h)) {
            this.hitEnemy(e, pr.dmg, Math.sign(pr.vx) || 1);
            return false;
          }
        }
        if (this.boss && this.bossActive) {
          const b = this.boss;
          if (overlap(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, b.x, b.y, b.w, b.h)) {
            this.hitBoss(pr.dmg);
            return false;
          }
        }
      } else if (overlap(pr.x - pr.r, pr.y - pr.r, pr.r * 2, pr.r * 2, p.x + 3, p.y + 3, p.w - 6, p.h - 3)) {
        this.damagePlayer(pr.dmg, pr.vx >= 0 ? 1 : -1);
        return false;
      }
      return true;
    });
  }

  private updateFloaters(dt: number) {
    const p = this.p;
    const pcx = p.x + p.w / 2;
    const pcy = p.y + p.h / 2;
    this.floaters = this.floaters.filter((f) => {
      f.t += dt;
      const dx = pcx - f.x;
      const dy = pcy - f.y;
      const d = Math.hypot(dx, dy);
      if (f.t > 0.45 && d < 210) {
        f.vx += (dx / Math.max(1, d)) * 2600 * dt;
        f.vy += (dy / Math.max(1, d)) * 2600 * dt;
      } else {
        f.vy += 620 * dt;
        f.vx *= 0.985;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (d < 40 && f.t > 0.2) {
        this.save.buttons += f.value;
        this.audio.coin();
        this.pushHud(true);
        return false;
      }
      return f.t < 14;
    });
  }

  private updateParticles(dt: number) {
    this.particles = this.particles.filter((pt) => {
      pt.life += dt;
      pt.vy += pt.grav * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      return pt.life < pt.maxLife;
    });
  }

  // ---------- chefe ----------
  private startBoss() {
    this.bossActive = true;
    this.boss = {
      x: BOSS.x - 75, y: 300, vx: 0, vy: 0, w: 150, h: 176,
      grounded: false, hitWall: 0,
      hp: 64, maxHp: 64, state: "intro", t: 0, dir: -1, flash: 0,
      phase: 1, summoned: 0,
    };
    this.audio.bossSting();
    this.cb.onBoss(`${BOSS.name} — ${BOSS.title}`, 1);
    this.cb.onToast(BOSS.name, BOSS.title);
  }

  private hitBoss(dmg: number) {
    const b = this.boss;
    if (!b || b.state === "dying") return;
    b.hp -= dmg;
    b.flash = 0.14;
    this.gainSilk(12);
    this.audio.hit();
    this.hitstop = Math.max(this.hitstop, 0.04);
    this.burst(this.p.x + this.p.w / 2 + this.p.face * 40, this.p.y + 26, 10, "#ece5d3", 260, 3.8);
    this.cb.onBoss(`${BOSS.name} — ${BOSS.title}`, clamp(b.hp / b.maxHp, 0, 1));
    if (b.phase === 1 && b.hp <= b.maxHp / 2) {
      b.phase = 2;
      b.state = "scream";
      b.t = 0;
      this.audio.bossPhase();
      this.cam.shake = Math.max(this.cam.shake, 9);
      this.cb.onToast("A tesoura abre", "Madame Tesoura costura mais rápido agora.");
    }
    if (b.hp <= 0) {
      b.state = "dying";
      b.t = 0;
      this.audio.death();
      this.cam.shake = 12;
    }
  }

  private updateBoss(dt: number) {
    const p = this.p;
    if (!this.save.bossDefeated && !this.bossActive && p.x > BOSS.triggerX && p.y > 560) {
      this.startBoss();
    }
    const b = this.boss;
    if (!b || !this.bossActive) return;
    b.flash = Math.max(0, b.flash - dt);
    b.t += dt;
    const pcx = p.x + p.w / 2;
    const bcx = b.x + b.w / 2;
    const dx = pcx - bcx;
    const speedMul = b.phase === 2 ? 1.45 : 1;

    switch (b.state) {
      case "intro": {
        b.y = lerp(b.y, BOSS.y - b.h, dt * 1.6);
        if (b.t > 1.7) {
          b.y = BOSS.y - b.h;
          b.state = "stalk";
          b.t = 0;
          this.cam.shake = Math.max(this.cam.shake, 8);
          this.burst(bcx, BOSS.y, 30, "#8a94b8", 280, 4.4);
        }
        break;
      }
      case "scream": {
        b.vx = 0;
        if (Math.random() < dt * 30) {
          this.burst(bcx + (Math.random() - 0.5) * 160, b.y + Math.random() * 160, 2, "#c62f45", 200, 4);
        }
        if (b.t > 1.0) {
          b.state = "rain";
          b.t = 0;
        }
        break;
      }
      case "stalk": {
        b.dir = dx >= 0 ? 1 : -1;
        b.vx = b.dir * 128 * speedMul;
        b.vy += GRAV * dt;
        this.moveBody(b, dt);
        const decide = b.phase === 2 ? 1.5 : 2.1;
        if (b.t > decide) {
          b.t = 0;
          const roll = Math.random();
          if (Math.abs(dx) > 420 && roll < 0.45) b.state = "rain";
          else if (roll < 0.62 && b.summoned < 4) b.state = "summon";
          else b.state = "snipWindup";
        }
        break;
      }
      case "snipWindup": {
        b.vx = 0;
        b.dir = dx >= 0 ? 1 : -1;
        b.vy += GRAV * dt;
        this.moveBody(b, dt);
        if (b.t > 0.55 / speedMul) {
          b.state = "snip";
          b.t = 0;
          b.vx = b.dir * 640 * speedMul;
          b.vy = -240;
          this.audio.dash();
        }
        break;
      }
      case "snip": {
        b.vy += GRAV * dt;
        this.moveBody(b, dt);
        this.particles.push({
          x: bcx - b.dir * 70, y: b.y + 70 + (Math.random() - 0.5) * 70,
          vx: -b.dir * 80, vy: 0, life: 0, maxLife: 0.3, size: 5,
          color: "rgba(198,47,69,0.5)", grav: 0,
        });
        if ((b.t > 0.5 && b.grounded) || b.hitWall !== 0) {
          if (b.hitWall !== 0) {
            this.cam.shake = Math.max(this.cam.shake, 8);
            this.burst(bcx + b.dir * 80, b.y + 80, 22, "#8a94b8", 300, 4.4);
          }
          b.state = b.phase === 2 && Math.random() < 0.5 ? "snipWindup" : "stalk";
          b.t = 0;
          b.vx = 0;
        }
        break;
      }
      case "summon": {
        b.vx = 0;
        b.vy += GRAV * dt;
        this.moveBody(b, dt);
        if (b.t > 0.8) {
          b.t = 0;
          b.state = "stalk";
          const alive = this.enemies.filter((e) => !e.dead && e.id >= 1000).length;
          if (alive < 2) {
            b.summoned += 1;
            for (const off of [-260, 260]) {
              const id = 1000 + Math.floor(Math.random() * 899);
              this.enemies.push({
                id, kind: "rastejador",
                x: bcx + off - 26, y: BOSS.y - 30, vx: 0, vy: 0, w: 52, h: 30,
                grounded: false, hitWall: 0, hp: 3, maxHp: 3,
                dir: off < 0 ? 1 : -1, state: "idle", t: 0,
                homeX: bcx + off, homeY: BOSS.y - 15,
                minX: 8860, maxX: 9900, flash: 0, dead: false, seed: id,
              });
              this.burst(bcx + off, BOSS.y - 20, 16, "#c62f45", 220, 4);
            }
            this.audio.bossPhase();
          }
        }
        break;
      }
      case "rain": {
        b.vx = 0;
        b.vy += GRAV * dt;
        this.moveBody(b, dt);
        if (b.t > 0.35 && b.t < 1.5 && Math.random() < dt * (b.phase === 2 ? 7 : 4.5)) {
          const tx = clamp(pcx + (Math.random() - 0.5) * 460, 8900, 9880);
          this.projectiles.push({
            x: tx, y: 470, vx: 0, vy: 60, friendly: false, dmg: 1, r: 10,
            kind: "rain", life: 3, warn: 0.55,
          });
        }
        if (b.t > 1.7) {
          b.state = "stalk";
          b.t = 0;
        }
        break;
      }
      case "dying": {
        b.vx = 0;
        if (Math.random() < dt * 40) {
          this.burst(
            bcx + (Math.random() - 0.5) * 180,
            b.y + Math.random() * 170,
            4, Math.random() < 0.5 ? "#ece5d3" : "#c62f45", 300, 4.6,
          );
        }
        if (b.t > 1.8) {
          this.boss = null;
          this.bossActive = false;
          this.save.bossDefeated = true;
          this.cb.onBoss(null, 0);
          this.addButtons(160, bcx, BOSS.y - 90);
          this.burst(bcx, BOSS.y - 90, 60, "#e8c476", 380, 4.6);
          this.audio.pickup();
          this.cb.onToast("O fio se aquieta", "Madame Tesoura descansou. Algo brilha no centro da câmara.");
          this.emitSave();
        }
        break;
      }
    }

    if (
      b.state !== "intro" && b.state !== "dying" &&
      overlap(p.x + 4, p.y + 4, p.w - 8, p.h - 4, b.x + 18, b.y + 16, b.w - 36, b.h - 16)
    ) {
      this.damagePlayer(1, pcx < bcx ? -1 : 1);
    }
  }

  // ---------- coleta / interação ----------
  private checkPickups() {
    const p = this.p;
    const pcx = p.x + p.w / 2;
    const pcy = p.y + p.h / 2;
    for (const pk of PICKUPS) {
      if (this.pickupsTaken.has(pk.id)) continue;
      if (pk.kind === "mask" && !this.save.bossDefeated) continue;
      const py = pk.y - 34;
      if (Math.hypot(pcx - pk.x, pcy - py) > 52) continue;
      this.pickupsTaken.add(pk.id);
      this.audio.pickup();
      this.burst(pk.x, py, 30, "#e8c476", 260, 4.2);
      if (pk.kind === "dash" || pk.kind === "wall") {
        this.abilities.add(pk.kind);
      } else if (pk.kind === "charm" && pk.charmId) {
        if (!this.save.charmsOwned.includes(pk.charmId)) this.save.charmsOwned.push(pk.charmId);
      } else if (pk.kind === "buttons") {
        this.addButtons(pk.amount ?? 20, pk.x, py);
      } else if (pk.kind === "mask") {
        this.save.maxMasks += 1;
        this.masks = this.save.maxMasks;
      }
      this.cb.onToast(pk.title, pk.text);
      this.emitSave();
      this.pushHud(true);
    }
    // casulo com os botões perdidos
    if (this.cocoon && Math.hypot(pcx - this.cocoon.x, pcy - this.cocoon.y) < 56) {
      this.save.buttons += this.cocoon.buttons;
      this.cb.onToast("Casulo recuperado", `+${this.cocoon.buttons} botões de volta.`);
      this.cocoon = null;
      this.audio.pickup();
      this.emitSave();
      this.pushHud(true);
    }
  }

  private checkInteract() {
    const p = this.p;
    const pcx = p.x + p.w / 2;
    let label: string | null = null;
    let action: (() => void) | null = null;

    for (const bench of BENCHES) {
      if (Math.abs(pcx - bench.x) < 74 && Math.abs(p.y + p.h - bench.y) < 60) {
        label = `Descansar — ${bench.name}`;
        action = () => this.rest(bench.id);
      }
    }
    if (Math.abs(pcx - MERCHANT.x) < 80 && Math.abs(p.y + p.h - MERCHANT.y) < 60) {
      label = `Falar com ${MERCHANT.name}`;
      action = () => this.cb.onShop();
    }
    for (const sign of SIGNS) {
      if (Math.abs(pcx - sign.x) < 58 && Math.abs(p.y + p.h - sign.y) < 60) {
        label = "Ler a placa";
        action = () => this.cb.onSign(sign.text);
      }
    }
    if (this.save.bossDefeated && Math.abs(pcx - 9680) < 80 && Math.abs(p.y + p.h - BOSS.y) < 70) {
      label = "Subir pelo fio de volta à Margem";
      action = () => {
        const bench = BENCHES[0];
        if (bench) {
          this.p.x = bench.x;
          this.p.y = bench.y - this.p.h;
          this.cam.x = this.p.x;
          this.cam.y = this.p.y;
          this.audio.bench();
          this.cb.onToast("Margem do Fio", "O fio te traz de volta. Véspera continua aberta para explorar.");
        }
      };
    }

    if (label !== this.interactLabel) {
      this.interactLabel = label;
      this.cb.onInteract(label);
    }
    this.interactAction = action;
  }

  interact() {
    if (this.mode === "play" && this.interactAction && this.deadT <= 0) {
      this.interactAction();
    }
  }

  private rest(benchId: string) {
    this.save.bench = benchId;
    if (!this.save.benchesFound.includes(benchId)) this.save.benchesFound.push(benchId);
    this.masks = this.save.maxMasks;
    this.p.sitT = 1.1;
    this.p.vx = 0;
    this.resetEnemies();
    this.audio.bench();
    const bench = BENCHES.find((b) => b.id === benchId);
    this.cb.onToast(bench?.name ?? "Descanso", "Máscaras costuradas. Progresso salvo.");
    this.emitSave();
    this.pushHud(true);
  }

  private checkZoneAndMap() {
    const p = this.p;
    const z = this.zoneAt(p.x + p.w / 2);
    if (z.id !== this.zone.id) {
      this.prevZone = this.zone;
      this.zone = z;
      this.skyMix = 0;
      this.cb.onArea(z);
    }
    this.skyMix = Math.min(1, this.skyMix + 0.016);
    const cell = `${Math.floor((p.x + p.w / 2) / 460)},${Math.floor((p.y + p.h / 2) / 460)}`;
    if (!this.explored.has(cell)) {
      this.explored.add(cell);
    }
  }

  // ---------- loja / amuletos (chamados pela UI) ----------
  shopState() {
    return {
      buttons: this.save.buttons,
      items: [
        {
          id: "shop-mask", name: "Máscara Remendada", price: 240,
          desc: "+1 máscara máxima, para sempre.",
          owned: this.pickupsTaken.has("shop-mask"),
        },
        {
          id: "shop-spool", name: "Carretel Maior", price: 110,
          desc: "+25 de seda máxima, para sempre.",
          owned: this.pickupsTaken.has("shop-spool"),
        },
        {
          id: "shop-charm-manto", name: "Amuleto: Manto Leve (cópia do mascote)", price: 150,
          desc: "Dash mais longo e recarga pela metade.",
          owned: this.save.charmsOwned.includes("manto-leve"),
        },
        {
          id: "shop-heal", name: "Costura completa", price: 30,
          desc: "Recupera todas as máscaras agora.",
          owned: false,
        },
      ],
    };
  }

  buy(itemId: string): string {
    const item = this.shopState().items.find((i) => i.id === itemId);
    if (!item) return "Item desconhecido.";
    if (item.owned) return "Você já tem isso.";
    if (this.save.buttons < item.price) return `Faltam ${item.price - this.save.buttons} botões.`;
    this.save.buttons -= item.price;
    if (itemId === "shop-mask") {
      this.pickupsTaken.add("shop-mask");
      this.save.maxMasks += 1;
      this.masks = this.save.maxMasks;
    } else if (itemId === "shop-spool") {
      this.pickupsTaken.add("shop-spool");
    } else if (itemId === "shop-charm-manto") {
      this.save.charmsOwned.push("manto-leve");
    } else if (itemId === "shop-heal") {
      this.masks = this.save.maxMasks;
    }
    this.audio.buy();
    this.emitSave();
    this.pushHud(true);
    return `${item.name} — feito!`;
  }

  charmState() {
    return CHARMS.map((c) => ({
      ...c,
      owned: this.save.charmsOwned.includes(c.id),
      equipped: this.save.charmsEquipped.includes(c.id),
    }));
  }

  toggleCharm(id: string): string {
    if (!this.save.charmsOwned.includes(id)) return "Amuleto ainda não encontrado.";
    const eq = this.save.charmsEquipped;
    if (eq.includes(id)) {
      this.save.charmsEquipped = eq.filter((c) => c !== id);
    } else {
      if (eq.length >= 2) return "Só cabem 2 amuletos no manto. Tire um primeiro.";
      this.save.charmsEquipped = [...eq, id];
    }
    this.silk = clamp(this.silk, 0, this.silkMax);
    this.emitSave();
    this.pushHud(true);
    return "Amuleto ajustado.";
  }

  mapState() {
    return {
      explored: [...this.explored],
      benchesFound: [...this.save.benchesFound],
      playerCell: {
        cx: Math.floor((this.p.x + this.p.w / 2) / 460),
        cy: Math.floor((this.p.y + this.p.h / 2) / 460),
      },
      zoneId: this.zone.id,
    };
  }

  // ---------- depuração (verificação) ----------
  debugTeleport(x: number, y: number) {
    this.p.x = x;
    this.p.y = y;
    this.p.vx = 0;
    this.p.vy = 0;
    this.cam.x = x;
    this.cam.y = y;
  }
  debugState() {
    return {
      mode: this.mode,
      x: Math.round(this.p.x),
      y: Math.round(this.p.y),
      masks: this.masks,
      silk: Math.round(this.silk),
      buttons: this.save.buttons,
      zone: this.zone.id,
      bossActive: this.bossActive,
      bossHp: this.boss?.hp ?? null,
      abilities: [...this.abilities],
      interact: this.interactLabel,
      enemiesAlive: this.enemies.filter((e) => !e.dead).length,
    };
  }

  // ---------- desenho ----------
  private render() {
    const ctx = this.ctx;
    const W = this.viewW * this.dpr;
    const H = this.viewH * this.dpr;
    const shakeX = (Math.random() - 0.5) * this.cam.shake * 2;
    const shakeY = (Math.random() - 0.5) * this.cam.shake * 2;
    const camX = this.cam.x + shakeX;
    const camY = this.cam.y + shakeY;

    // céu (gradiente em cache: só recria quando a cor/tamanho muda)
    const top = hexLerp(this.prevZone.sky[0], this.zone.sky[0], this.skyMix);
    const base = hexLerp(this.prevZone.sky[1], this.zone.sky[1], this.skyMix);
    const skyKey = `${top}|${base}|${H}`;
    if (!this.skyGrad || skyKey !== this.skyGradKey) {
      this.skyGradKey = skyKey;
      this.skyGrad = ctx.createLinearGradient(0, 0, 0, H);
      this.skyGrad.addColorStop(0, top);
      this.skyGrad.addColorStop(1, base);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.skyGrad;
    ctx.fillRect(0, 0, W, H);

    this.drawBackground(camX, camY, W, H);

    // mundo
    ctx.setTransform(
      this.scale, 0, 0, this.scale,
      W / 2 - camX * this.scale,
      H / 2 - camY * this.scale,
    );
    const vw = W / this.scale;
    const vh = H / this.scale;
    const left = camX - vw / 2 - 80;
    const right = camX + vw / 2 + 80;
    const topY = camY - vh / 2 - 80;
    const botY = camY + vh / 2 + 80;

    this.drawPlatforms(left, right, topY, botY);
    this.drawProps(left, right);
    for (const e of this.enemies) {
      if (!e.dead && e.x > left - 120 && e.x < right && e.y > topY - 160 && e.y < botY) {
        this.drawEnemy(e);
      }
    }
    if (this.boss && this.bossActive) this.drawBoss();
    if (this.deadT <= 0) this.drawPlayer();
    this.drawProjectiles();
    this.drawFloaters();
    this.drawParticles();

    // vinheta (pré-desenhada uma vez por tamanho) + flash de dano
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.quality > 0.6) {
      if (!this.vignette) {
        const off = document.createElement("canvas");
        off.width = Math.max(2, Math.round(W));
        off.height = Math.max(2, Math.round(H));
        const octx = off.getContext("2d");
        if (octx) {
          const vg = octx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
          vg.addColorStop(0, "rgba(0,0,0,0)");
          vg.addColorStop(1, "rgba(0,0,0,0.52)");
          octx.fillStyle = vg;
          octx.fillRect(0, 0, W, H);
          this.vignette = off;
        }
      }
      if (this.vignette) ctx.drawImage(this.vignette, 0, 0);
    }
    if (this.dmgFlash > 0) {
      ctx.fillStyle = `rgba(198,47,69,${(this.dmgFlash * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  private drawBackground(camX: number, camY: number, W: number, H: number) {
    const ctx = this.ctx;
    const s = this.scale;
    // lua de fio (círculo pálido com anel)
    const moonX = W * 0.78 - (camX * 0.02 * s) % (W * 0.2);
    const moonY = H * 0.2;
    ctx.fillStyle = "rgba(236,229,211,0.13)";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 54 * this.dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(236,229,211,0.22)";
    ctx.lineWidth = 2 * this.dpr;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 74 * this.dpr, 0, Math.PI * 2);
    ctx.stroke();

    // arcos distantes (parallax 0.32)
    const par = 0.32;
    const spacing = 470;
    const startI = Math.floor((camX * par - W / s / 2) / spacing) - 1;
    const count = Math.ceil(W / s / spacing) + 3;
    ctx.fillStyle = "rgba(10,13,24,0.72)";
    for (let i = startI; i < startI + count; i++) {
      const wx = i * spacing + hash(i * 3.1) * 120;
      const sx = W / 2 + (wx - camX * par) * s;
      const baseY = H * 0.94 - (camY - 1200) * par * s * 0.4;
      const w = (190 + hash(i * 5.7) * 130) * s;
      const h = (430 + hash(i * 9.3) * 320) * s;
      ctx.beginPath();
      ctx.moveTo(sx - w / 2, baseY);
      ctx.lineTo(sx - w / 2, baseY - h * 0.62);
      ctx.quadraticCurveTo(sx, baseY - h * 1.14, sx + w / 2, baseY - h * 0.62);
      ctx.lineTo(sx + w / 2, baseY);
      ctx.closePath();
      ctx.fill();
      // janelinhas acesas
      for (let k = 0; k < 4; k++) {
        if (hash(i * 31 + k * 7) < 0.45) continue;
        const jx = sx + (hash(i * 17 + k) - 0.5) * w * 0.55;
        const jy = baseY - h * (0.25 + hash(i * 23 + k) * 0.5);
        ctx.fillStyle = `rgba(232,196,118,${0.24 + hash(i + k) * 0.3})`;
        ctx.fillRect(jx, jy, 5 * s, 8 * s);
        ctx.fillStyle = "rgba(10,13,24,0.72)";
      }
    }

    // casulos pendurados (parallax 0.55)
    const par2 = 0.55;
    const spacing2 = 310;
    const start2 = Math.floor((camX * par2 - W / s / 2) / spacing2) - 1;
    const count2 = Math.ceil(W / s / spacing2) + 3;
    for (let i = start2; i < start2 + count2; i++) {
      const wx = i * spacing2 + hash(i * 11.3) * 160;
      const sx = W / 2 + (wx - camX * par2) * s;
      const hang = (60 + hash(i * 13.9) * 210) * s;
      const bob = Math.sin(this.time * 0.8 + i * 1.7) * 4 * s;
      ctx.strokeStyle = "rgba(236,229,211,0.2)";
      ctx.lineWidth = 1.4 * this.dpr;
      ctx.beginPath();
      ctx.moveTo(sx, -10);
      ctx.quadraticCurveTo(sx + bob, hang * 0.55, sx + bob * 1.6, hang);
      ctx.stroke();
      const cw = (17 + hash(i * 19.1) * 15) * s;
      const ch = cw * 1.55;
      ctx.fillStyle = "rgba(24,30,50,0.9)";
      ctx.beginPath();
      ctx.ellipse(sx + bob * 1.6, hang + ch / 2, cw / 2, ch / 2, bob * 0.01, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(236,229,211,0.16)";
      ctx.beginPath();
      ctx.ellipse(sx + bob * 1.6, hang + ch / 2, cw / 3.2, ch / 2.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // poeira de seda (some no modo leve)
    if (this.quality <= 0.6) return;
    ctx.fillStyle = "rgba(236,229,211,0.35)";
    for (let i = 0; i < 26; i++) {
      const px = ((hash(i * 41) * W + this.time * (6 + hash(i) * 10) * this.dpr) % W + W) % W;
      const py = (hash(i * 53) * H + Math.sin(this.time * 0.6 + i) * 14 * this.dpr + H) % H;
      ctx.beginPath();
      ctx.arc(px, py, (1 + hash(i * 7) * 1.8) * this.dpr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPlatforms(left: number, right: number, topY: number, botY: number) {
    const ctx = this.ctx;
    PLATFORMS.forEach((pl, idx) => {
      if (pl.x + pl.w < left || pl.x > right || pl.y + pl.h < topY || pl.y > botY) return;
      if (pl.kind === "thorn") {
        ctx.fillStyle = "#16281c";
        ctx.fillRect(pl.x, pl.y + 16, pl.w, pl.h);
        ctx.fillStyle = "#2e5c3a";
        const n = Math.floor(pl.w / 22);
        for (let i = 0; i < n; i++) {
          const x = pl.x + i * 22;
          const hgt = 30 + hash(idx * 91 + i) * 16;
          ctx.beginPath();
          ctx.moveTo(x, pl.y + 34);
          ctx.quadraticCurveTo(x + 6, pl.y + 34 - hgt * 0.6, x + 11, pl.y + 34 - hgt);
          ctx.quadraticCurveTo(x + 16, pl.y + 34 - hgt * 0.6, x + 22, pl.y + 34);
          ctx.fill();
        }
        ctx.fillStyle = "rgba(198,47,69,0.75)";
        for (let i = 0; i < n; i += 3) {
          ctx.beginPath();
          ctx.arc(pl.x + i * 22 + 11, pl.y + 8 + hash(i + idx) * 8, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      if (pl.kind === "ember") {
        ctx.fillStyle = "#2a140c";
        ctx.fillRect(pl.x, pl.y + 8, pl.w, pl.h);
        const n = Math.floor(pl.w / 26);
        for (let i = 0; i < n; i++) {
          const x = pl.x + i * 26 + 13;
          const glow = 0.55 + 0.45 * Math.sin(this.time * 3.4 + i * 1.9 + idx);
          ctx.fillStyle = `rgba(224,110,50,${(0.5 + glow * 0.5).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(x, pl.y + 12, 12, 8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,196,110,${(glow * 0.85).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(x, pl.y + 10, 5.5, 3.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      if (pl.kind === "gate") {
        if (!this.bossActive) {
          ctx.strokeStyle = "rgba(198,47,69,0.35)";
          ctx.lineWidth = 2;
          for (let i = 0; i < 4; i++) {
            const x = pl.x + 4 + i * 9;
            ctx.beginPath();
            ctx.moveTo(x, pl.y);
            ctx.quadraticCurveTo(x + 5, pl.y + 46, x, pl.y + 92);
            ctx.stroke();
          }
          return;
        }
        ctx.strokeStyle = "#c62f45";
        ctx.lineWidth = 3.4;
        for (let i = 0; i < 5; i++) {
          const x = pl.x + 3 + i * 7.5;
          ctx.beginPath();
          ctx.moveTo(x, pl.y);
          ctx.lineTo(x + Math.sin(this.time * 6 + i * 2) * 2.4, pl.y + pl.h);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(236,229,211,0.8)";
        ctx.lineWidth = 1.6;
        for (let j = 0; j < 7; j++) {
          const y = pl.y + 34 + j * 62;
          ctx.beginPath();
          ctx.moveTo(pl.x - 3, y);
          ctx.lineTo(pl.x + pl.w + 3, y + 14);
          ctx.stroke();
        }
        return;
      }
      if (pl.kind === "wood") {
        ctx.fillStyle = "#4a3421";
        ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        ctx.fillStyle = "#6b4c2e";
        ctx.fillRect(pl.x, pl.y, pl.w, 7);
        ctx.strokeStyle = "rgba(20,12,6,0.65)";
        ctx.lineWidth = 2;
        const n = Math.floor(pl.w / 44);
        for (let i = 1; i < n; i++) {
          ctx.beginPath();
          ctx.moveTo(pl.x + i * 44, pl.y + 2);
          ctx.lineTo(pl.x + i * 44, pl.y + pl.h - 2);
          ctx.stroke();
        }
        // cordas nas pontas
        ctx.strokeStyle = "rgba(236,229,211,0.4)";
        ctx.lineWidth = 2;
        for (const ex of [pl.x + 10, pl.x + pl.w - 10]) {
          ctx.beginPath();
          ctx.moveTo(ex, pl.y);
          ctx.lineTo(ex, pl.y - 130);
          ctx.stroke();
        }
        return;
      }
      // pedra / quebrável
      const broken = pl.kind === "breakable";
      ctx.fillStyle = broken ? "#333d5c" : "#20283f";
      ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
      ctx.fillStyle = broken ? "#4c5a84" : "#39466a";
      ctx.fillRect(pl.x, pl.y, pl.w, Math.min(12, pl.h));
      ctx.fillStyle = "rgba(236,229,211,0.5)";
      ctx.fillRect(pl.x, pl.y, pl.w, 2.4);
      // rachaduras e tijolos
      ctx.strokeStyle = "rgba(8,10,18,0.55)";
      ctx.lineWidth = 2;
      const rows = Math.floor(pl.h / 64);
      for (let r = 1; r <= Math.min(rows, 5); r++) {
        ctx.beginPath();
        ctx.moveTo(pl.x, pl.y + r * 64);
        ctx.lineTo(pl.x + pl.w, pl.y + r * 64);
        ctx.stroke();
      }
      const cols = Math.floor(pl.w / 120);
      for (let c = 0; c < Math.min(cols, 14); c++) {
        const x = pl.x + 60 + c * 120 + hash(idx * 7 + c) * 30;
        ctx.beginPath();
        ctx.moveTo(x, pl.y + 12);
        ctx.lineTo(x + (hash(idx + c * 3) - 0.5) * 22, pl.y + Math.min(pl.h, 120));
        ctx.stroke();
      }
      if (broken) {
        const hp = this.breakableHp.get(pl.id ?? "") ?? 3;
        ctx.strokeStyle = "rgba(236,229,211,0.85)";
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 4 - hp + 2; k++) {
          const sx = pl.x + 6 + hash(k * 17) * (pl.w - 12);
          ctx.beginPath();
          ctx.moveTo(sx, pl.y + 8);
          ctx.lineTo(sx + (hash(k * 29) - 0.5) * 26, pl.y + pl.h * 0.55);
          ctx.lineTo(sx + (hash(k * 43) - 0.5) * 18, pl.y + pl.h - 10);
          ctx.stroke();
        }
      }
      // musgo / cogumelos no topo
      if (pl.h >= 60 && pl.w > 200) {
        const n = Math.floor(pl.w / 150);
        for (let i = 0; i < n; i++) {
          const x = pl.x + 40 + i * 150 + hash(idx * 61 + i) * 80;
          const kind = hash(idx * 71 + i * 3);
          if (kind < 0.45) {
            ctx.strokeStyle = "rgba(127,200,107,0.75)";
            ctx.lineWidth = 2.2;
            for (let b = -1; b <= 1; b++) {
              ctx.beginPath();
              ctx.moveTo(x + b * 5, pl.y);
              ctx.quadraticCurveTo(x + b * 9, pl.y - 13, x + b * 13, pl.y - 20 - hash(i + b) * 8);
              ctx.stroke();
            }
          } else if (kind < 0.72) {
            ctx.fillStyle = "#d8cfb8";
            ctx.fillRect(x - 2.4, pl.y - 12, 4.8, 12);
            ctx.fillStyle = this.zone.glow;
            ctx.beginPath();
            ctx.ellipse(x, pl.y - 13, 11, 6.5, 0, Math.PI, 0);
            ctx.fill();
          }
        }
      }
    });
  }

  private drawProps(left: number, right: number) {
    const ctx = this.ctx;
    const inView = (x: number) => x > left - 160 && x < right + 160;

    // placas
    for (const sign of SIGNS) {
      if (!inView(sign.x)) continue;
      ctx.fillStyle = "#3d2a18";
      ctx.fillRect(sign.x - 3, sign.y - 52, 6, 52);
      ctx.fillStyle = "#5d4126";
      ctx.beginPath();
      ctx.roundRect(sign.x - 30, sign.y - 86, 60, 38, 6);
      ctx.fill();
      ctx.strokeStyle = "rgba(236,229,211,0.55)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = "rgba(236,229,211,0.75)";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(sign.x - 19, sign.y - 74 + i * 10);
        ctx.lineTo(sign.x + 19 - i * 7, sign.y - 74 + i * 10);
        ctx.stroke();
      }
    }

    // bancos
    for (const bench of BENCHES) {
      if (!inView(bench.x)) continue;
      const found = this.save.benchesFound.includes(bench.id);
      const glow = found ? 0.5 + Math.sin(this.time * 2.2) * 0.14 : 0.16;
      const rg = ctx.createRadialGradient(bench.x, bench.y - 60, 6, bench.x, bench.y - 60, 130);
      rg.addColorStop(0, `rgba(232,196,118,${glow})`);
      rg.addColorStop(1, "rgba(232,196,118,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(bench.x - 130, bench.y - 190, 260, 210);
      // poste da lamparina
      ctx.strokeStyle = "#141a2c";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(bench.x + 62, bench.y);
      ctx.quadraticCurveTo(bench.x + 62, bench.y - 104, bench.x + 34, bench.y - 112);
      ctx.stroke();
      ctx.fillStyle = found ? "#e8c476" : "#5a5f73";
      ctx.beginPath();
      ctx.ellipse(bench.x + 30, bench.y - 96, 10, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#141a2c";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // banco de pedra com encosto enrolado
      ctx.fillStyle = "#2b3552";
      ctx.beginPath();
      ctx.roundRect(bench.x - 58, bench.y - 30, 116, 14, 6);
      ctx.fill();
      ctx.fillRect(bench.x - 50, bench.y - 16, 12, 16);
      ctx.fillRect(bench.x + 38, bench.y - 16, 12, 16);
      ctx.strokeStyle = "#39466a";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(bench.x - 54, bench.y - 30);
      ctx.quadraticCurveTo(bench.x - 66, bench.y - 78, bench.x - 38, bench.y - 82);
      ctx.quadraticCurveTo(bench.x - 16, bench.y - 84, bench.x - 22, bench.y - 64);
      ctx.stroke();
      ctx.fillStyle = "rgba(236,229,211,0.55)";
      ctx.fillRect(bench.x - 58, bench.y - 31, 116, 2.6);
    }

    // mercador
    if (inView(MERCHANT.x)) {
      const mx = MERCHANT.x;
      const my = MERCHANT.y;
      // tapete e mercadorias
      ctx.fillStyle = "#5c2436";
      ctx.beginPath();
      ctx.ellipse(mx, my - 3, 86, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = ["#e8c476", "#c62f45", "#7fa6c9", "#7fc86b", "#b48fd6"][i] ?? "#e8c476";
        ctx.beginPath();
        ctx.arc(mx - 62 + i * 17, my - 12 - (i % 2) * 7, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      // besouro redondo com chapéu de botão
      const bob = Math.sin(this.time * 2.4) * 2.4;
      ctx.fillStyle = "#3a5a4c";
      ctx.beginPath();
      ctx.ellipse(mx + 26, my - 34 + bob, 34, 32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2c463a";
      ctx.beginPath();
      ctx.ellipse(mx + 26, my - 18 + bob, 30, 18, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath();
      ctx.ellipse(mx + 14, my - 52 + bob, 17, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#141a2c";
      ctx.beginPath();
      ctx.arc(mx + 8, my - 54 + bob, 3, 0, Math.PI * 2);
      ctx.arc(mx + 20, my - 54 + bob, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#141a2c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx + 14, my - 46 + bob, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      // chapéu-botão
      ctx.fillStyle = "#c62f45";
      ctx.beginPath();
      ctx.ellipse(mx + 14, my - 68 + bob, 20, 7, -0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#7e1d2e";
      for (const [hx, hy] of [[-6, -1], [5, -2], [-2, 2], [8, 1]] as const) {
        ctx.beginPath();
        ctx.arc(mx + 14 + hx, my - 68 + bob + hy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // coletáveis / santuários
    for (const pk of PICKUPS) {
      if (this.pickupsTaken.has(pk.id) || !inView(pk.x)) continue;
      if (pk.kind === "mask" && !this.save.bossDefeated) continue;
      if (pk.id === "charm-agulha" && !this.pickupsTaken.has("parede-secreta")) continue;
      const py = pk.y - 34 + Math.sin(this.time * 2.6 + pk.x) * 6;
      const rg = ctx.createRadialGradient(pk.x, py, 4, pk.x, py, 74);
      rg.addColorStop(0, "rgba(232,196,118,0.5)");
      rg.addColorStop(1, "rgba(232,196,118,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(pk.x - 74, py - 74, 148, 148);
      if (pk.kind === "buttons") {
        ctx.fillStyle = "#d8cfb8";
        ctx.beginPath();
        ctx.ellipse(pk.x, py, 21, 27, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(90,80,60,0.7)";
        ctx.lineWidth = 2;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.ellipse(pk.x, py + i * 11, 17, 7, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "#e8c476";
        ctx.beginPath();
        ctx.arc(pk.x + 8, py - 8, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (pk.kind === "dash" || pk.kind === "wall") {
        // carretel sagrado
        ctx.fillStyle = "#6b4c2e";
        ctx.fillRect(pk.x - 13, py - 20, 26, 7);
        ctx.fillRect(pk.x - 13, py + 13, 26, 7);
        ctx.fillStyle = pk.kind === "dash" ? "#c62f45" : "#7fa6c9";
        ctx.beginPath();
        ctx.roundRect(pk.x - 10, py - 13, 20, 26, 5);
        ctx.fill();
        ctx.strokeStyle = "rgba(236,229,211,0.85)";
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(pk.x - 10, py - 7 + i * 8);
          ctx.lineTo(pk.x + 10, py - 3 + i * 8);
          ctx.stroke();
        }
        if (pk.kind === "dash") {
          ctx.strokeStyle = "rgba(236,229,211,0.8)";
          for (const dir of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(pk.x + dir * 14, py - 4);
            ctx.quadraticCurveTo(pk.x + dir * 38, py - 22, pk.x + dir * 44, py - 6);
            ctx.quadraticCurveTo(pk.x + dir * 30, py + 2, pk.x + dir * 14, py + 6);
            ctx.stroke();
          }
        }
      } else {
        // medalhão / coração
        ctx.strokeStyle = "#e8c476";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(pk.x, py - 44);
        ctx.lineTo(pk.x, py - 16);
        ctx.stroke();
        ctx.fillStyle = pk.kind === "mask" ? "#ece5d3" : "#e8c476";
        ctx.beginPath();
        ctx.arc(pk.x, py, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#8a6a2a";
        ctx.stroke();
        ctx.fillStyle = "#c62f45";
        ctx.beginPath();
        ctx.arc(pk.x, py, 6.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // pedestal
      ctx.fillStyle = "#2b3552";
      ctx.beginPath();
      ctx.moveTo(pk.x - 30, pk.y);
      ctx.lineTo(pk.x - 18, pk.y - 22);
      ctx.lineTo(pk.x + 18, pk.y - 22);
      ctx.lineTo(pk.x + 30, pk.y);
      ctx.closePath();
      ctx.fill();
    }

    // casulo perdido
    if (this.cocoon && inView(this.cocoon.x)) {
      const c = this.cocoon;
      const bob = Math.sin(this.time * 3) * 4;
      const rg = ctx.createRadialGradient(c.x, c.y + bob, 4, c.x, c.y + bob, 66);
      rg.addColorStop(0, "rgba(127,166,201,0.55)");
      rg.addColorStop(1, "rgba(127,166,201,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(c.x - 66, c.y + bob - 66, 132, 132);
      ctx.fillStyle = "#d8cfb8";
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + bob, 19, 26, 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#c62f45";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(c.x - 15, c.y + bob - 8);
      ctx.quadraticCurveTo(c.x, c.y + bob + 4, c.x + 15, c.y + bob - 10);
      ctx.stroke();
    }

    // fio de retorno após o chefe
    if (this.save.bossDefeated && inView(9680)) {
      ctx.strokeStyle = "rgba(236,229,211,0.85)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(9680, 300);
      ctx.quadraticCurveTo(9696, 610, 9680, BOSS.y - 44);
      ctx.stroke();
      ctx.strokeStyle = "#e8c476";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(9680, BOSS.y - 34, 13, Math.PI * 0.1, Math.PI * 1.5);
      ctx.stroke();
    }
  }

  private drawPlayer() {
    const ctx = this.ctx;
    const p = this.p;
    const cx = p.x + p.w / 2;
    const feet = p.y + p.h;
    const blink = p.iframes > 0 && Math.floor(this.time * 18) % 2 === 0 && p.dashT <= 0;
    ctx.save();
    ctx.translate(cx, feet);
    ctx.scale(p.face, 1);
    if (blink) ctx.globalAlpha = 0.35;
    const running = p.grounded && Math.abs(p.vx) > 40;
    const bob = running ? Math.abs(Math.sin(p.runPhase)) * 3.4 : Math.sin(this.time * 2.6) * 1.4;
    const sit = p.sitT > 0 ? 12 : 0;
    const lean = clamp(p.vx * p.face * 0.00035, -0.16, 0.22) + (p.dashT > 0 ? 0.34 : 0);
    ctx.translate(0, -bob + sit);
    ctx.rotate(lean);

    // perninhas
    ctx.strokeStyle = "#1c1420";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      const swing = running
        ? Math.sin(p.runPhase + (side > 0 ? 0 : Math.PI)) * 13
        : p.grounded
          ? side * 5
          : side > 0
            ? 9
            : -7;
      const lift = running ? Math.max(0, Math.cos(p.runPhase + (side > 0 ? 0 : Math.PI))) * 8 : p.grounded ? 0 : 7;
      ctx.beginPath();
      ctx.moveTo(side * 5, -17);
      ctx.quadraticCurveTo(side * 6 + swing * 0.5, -9 - lift * 0.4, swing, -lift + (sit > 0 ? -4 : 0));
      ctx.stroke();
    }

    // manto carmesim esvoaçante
    const flutter = Math.sin(this.time * 7 + p.runPhase) * 4 - clamp(Math.abs(p.vx) * 0.045, 0, 17);
    const grad = ctx.createLinearGradient(0, -52, 0, 0);
    grad.addColorStop(0, "#d63a52");
    grad.addColorStop(1, "#7e1d2e");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(9, -50);
    ctx.quadraticCurveTo(16, -30, 11, -12);
    ctx.quadraticCurveTo(4, -4 + flutter * 0.2, -4, -9);
    ctx.quadraticCurveTo(-16 - flutter, -6, -24 - flutter * 1.5, -16 + Math.sin(this.time * 9) * 3);
    ctx.quadraticCurveTo(-17, -34, -9, -50);
    ctx.closePath();
    ctx.fill();
    // barra costurada do manto
    ctx.strokeStyle = "rgba(236,229,211,0.8)";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(10, -16);
    ctx.quadraticCurveTo(0, -7, -18 - flutter, -13);
    ctx.stroke();
    ctx.setLineDash([]);

    // carretel nas costas
    ctx.fillStyle = "#6b4c2e";
    ctx.fillRect(-19, -46, 9, 15);
    ctx.fillStyle = "#ece5d3";
    ctx.fillRect(-18, -43, 7, 9);

    // cabeça: rosto pálido, cabelo escuro, antenas
    ctx.fillStyle = "#f2ead8";
    ctx.beginPath();
    ctx.ellipse(3, -60, 13.5, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#241a2e";
    ctx.beginPath();
    ctx.ellipse(0, -68, 14.5, 10.5, -0.18, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-13, -66);
    ctx.quadraticCurveTo(-17, -48, -11, -44);
    ctx.quadraticCurveTo(-8, -56, -7, -64);
    ctx.closePath();
    ctx.fill();
    // antenas com pontas douradas
    ctx.strokeStyle = "#241a2e";
    ctx.lineWidth = 2.6;
    for (const side of [-1, 1]) {
      const sway = Math.sin(this.time * 3.4 + side) * 3;
      ctx.beginPath();
      ctx.moveTo(side * 5, -73);
      ctx.quadraticCurveTo(side * 13, -88, side * 20 + sway, -84 + sway * 0.5);
      ctx.stroke();
      ctx.fillStyle = "#e8c476";
      ctx.beginPath();
      ctx.arc(side * 20 + sway, -84 + sway * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // olho
    ctx.fillStyle = "#14101e";
    ctx.beginPath();
    ctx.ellipse(9.5, -59, 2.7, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(198,47,69,0.5)";
    ctx.beginPath();
    ctx.ellipse(12.5, -52.5, 3.6, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // braço + agulha
    let armA = 0.55 + Math.sin(this.time * 2.6) * 0.08;
    if (running) armA = 0.55 + Math.sin(p.runPhase) * 0.4;
    if (!p.grounded && p.dashT <= 0) armA = 0.15;
    if (p.healT > 0) armA = 1.25;
    const swinging = p.attackT > 0;
    if (swinging) {
      const t = 1 - p.attackT / 0.2;
      if (p.attackDir === "down") armA = lerp(-0.6, 1.85, t);
      else if (p.attackDir === "up") armA = lerp(0.7, -2.2, t);
      else armA = lerp(-1.9, 1.15, t);
      // arco do corte
      ctx.strokeStyle = `rgba(236,229,211,${(0.75 * (1 - t)).toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (p.attackDir === "down") ctx.arc(2, -34, 52, 0.25, 2.35);
      else if (p.attackDir === "up") ctx.arc(2, -40, 52, -2.7, -0.5);
      else ctx.arc(4, -38, 58, -1.85, 0.85);
      ctx.stroke();
      ctx.strokeStyle = `rgba(198,47,69,${(0.55 * (1 - t)).toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (p.attackDir === "down") ctx.arc(2, -34, 62, 0.4, 2.1);
      else if (p.attackDir === "up") ctx.arc(2, -40, 62, -2.5, -0.7);
      else ctx.arc(4, -38, 68, -1.6, 0.65);
      ctx.stroke();
    }
    const handX = 8 + Math.cos(armA) * 13;
    const handY = -40 + Math.sin(armA) * 13;
    ctx.strokeStyle = "#f2ead8";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(6, -42);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    // agulha longa com olho e fio
    const nA = armA + 0.35;
    const tipX = handX + Math.cos(nA) * 52;
    const tipY = handY + Math.sin(nA) * 52;
    ctx.strokeStyle = "#dfe6f2";
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(handX - Math.cos(nA) * 12, handY - Math.sin(nA) * 12);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.fillStyle = "#dfe6f2";
    ctx.beginPath();
    ctx.arc(handX - Math.cos(nA) * 10, handY - Math.sin(nA) * 10, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(198,47,69,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    const eyeX = handX - Math.cos(nA) * 10;
    const eyeY = handY - Math.sin(nA) * 10;
    ctx.moveTo(eyeX, eyeY);
    ctx.quadraticCurveTo(eyeX - 16, eyeY + 16 + Math.sin(this.time * 6) * 4, -14, -40);
    ctx.stroke();

    ctx.restore();
  }

  private drawEnemy(e: Enemy) {
    const ctx = this.ctx;
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(e.dir, 1);
    const flash = e.flash > 0;

    if (e.kind === "rastejador") {
      // perninhas
      ctx.strokeStyle = "#14202a";
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const lx = -18 + i * 12;
        const step = Math.sin(this.time * 16 + i * 1.8 + e.seed) * 5;
        ctx.beginPath();
        ctx.moveTo(lx, 8);
        ctx.lineTo(lx + step, 16);
        ctx.stroke();
      }
      // corpo segmentado
      const grad = ctx.createLinearGradient(0, -16, 0, 16);
      grad.addColorStop(0, "#3d6a72");
      grad.addColorStop(1, "#1d343c");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, 27, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(10,18,24,0.7)";
      ctx.lineWidth = 2.4;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.ellipse(i * 13, 0, 8, 15, 0, -1.1, 1.1);
        ctx.stroke();
      }
      // rosto pálido
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath();
      ctx.ellipse(20, -3, 11, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14101e";
      ctx.beginPath();
      ctx.ellipse(24, -5, 2.6, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#14202a";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(16, -14);
      ctx.quadraticCurveTo(26, -26, 34, -22 + Math.sin(this.time * 5 + e.seed) * 3);
      ctx.stroke();
    } else if (e.kind === "vespa") {
      const windup = e.state === "windup";
      if (windup) ctx.translate((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      // asas
      ctx.fillStyle = "rgba(200,220,240,0.4)";
      const flap = Math.sin(this.time * 46 + e.seed) * 0.55;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-2, -12);
        ctx.rotate(side * (0.7 + flap));
        ctx.beginPath();
        ctx.ellipse(side * 17, 0, 19, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // abdômen listrado
      ctx.fillStyle = "#d9a441";
      ctx.beginPath();
      ctx.ellipse(-6, 2, 22, 15, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#241a12";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(-16 + i * 11, 3 + i * 1.5, 4.6, 13 - i * 2, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      // ferrão
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath();
      ctx.moveTo(-26, 8);
      ctx.lineTo(-40, 14);
      ctx.lineTo(-24, 14);
      ctx.closePath();
      ctx.fill();
      // cabeça
      ctx.fillStyle = "#2c2118";
      ctx.beginPath();
      ctx.arc(15, -4, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = windup ? "#ff5a6e" : "#ece5d3";
      ctx.beginPath();
      ctx.ellipse(20, -6, 3.4, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2c2118";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(18, -15);
      ctx.quadraticCurveTo(28, -26, 36, -22);
      ctx.stroke();
    } else if (e.kind === "cuspidor") {
      const sway = Math.sin(this.time * 1.8 + e.seed) * 3;
      const charging = e.t > 1.9;
      // folhas
      ctx.fillStyle = "#2e5c3a";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * 17, 26, 17, 7, side * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // caule
      ctx.strokeStyle = "#3d7a4a";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 30);
      ctx.quadraticCurveTo(sway, 6, sway * 1.6, -12);
      ctx.stroke();
      // bulbo-cabeça
      const grad = ctx.createRadialGradient(sway * 1.6 - 6, -26, 4, sway * 1.6, -20, 26);
      grad.addColorStop(0, charging ? "#a8e063" : "#5da85e");
      grad.addColorStop(1, "#2e5c3a");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(sway * 1.6, -20, 19, 21, 0, 0, Math.PI * 2);
      ctx.fill();
      // boca
      ctx.fillStyle = "#14281a";
      ctx.beginPath();
      ctx.ellipse(sway * 1.6 + 11, -14, charging ? 8 : 5, charging ? 9 : 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      if (charging) {
        ctx.fillStyle = "rgba(168,224,99,0.9)";
        ctx.beginPath();
        ctx.arc(sway * 1.6 + 13, -14, 4.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath();
      ctx.arc(sway * 1.6 + 4, -30, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14101e";
      ctx.beginPath();
      ctx.arc(sway * 1.6 + 5.4, -30, 1.8, 0, Math.PI * 2);
      ctx.fill();
      // pétalas
      ctx.fillStyle = "#c62f45";
      for (let i = 0; i < 5; i++) {
        const a = -2.4 + i * 0.62;
        ctx.beginPath();
        ctx.ellipse(
          sway * 1.6 + Math.cos(a) * 17, -20 + Math.sin(a) * 19,
          8, 4.6, a, 0, Math.PI * 2,
        );
        ctx.fill();
      }
    } else if (e.kind === "saltador") {
      const crouch = e.grounded && e.t > 0.85 ? 4 : 0;
      ctx.translate(0, crouch);
      // pernas longas dobradas
      ctx.strokeStyle = "#2c4a2a";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-8, 6);
      ctx.lineTo(-26, -12);
      ctx.lineTo(-20, 18 - crouch);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(10, 10);
      ctx.lineTo(16, 19 - crouch);
      ctx.stroke();
      // corpo
      const grad = ctx.createLinearGradient(0, -18, 0, 16);
      grad.addColorStop(0, "#7fae4c");
      grad.addColorStop(1, "#42662c");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, -2, 24, 14, -0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(236,229,211,0.85)";
      ctx.beginPath();
      ctx.ellipse(2, 6, 16, 7, -0.22, 0, Math.PI * 2);
      ctx.fill();
      // cabeça + olho grande
      ctx.fillStyle = "#5d8a3a";
      ctx.beginPath();
      ctx.arc(19, -13, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath();
      ctx.arc(22, -16, 5.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14101e";
      ctx.beginPath();
      ctx.arc(24, -16, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2c4a2a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(16, -23);
      ctx.quadraticCurveTo(4, -40, -12, -42 + Math.sin(this.time * 4 + e.seed) * 3);
      ctx.stroke();
    } else {
      // sentinela
      const windup = e.state === "windup";
      if (windup) ctx.translate((Math.random() - 0.5) * 3.4, 0);
      // pernas
      ctx.strokeStyle = "#241a12";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        const step = e.state === "charge" ? Math.sin(this.time * 22 + side * 3) * 12 : Math.sin(this.time * 6 + side * 3 + e.seed) * 5;
        ctx.beginPath();
        ctx.moveTo(side * 11, 26);
        ctx.lineTo(side * 13 + step, 43);
        ctx.stroke();
      }
      // carapaça de placas
      const grad = ctx.createLinearGradient(0, -44, 0, 34);
      grad.addColorStop(0, "#8a5a34");
      grad.addColorStop(1, "#4c3018");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(-4, -4, 27, 40, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(20,12,6,0.75)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(-4, -26 + i * 17, 25 - i * 2, 9, 0.1, 0.15, Math.PI - 0.15);
        ctx.stroke();
      }
      // cabeça com chifre
      ctx.fillStyle = "#3a2818";
      ctx.beginPath();
      ctx.arc(17, -36, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#d8cfb8";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(24, -46);
      ctx.quadraticCurveTo(42, -62, 38, -80);
      ctx.stroke();
      ctx.fillStyle = windup || e.state === "charge" ? "#ff5a6e" : "#e8c476";
      ctx.beginPath();
      ctx.ellipse(23, -38, 3.2, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // escudo frontal
      const shieldX = windup ? 34 : 30;
      ctx.fillStyle = "#5d4126";
      ctx.beginPath();
      ctx.ellipse(shieldX, 2, 12, 34, 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#e8c476";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(shieldX, 2, 8, 28, 0.08, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#c62f45";
      ctx.beginPath();
      ctx.arc(shieldX + 3, 2, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (flash) {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, 0, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // barrinha de vida dos durões
    if ((e.kind === "sentinela" || e.hp < e.maxHp) && e.hp > 0) {
      const w = Math.max(44, e.w);
      ctx.fillStyle = "rgba(10,12,20,0.65)";
      ctx.fillRect(cx - w / 2, e.y - 15, w, 6);
      ctx.fillStyle = "#c62f45";
      ctx.fillRect(cx - w / 2 + 1, e.y - 14, (w - 2) * clamp(e.hp / e.maxHp, 0, 1), 4);
    }
  }

  private drawBoss() {
    const b = this.boss;
    if (!b) return;
    const ctx = this.ctx;
    const cx = b.x + b.w / 2;
    const feet = b.y + b.h;
    ctx.save();
    ctx.translate(cx, feet);
    ctx.scale(b.dir, 1);
    if (b.state === "dying") ctx.globalAlpha = clamp(1 - b.t / 1.9, 0, 1);
    const bob = Math.sin(this.time * (b.state === "stalk" ? 7 : 2.6)) * 4;
    ctx.translate(0, bob * 0.4);

    // fio do teto na entrada
    if (b.state === "intro") {
      ctx.strokeStyle = "rgba(236,229,211,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -b.h - 30);
      ctx.lineTo(0, -700);
      ctx.stroke();
    }

    // pernas articuladas (6)
    ctx.strokeStyle = "#1c1226";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        const hipX = side * (16 + i * 12);
        const phase = this.time * (b.state === "stalk" || b.state === "snip" ? 11 : 3.4) + i * 2.1 + (side > 0 ? Math.PI : 0);
        const footX = side * (72 + i * 26) + Math.sin(phase) * 13;
        const footY = -Math.max(0, Math.cos(phase)) * 15;
        ctx.beginPath();
        ctx.moveTo(hipX, -58);
        ctx.quadraticCurveTo(side * (66 + i * 22), -118, footX, footY);
        ctx.stroke();
      }
    }

    // abdômen grande com desenho de carretel
    const grad = ctx.createRadialGradient(-26, -118, 16, -18, -96, 96);
    grad.addColorStop(0, "#5a3a6e");
    grad.addColorStop(1, "#2a1838");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(-24, -94, 68, 62, 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(236,229,211,0.5)";
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(-24, -94, 20 + i * 14, 17 + i * 13, 0.24, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#c62f45";
    ctx.beginPath();
    ctx.arc(-24, -94, 9, 0, Math.PI * 2);
    ctx.fill();

    // vestido / torso
    const dress = ctx.createLinearGradient(0, -150, 0, -30);
    dress.addColorStop(0, "#3d2450");
    dress.addColorStop(1, "#1e1229");
    ctx.fillStyle = dress;
    ctx.beginPath();
    ctx.moveTo(34, -148);
    ctx.quadraticCurveTo(52, -96, 44, -38);
    ctx.quadraticCurveTo(22, -24, 2, -36);
    ctx.quadraticCurveTo(-6, -96, 4, -146);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(236,229,211,0.75)";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(42, -46);
    ctx.quadraticCurveTo(22, -32, 4, -44);
    ctx.stroke();
    ctx.setLineDash([]);

    // cabeça vendada com coque e alfinetes
    ctx.fillStyle = "#f2ead8";
    ctx.beginPath();
    ctx.ellipse(22, -168, 24, 27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#241a2e";
    ctx.beginPath();
    ctx.arc(6, -196, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#dfe6f2";
    ctx.lineWidth = 3;
    for (const a of [-0.7, 0, 0.7]) {
      ctx.beginPath();
      ctx.moveTo(6 + Math.cos(a) * 6, -196 + Math.sin(a) * 6);
      ctx.lineTo(6 + Math.cos(a) * 30, -196 + Math.sin(a) * 30 - 8);
      ctx.stroke();
      ctx.fillStyle = "#c62f45";
      ctx.beginPath();
      ctx.arc(6 + Math.cos(a) * 30, -204 + Math.sin(a) * 30, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // venda
    ctx.fillStyle = "#c62f45";
    ctx.save();
    ctx.translate(22, -172);
    ctx.rotate(-0.07);
    ctx.fillRect(-25, -8, 50, 15);
    ctx.restore();
    ctx.strokeStyle = "#7e1d2e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-2, -168);
    ctx.quadraticCurveTo(-22, -146, -14, -126 + Math.sin(this.time * 5) * 4);
    ctx.stroke();
    // boca costurada
    ctx.strokeStyle = "#5c2436";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(26, -150);
    ctx.lineTo(42, -150);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(29 + i * 4, -154);
      ctx.lineTo(29 + i * 4, -146);
      ctx.stroke();
    }

    // braços-tesoura
    const snipOpen =
      b.state === "snipWindup" ? 0.85 :
      b.state === "snip" ? 0.06 :
      b.state === "summon" || b.state === "rain" || b.state === "scream" ? 0.6 :
      0.34 + Math.sin(this.time * 3.2) * 0.1;
    for (const [armY, len] of [[-128, 86], [-96, 72]] as const) {
      const raise = b.state === "summon" || b.state === "rain" || b.state === "scream" ? -0.9 : 0.24;
      const handX = 40 + Math.cos(raise) * 42;
      const handY = armY + Math.sin(raise) * 42;
      ctx.strokeStyle = "#f2ead8";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(36, armY);
      ctx.quadraticCurveTo(52, armY + 14, handX, handY);
      ctx.stroke();
      // lâminas
      for (const s of [-1, 1]) {
        const a = raise + s * snipOpen;
        ctx.fillStyle = "#dfe6f2";
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(handX + Math.cos(a) * len, handY + Math.sin(a) * len);
        ctx.lineTo(handX + Math.cos(a + s * 0.13) * (len * 0.55), handY + Math.sin(a + s * 0.13) * (len * 0.55));
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = "#e8c476";
      ctx.beginPath();
      ctx.arc(handX, handY, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (b.flash > 0) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, -96, 84, 96, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  private drawProjectiles() {
    const ctx = this.ctx;
    for (const pr of this.projectiles) {
      if (pr.kind === "spit") {
        ctx.fillStyle = "#8fd45e";
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(236,229,211,0.85)";
        ctx.beginPath();
        ctx.arc(pr.x - 3, pr.y - 3, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (pr.kind === "spear") {
        const dir = Math.sign(pr.vx) || 1;
        ctx.strokeStyle = "rgba(236,229,211,0.95)";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pr.x - dir * 54, pr.y);
        ctx.lineTo(pr.x + dir * 16, pr.y);
        ctx.stroke();
        ctx.strokeStyle = "rgba(198,47,69,0.9)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(pr.x - dir * 54, pr.y);
        ctx.quadraticCurveTo(pr.x - dir * 84, pr.y + Math.sin(this.time * 22) * 9, pr.x - dir * 116, pr.y + 4);
        ctx.stroke();
        ctx.fillStyle = "#dfe6f2";
        ctx.beginPath();
        ctx.moveTo(pr.x + dir * 26, pr.y);
        ctx.lineTo(pr.x + dir * 8, pr.y - 6);
        ctx.lineTo(pr.x + dir * 8, pr.y + 6);
        ctx.closePath();
        ctx.fill();
      } else {
        // chuva de agulhas
        if ((pr.warn ?? 0) > 0) {
          ctx.strokeStyle = `rgba(198,47,69,${(0.35 + 0.4 * Math.sin(this.time * 18)).toFixed(2)})`;
          ctx.lineWidth = 2.4;
          ctx.setLineDash([7, 8]);
          ctx.beginPath();
          ctx.moveTo(pr.x, 470);
          ctx.lineTo(pr.x, BOSS.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "rgba(198,47,69,0.8)";
          ctx.beginPath();
          ctx.ellipse(pr.x, BOSS.y - 4, 17, 5, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = "#dfe6f2";
          ctx.lineWidth = 3.6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(pr.x, pr.y - 40);
          ctx.lineTo(pr.x, pr.y + 12);
          ctx.stroke();
          ctx.strokeStyle = "rgba(198,47,69,0.9)";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(pr.x, pr.y - 40);
          ctx.quadraticCurveTo(pr.x + 13, pr.y - 66, pr.x - 4, pr.y - 88);
          ctx.stroke();
        }
      }
    }
  }

  private drawFloaters() {
    const ctx = this.ctx;
    for (const f of this.floaters) {
      ctx.fillStyle = "#e8c476";
      ctx.beginPath();
      ctx.arc(f.x, f.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8a6a2a";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = "#8a6a2a";
      for (const [hx, hy] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]] as const) {
        ctx.beginPath();
        ctx.arc(f.x + hx, f.y + hy, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawParticles() {
    const ctx = this.ctx;
    for (const pt of this.particles) {
      const a = 1 - pt.life / pt.maxLife;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.5 + a * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
