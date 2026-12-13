import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { Engine, type HudState, type InputState, type SaveData } from "./game/engine";
import { BENCHES, ZONES, type Zone } from "./game/world";

const LOCAL_KEY = "fio-e-agulha-save";

type Overlay = "none" | "pause" | "map" | "shop" | "sign" | "help";

interface Toast {
  title: string;
  text: string;
  id: number;
}

function readLocalSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveData;
    if (typeof parsed?.bench !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

function MaskIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
      <path
        d="M13 1 C20 1 24 6 24 13 C24 21 19 27 13 29 C7 27 2 21 2 13 C2 6 6 1 13 1 Z"
        fill={filled ? "#ece5d3" : "rgba(236,229,211,0.14)"}
        stroke={filled ? "#8a94b8" : "rgba(236,229,211,0.3)"}
        strokeWidth="1.6"
      />
      <ellipse cx="8.6" cy="13" rx="2.1" ry="3.4" fill={filled ? "#14101e" : "rgba(236,229,211,0.25)"} />
      <ellipse cx="17.4" cy="13" rx="2.1" ry="3.4" fill={filled ? "#14101e" : "rgba(236,229,211,0.25)"} />
      {filled && <path d="M6 22 Q13 26 20 22" stroke="#c62f45" strokeWidth="1.6" fill="none" strokeDasharray="3 2.4" />}
    </svg>
  );
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);

  const [screen, setScreen] = useState<"title" | "play">("title");
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [hud, setHud] = useState<HudState>({
    masks: 5, maxMasks: 5, silk: 0, silkMax: 100, buttons: 0, hasDash: false, hasWall: false,
  });
  const [toast, setToast] = useState<Toast | null>(null);
  const [area, setArea] = useState<Zone | null>(null);
  const [interact, setInteract] = useState<string | null>(null);
  const [boss, setBoss] = useState<{ name: string; frac: number } | null>(null);
  const [dead, setDead] = useState(false);
  const [signText, setSignText] = useState("");
  const [muted, setMuted] = useState(false);
  const [rotated, setRotated] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [shopMsg, setShopMsg] = useState("");
  const [charmMsg, setCharmMsg] = useState("");
  const [mapTick, setMapTick] = useState(0);
  const [saveNote, setSaveNote] = useState("");
  const toastTimer = useRef<number | null>(null);
  const areaTimer = useRef<number | null>(null);

  const saveQuery = useQuery({
    queryKey: ["fio-save"],
    queryFn: () => api.getSave({}),
  });
  const localSaveRef = useRef<SaveData | null>(readLocalSave());
  const serverSave = (saveQuery.data?.save as SaveData | null | undefined) ?? null;
  const existingSave = serverSave ?? localSaveRef.current;
  // Nunca deixar o botão de jogar travado esperando o servidor: com save
  // local, libera na hora; sem save local, espera no máximo 4s.
  const [saveWaitDone, setSaveWaitDone] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSaveWaitDone(true), 4000);
    return () => window.clearTimeout(t);
  }, []);
  const saveReady = !saveQuery.isPending || saveWaitDone || localSaveRef.current !== null;

  const putSave = useMutation({
    mutationFn: (save: SaveData) => api.putSave({ save }),
    onError: () => setSaveNote("Salvo neste aparelho (servidor indisponível agora)."),
  });
  const putSaveRef = useRef(putSave.mutate);
  putSaveRef.current = putSave.mutate;

  const showToast = useCallback((title: string, text: string) => {
    setToast({ title, text, id: Date.now() });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  // ---------- motor ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || engineRef.current) return;
    const engine = new Engine(canvas, {
      onHud: setHud,
      onArea: (zone) => {
        setArea(zone);
        if (areaTimer.current) window.clearTimeout(areaTimer.current);
        areaTimer.current = window.setTimeout(() => setArea(null), 3450);
      },
      onToast: showToast,
      onSign: (text) => {
        setSignText(text);
        setOverlay("sign");
      },
      onInteract: setInteract,
      onBoss: (name, frac) => setBoss(name ? { name, frac } : null),
      onDeath: () => setDead(true),
      onRespawn: () => setDead(false),
      onShop: () => {
        setShopMsg("");
        setOverlay("shop");
      },
      onSave: (save) => {
        try {
          localStorage.setItem(LOCAL_KEY, JSON.stringify(save));
        } catch {
          /* sem espaço: segue só no servidor */
        }
        putSaveRef.current(save);
      },
    });
    engineRef.current = engine;
    engine.attach();
    (window as unknown as { __fio?: Engine }).__fio = engine;
    const ro = new ResizeObserver(() => engine.resize());
    if (wrapRef.current) ro.observe(wrapRef.current);
    const onResize = () => {
      engine.resize();
      setIsPortrait(window.innerHeight > window.innerWidth);
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      engine.detach();
      engineRef.current = null;
    };
  }, [showToast]);

  // pausa quando há overlay
  useEffect(() => {
    const engine = engineRef.current;
    if (engine) engine.paused = overlay !== "none";
    if (overlay === "map") setMapTick((t) => t + 1);
  }, [overlay]);

  useEffect(() => {
    engineRef.current?.audio.setMuted(muted);
  }, [muted]);

  const startGame = useCallback((save: SaveData | null) => {
    const engine = engineRef.current;
    if (!engine) return;
    setConfirmNew(false);
    setOverlay("none");
    setDead(false);
    setBoss(null);
    // Celular em pé: gira o jogo para horizontal dentro da tela (o app
    // trava na vertical). Nada de requestFullscreen/orientation.lock:
    // em webview Android isso congela a página em vez de girar.
    if (window.innerHeight > window.innerWidth) setRotated(true);
    setScreen("play");
    try {
      engine.audio.ensure();
    } catch {
      /* som é opcional: nunca pode travar o início do jogo */
    }
    engine.startPlay(save);
  }, []);

  const newGame = useCallback(() => {
    try {
      localStorage.removeItem(LOCAL_KEY);
    } catch {
      /* ok */
    }
    localSaveRef.current = null;
    void api.resetSave({}).catch(() => undefined);
    startGame(null);
  }, [startGame]);

  const backToTitle = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      const save = engine.getSaveData();
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(save));
      } catch {
        /* ok */
      }
      putSaveRef.current(save);
      engine.toTitle();
    }
    setOverlay("none");
    setScreen("title");
    setBoss(null);
    setDead(false);
  }, []);

  // ---------- teclado ----------
  useEffect(() => {
    const keyMap: Record<string, keyof InputState> = {
      ArrowLeft: "left", KeyA: "left",
      ArrowRight: "right", KeyD: "right",
      ArrowDown: "down", KeyS: "down",
      ArrowUp: "up", KeyW: "up",
      Space: "jump", KeyZ: "jump",
      KeyX: "attack", KeyJ: "attack",
      ShiftLeft: "dash", ShiftRight: "dash", KeyC: "dash", KeyK: "dash",
      KeyV: "silk", KeyL: "silk",
    };
    const down = (ev: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const key = keyMap[ev.code];
      if (key) {
        engine.input[key] = true;
        ev.preventDefault();
      }
      if (ev.code === "KeyE" || ev.code === "Enter") engine.interact();
      if (ev.code === "KeyM") setOverlay((o) => (o === "map" ? "none" : "map"));
      if (ev.code === "Escape" || ev.code === "KeyP") {
        setOverlay((o) => (o === "none" ? "pause" : "none"));
      }
    };
    const up = (ev: KeyboardEvent) => {
      const engine = engineRef.current;
      const key = keyMap[ev.code];
      if (engine && key) engine.input[key] = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const bindTouch = (key: keyof InputState) => ({
    onPointerDown: (ev: React.PointerEvent) => {
      ev.preventDefault();
      (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
      const engine = engineRef.current;
      if (engine) {
        engine.audio.ensure();
        engine.input[key] = true;
      }
    },
    onPointerUp: (ev: React.PointerEvent) => {
      ev.preventDefault();
      const engine = engineRef.current;
      if (engine) engine.input[key] = false;
    },
    onPointerCancel: () => {
      const engine = engineRef.current;
      if (engine) engine.input[key] = false;
    },
    onContextMenu: (ev: React.MouseEvent) => ev.preventDefault(),
  });

  const engine = engineRef.current;
  const shop = overlay === "shop" && engine ? engine.shopState() : null;
  const charms = overlay === "pause" && engine ? engine.charmState() : [];
  void mapTick;
  const map = overlay === "map" && engine ? engine.mapState() : null;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0e17]">
      <div
        className="game-root absolute"
        style={
          rotated
            ? {
                width: "100dvh",
                height: "100dvw",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%) rotate(90deg)",
              }
            : { inset: 0 }
        }
      >
        <div ref={wrapRef} className="absolute inset-0">
          <canvas ref={canvasRef} aria-label="Fio e Agulha — mundo do jogo" />
        </div>

        {/* ---------- HUD ---------- */}
        {screen === "play" && (
          <>
            <div className="pointer-events-none absolute left-3 top-3 z-20">
              <div className="flex gap-0.5" aria-label={`Máscaras: ${hud.masks} de ${hud.maxMasks}`}>
                {Array.from({ length: hud.maxMasks }, (_, i) => (
                  <MaskIcon key={i} filled={i < hud.masks} />
                ))}
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#ece5d3]/85">
                  Seda
                </span>
                <div className="relative h-3.5 w-36 overflow-hidden rounded-full border border-[#ece5d3]/40 bg-black/50">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#c62f45] to-[#ece5d3] transition-[width] duration-150"
                    style={{ width: `${Math.min(100, (hud.silk / hud.silkMax) * 100)}%` }}
                  />
                  <div
                    className="absolute top-0 h-full w-0.5 bg-[#e8c476]"
                    style={{ left: `${(33 / hud.silkMax) * 100}%` }}
                  />
                </div>
                <span className="text-xs font-bold text-[#ece5d3]/90">
                  {hud.silk}/{hud.silkMax}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-[#e8c476]">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="8" cy="8" r="7" fill="#e8c476" stroke="#8a6a2a" strokeWidth="1.6" />
                  <circle cx="5.4" cy="5.4" r="1.3" fill="#8a6a2a" />
                  <circle cx="10.6" cy="5.4" r="1.3" fill="#8a6a2a" />
                  <circle cx="5.4" cy="10.6" r="1.3" fill="#8a6a2a" />
                  <circle cx="10.6" cy="10.6" r="1.3" fill="#8a6a2a" />
                </svg>
                {hud.buttons} botões
              </div>
            </div>

            <div className="absolute right-3 top-3 z-20 flex gap-2">
              <button
                type="button"
                aria-label="Abrir mapa"
                className="touch-btn h-11 w-11 text-base"
                onClick={() => setOverlay("map")}
              >
                🗺
              </button>
              <button
                type="button"
                aria-label={muted ? "Ligar som" : "Silenciar"}
                className="touch-btn h-11 w-11 text-base"
                onClick={() => setMuted((m) => !m)}
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button
                type="button"
                aria-label={rotated ? "Voltar à vertical" : "Girar para horizontal"}
                className="touch-btn h-11 w-11 text-base"
                onClick={() => setRotated((r) => !r)}
              >
                ⟳
              </button>
              <button
                type="button"
                aria-label="Pausar"
                className="touch-btn h-11 w-11 text-base"
                onClick={() => setOverlay("pause")}
              >
                ❚❚
              </button>
            </div>

            {/* faixa de área */}
            {area && (
              <div className="pointer-events-none absolute inset-x-0 top-[16%] z-20 text-center">
                <div className="anim-area font-display text-3xl font-bold uppercase tracking-[0.34em] text-[#ece5d3] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-4xl">
                  {area.name}
                </div>
                <div className="anim-area mt-1 text-sm italic text-[#ece5d3]/80">{area.sub}</div>
              </div>
            )}

            {/* barra do chefe */}
            {boss && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[21%] z-20 mx-auto w-[min(620px,78%)] text-center">
                <div className="font-display text-base font-bold tracking-[0.18em] text-[#ece5d3] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] sm:text-lg">
                  {boss.name}
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded-full border border-[#ece5d3]/50 bg-black/60">
                  <div
                    className="h-full bg-gradient-to-r from-[#7e1d2e] via-[#c62f45] to-[#ff7a8c] transition-[width] duration-200"
                    style={{ width: `${boss.frac * 100}%` }}
                  />
                </div>
              </div>
            )}

            {/* toast */}
            {toast && (
              <div
                key={toast.id}
                className="anim-fade-up pointer-events-none absolute inset-x-0 top-[9%] z-30 mx-auto w-[min(520px,88%)] rounded-2xl border border-[#e8c476]/50 bg-[#0b0e17]/88 px-5 py-3.5 text-center shadow-2xl"
                role="status"
              >
                <div className="font-display text-lg font-bold tracking-wide text-[#e8c476]">
                  {toast.title}
                </div>
                <div className="mt-0.5 text-sm leading-snug text-[#ece5d3]">{toast.text}</div>
              </div>
            )}

            {/* interagir */}
            {interact && overlay === "none" && !dead && (
              <button
                type="button"
                aria-label={interact}
                className="absolute bottom-[24%] left-1/2 z-20 -translate-x-1/2 rounded-full border-2 border-[#e8c476]/80 bg-[#0b0e17]/80 px-5 py-2.5 text-sm font-bold text-[#ece5d3] shadow-xl active:bg-[#c62f45]/70"
                onClick={() => engineRef.current?.interact()}
              >
                ✦ {interact}
              </button>
            )}

            {/* controles de toque */}
            {overlay === "none" && !dead && (
              <>
                <div className="absolute bottom-4 left-3 z-20 flex items-end gap-2.5 pb-safe">
                  <button type="button" aria-label="Mover para a esquerda" className="touch-btn h-[56px] w-[56px] text-2xl landscape:h-[74px] landscape:w-[74px] landscape:text-3xl" {...bindTouch("left")}>
                    ◀
                  </button>
                  <div className="flex flex-col gap-2.5">
                    <button type="button" aria-label="Olhar para cima (ataque para cima)" className="touch-btn h-[40px] w-[40px] text-base landscape:h-[52px] landscape:w-[52px] landscape:text-xl" {...bindTouch("up")}>
                      ▲
                    </button>
                    <button type="button" aria-label="Abaixar (ataque para baixo no ar)" className="touch-btn h-[40px] w-[40px] text-base landscape:h-[52px] landscape:w-[52px] landscape:text-xl" {...bindTouch("down")}>
                      ▼
                    </button>
                  </div>
                  <button type="button" aria-label="Mover para a direita" className="touch-btn h-[56px] w-[56px] text-2xl landscape:h-[74px] landscape:w-[74px] landscape:text-3xl" {...bindTouch("right")}>
                    ▶
                  </button>
                </div>
                <div className="absolute bottom-4 right-3 z-20 flex items-end gap-2.5 pb-safe">
                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      aria-label={hud.hasDash ? "Dash de seda" : "Dash de seda (ainda não desbloqueado — ache o Passo de Seda na Galeria dos Casulos)"}
                      className={`touch-btn h-[48px] w-[48px] text-[9px] tracking-wide landscape:h-[60px] landscape:w-[60px] landscape:text-[10px] ${hud.hasDash ? "" : "opacity-45"}`}
                      {...bindTouch("dash")}
                    >
                      <span className="text-lg leading-none">{hud.hasDash ? "💨" : "🔒"}</span>
                      DASH
                    </button>
                    <button type="button" aria-label="Seda: toque para lançar, segure no chão para curar" className="touch-btn h-[48px] w-[48px] text-[9px] tracking-wide landscape:h-[60px] landscape:w-[60px] landscape:text-[10px]" {...bindTouch("silk")}>
                      <span className="text-lg leading-none">🧵</span>
                      SEDA
                    </button>
                  </div>
                  <button type="button" aria-label="Atacar com a agulha" className="touch-btn h-[58px] w-[58px] text-[9px] tracking-wide landscape:h-[72px] landscape:w-[72px] landscape:text-[10px]" {...bindTouch("attack")}>
                    <span className="text-2xl leading-none">🪡</span>
                    AGULHA
                  </button>
                  <button type="button" aria-label="Pular" className="touch-btn h-[68px] w-[68px] text-[10px] tracking-wide landscape:h-[84px] landscape:w-[84px] landscape:text-[11px]" {...bindTouch("jump")}>
                    <span className="text-3xl leading-none">⬆</span>
                    PULAR
                  </button>
                </div>
              </>
            )}

            {dead && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/72 text-center">
                <div className="anim-fade-up font-display text-4xl font-bold tracking-[0.2em] text-[#ece5d3]">
                  O FIO SE ROMPEU
                </div>
                <div className="mt-2 text-sm text-[#ece5d3]/75">
                  Seus botões ficaram num casulo onde você caiu. Volte e recupere.
                </div>
              </div>
            )}
          </>
        )}

        {/* ---------- tela de título ---------- */}
        {screen === "title" && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-black/45 via-transparent to-black/72 px-5 text-center">
            <div className="anim-fade-up">
              <div className="text-xs font-bold uppercase tracking-[0.5em] text-[#e8c476]">
                o reino em ruínas de Véspera
              </div>
              <h1 className="font-display mt-2 text-6xl font-bold tracking-wide text-[#ece5d3] drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)] sm:text-7xl">
                Fio <span className="text-[#c62f45]">e</span> Agulha
              </h1>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#ece5d3]/88 sm:text-base">
                Lina, a tecelã, atravessa o reino de insetos costurando o caminho com
                agulha e fio. Explore, lute, descanse nos bancos e encare a
                Costureira Cega.
              </p>
            </div>

            <div className="anim-fade-up mt-7 flex w-[min(340px,86vw)] flex-col gap-2.5" style={{ animationDelay: "0.12s" }}>
              {existingSave ? (
                <>
                  <button
                    type="button"
                    disabled={!saveReady}
                    className="rounded-full bg-[#c62f45] px-6 py-3.5 font-display text-xl font-bold tracking-wider text-white shadow-[0_8px_30px_rgba(198,47,69,0.5)] transition active:scale-[0.98] disabled:opacity-50"
                    onClick={() => startGame(existingSave)}
                  >
                    ▶ Continuar
                  </button>
                  {confirmNew ? (
                    <div className="rounded-2xl border border-[#c62f45]/70 bg-[#0b0e17]/90 p-3.5">
                      <p className="text-sm text-[#ece5d3]">
                        Apagar o progresso salvo e começar do zero?
                      </p>
                      <div className="mt-2.5 flex gap-2">
                        <button type="button" className="flex-1 rounded-full bg-[#c62f45] px-4 py-2.5 text-sm font-bold text-white" onClick={newGame}>
                          Sim, novo jogo
                        </button>
                        <button type="button" className="flex-1 rounded-full border border-[#ece5d3]/40 px-4 py-2.5 text-sm font-bold text-[#ece5d3]" onClick={() => setConfirmNew(false)}>
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="rounded-full border-2 border-[#ece5d3]/45 bg-black/45 px-6 py-3 font-display text-lg font-bold tracking-wider text-[#ece5d3] active:scale-[0.98]"
                      onClick={() => setConfirmNew(true)}
                    >
                      Novo jogo
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={!saveReady}
                  className="rounded-full bg-[#c62f45] px-6 py-3.5 font-display text-xl font-bold tracking-wider text-white shadow-[0_8px_30px_rgba(198,47,69,0.5)] transition active:scale-[0.98] disabled:opacity-50"
                  onClick={() => startGame(null)}
                >
                  ▶ {saveReady ? "Começar a costurar" : "Carregando..."}
                </button>
              )}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  className="flex-1 rounded-full border border-[#ece5d3]/35 bg-black/45 px-4 py-2.5 text-sm font-bold text-[#ece5d3]"
                  onClick={() => setOverlay("help")}
                >
                  Como jogar
                </button>
                <button
                  type="button"
                  aria-label={muted ? "Ligar som" : "Silenciar"}
                  className="flex-1 rounded-full border border-[#ece5d3]/35 bg-black/45 px-4 py-2.5 text-sm font-bold text-[#ece5d3]"
                  onClick={() => setMuted((m) => !m)}
                >
                  {muted ? "🔇 Som desligado" : "🔊 Som ligado"}
                </button>
              </div>
              {isPortrait && !rotated && (
                <button
                  type="button"
                  className="rounded-full border border-[#e8c476]/70 bg-[#0b0e17]/85 px-4 py-2.5 text-sm font-bold text-[#e8c476]"
                  onClick={() => setRotated(true)}
                >
                  ⟳ Modo horizontal (girar a tela)
                </button>
              )}
              {rotated && (
                <button
                  type="button"
                  className="rounded-full border border-[#e8c476]/70 bg-[#0b0e17]/85 px-4 py-2.5 text-sm font-bold text-[#e8c476]"
                  onClick={() => setRotated(false)}
                >
                  ⟲ Voltar à vertical
                </button>
              )}
            </div>
            {saveNote && <p className="mt-3 text-xs text-[#e8c476]">{saveNote}</p>}
            <p className="mt-5 max-w-sm text-[11px] leading-relaxed text-[#ece5d3]/55">
              Jogo original feito aqui: mundo, personagens, arte e som próprios,
              inspirado no gênero metroidvania.
            </p>
          </div>
        )}

        {/* ---------- overlays ---------- */}
        {overlay === "help" && (
          <OverlayShell title="Como jogar" onClose={() => setOverlay("none")}>
            <ul className="space-y-2.5 text-left text-sm leading-relaxed text-[#ece5d3]">
              <li><b className="text-[#e8c476]">Mover / pular:</b> botões ◀ ▶ e PULAR (segure para pular mais alto). Teclado: A/D ou setas + Espaço.</li>
              <li><b className="text-[#e8c476]">Agulha:</b> botão AGULHA ou X. No ar, segure ▼ e ataque para <b>quicar</b> em inimigos e espinhos. ▲ + ataque acerta para cima.</li>
              <li><b className="text-[#e8c476]">Seda:</b> bater enche o carretel. Toque SEDA (V) para lançar a Lança de Fio; <b>segure SEDA no chão</b> para se costurar e recuperar 1 máscara. Cada uso gasta 33.</li>
              <li><b className="text-[#e8c476]">Dash e parede:</b> habilidades encontradas pelo caminho — Passo de Seda (DASH/Shift) e Garras de Quitina (encoste na parede e pule).</li>
              <li><b className="text-[#e8c476]">Bancos:</b> descansar cura, salva o progresso e marca o retorno. Inimigos voltam após o descanso.</li>
              <li><b className="text-[#e8c476]">Botões:</b> a moeda de Véspera. Se morrer, ficam num casulo onde você caiu — volte para recuperar.</li>
              <li><b className="text-[#e8c476]">Mapa:</b> botão 🗺 ou tecla M. Abre conforme você explora. Pausa: ❚❚ ou Esc — lá você equipa amuletos (máx. 2).</li>
              <li><b className="text-[#e8c476]">Celular:</b> ao começar, o jogo gira sozinho para horizontal — vire o aparelho de lado. O botão ⟳ no canto volta à vertical.</li>
            </ul>
          </OverlayShell>
        )}

        {overlay === "sign" && (
          <OverlayShell title="Placa antiga" onClose={() => setOverlay("none")}>
            <p className="text-base leading-relaxed text-[#ece5d3]">{signText}</p>
          </OverlayShell>
        )}

        {overlay === "pause" && (
          <OverlayShell title="Pausa" onClose={() => setOverlay("none")}>
            <div className="text-left">
              <div className="font-display text-base font-bold tracking-wider text-[#e8c476]">
                Amuletos do manto (equipe até 2)
              </div>
              <div className="mt-2 space-y-2">
                {charms.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!c.owned}
                    aria-label={c.owned ? `${c.equipped ? "Desequipar" : "Equipar"} ${c.name}` : `${c.name} (ainda não encontrado)`}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      c.equipped
                        ? "border-[#e8c476] bg-[#e8c476]/14"
                        : "border-[#2c3550] bg-black/30"
                    } ${c.owned ? "" : "opacity-45"}`}
                    onClick={() => {
                      const msg = engineRef.current?.toggleCharm(c.id) ?? "";
                      setCharmMsg(msg);
                      setMapTick((t) => t + 1);
                    }}
                  >
                    <span className="text-xl">{c.equipped ? "🪡" : "○"}</span>
                    <span>
                      <span className="block text-sm font-bold text-[#ece5d3]">
                        {c.owned ? c.name : "??? — ainda não encontrado"}
                      </span>
                      <span className="block text-xs text-[#9aa3bd]">
                        {c.owned ? c.desc : "Explore Véspera para achar."}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              {charmMsg && <p className="mt-2 text-xs text-[#e8c476]" role="status">{charmMsg}</p>}

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button type="button" className="rounded-full bg-[#c62f45] px-4 py-3 font-bold text-white" onClick={() => setOverlay("none")}>
                  ▶ Continuar
                </button>
                <button type="button" className="rounded-full border border-[#ece5d3]/40 px-4 py-3 font-bold text-[#ece5d3]" onClick={() => setOverlay("map")}>
                  🗺 Mapa
                </button>
                <button type="button" className="rounded-full border border-[#ece5d3]/40 px-4 py-3 font-bold text-[#ece5d3]" onClick={() => setOverlay("help")}>
                  Como jogar
                </button>
                <button
                  type="button"
                  className="rounded-full border border-[#ece5d3]/40 px-4 py-3 font-bold text-[#ece5d3]"
                  onClick={() => setRotated((r) => !r)}
                >
                  {rotated ? "⟲ Vertical" : "⟳ Horizontal"}
                </button>
              </div>
              <button
                type="button"
                className="mt-2.5 w-full rounded-full border border-[#2c3550] px-4 py-3 text-sm font-bold text-[#9aa3bd]"
                onClick={backToTitle}
              >
                Salvar e voltar ao título
              </button>
            </div>
          </OverlayShell>
        )}

        {overlay === "shop" && shop && (
          <OverlayShell title="Seu Botão, o mascote" onClose={() => setOverlay("none")}>
            <p className="text-sm italic text-[#9aa3bd]">
              "Botões, botões! Tenho de tudo um pouco, tecelã. Você tem{" "}
              <b className="not-italic text-[#e8c476]">{shop.buttons} botões</b>."
            </p>
            <div className="mt-3 space-y-2 text-left">
              {shop.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-xl border border-[#2c3550] bg-black/30 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[#ece5d3]">{item.name}</div>
                    <div className="text-xs text-[#9aa3bd]">{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    disabled={item.owned || shop.buttons < item.price}
                    aria-label={`Comprar ${item.name} por ${item.price} botões`}
                    className="shrink-0 rounded-full bg-[#e8c476] px-3.5 py-2 text-sm font-bold text-[#241a08] disabled:opacity-40"
                    onClick={() => {
                      const msg = engineRef.current?.buy(item.id) ?? "";
                      setShopMsg(msg);
                      setMapTick((t) => t + 1);
                    }}
                  >
                    {item.owned ? "Seu ✓" : `${item.price} ⦿`}
                  </button>
                </div>
              ))}
            </div>
            {shopMsg && <p className="mt-2.5 text-sm text-[#e8c476]" role="status">{shopMsg}</p>}
          </OverlayShell>
        )}

        {overlay === "map" && map && (
          <OverlayShell title="Mapa de Véspera" onClose={() => setOverlay("none")} wide>
            <MapView map={map} />
            <p className="mt-2 text-xs text-[#9aa3bd]">
              O mapa se costura conforme você explora. ✦ = você · 🪑 = banco encontrado.
            </p>
          </OverlayShell>
        )}
      </div>
    </div>
  );
}

function OverlayShell({
  title,
  onClose,
  wide,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/68 px-4 py-5">
      <div
        className={`anim-fade-up max-h-full overflow-y-auto rounded-3xl border border-[#2c3550] bg-[#11172a]/97 p-5 shadow-2xl ${
          wide ? "w-[min(760px,96vw)]" : "w-[min(480px,94vw)]"
        }`}
        role="dialog"
        aria-label={title}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold tracking-wide text-[#ece5d3]">{title}</h2>
          <button
            type="button"
            aria-label={`Fechar ${title}`}
            className="touch-btn h-10 w-10 shrink-0 text-lg"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MapView({
  map,
}: {
  map: {
    explored: string[];
    benchesFound: string[];
    playerCell: { cx: number; cy: number };
    zoneId: string;
  };
}) {
  const cell = 460;
  // zoom automático: enquadra a área explorada (com folga), sem passar do mundo
  const xs = map.explored.map((k) => Number(k.split(",")[0] ?? 0) * cell);
  const ys = map.explored.map((k) => Number(k.split(",")[1] ?? 0) * cell);
  const pad = 620;
  let minX = Math.max(-460, (xs.length ? Math.min(...xs) : 0) - pad);
  let maxX = Math.min(10120, (xs.length ? Math.max(...xs) + cell : 1600) + pad);
  let minY = Math.max(0, (ys.length ? Math.min(...ys) : 900) - pad);
  let maxY = Math.min(2070, (ys.length ? Math.max(...ys) + cell : 1900) + pad);
  if (maxX - minX < 2400) {
    const grow = (2400 - (maxX - minX)) / 2;
    minX = Math.max(-460, minX - grow);
    maxX = Math.min(10120, maxX + grow);
  }
  if (maxY - minY < 1300) {
    const grow = (1300 - (maxY - minY)) / 2;
    minY = Math.max(0, minY - grow);
    maxY = Math.min(2070, maxY + grow);
  }
  const exploredSet = new Set(map.explored);
  const cells = map.explored
    .map((key) => {
      const [cx = 0, cy = 0] = key.split(",").map(Number);
      return { cx, cy };
    })
    .filter((c) => Number.isFinite(c.cx) && Number.isFinite(c.cy));

  const zoneExplored = (zone: (typeof ZONES)[number]) =>
    cells.some((c) => {
      const x = c.cx * cell + cell / 2;
      return x >= zone.x0 && x < zone.x1;
    });

  return (
    <svg
      viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
      className="w-full rounded-2xl border border-[#2c3550] bg-[#0b0e17]"
      role="img"
      aria-label="Mapa das áreas exploradas de Véspera"
    >
      {ZONES.map((zone) =>
        zoneExplored(zone) ? (
          <g key={zone.id}>
            <rect
              x={Math.max(minX, zone.x0)}
              y={minY}
              width={Math.min(maxX, zone.x1) - Math.max(minX, zone.x0)}
              height={maxY - minY}
              fill={zone.glow}
              opacity={zone.id === map.zoneId ? 0.13 : 0.06}
            />
            <text
              x={(Math.max(minX, zone.x0) + Math.min(maxX, zone.x1)) / 2}
              y={190}
              textAnchor="middle"
              fill="#ece5d3"
              fontSize="118"
              fontFamily="Georgia, serif"
              fontWeight="bold"
              opacity="0.92"
            >
              {zone.name}
            </text>
          </g>
        ) : null,
      )}
      {cells.map((c) => (
        <rect
          key={`${c.cx},${c.cy}`}
          x={c.cx * cell + 14}
          y={c.cy * cell + 14}
          width={cell - 28}
          height={cell - 28}
          rx="46"
          fill="#39466a"
          opacity="0.85"
        />
      ))}
      {BENCHES.filter((b) => map.benchesFound.includes(b.id)).map((b) => (
        <text key={b.id} x={b.x} y={b.y - 60} textAnchor="middle" fontSize="150">
          🪑
        </text>
      ))}
      <circle
        cx={map.playerCell.cx * cell + cell / 2}
        cy={map.playerCell.cy * cell + cell / 2}
        r="72"
        fill="#c62f45"
        stroke="#ece5d3"
        strokeWidth="22"
      />
      <text
        x={map.playerCell.cx * cell + cell / 2}
        y={map.playerCell.cy * cell + cell / 2 + 44}
        textAnchor="middle"
        fill="#ffffff"
        fontSize="120"
        fontWeight="bold"
      >
        ✦
      </text>
      {exploredSet.size === 0 && (
        <text x={(minX + maxX) / 2} y={(minY + maxY) / 2} textAnchor="middle" fill="#9aa3bd" fontSize="130" fontFamily="Georgia, serif">
          Explore para costurar o mapa
        </text>
      )}
    </svg>
  );
}
