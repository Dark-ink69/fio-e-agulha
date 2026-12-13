// Mundo original de "Fio e Agulha": o reino em ruínas de Véspera, onde a
// tecelã Lina costura o caminho com agulha e fio. Nenhum asset, nome ou
// fase de outro jogo — tudo desenhado e nomeado aqui.

export type PlatKind = "stone" | "wood" | "thorn" | "ember" | "breakable" | "gate";

export interface Plat {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: PlatKind;
  id?: string;
}

export type EnemyKind = "rastejador" | "vespa" | "cuspidor" | "saltador" | "sentinela";

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  y: number;
  /** patrulha horizontal (min/max) para rastejadores e sentinelas */
  minX?: number;
  maxX?: number;
}

export interface Bench {
  id: string;
  x: number;
  y: number; // topo do chão onde o banco fica
  name: string;
}

export interface Pickup {
  id: string;
  kind: "dash" | "wall" | "charm" | "buttons" | "mask";
  x: number;
  y: number;
  charmId?: string;
  amount?: number;
  title: string;
  text: string;
}

export interface Sign {
  x: number;
  y: number;
  text: string;
}

export interface Zone {
  id: string;
  name: string;
  sub: string;
  x0: number;
  x1: number;
  /** cor do céu/fundo [topo, base] */
  sky: [string, string];
  glow: string;
}

export const WORLD = { w: 10000, h: 2300 };

export const ZONES: Zone[] = [
  {
    id: "margem",
    name: "Margem do Fio",
    sub: "onde o rio de seda secou",
    x0: -200,
    x1: 2620,
    sky: ["#131a2e", "#0b0e17"],
    glow: "#7fa6c9",
  },
  {
    id: "galeria",
    name: "Galeria dos Casulos",
    sub: "mil sonhos pendurados",
    x0: 2620,
    x1: 5300,
    sky: ["#1d1830", "#0d0a18"],
    glow: "#b48fd6",
  },
  {
    id: "espinhal",
    name: "Espinhal de Véspera",
    sub: "o jardim que morde de volta",
    x0: 5300,
    x1: 7280,
    sky: ["#12241c", "#08120d"],
    glow: "#7fc86b",
  },
  {
    id: "forja",
    name: "Forja de Quitina",
    sub: "martelos que já não cantam",
    x0: 7280,
    x1: 8720,
    sky: ["#2a1712", "#140a08"],
    glow: "#e08a4c",
  },
  {
    id: "camara",
    name: "Câmara da Costureira",
    sub: "ela ainda costura no escuro",
    x0: 8720,
    x1: 10100,
    sky: ["#241019", "#0f070c"],
    glow: "#c62f45",
  },
];

const S = (x: number, y: number, w: number, h: number): Plat => ({ x, y, w, h, kind: "stone" });
const W = (x: number, y: number, w: number): Plat => ({ x, y, w, h: 22, kind: "wood" });
const T = (x: number, y: number, w: number): Plat => ({ x, y, w, h: 34, kind: "thorn" });
const E = (x: number, y: number, w: number): Plat => ({ x, y, w, h: 30, kind: "ember" });

export const PLATFORMS: Plat[] = [
  // ---------- Margem do Fio (chão y=1560) ----------
  S(-240, 1560, 1760, 520),
  S(1520, 1780, 260, 300), // fundo do fosso
  T(1530, 1746, 240),
  W(1560, 1420, 150),
  S(1780, 1560, 900, 520),
  W(480, 1390, 190),
  W(800, 1250, 190),
  W(1120, 1390, 170),
  W(2050, 1390, 190),
  W(2320, 1250, 170),
  // parede quebrável escondendo amuleto (atrás, câmara secreta)
  { x: 640, y: 1420, w: 36, h: 140, kind: "breakable", id: "parede-secreta" },
  S(676, 1420, 30, 140), // fundo da câmara (impede atravessar)
  // teto parcial da margem (clima de caverna)
  S(-240, 980, 1100, 60),
  S(1500, 900, 1180, 60),

  // ---------- Galeria dos Casulos (subida) ----------
  S(2680, 1560, 760, 520), // chão da base da galeria
  S(3440, 1560, 500, 520),
  T(3460, 1526, 200),
  W(3020, 1400, 190),
  W(3300, 1250, 180),
  W(3020, 1100, 190),
  W(3300, 950, 180),
  W(3020, 800, 190),
  W(3260, 720, 170),
  S(3480, 640, 1320, 90), // patamar alto: banco, mercador, dash
  S(4800, 640, 420, 90), // ponte
  // vão que pede o Passo de Seda (dash): 5220 -> 5560

  // ---------- Espinhal de Véspera ----------
  S(5560, 640, 760, 90),
  T(5880, 606, 180),
  W(6180, 880, 170),
  W(6440, 1030, 170),
  W(6380, 760, 150), // retorno do Espinhal baixo
  S(6200, 1180, 1080, 140), // chão baixo do espinhal
  T(6480, 1146, 220),
  T(6920, 1146, 96),
  W(6560, 1040, 150), // prateleira do amuleto
  // parede alta para a Forja (pede Garras de Quitina)
  S(7160, 420, 120, 760),

  // ---------- Forja de Quitina (chão y=500) ----------
  S(7280, 500, 1280, 110),
  E(7820, 470, 190),
  W(7560, 350, 170),
  W(7900, 250, 170),
  W(8240, 350, 170),
  W(8580, 700, 150), // descida para a câmara
  W(8480, 590, 150), // degrau de volta à Forja

  // ---------- Câmara da Costureira (arena, chão y=920) ----------
  S(8740, 920, 1260, 400),
  W(8840, 760, 140), // saída da arena antes do chefe
  S(9940, 300, 120, 1020), // parede direita
  { x: 8800, y: 460, w: 34, h: 460, kind: "gate", id: "porta-chefe" },
  W(9050, 740, 170),
  W(9450, 740, 170),
];

export const BENCHES: Bench[] = [
  { id: "margem", x: 320, y: 1560, name: "Banco da Margem" },
  { id: "galeria", x: 3620, y: 640, name: "Banco dos Casulos" },
  { id: "espinhal", x: 5720, y: 640, name: "Banco do Espinhal" },
  { id: "forja", x: 7420, y: 500, name: "Banco da Forja" },
];

export const MERCHANT = { x: 3950, y: 640, name: "Seu Botão, o mascote" };

export const SIGNS: Sign[] = [
  { x: 520, y: 1560, text: "Mover: ◀ ▶ ou A/D. Pular: botão PULAR ou Espaço. Segure para pular mais alto." },
  { x: 900, y: 1560, text: "Agulha: botão AGULHA ou X. No ar, segure ▼ e ataque para quicar nos inimigos e espinhos." },
  { x: 1260, y: 1560, text: "Bater enche o carretel de seda. Toque SEDA para lançar a Lança de Fio; segure SEDA no chão para se costurar (curar)." },
  { x: 1960, y: 1560, text: "Bancos de descanso curam, salvam e viram seu ponto de retorno. Inimigos voltam depois do descanso." },
  { x: 2820, y: 1560, text: "A Galeria sobe. Casulos guardam botões — a moeda de Véspera. Quebre, colete, gaste com o Seu Botão lá em cima." },
  { x: 4450, y: 640, text: "Passo de Seda: botão DASH ou Shift. Atravessa vãos e inimigos num piscar." },
  { x: 5620, y: 640, text: "Espinhos rasgam a máscara. Quique neles com ▼ + AGULHA para atravessar." },
  { x: 6860, y: 1180, text: "Garras de Quitina: encoste numa parede no ar para deslizar e pule de novo para escalar." },
  { x: 7380, y: 500, text: "Sentinelas da Forja aguentam muita agulhada e avançam sem aviso. Dash para trás delas." },
  { x: 8620, y: 500, text: "Adiante, a Costureira Cega. Descanse, costure suas máscaras e entre quando estiver pronta." },
];

export const PICKUPS: Pickup[] = [
  {
    id: "dash",
    kind: "dash",
    x: 4280,
    y: 640,
    title: "Passo de Seda",
    text: "Um avanço rápido costurado no ar. Botão DASH ou Shift — atravessa vãos e inimigos.",
  },
  {
    id: "wall",
    kind: "wall",
    x: 7090,
    y: 1180,
    title: "Garras de Quitina",
    text: "Encoste numa parede no ar para deslizar devagar; pule para escalar parede acima.",
  },
  {
    id: "charm-agulha",
    kind: "charm",
    charmId: "agulha-afiada",
    x: 660,
    y: 1500,
    title: "Amuleto: Agulha Afiada",
    text: "Sua agulha fere o dobro. Equipe no menu (pausa).",
  },
  {
    id: "charm-carretel",
    kind: "charm",
    charmId: "carretel-fundo",
    x: 6630,
    y: 1040,
    title: "Amuleto: Carretel Fundo",
    text: "Guarda +50 de seda. Equipe no menu (pausa).",
  },
  {
    id: "charm-manto",
    kind: "charm",
    charmId: "manto-leve",
    x: 7980,
    y: 250,
    title: "Amuleto: Manto Leve",
    text: "Dash recarrega na metade do tempo e vai mais longe. Equipe no menu (pausa).",
  },
  { id: "cache-1", kind: "buttons", amount: 30, x: 890, y: 1250, title: "Casulo de botões", text: "+30 botões." },
  { id: "cache-2", kind: "buttons", amount: 40, x: 2400, y: 1250, title: "Casulo de botões", text: "+40 botões." },
  { id: "cache-3", kind: "buttons", amount: 50, x: 8320, y: 350, title: "Casulo de botões", text: "+50 botões." },
  {
    id: "mask-boss",
    kind: "mask",
    x: 9350,
    y: 920,
    title: "Coração de Carretel",
    text: "Uma máscara a mais, costurada com o fio da Costureira. Capítulo 1 concluído — Véspera respira de novo.",
  },
];

export const ENEMIES: EnemySpawn[] = [
  // Margem
  { kind: "rastejador", x: 1050, y: 1560, minX: 950, maxX: 1400 },
  { kind: "rastejador", x: 2150, y: 1560, minX: 1950, maxX: 2500 },
  { kind: "vespa", x: 1650, y: 1280 },
  // Galeria
  { kind: "vespa", x: 3220, y: 1180 },
  { kind: "vespa", x: 3220, y: 880 },
  { kind: "cuspidor", x: 3750, y: 1560 },
  { kind: "rastejador", x: 3000, y: 1560, minX: 2750, maxX: 3350 },
  { kind: "saltador", x: 4650, y: 640, minX: 4540, maxX: 4780 },
  // Espinhal
  { kind: "saltador", x: 6150, y: 640, minX: 6080, maxX: 6280 },
  { kind: "vespa", x: 6620, y: 860 },
  { kind: "cuspidor", x: 6300, y: 1180 },
  { kind: "rastejador", x: 6800, y: 1180, minX: 6720, maxX: 6900 },
  { kind: "vespa", x: 6900, y: 980 },
  // Forja
  { kind: "sentinela", x: 7650, y: 500, minX: 7520, maxX: 7780 },
  { kind: "cuspidor", x: 8120, y: 500 },
  { kind: "sentinela", x: 8400, y: 500, minX: 8280, maxX: 8520 },
  { kind: "vespa", x: 8000, y: 330 },
];

export interface CharmDef {
  id: string;
  name: string;
  desc: string;
}

export const CHARMS: CharmDef[] = [
  { id: "agulha-afiada", name: "Agulha Afiada", desc: "Dano da agulha dobrado." },
  { id: "carretel-fundo", name: "Carretel Fundo", desc: "+50 de seda máxima." },
  { id: "manto-leve", name: "Manto Leve", desc: "Dash mais longo e recarga pela metade." },
];

export const BOSS = {
  name: "Madame Tesoura",
  title: "a Costureira Cega de Véspera",
  x: 9450,
  y: 920,
  triggerX: 8920,
};

export const START = { x: 320, y: 1560 };
