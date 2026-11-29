import type {
  AppSettings,
  BackgroundEffects,
  BackgroundPlaybackState,
  BackgroundVideoTelemetry,
  DeckPanelId,
  LibraryTabId,
  LiveCardOverlay,
  LiveState,
  MediaAppearanceConfig,
  MediaItem,
  OutputProfilesMap,
  ProjectionContent,
  SongInput,
  StageAlert,
  StageTimer,
  WorkspaceLayout,
} from './types';

export const CURRENT_LAYOUT_SCHEMA_VERSION = 2;
export const DEFAULT_MONITOR_HEIGHT_PX = 220;
export const MIN_MONITOR_HEIGHT_PX = 130;
export const MAX_MONITOR_HEIGHT_PX = 520;

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayout = {
  libraryDock: 'left',
  deckRatio: 52,
  deckOrder: ['schedule', 'preview', 'live'],
  showSchedule: false,
  showPreview: true,
  showLive: true,
  showLibrary: true,
  showStageBar: true,
  showHeaderShortcuts: false,
  deckWeights: {
    schedule: 20,
    preview: 50,
    live: 50,
  },
  libraryTabOrder: ['bible', 'songs', 'media', 'outputs'],
  visibleLibraryTabs: {
    bible: true,
    songs: true,
    media: true,
    outputs: true,
  },
  monitorScale: 'auto',
  monitorHeightPx: DEFAULT_MONITOR_HEIGHT_PX,
  previewMonitorHeightPx: DEFAULT_MONITOR_HEIGHT_PX,
  liveMonitorHeightPx: DEFAULT_MONITOR_HEIGHT_PX,
  density: 'balanced',
  bibleViewStyle: 'clean-search',
  bibleWorkspaceMode: 'dedicated-page',
  bibleQuickType: true,
  idleScreenMode: 'background',
  layoutSchemaVersion: CURRENT_LAYOUT_SCHEMA_VERSION,
};

function clampMonitorHeightPx(value: unknown): number {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_MONITOR_HEIGHT_PX;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_MONITOR_HEIGHT_PX;
  }
  return Math.round(Math.max(MIN_MONITOR_HEIGHT_PX, Math.min(MAX_MONITOR_HEIGHT_PX, parsed)));
}

function isLegacyV1Layout(partial: Partial<WorkspaceLayout>): boolean {
  if (partial.layoutSchemaVersion !== undefined) {
    return Number(partial.layoutSchemaVersion) < CURRENT_LAYOUT_SCHEMA_VERSION;
  }
  // Objeto completo salvo na v1 (antes de existir layoutSchemaVersion) sempre contém estes campos estruturais
  return (
    'libraryDock' in partial &&
    'deckOrder' in partial &&
    'showSchedule' in partial &&
    'deckWeights' in partial
  );
}

export function mergeWorkspaceLayout(
  partial?: Partial<WorkspaceLayout> | null
): WorkspaceLayout {
  const safe = partial ?? {};

  // Auto-migra layouts salvos na v1 uma única vez para o novo padrão v2, preservando idleScreenMode se válido
  if (partial && isLegacyV1Layout(safe)) {
    const preservedIdle = ['background', 'black', 'logo'].includes(String(safe.idleScreenMode))
      ? (safe.idleScreenMode as WorkspaceLayout['idleScreenMode'])
      : DEFAULT_WORKSPACE_LAYOUT.idleScreenMode;
    return {
      ...DEFAULT_WORKSPACE_LAYOUT,
      deckOrder: [...DEFAULT_WORKSPACE_LAYOUT.deckOrder],
      deckWeights: { ...DEFAULT_WORKSPACE_LAYOUT.deckWeights },
      libraryTabOrder: [...DEFAULT_WORKSPACE_LAYOUT.libraryTabOrder],
      visibleLibraryTabs: { ...DEFAULT_WORKSPACE_LAYOUT.visibleLibraryTabs },
      idleScreenMode: preservedIdle,
      layoutSchemaVersion: CURRENT_LAYOUT_SCHEMA_VERSION,
    };
  }

  const validDeckIds: DeckPanelId[] = ['schedule', 'preview', 'live'];
  const incomingOrder = Array.isArray(safe.deckOrder)
    ? safe.deckOrder.filter((id): id is DeckPanelId => validDeckIds.includes(id))
    : [];
  const deckOrder: DeckPanelId[] = [
    ...new Set([...incomingOrder, ...DEFAULT_WORKSPACE_LAYOUT.deckOrder]),
  ];

  const validTabIds: LibraryTabId[] = ['bible', 'songs', 'media', 'outputs'];
  const incomingTabs = Array.isArray(safe.libraryTabOrder)
    ? safe.libraryTabOrder.filter((id): id is LibraryTabId => validTabIds.includes(id))
    : [];
  const libraryTabOrder: LibraryTabId[] = [
    ...new Set([...incomingTabs, ...DEFAULT_WORKSPACE_LAYOUT.libraryTabOrder]),
  ];

  const legacyMonitorHeight = clampMonitorHeightPx(safe.monitorHeightPx);
  const previewMonitorHeightPx = clampMonitorHeightPx(
    safe.previewMonitorHeightPx ?? legacyMonitorHeight
  );
  const liveMonitorHeightPx = clampMonitorHeightPx(
    safe.liveMonitorHeightPx ?? legacyMonitorHeight
  );

  return {
    ...DEFAULT_WORKSPACE_LAYOUT,
    ...safe,
    deckRatio: Math.max(15, Math.min(85, Number(safe.deckRatio) || DEFAULT_WORKSPACE_LAYOUT.deckRatio)),
    monitorHeightPx: legacyMonitorHeight,
    previewMonitorHeightPx,
    liveMonitorHeightPx,
    deckOrder,
    deckWeights: {
      ...DEFAULT_WORKSPACE_LAYOUT.deckWeights,
      ...(safe.deckWeights ?? {}),
    },
    libraryTabOrder,
    idleScreenMode: ['background', 'black', 'logo'].includes(String(safe.idleScreenMode))
      ? (safe.idleScreenMode as WorkspaceLayout['idleScreenMode'])
      : 'background',
    visibleLibraryTabs: {
      ...DEFAULT_WORKSPACE_LAYOUT.visibleLibraryTabs,
      ...(safe.visibleLibraryTabs ?? {}),
    },
    layoutSchemaVersion: Math.max(
      CURRENT_LAYOUT_SCHEMA_VERSION,
      Number(safe.layoutSchemaVersion) || CURRENT_LAYOUT_SCHEMA_VERSION
    ),
  };
}

export function sanitizeMediaAppearance(
  input?: MediaAppearanceConfig | null
): MediaAppearanceConfig | null {
  if (!input || typeof input !== 'object') {
    return null;
  }

  const out: MediaAppearanceConfig = {};

  const clampNum = (val: unknown, min: number, max: number, precision = 3): number | undefined => {
    if (val === undefined || val === null || val === '') return undefined;
    const n = Number(val);
    if (!Number.isFinite(n)) return undefined;
    const clamped = Math.max(min, Math.min(max, n));
    const factor = 10 ** precision;
    return Math.round(clamped * factor) / factor;
  };

  const brightness = clampNum(input.brightness, 0.3, 1.8, 3);
  if (brightness !== undefined) out.brightness = brightness;

  const contrast = clampNum(input.contrast, 0.5, 1.8, 3);
  if (contrast !== undefined) out.contrast = contrast;

  const saturation = clampNum(input.saturation, 0, 2, 3);
  if (saturation !== undefined) out.saturation = saturation;

  const dim = clampNum(input.dim, 0, 0.9, 3);
  if (dim !== undefined) out.dim = dim;

  const blur = clampNum(input.blur, 0, 24, 2);
  if (blur !== undefined) out.blur = blur;

  const vignette = clampNum(input.vignette, 0, 1, 3);
  if (vignette !== undefined) out.vignette = vignette;

  if (typeof input.tintColor === 'string' && input.tintColor.trim()) {
    out.tintColor = input.tintColor.trim();
  }

  const tintOpacity = clampNum(input.tintOpacity, 0, 0.85, 3);
  if (tintOpacity !== undefined) out.tintOpacity = tintOpacity;

  if (input.objectFit === 'cover' || input.objectFit === 'contain') {
    out.objectFit = input.objectFit;
  }

  const playbackRate = clampNum(input.playbackRate, 0.25, 2, 3);
  if (playbackRate !== undefined) out.playbackRate = playbackRate;

  const startTime = clampNum(input.startTime, 0, 86_400, 3);
  if (startTime !== undefined) out.startTime = startTime;

  if (typeof input.freezeFrame === 'boolean') out.freezeFrame = input.freezeFrame;
  if (typeof input.loop === 'boolean') out.loop = input.loop;
  if (typeof input.overrideTextStyle === 'boolean') {
    out.overrideTextStyle = input.overrideTextStyle;
  }

  if (typeof input.fontFamily === 'string' && input.fontFamily.trim()) {
    out.fontFamily = input.fontFamily.trim();
  }

  const fontSize = clampNum(input.fontSize, 16, 140, 0);
  if (fontSize !== undefined) out.fontSize = fontSize;

  const fontWeight = clampNum(input.fontWeight, 100, 900, 0);
  if (fontWeight !== undefined) out.fontWeight = fontWeight;

  if (typeof input.textColor === 'string' && input.textColor.trim()) {
    out.textColor = input.textColor.trim();
  }

  if (input.textAlign === 'left' || input.textAlign === 'center' || input.textAlign === 'right') {
    out.textAlign = input.textAlign;
  }

  if (
    input.verticalAlign === 'top' ||
    input.verticalAlign === 'center' ||
    input.verticalAlign === 'bottom'
  ) {
    out.verticalAlign = input.verticalAlign;
  }

  if (typeof input.textShadow === 'boolean') out.textShadow = input.textShadow;
  if (typeof input.textOutline === 'boolean') out.textOutline = input.textOutline;

  if (typeof input.textOutlineColor === 'string' && input.textOutlineColor.trim()) {
    out.textOutlineColor = input.textOutlineColor.trim();
  }

  if (typeof input.textBgColor === 'string' && input.textBgColor.trim()) {
    out.textBgColor = input.textBgColor.trim();
  }

  const textBgOpacity = clampNum(input.textBgOpacity, 0, 1, 3);
  if (textBgOpacity !== undefined) out.textBgOpacity = textBgOpacity;

  return Object.keys(out).length > 0 ? out : null;
}

export interface WorkspacePreset {
  id: string;
  name: string;
  description: string;
  layout: WorkspaceLayout;
}

export const WORKSPACE_PRESETS: WorkspacePreset[] = [
  {
    id: 'sidebar-library',
    name: 'Padrão (Biblioteca Lateral + Prévia + No Ar)',
    description: 'Biblioteca à esquerda, Prévia e No Ar lado a lado e Bíblia dedicada (F2)',
    layout: DEFAULT_WORKSPACE_LAYOUT,
  },
  {
    id: 'studio-default',
    name: 'Estúdio Completo (com Programação)',
    description: 'Programação, Prévia, No Ar no topo e Biblioteca embaixo',
    layout: {
      ...DEFAULT_WORKSPACE_LAYOUT,
      libraryDock: 'bottom',
      showSchedule: true,
      deckRatio: 52,
      deckWeights: { schedule: 22, preview: 39, live: 39 },
      bibleViewStyle: 'classic',
      bibleWorkspaceMode: 'tab',
    },
  },
  {
    id: 'holyrics-bible',
    name: 'Estilo Holyrics (Biblioteca Embaixo)',
    description: 'Bíblia em aba exclusiva (F2), Prévia + No Ar no topo e Biblioteca embaixo',
    layout: {
      ...DEFAULT_WORKSPACE_LAYOUT,
      libraryDock: 'bottom',
      showSchedule: false,
      deckRatio: 54,
      deckWeights: { schedule: 20, preview: 50, live: 50 },
      density: 'clean',
      showHeaderShortcuts: false,
      bibleViewStyle: 'clean-search',
      bibleWorkspaceMode: 'dedicated-page',
      bibleQuickType: true,
    },
  },
  {
    id: 'clean-direct',
    name: 'Direto Ao Vivo (Sem Prévia)',
    description: 'Biblioteca à esquerda e monitor No Ar ampliado com envio direto',
    layout: {
      ...DEFAULT_WORKSPACE_LAYOUT,
      libraryDock: 'left',
      showSchedule: false,
      showPreview: false,
      showHeaderShortcuts: false,
      deckRatio: 44,
      deckWeights: { schedule: 20, preview: 50, live: 50 },
      density: 'clean',
      bibleViewStyle: 'clean-search',
      bibleWorkspaceMode: 'dedicated-page',
      bibleQuickType: true,
    },
  },
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  churchName: 'Projection Jesus',
  logoSubtitle: 'Adoração e Palavra',
  overlayEnabled: false,
  overlayPort: 4310,
  outputsLocked: false,
  defaultBibleVersion: 'pt_acf',
  previewEnabled: true,
  workspaceLayout: DEFAULT_WORKSPACE_LAYOUT,
};

export const DEFAULT_BACKGROUND_EFFECTS: BackgroundEffects = {
  dim: 0.35,
  blur: 0,
  saturation: 1,
  playbackRate: 1,
  tintColor: '#090d16',
  vignette: 0.45,
};

export const DEFAULT_BACKGROUND_PLAYBACK: BackgroundPlaybackState = {
  paused: false,
  seekTime: null,
  seekSeq: 0,
  loop: true,
};

export const DEFAULT_BACKGROUND_VIDEO_TELEMETRY: BackgroundVideoTelemetry = {
  mediaId: null,
  currentTime: 0,
  duration: 0,
  paused: false,
  ready: false,
};

export const DEFAULT_LIVE_CARD: LiveCardOverlay = {
  enabled: false,
  title: 'Mensagem',
  name: 'Pastor Titular',
  description: 'Culto de Celebração',
  position: 'bottom-left',
  style: 'glass',
};

export const DEFAULT_STAGE_TIMER: StageTimer = {
  running: false,
  mode: 'countdown',
  seconds: 1800, // 30 minutos
  startedAt: null,
};

export const DEFAULT_STAGE_ALERT: StageAlert = {
  text: '',
  active: false,
};

export const EMPTY_PROJECTION_CONTENT: ProjectionContent = {
  kind: 'empty',
  itemId: null,
  title: '',
  subtitle: '',
  slides: [],
  activeSlideIndex: 0,
};

export const DEFAULT_OUTPUT_PROFILES: OutputProfilesMap = {
  main: {
    kind: 'main',
    enabled: true,
    displayId: null,
    fontFamily: '"Plus Jakarta Sans", sans-serif',
    fontSize: 64,
    fontWeight: 700,
    textColor: '#ffffff',
    textAlign: 'center',
    verticalAlign: 'center',
    textShadow: true,
    textOutline: false,
    paddingX: 96,
    paddingY: 72,
    showBackground: true,
    transitionMs: 260,
  },
  stage: {
    kind: 'stage',
    enabled: true,
    displayId: null,
    fontFamily: '"Plus Jakarta Sans", sans-serif',
    fontSize: 56,
    fontWeight: 700,
    textColor: '#ffffff',
    textAlign: 'left',
    verticalAlign: 'top',
    textShadow: false,
    textOutline: false,
    paddingX: 56,
    paddingY: 44,
    showBackground: false,
    transitionMs: 120,
    backgroundColor: '#050507',
    showNextSlide: true,
    nextSlideColor: '#fbbf24',
    nextSlideSize: 34,
    showClock: true,
    showTimer: true,
    showAlert: true,
  },
  overlay: {
    kind: 'overlay',
    enabled: false,
    displayId: null,
    fontFamily: '"Plus Jakarta Sans", sans-serif',
    fontSize: 36,
    fontWeight: 700,
    textColor: '#ffffff',
    textAlign: 'center',
    verticalAlign: 'bottom',
    textShadow: true,
    textOutline: false,
    paddingX: 48,
    paddingY: 28,
    showBackground: false,
    transitionMs: 220,
    lowerThirdEnabled: true,
    barColor: '#090b10',
    barOpacity: 0.78,
    barBlur: 14,
    maxLines: 2,
    showCardOverlay: true,
    position: 'bottom',
  },
};

// 4 fundos procedurais leves (zero peso no .exe, rodam a 60fps em Canvas/CSS)
export const BUILTIN_GENERATOR_MEDIA: MediaItem[] = [
  {
    id: 'gen-aurora',
    kind: 'generator',
    name: 'Aurora Dourada (Adoração)',
    file_path: null,
    mime_type: null,
    generator_id: 'aurora',
    generator_config: {
      colors: ['#090d1a', '#1e1b4b', '#b45309', '#f59e0b'],
      speed: 1,
      intensity: 0.85,
      accent: '#fbbf24',
      description: 'Ondas suaves em azul profundo e brilho âmbar dourado',
    },
    media_url: null,
    appearance: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'gen-waves',
    kind: 'generator',
    name: 'Ondas Profundas (Santuário)',
    file_path: null,
    mime_type: null,
    generator_id: 'waves',
    generator_config: {
      colors: ['#040711', '#0f2942', '#155e75', '#38bdf8'],
      speed: 1,
      intensity: 0.8,
      accent: '#38bdf8',
      description: 'Fluxo sereno em tons de oceano noturno e ciano suave',
    },
    media_url: null,
    appearance: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'gen-particles',
    kind: 'generator',
    name: 'Partículas de Glória',
    file_path: null,
    mime_type: null,
    generator_id: 'particles',
    generator_config: {
      colors: ['#08080c', '#1c1528', '#d97706', '#fef3c7'],
      speed: 1,
      intensity: 0.9,
      accent: '#fcd34d',
      description: 'Partículas luminosas flutuantes com alto contraste para leitura',
    },
    media_url: null,
    appearance: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'gen-gradient',
    kind: 'generator',
    name: 'Gradiente Editorial (Palavra)',
    file_path: null,
    mime_type: null,
    generator_id: 'gradient',
    generator_config: {
      colors: ['#09090b', '#18181b', '#27201c', '#451a03'],
      speed: 0.7,
      intensity: 0.75,
      accent: '#f59e0b',
      description: 'Fundo limpo e sóbrio ideal para pregação e versículos bíblicos',
    },
    media_url: null,
    appearance: null,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

// 3 músicas de domínio público / exemplo para o app já iniciar utilizável na primeira abertura
export const SEED_SONGS: SongInput[] = [
  {
    id: 'seed-song-1',
    title: 'Quão Grande És Tu',
    artist: 'Hino Tradicional (Domínio Público)',
    key_signature: 'A',
    tags: ['adoração', 'hino', 'clássico'],
    background_media_id: null,
    source: 'seed',
    slides: [
      {
        label: 'Estrofe 1',
        text: 'Senhor, meu Deus, quando eu, maravilhado,\nFico a pensar nas obras de Tuas mãos,\nNo céu azul de estrelas pontilhado,\nO Teu poder mostrando a criação.',
      },
      {
        label: 'Refrão',
        text: 'Então minha alma canta a Ti, Senhor:\nQuão grande és Tu! Quão grande és Tu!\nEntão minha alma canta a Ti, Senhor:\nQuão grande és Tu! Quão grande és Tu!',
      },
      {
        label: 'Estrofe 2',
        text: 'Quando a vagar nas matas e florestas,\nO passaredo alegre ouço a cantar;\nOlhando os montes, vales e campinas,\nEm tudo vejo o Teu poder sem par.',
      },
      {
        label: 'Estrofe 3',
        text: 'Quando eu medito em Teu amor tão grande,\nTeu Filho dando ao mundo pra salvar;\nNa cruz vertendo o Seu precioso sangue,\nMinha alma pôde assim purificar.',
      },
    ],
  },
  {
    id: 'seed-song-2',
    title: 'Castelo Forte',
    artist: 'Martinho Lutero (Domínio Público)',
    key_signature: 'C',
    tags: ['hino', 'fé', 'vitória'],
    background_media_id: null,
    source: 'seed',
    slides: [
      {
        label: 'Estrofe 1',
        text: 'Castelo forte é nosso Deus,\nEspada e bom escudo;\nCom Seu poder defende os Seus\nEm todo transe agudo.',
      },
      {
        label: 'Estrofe 2',
        text: 'A nossa força nada faz,\nEstamos, sim, perdidos;\nMas nosso Deus socorro traz\nE somos protegidos.',
      },
      {
        label: 'Estrofe 3',
        text: 'Defende-nos Jesus,\nO que venceu na cruz,\nSenhor dos altos céus;\nE, sendo o próprio Deus,\nTriunfa na batalha.',
      },
    ],
  },
  {
    id: 'seed-song-3',
    title: 'Santo, Santo, Santo',
    artist: 'Reginald Heber (Domínio Público)',
    key_signature: 'D',
    tags: ['adoração', 'santidade', 'hino'],
    background_media_id: null,
    source: 'seed',
    slides: [
      {
        label: 'Estrofe 1',
        text: 'Santo! Santo! Santo!\nDeus Onipotente!\nCedo de manhã cantaremos Teu louvor.',
      },
      {
        label: 'Estrofe 2',
        text: 'Santo! Santo! Santo!\nDeus Jeová Triúno!\nÉs um só Deus, excelso Criador.',
      },
      {
        label: 'Estrofe 3',
        text: 'Santo! Santo! Santo!\nTodos os remidos,\nJuntos com os anjos, proclamam Teu louvor.',
      },
    ],
  },
];

export function createInitialLiveState(
  outputs: OutputProfilesMap = DEFAULT_OUTPUT_PROFILES,
  settings: AppSettings = DEFAULT_APP_SETTINGS
): LiveState {
  return {
    previewState: { ...EMPTY_PROJECTION_CONTENT },
    liveState: { ...EMPTY_PROJECTION_CONTENT },
    previewEnabled: settings.previewEnabled ?? settings.workspaceLayout?.showPreview ?? true,
    activeSlideIndex: 0,
    nextSlideText: '',
    blackout: false,
    clearText: false,
    hideBackground: false,
    cleanScreen: false,
    idleScreenMode: settings.workspaceLayout?.idleScreenMode ?? 'background',
    logoMode: false,
    backgroundMedia: BUILTIN_GENERATOR_MEDIA[0],
    previewBackgroundMedia: BUILTIN_GENERATOR_MEDIA[0],
    backgroundPlayback: { ...DEFAULT_BACKGROUND_PLAYBACK },
    effects: { ...DEFAULT_BACKGROUND_EFFECTS },
    liveCard: { ...DEFAULT_LIVE_CARD },
    stageTimer: { ...DEFAULT_STAGE_TIMER },
    stageAlert: { ...DEFAULT_STAGE_ALERT },
    outputs,
    churchName: settings.churchName,
    logoSubtitle: settings.logoSubtitle,
    updatedAt: Date.now(),
  };
}
