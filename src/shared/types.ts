// Contratos TypeScript compartilhados entre Main Process (Electron), Preload, Renderer e OBS Overlay.

export interface SongSlide {
  label: string;
  text: string;
}

export type SongSource = 'manual' | 'harpa' | 'online' | 'import' | 'seed';

export interface Song {
  id: string;
  title: string;
  artist: string;
  key_signature: string;
  tags: string[];
  slides: SongSlide[];
  background_media_id: string | null;
  source: SongSource;
  created_at: string;
  updated_at: string;
}

export interface SongInput {
  id?: string;
  title: string;
  artist?: string;
  key_signature?: string;
  tags?: string[];
  slides: SongSlide[];
  background_media_id?: string | null;
  source?: SongSource;
}

export interface BibleVersion {
  code: string;
  name: string;
  language: string;
  installed: boolean;
  source_url: string | null;
  verse_count: number;
}

export interface BibleVerse {
  version_code: string;
  book_abbrev: string;
  book_name: string;
  book_index: number;
  chapter: number;
  verse: number;
  text: string;
}

export interface BibleBookInfo {
  book_index: number;
  book_abbrev: string;
  book_name: string;
  chapters_count: number;
  /** Contagem de versículos por capítulo (índice 0 = capítulo 1), pré-calculada em cache */
  chapter_verse_counts?: number[];
}

export interface BibleBookSuggestion {
  book_index: number;
  book_abbrev: string;
  book_name: string;
  chapters_count: number;
  matchedAlias?: string;
}

export interface ParsedBibleReference {
  book_index: number;
  book_abbrev: string;
  book_name: string;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
  /** Lista explícita de versículos quando informado ex.: "jo 3:16,18" ou "jo 3:16-18,20" */
  verses?: number[];
}

export interface BibleSearchResult {
  mode: 'reference' | 'text';
  query: string;
  versionCode: string;
  parsedReference: ParsedBibleReference | null;
  verses: BibleVerse[];
}

export type MediaKind = 'video' | 'image' | 'generator';

export type MediaImportKind = 'any' | 'all' | 'video' | 'image';

export type GeneratorId = 'aurora' | 'waves' | 'particles' | 'gradient';

export interface GeneratorConfig {
  colors: string[];
  speed: number;
  intensity: number;
  accent?: string;
  description?: string;
}

export interface MediaAppearanceConfig {
  /** Brilho 0.3..1.8 (1 = normal) */
  brightness?: number;
  /** Contraste 0.5..1.8 (1 = normal) */
  contrast?: number;
  /** Saturação 0..2 (1 = normal) */
  saturation?: number;
  /** Escurecimento 0..0.9 */
  dim?: number;
  /** Desfoque em px 0..24 */
  blur?: number;
  /** Vinheta 0..1 */
  vignette?: number;
  /** Cor de filtro/tingimento hex */
  tintColor?: string;
  /** Opacidade do filtro/tingimento 0..0.85 */
  tintOpacity?: number;
  /** Enquadramento da imagem/vídeo */
  objectFit?: 'cover' | 'contain';
  /** Velocidade do vídeo 0.25..2 */
  playbackRate?: number;
  /** Ponto inicial do vídeo em segundos */
  startTime?: number;
  /** Iniciar travado em frame estático */
  freezeFrame?: boolean;
  /** Repetição contínua do vídeo */
  loop?: boolean;
  /** Ativa sobrescrita de estilo da letra específica desta mídia */
  overrideTextStyle?: boolean;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  textColor?: string;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'center' | 'bottom';
  textShadow?: boolean;
  textOutline?: boolean;
  textOutlineColor?: string;
  textBgColor?: string;
  textBgOpacity?: number;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  name: string;
  file_path: string | null;
  mime_type: string | null;
  generator_id: GeneratorId | null;
  generator_config: GeneratorConfig | null;
  /** Aparência personalizada salva por mídia (filtros, vídeo e estilo de texto) */
  appearance?: MediaAppearanceConfig | null;
  /** URL segura pronta para uso no renderer (pj-media://media/<id>) */
  media_url: string | null;
  created_at: string;
}

export interface GoLiveOptions {
  /** Quando true (botão IR AO VIVO da Prévia), promove também previewBackgroundMedia se diferir do fundo ao vivo */
  includePreviewBackground?: boolean;
}

export type ScheduleItemKind = 'song' | 'bible' | 'media' | 'card';

export interface ScheduleItem {
  id: string;
  position: number;
  kind: ScheduleItemKind;
  ref_id: string | null;
  title: string;
  subtitle: string;
  payload_json: string;
}

export interface ScheduleItemInput {
  id?: string;
  kind: ScheduleItemKind;
  ref_id?: string | null;
  title: string;
  subtitle?: string;
  payload_json?: string;
}

export type LiveCardPosition = 'bottom-left' | 'bottom-center' | 'center' | 'top-left';
export type LiveCardStyle = 'glass' | 'solid' | 'editorial';

export interface LiveCardOverlay {
  enabled: boolean;
  title: string;
  name: string;
  description: string;
  position: LiveCardPosition;
  style: LiveCardStyle;
}

export interface BackgroundEffects {
  /** Escurecimento 0..0.9 */
  dim: number;
  /** Desfoque em px 0..24 */
  blur: number;
  /** Saturação 0..2 (1 = normal) */
  saturation: number;
  /** Velocidade do vídeo/animação 0.25..2 */
  playbackRate: number;
  /** Cor de tingimento hex (ex.: #090d16) */
  tintColor: string;
  /** Vinheta 0..1 */
  vignette: number;
}

export interface BackgroundPlaybackState {
  /** Quando true, congela o vídeo de fundo no frame exato atual (modo imagem estática) */
  paused: boolean;
  /** Alvo de seek em segundos (aplicado quando seekSeq muda; null = sem seek pendente) */
  seekTime: number | null;
  /** Contador monotônico para aplicar seeks repetidos ao mesmo segundo */
  seekSeq: number;
  /** Repetição contínua do vídeo de fundo */
  loop: boolean;
}

/** Telemetria leve separada do LiveState (reportada ~2-4Hz do Telão apenas ao Console) */
export interface BackgroundVideoTelemetry {
  mediaId: string | null;
  currentTime: number;
  duration: number;
  paused: boolean;
  ready: boolean;
}

export type OutputKind = 'main' | 'stage' | 'overlay';

export interface BaseOutputProfile {
  kind: OutputKind;
  enabled: boolean;
  displayId: number | null;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  textColor: string;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'center' | 'bottom';
  textShadow: boolean;
  textOutline: boolean;
  paddingX: number;
  paddingY: number;
  showBackground: boolean;
  transitionMs: number;
}

export interface MainOutputProfile extends BaseOutputProfile {
  kind: 'main';
}

export interface StageOutputProfile extends BaseOutputProfile {
  kind: 'stage';
  backgroundColor: string;
  showNextSlide: boolean;
  nextSlideColor: string;
  nextSlideSize: number;
  showClock: boolean;
  showTimer: boolean;
  showAlert: boolean;
}

export interface OverlayOutputProfile extends BaseOutputProfile {
  kind: 'overlay';
  lowerThirdEnabled: boolean;
  barColor: string;
  barOpacity: number;
  barBlur: number;
  maxLines: number;
  showCardOverlay: boolean;
  position: 'bottom' | 'top' | 'center';
}

export type OutputProfile = MainOutputProfile | StageOutputProfile | OverlayOutputProfile;

export interface OutputProfilesMap {
  main: MainOutputProfile;
  stage: StageOutputProfile;
  overlay: OverlayOutputProfile;
}

export interface ProjectionSlide {
  index: number;
  label: string;
  text: string;
  reference?: string;
}

export interface ProjectionContent {
  kind: 'empty' | 'song' | 'bible' | 'media' | 'card';
  itemId: string | null;
  title: string;
  subtitle: string;
  slides: ProjectionSlide[];
  activeSlideIndex: number;
}

export interface StageTimer {
  running: boolean;
  mode: 'countdown' | 'countup';
  /** Duração total (em countdown) ou base (em countup) em segundos */
  seconds: number;
  /** Timestamp epoch ms de quando o timer foi iniciado/retomado */
  startedAt: number | null;
}

export interface StageAlert {
  text: string;
  active: boolean;
}

export type IdleScreenMode = 'background' | 'black' | 'logo';

export interface LiveState {
  previewState: ProjectionContent;
  liveState: ProjectionContent;
  /** Quando false, selecionar/enviar um item vai direto ao vivo sem passar pela prévia */
  previewEnabled: boolean;
  activeSlideIndex: number;
  nextSlideText: string;
  blackout: boolean;
  clearText: boolean;
  /** Tela sem vídeo/imagem/gerador: fundo preto liso, texto continua */
  hideBackground: boolean;
  /** Tela limpa: esconde texto e placa ao vivo, mantém só o fundo */
  cleanScreen: boolean;
  /** O que a saída mostra quando nada foi projetado */
  idleScreenMode: IdleScreenMode;
  logoMode: boolean;
  backgroundMedia: MediaItem | null;
  previewBackgroundMedia: MediaItem | null;
  /** Controle isolado de reprodução/congelamento (freeze) e seek do vídeo de fundo */
  backgroundPlayback: BackgroundPlaybackState;
  effects: BackgroundEffects;
  liveCard: LiveCardOverlay;
  stageTimer: StageTimer;
  stageAlert: StageAlert;
  outputs: OutputProfilesMap;
  churchName: string;
  logoSubtitle: string;
  updatedAt: number;
}

export type LiveStatePatch = Partial<
  Omit<
    LiveState,
    'effects' | 'liveCard' | 'stageTimer' | 'stageAlert' | 'outputs' | 'backgroundPlayback'
  >
> & {
  effects?: Partial<BackgroundEffects>;
  liveCard?: Partial<LiveCardOverlay>;
  stageTimer?: Partial<StageTimer>;
  stageAlert?: Partial<StageAlert>;
  backgroundPlayback?: Partial<BackgroundPlaybackState>;
};

export interface DisplayInfo {
  id: number;
  label: string;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  workArea: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  scaleFactor: number;
  isPrimary: boolean;
  internal: boolean;
}

export interface OutputRuntimeStatus {
  mainOpen: boolean;
  stageOpen: boolean;
  mainDisplayId: number | null;
  stageDisplayId: number | null;
  overlayEnabled: boolean;
  overlayRunning: boolean;
  overlayPort: number;
  overlayUrl: string;
  overlayWsUrl: string;
  overlayClients: number;
}

export type CatalogCategory = 'bible' | 'hymnal' | 'songs';

export interface OnboardingCatalogItem {
  id: string;
  category: CatalogCategory;
  code: string;
  name: string;
  description: string;
  language: string;
  sizeLabel: string;
  sourceUrl: string;
  installed: boolean;
  itemCount: number;
  bundled?: boolean;
}

export interface CatalogDownloadProgress {
  itemId: string;
  status: 'idle' | 'downloading' | 'parsing' | 'importing' | 'done' | 'error';
  progress: number;
  message: string;
  error?: string;
}

export interface OnlineLyricResult {
  id: string;
  title: string;
  artist: string;
  album: string;
  lyrics: string;
  source: string;
  durationSec?: number;
}

export interface HolyricsImportProgress {
  stage: 'detecting' | 'scanning' | 'media' | 'appearances' | 'songs' | 'bibles' | 'done' | 'error';
  message: string;
  percent: number;
}

export interface HolyricsImportResult {
  ok: boolean;
  canceled?: boolean;
  sourcePath?: string;
  detectedAutomatically?: boolean;
  imagesImported: number;
  videosImported: number;
  appearancesApplied: number;
  songsImported: number;
  biblesImported: number;
  bibleNames: string[];
  skippedDuplicates: number;
  warnings: string[];
  message: string;
}

export type DeckPanelId = 'schedule' | 'preview' | 'live';
export type LibraryTabId = 'bible' | 'songs' | 'media' | 'outputs';
export type LibraryDockPosition = 'bottom' | 'left' | 'right' | 'top';
export type UiDensity = 'clean' | 'balanced' | 'studio';
export type MonitorScaleMode = 'compact' | 'auto' | 'large';
export type BibleViewStyle = 'classic' | 'clean-search';
export type BibleWorkspaceMode = 'tab' | 'dedicated-page';

export interface WorkspaceLayout {
  libraryDock: LibraryDockPosition;
  deckRatio: number;
  deckOrder: DeckPanelId[];
  showSchedule: boolean;
  showPreview: boolean;
  showLive: boolean;
  showLibrary: boolean;
  showStageBar: boolean;
  showHeaderShortcuts: boolean;
  deckWeights: Record<DeckPanelId, number>;
  libraryTabOrder: LibraryTabId[];
  visibleLibraryTabs: Record<LibraryTabId, boolean>;
  monitorScale: MonitorScaleMode;
  /** Altura customizada legada (fallback compartilhado) dos monitores 16:9 em px (130..520) */
  monitorHeightPx?: number;
  /** Altura customizada independente do monitor 16:9 da Prévia em px (130..520) */
  previewMonitorHeightPx?: number;
  /** Altura customizada independente do monitor 16:9 do No Ar em px (130..520) */
  liveMonitorHeightPx?: number;
  density: UiDensity;
  bibleViewStyle: BibleViewStyle;
  bibleWorkspaceMode: BibleWorkspaceMode;
  bibleQuickType: boolean;
  idleScreenMode: IdleScreenMode;
  /** Versão do schema de layout para migração única v1 -> v2 */
  layoutSchemaVersion?: number;
}

export interface AppSettings {
  onboardingCompleted: boolean;
  churchName: string;
  logoSubtitle: string;
  overlayEnabled: boolean;
  overlayPort: number;
  outputsLocked: boolean;
  defaultBibleVersion: string;
  previewEnabled?: boolean;
  workspaceLayout?: WorkspaceLayout;
}
