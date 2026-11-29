import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileJson,
  Globe,
  ListPlus,
  Loader2,
  Music2,
  Plus,
  Radio,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { SEED_SONGS } from '@shared/defaults';
import type {
  MediaItem,
  OnlineLyricResult,
  ProjectionContent,
  ScheduleItemInput,
  Song,
  SongInput,
  SongSlide,
} from '@shared/types';
import {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuPosition,
} from '../ui/ContextMenu';

export interface SongsTabProps {
  catalogRevision: number;
  mediaList: MediaItem[];
  previewEnabled?: boolean;
  onPreviewContent: (content: ProjectionContent, backgroundMediaId?: string | null) => void;
  onGoLiveContent: (
    content: ProjectionContent,
    slideIndex?: number,
    backgroundMediaId?: string | null
  ) => void;
  onAddToSchedule: (item: ScheduleItemInput) => void;
  onOpenCatalog: (section: 'bibles' | 'hymnals' | 'local') => void;
  onModalVisibilityChange?: (open: boolean) => void;
}

const FALLBACK_SONGS: Song[] = SEED_SONGS.map((s, i) => ({
  id: s.id ?? `seed-${i}`,
  title: s.title,
  artist: s.artist ?? '',
  key_signature: s.key_signature ?? '',
  tags: s.tags ?? [],
  slides: s.slides,
  background_media_id: s.background_media_id ?? null,
  source: s.source ?? 'seed',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}));

function buildSongProjectionContent(song: Song, slideIndex = 0): ProjectionContent {
  return {
    kind: 'song',
    itemId: song.id,
    title: song.title,
    subtitle: [song.artist, song.key_signature ? `Tom ${song.key_signature}` : '']
      .filter(Boolean)
      .join(' · '),
    slides: song.slides.map((slide, index) => ({
      index,
      label: slide.label || `Slide ${index + 1}`,
      text: slide.text,
    })),
    activeSlideIndex: Math.max(0, Math.min(slideIndex, Math.max(0, song.slides.length - 1))),
  };
}

function serializeSlidesToEditorText(slides: SongSlide[]): string {
  return slides
    .map((s) => (s.label ? `[${s.label}]\n${s.text}` : s.text))
    .join('\n\n');
}

function parseEditorTextToSlides(rawText: string): SongSlide[] {
  const blocks = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks
    .map((block, index) => {
      const lines = block.split('\n');
      const headerMatch = lines[0]?.trim().match(/^\[(.+)\]$/);
      if (headerMatch && lines.length > 1) {
        return {
          label: headerMatch[1].trim(),
          text: lines.slice(1).join('\n').trim(),
        };
      }
      return {
        label: `Estrofe ${index + 1}`,
        text: block,
      };
    })
    .filter((slide) => slide.text.length > 0);
}

const SONG_ROW_HEIGHT = 54;
const SONG_LIST_OVERSCAN = 6;

interface SongRowProps {
  song: Song;
  isSelected: boolean;
  isDeleting: boolean;
  onSelect: (song: Song) => void;
  onDoubleClick: (song: Song) => void;
  onContextMenu: (song: Song, e: React.MouseEvent) => void;
  onAddToSchedule: (song: Song) => void;
  onEdit: (song: Song) => void;
  onDelete: (song: Song) => void;
}

const SongRow = React.memo<SongRowProps>(
  ({
    song,
    isSelected,
    isDeleting,
    onSelect,
    onDoubleClick,
    onContextMenu,
    onAddToSchedule,
    onEdit,
    onDelete,
  }) => (
    <div
      onClick={() => onSelect(song)}
      onDoubleClick={() => onDoubleClick(song)}
      onContextMenu={(e) => onContextMenu(song, e)}
      style={{ height: SONG_ROW_HEIGHT }}
      className={`group flex cursor-pointer items-center justify-between gap-2 border-b border-white/6 px-3 transition-colors ${
        isSelected ? 'bg-elevated' : 'hover:bg-elevated/55'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={`truncate text-xs font-semibold ${isSelected ? 'text-gold' : 'text-ink'}`}
          >
            {song.title}
          </span>
          {song.key_signature && (
            <span className="shrink-0 rounded bg-well px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
              {song.key_signature}
            </span>
          )}
          {song.source === 'harpa' && (
            <span className="shrink-0 rounded bg-gold/15 px-1.5 py-0.5 text-[10px] font-medium text-gold">
              Harpa
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
          <span className="truncate">{song.artist || 'Sem artista'}</span>
          <span>·</span>
          <span className="shrink-0 font-mono tabular-nums">{song.slides.length} slides</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddToSchedule(song);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          title="Adicionar ao Culto"
          className="rounded p-1 text-ink-secondary hover:bg-chassis hover:text-gold"
        >
          <ListPlus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(song);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          title="Editar letra"
          className="rounded p-1 text-ink-secondary hover:bg-chassis hover:text-ink"
        >
          <Edit3 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(song);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          title={isDeleting ? 'Clique novamente para confirmar exclusão' : 'Excluir música'}
          className={`rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
            isDeleting
              ? 'bg-tally-live text-white'
              : 'text-ink-muted hover:bg-chassis hover:text-tally-live'
          }`}
        >
          {isDeleting ? 'Confirmar?' : <Trash2 className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  )
);

export const SongsTab = React.memo(function SongsTab({
  catalogRevision,
  mediaList,
  previewEnabled = true,
  onPreviewContent,
  onGoLiveContent,
  onAddToSchedule,
  onOpenCatalog,
  onModalVisibilityChange,
}: SongsTabProps) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'harpa' | 'mine'>('all');
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [selectedSlideIndex, setSelectedSlideIndex] = useState<number>(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    position: ContextMenuPosition;
    song: Song;
    slideIndex: number;
    source: 'row' | 'stanza';
  } | null>(null);

  // Virtualização leve da lista (640+ hinos sem criar milhares de nós DOM)
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(420);

  // Modal: Editor de Música
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formTitle, setFormTitle] = useState('');
  const [formArtist, setFormArtist] = useState('');
  const [formKey, setFormKey] = useState('');
  const [formTags, setFormTags] = useState('');
  const [formBgId, setFormBgId] = useState<string>('');
  const [formLyrics, setFormLyrics] = useState('');
  const [savingSong, setSavingSong] = useState(false);

  // Modal: Busca Online de Letras (estilo Holyrics)
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineResults, setOnlineResults] = useState<OnlineLyricResult[]>([]);
  const [selectedOnline, setSelectedOnline] = useState<OnlineLyricResult | null>(null);
  const [importingOnline, setImportingOnline] = useState(false);

  useEffect(() => {
    onModalVisibilityChange?.(editorOpen || onlineOpen);
  }, [editorOpen, onlineOpen, onModalVisibilityChange]);

  // Esc fecha modais de SongsTab sem vazar para o Console (impede Clear All acidental)
  useEffect(() => {
    if (!editorOpen && !onlineOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (editorOpen) setEditorOpen(false);
        if (onlineOpen) setOnlineOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editorOpen, onlineOpen]);

  useEffect(() => {
    const el = listContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setListHeight(el.clientHeight || 420);
    const observer = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h && h > 0) setListHeight(h);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const loadSongs = useCallback(async (search = '') => {
    if (window.pjApi?.songs) {
      const list = await window.pjApi.songs.list(search.trim() || undefined);
      setSongs(list);
    } else {
      const lower = search.trim().toLowerCase();
      setSongs(
        lower
          ? FALLBACK_SONGS.filter(
              (s) =>
                s.title.toLowerCase().includes(lower) ||
                s.artist.toLowerCase().includes(lower) ||
                s.slides.some((sl) => sl.text.toLowerCase().includes(lower))
            )
          : FALLBACK_SONGS
      );
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSongs(query);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, catalogRevision, loadSongs]);

  const filteredSongs = useMemo(() => {
    if (sourceFilter === 'harpa') return songs.filter((s) => s.source === 'harpa');
    if (sourceFilter === 'mine') return songs.filter((s) => s.source !== 'harpa');
    return songs;
  }, [songs, sourceFilter]);

  useEffect(() => {
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [query, sourceFilter]);

  const totalListHeight = filteredSongs.length * SONG_ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / SONG_ROW_HEIGHT) - SONG_LIST_OVERSCAN);
  const endIdx = Math.min(
    filteredSongs.length,
    Math.ceil((scrollTop + listHeight) / SONG_ROW_HEIGHT) + SONG_LIST_OVERSCAN
  );
  const visibleSongs = useMemo(
    () => filteredSongs.slice(startIdx, endIdx),
    [filteredSongs, startIdx, endIdx]
  );

  const harpaCount = useMemo(() => songs.filter((s) => s.source === 'harpa').length, [songs]);

  const selectedSong = useMemo(
    () => filteredSongs.find((s) => s.id === selectedSongId) ?? filteredSongs[0] ?? null,
    [filteredSongs, selectedSongId]
  );

  useEffect(() => {
    setSelectedSlideIndex(0);
  }, [selectedSong?.id]);

  const parsedEditorSlides = useMemo(() => parseEditorTextToSlides(formLyrics), [formLyrics]);

  const showTempFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 4000);
  }, []);

  const openNewSongModal = useCallback(() => {
    setEditingId(undefined);
    setFormTitle('');
    setFormArtist('');
    setFormKey('');
    setFormTags('');
    setFormBgId('');
    setFormLyrics('[Estrofe 1]\nDigite a primeira estrofe aqui\n\n[Refrão]\nDigite o refrão aqui');
    setEditorOpen(true);
  }, []);

  const openEditSongModal = useCallback((song: Song) => {
    setEditingId(song.id);
    setFormTitle(song.title);
    setFormArtist(song.artist);
    setFormKey(song.key_signature);
    setFormTags(song.tags.join(', '));
    setFormBgId(song.background_media_id ?? '');
    setFormLyrics(serializeSlidesToEditorText(song.slides));
    setEditorOpen(true);
  }, []);

  const handleSaveSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || parsedEditorSlides.length === 0) return;

    const payload: SongInput = {
      id: editingId,
      title: formTitle.trim(),
      artist: formArtist.trim(),
      key_signature: formKey.trim(),
      tags: formTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      slides: parsedEditorSlides,
      background_media_id: formBgId || null,
      source: 'manual',
    };

    setSavingSong(true);
    try {
      if (window.pjApi?.songs) {
        const saved = await window.pjApi.songs.save(payload);
        await loadSongs(query);
        setSelectedSongId(saved.id);
        setSelectedSlideIndex(0);
        if (previewEnabled) {
          onPreviewContent(buildSongProjectionContent(saved, 0));
        }
        showTempFeedback(`Música "${saved.title}" salva na biblioteca.`);
      } else {
        const localSaved: Song = {
          id: editingId ?? `local-${Date.now()}`,
          title: payload.title,
          artist: payload.artist ?? '',
          key_signature: payload.key_signature ?? '',
          tags: payload.tags ?? [],
          slides: payload.slides,
          background_media_id: payload.background_media_id ?? null,
          source: 'manual',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setSongs((prev) => [localSaved, ...prev.filter((s) => s.id !== localSaved.id)]);
        setSelectedSongId(localSaved.id);
        setSelectedSlideIndex(0);
        if (previewEnabled) {
          onPreviewContent(buildSongProjectionContent(localSaved, 0));
        }
      }
      setEditorOpen(false);
    } finally {
      setSavingSong(false);
    }
  };

  const deleteSongDirect = useCallback(
    async (song: Song) => {
      if (window.pjApi?.songs) {
        await window.pjApi.songs.delete(song.id);
        await loadSongs(query);
      } else {
        setSongs((prev) => prev.filter((s) => s.id !== song.id));
      }
      setConfirmDeleteId(null);
      showTempFeedback(`"${song.title}" removida.`);
    },
    [loadSongs, query, showTempFeedback]
  );

  const handleDeleteSong = useCallback(
    async (song: Song) => {
      if (confirmDeleteId !== song.id) {
        setConfirmDeleteId(song.id);
        return;
      }
      await deleteSongDirect(song);
    },
    [confirmDeleteId, deleteSongDirect]
  );

  const handleImportJson = async () => {
    if (!window.pjApi?.songs) return;
    const res = await window.pjApi.songs.importJsonDialog();
    if (!res.canceled && res.imported > 0) {
      await loadSongs(query);
      showTempFeedback(`${res.imported} música(s) importada(s) do JSON.`);
    }
  };

  const handleSearchOnline = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = onlineQuery.trim();
    if (!trimmed) return;
    setOnlineLoading(true);
    setOnlineError(null);
    setSelectedOnline(null);
    try {
      if (window.pjApi?.lyrics) {
        const results = await window.pjApi.lyrics.searchOnline(trimmed);
        setOnlineResults(results);
        if (results.length > 0) {
          setSelectedOnline(results[0]);
        } else {
          setOnlineError('Nenhuma letra encontrada. Tente informar "Música Artista" ou verifique a conexão.');
        }
      } else {
        setOnlineResults([
          {
            id: 'preview-1',
            title: trimmed,
            artist: 'Ministério de Louvor',
            album: 'Prévia do Console',
            lyrics:
              'Esta é uma prévia da busca online de letras.\nNo aplicativo Electron, a busca consulta LRCLIB e Lyrics.ovh em tempo real.\n\nSanto, Santo, Santo é o Senhor\nToda a terra está cheia da Sua glória.',
            source: 'LRCLIB',
          },
        ]);
        setSelectedOnline({
          id: 'preview-1',
          title: trimmed,
          artist: 'Ministério de Louvor',
          album: 'Prévia do Console',
          lyrics:
            'Esta é uma prévia da busca online de letras.\nNo aplicativo Electron, a busca consulta LRCLIB e Lyrics.ovh em tempo real.\n\nSanto, Santo, Santo é o Senhor\nToda a terra está cheia da Sua glória.',
          source: 'LRCLIB',
        });
      }
    } catch (err) {
      setOnlineError(
        err instanceof Error ? err.message : 'Erro ao consultar letras online. Verifique sua internet.'
      );
    } finally {
      setOnlineLoading(false);
    }
  };

  const handleImportOnlineResult = async () => {
    if (!selectedOnline || importingOnline) return;
    setImportingOnline(true);
    try {
      if (window.pjApi?.lyrics) {
        const imported = await window.pjApi.lyrics.importResult(selectedOnline);
        await loadSongs(query);
        setSelectedSongId(imported.id);
        setSelectedSlideIndex(0);
        if (previewEnabled) {
          onPreviewContent(buildSongProjectionContent(imported, 0));
        }
        showTempFeedback(`"${imported.title}" adicionada à sua biblioteca offline.`);
      } else {
        const slides = parseEditorTextToSlides(selectedOnline.lyrics);
        const imported: Song = {
          id: `online-${Date.now()}`,
          title: selectedOnline.title,
          artist: selectedOnline.artist,
          key_signature: '',
          tags: ['online'],
          slides,
          background_media_id: null,
          source: 'online',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setSongs((prev) => [imported, ...prev]);
        setSelectedSongId(imported.id);
        setSelectedSlideIndex(0);
        if (previewEnabled) {
          onPreviewContent(buildSongProjectionContent(imported, 0));
        }
        showTempFeedback(`"${imported.title}" adicionada à biblioteca.`);
      }
      setOnlineOpen(false);
    } finally {
      setImportingOnline(false);
    }
  };

  const handleAddSongToSchedule = useCallback(
    (song: Song) => {
      const content = buildSongProjectionContent(song, 0);
      onAddToSchedule({
        kind: 'song',
        ref_id: song.id,
        title: song.title,
        subtitle: song.artist || `${song.slides.length} slides`,
        payload_json: JSON.stringify(content),
      });
    },
    [onAddToSchedule]
  );

  // 1 clique apenas seleciona a música no inspetor de estrofes (não envia ao vivo acidentalmente)
  const handleSelectSongRow = useCallback((song: Song) => {
    setSelectedSongId(song.id);
    setSelectedSlideIndex(0);
    setConfirmDeleteId(null);
  }, []);

  // Duplo clique envia para Prévia (quando habilitada) ou direto Ao Vivo (quando Prévia está desligada)
  const handleDoubleClickSongRow = useCallback(
    (song: Song) => {
      setSelectedSongId(song.id);
      setSelectedSlideIndex(0);
      const content = buildSongProjectionContent(song, 0);
      if (previewEnabled) {
        onPreviewContent(content);
      } else {
        onGoLiveContent(content, 0);
      }
    },
    [previewEnabled, onPreviewContent, onGoLiveContent]
  );

  const handleContextMenuSongRow = useCallback((song: Song, e: React.MouseEvent) => {
    e.preventDefault();
    setSelectedSongId(song.id);
    setSelectedSlideIndex(0);
    setConfirmDeleteId(null);
    setContextMenu({
      position: { x: e.clientX, y: e.clientY },
      song,
      slideIndex: 0,
      source: 'row',
    });
  }, []);

  const handleDeleteSongRow = useCallback(
    (song: Song) => {
      void handleDeleteSong(song);
    },
    [handleDeleteSong]
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const { song, slideIndex, source } = contextMenu;
    const items: ContextMenuItem[] = [
      {
        id: 'present-live',
        label: 'Apresentar Ao Vivo',
        icon: <Radio className="h-3.5 w-3.5" />,
        variant: 'live',
        onSelect: () => onGoLiveContent(buildSongProjectionContent(song, slideIndex), slideIndex),
      },
      {
        id: 'present-preview',
        label: 'Apresentar na Prévia',
        icon: <Eye className="h-3.5 w-3.5" />,
        variant: 'preview',
        onSelect: () => onPreviewContent(buildSongProjectionContent(song, slideIndex)),
      },
      { id: 'div-1', type: 'divider' },
      {
        id: 'add-schedule',
        label: 'Adicionar ao Culto',
        icon: <ListPlus className="h-3.5 w-3.5" />,
        variant: 'highlight',
        onSelect: () => handleAddSongToSchedule(song),
      },
      {
        id: 'edit-song',
        label: 'Editar Música',
        icon: <Edit3 className="h-3.5 w-3.5" />,
        onSelect: () => openEditSongModal(song),
      },
    ];

    if (source === 'row') {
      items.push(
        { id: 'div-2', type: 'divider' },
        {
          id: 'delete-song',
          label: 'Excluir',
          icon: <Trash2 className="h-3.5 w-3.5" />,
          variant: 'danger',
          onSelect: () => void deleteSongDirect(song),
        }
      );
    }

    return items;
  }, [
    contextMenu,
    deleteSongDirect,
    handleAddSongToSchedule,
    onGoLiveContent,
    onPreviewContent,
    openEditSongModal,
  ]);

  const contextMenuHeader = contextMenu
    ? contextMenu.source === 'stanza'
      ? `${contextMenu.song.title} · Slide ${contextMenu.slideIndex + 1}`
      : contextMenu.song.title
    : undefined;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface">
      {/* Barra superior de busca e ações */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-chassis/60 px-3 py-2">
        <div className="relative flex min-w-[220px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar música por título, artista ou trecho da letra..."
            className="w-full rounded-md border border-white/12 bg-well py-1.5 pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-gold/60"
            aria-label="Buscar músicas na biblioteca local"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 rounded p-0.5 text-ink-muted hover:text-ink"
              aria-label="Limpar busca de músicas"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {harpaCount > 0 && (
          <div className="flex items-center rounded-md border border-white/10 bg-well p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: `Todas (${songs.length})` },
                { id: 'mine', label: 'Minhas' },
                { id: 'harpa', label: `Harpa (${harpaCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`rounded px-2 py-1 font-medium transition-colors ${
                  sourceFilter === opt.id
                    ? 'bg-elevated text-gold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={openNewSongModal}
          className="inline-flex items-center gap-1.5 rounded-md bg-gold px-2.5 py-1.5 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Música
        </button>

        <button
          type="button"
          onClick={() => {
            setOnlineError(null);
            setOnlineOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-gold/40 bg-gold/10 px-2.5 py-1.5 text-xs font-medium text-gold transition-colors hover:bg-gold/20"
        >
          <Globe className="h-3.5 w-3.5" />
          Buscar Letra Online
        </button>

        <button
          type="button"
          onClick={() => onOpenCatalog('hymnals')}
          className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold"
        >
          <Download className="h-3.5 w-3.5" />
          Importar Harpa / Catálogo
        </button>

        <button
          type="button"
          onClick={handleImportJson}
          disabled={!window.pjApi}
          className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink disabled:opacity-40"
        >
          <FileJson className="h-3.5 w-3.5" />
          Importar JSON
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 border-b border-tally-preview/30 bg-tally-preview/10 px-3.5 py-1.5 text-xs text-tally-preview">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Split principal: Lista de Músicas | Prévia de Estrofes */}
      <div className="grid flex-1 min-h-0 grid-cols-[minmax(280px,1.1fr)_minmax(0,1fr)] divide-x divide-white/10">
        {/* Lista local virtualizada (suporta 640+ hinos com baixo uso de DOM/RAM) */}
        <div
          ref={listContainerRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="relative flex min-h-0 flex-col overflow-y-auto"
        >
          {filteredSongs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center text-xs text-ink-muted">
              <Music2 className="mb-2 h-6 w-6 opacity-40" />
              <p>Nenhuma música encontrada.</p>
              <p className="mt-1">
                Crie uma nova música, use "Buscar Letra Online" ou baixe a Harpa Cristã no Catálogo.
              </p>
            </div>
          ) : (
            <div style={{ height: totalListHeight, position: 'relative', flexShrink: 0 }}>
              <div
                style={{
                  position: 'absolute',
                  top: startIdx * SONG_ROW_HEIGHT,
                  left: 0,
                  right: 0,
                }}
              >
                {visibleSongs.map((song) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    isSelected={selectedSong?.id === song.id}
                    isDeleting={confirmDeleteId === song.id}
                    onSelect={handleSelectSongRow}
                    onDoubleClick={handleDoubleClickSongRow}
                    onContextMenu={handleContextMenuSongRow}
                    onAddToSchedule={handleAddSongToSchedule}
                    onEdit={openEditSongModal}
                    onDelete={handleDeleteSongRow}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Inspetor de estrofes da música selecionada */}
        <div className="flex min-h-0 flex-col bg-chassis/30">
          {selectedSong ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-white/8 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-ink">{selectedSong.title}</div>
                  <div className="truncate text-[11px] text-ink-muted">
                    {selectedSong.artist || 'Biblioteca Local'} · {selectedSong.slides.length} estrofes · Duplo clique:{' '}
                    {previewEnabled ? 'Prévia' : 'Ao Vivo'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddSongToSchedule(selectedSong)}
                    className="inline-flex items-center gap-1 rounded border border-white/12 bg-elevated px-2 py-1 text-[11px] font-medium text-ink hover:border-gold/50 hover:text-gold"
                  >
                    <ListPlus className="h-3 w-3" />
                    + Culto
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onGoLiveContent(buildSongProjectionContent(selectedSong, 0), 0)
                    }
                    className="inline-flex items-center gap-1 rounded bg-tally-live px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                  >
                    <Radio className="h-3 w-3" />
                    Projetar
                  </button>
                </div>
              </div>

              <div className="grid flex-1 grid-cols-1 content-start gap-2 overflow-y-auto p-2.5 sm:grid-cols-2">
                {selectedSong.slides.map((slide, idx) => {
                  const isSlideSelected = selectedSlideIndex === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedSlideIndex(idx)}
                      onDoubleClick={() => {
                        setSelectedSlideIndex(idx);
                        const content = buildSongProjectionContent(selectedSong, idx);
                        if (previewEnabled) {
                          onPreviewContent(content);
                        } else {
                          onGoLiveContent(content, idx);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setSelectedSlideIndex(idx);
                        setContextMenu({
                          position: { x: e.clientX, y: e.clientY },
                          song: selectedSong,
                          slideIndex: idx,
                          source: 'stanza',
                        });
                      }}
                      className={`flex flex-col rounded-md border p-2.5 text-left transition-colors ${
                        isSlideSelected
                          ? 'border-gold bg-elevated'
                          : 'border-white/10 bg-surface hover:border-gold/50 hover:bg-elevated'
                      }`}
                    >
                      <span className="mb-1 font-mono text-[10px] font-semibold text-gold">
                        {idx + 1}. {slide.label || `Slide ${idx + 1}`}
                      </span>
                      <span className="whitespace-pre-line text-xs leading-snug text-ink">
                        {slide.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-ink-muted">
              Selecione uma música à esquerda para visualizar os slides.
            </div>
          )}
        </div>
      </div>

      <ContextMenu
        position={contextMenu?.position ?? null}
        header={contextMenuHeader}
        items={contextMenuItems}
        onClose={closeContextMenu}
      />

      {/* Modal: Editor de Música */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="song-editor-title"
        >
          <form
            onSubmit={handleSaveSong}
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/15 bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-5 py-3">
              <h2 id="song-editor-title" className="text-sm font-semibold text-ink">
                {editingId ? 'Editar Música' : 'Nova Música'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated hover:text-ink"
                aria-label="Fechar editor de música"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[1.2fr_1fr]">
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">
                      Título da música *
                    </label>
                    <input
                      type="text"
                      required
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder="Ex.: Bondade de Deus"
                      className="w-full rounded-md border border-white/12 bg-well px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">
                      Artista / Ministério
                    </label>
                    <input
                      type="text"
                      value={formArtist}
                      onChange={(e) => setFormArtist(e.target.value)}
                      placeholder="Ex.: Isaías Saad"
                      className="w-full rounded-md border border-white/12 bg-well px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">Tom</label>
                    <input
                      type="text"
                      value={formKey}
                      onChange={(e) => setFormKey(e.target.value)}
                      placeholder="Ex.: G, Am"
                      className="w-full rounded-md border border-white/12 bg-well px-3 py-1.5 font-mono text-xs text-ink"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">
                      Fundo padrão
                    </label>
                    <select
                      value={formBgId}
                      onChange={(e) => setFormBgId(e.target.value)}
                      className="w-full rounded-md border border-white/12 bg-well px-3 py-1.5 text-xs text-ink"
                    >
                      <option value="">Manter fundo atual do console</option>
                      {mediaList.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.kind === 'generator' ? 'Animado' : m.kind === 'video' ? 'Vídeo' : 'Imagem'})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-secondary">
                    Tags (separadas por vírgula)
                  </label>
                  <input
                    type="text"
                    value={formTags}
                    onChange={(e) => setFormTags(e.target.value)}
                    placeholder="adoração, ceia, louvor"
                    className="w-full rounded-md border border-white/12 bg-well px-3 py-1.5 text-xs text-ink"
                  />
                </div>

                <div className="flex flex-1 flex-col">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-ink-secondary">
                      Letra (separe slides com uma linha em branco; use [Refrão], [Estrofe 1])
                    </label>
                    <span className="font-mono text-[11px] text-gold">
                      {parsedEditorSlides.length} slide(s)
                    </span>
                  </div>
                  <textarea
                    value={formLyrics}
                    onChange={(e) => setFormLyrics(e.target.value)}
                    rows={12}
                    className="min-h-[220px] flex-1 resize-y rounded-md border border-white/12 bg-well p-3 font-mono text-xs leading-relaxed text-ink"
                  />
                </div>
              </div>

              {/* Prévia ao vivo dos slides gerados */}
              <div className="flex flex-col rounded-md border border-white/10 bg-chassis/70 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-secondary">
                    Prévia dos Slides
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted">
                    Divisão automática
                  </span>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                  {parsedEditorSlides.length === 0 ? (
                    <p className="py-8 text-center text-xs text-ink-muted">
                      Digite a letra à esquerda para gerar os slides.
                    </p>
                  ) : (
                    parsedEditorSlides.map((s, i) => (
                      <div
                        key={i}
                        className="rounded border border-white/8 bg-surface p-2.5"
                      >
                        <div className="mb-1 font-mono text-[10px] font-semibold text-gold">
                          Slide {i + 1} · {s.label}
                        </div>
                        <div className="whitespace-pre-line text-xs leading-snug text-ink">
                          {s.text}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-chassis px-5 py-3">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-elevated hover:text-ink"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingSong || !formTitle.trim() || parsedEditorSlides.length === 0}
                className="rounded-md bg-gold px-4 py-1.5 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {savingSong ? 'Salvando...' : 'Salvar Música'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Buscar Letra Online (estilo Holyrics) */}
      {onlineOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="online-lyrics-title"
        >
          <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/15 bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 bg-chassis px-5 py-3">
              <div className="flex items-center gap-2.5">
                <Globe className="h-4 w-4 text-gold" />
                <div>
                  <h2 id="online-lyrics-title" className="text-sm font-semibold text-ink">
                    Buscar Letra Online
                  </h2>
                  <p className="text-[11px] text-ink-secondary">
                    Pesquise por título ou artista, confira a letra e importe direto para a biblioteca offline.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOnlineOpen(false)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated hover:text-ink"
                aria-label="Fechar busca online de letras"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSearchOnline}
              className="flex items-center gap-2 border-b border-white/10 bg-surface px-5 py-3"
            >
              <div className="relative flex flex-1 items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-ink-muted" />
                <input
                  type="text"
                  autoFocus
                  value={onlineQuery}
                  onChange={(e) => setOnlineQuery(e.target.value)}
                  placeholder="Ex.: Lugar Secreto Gabriela Rocha, Quão Grande é o Meu Deus, Porque Ele Vive..."
                  className="w-full rounded-md border border-white/12 bg-well py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-muted"
                />
              </div>
              <button
                type="submit"
                disabled={onlineLoading || !onlineQuery.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-gold px-4 py-2 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {onlineLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Buscando...
                  </>
                ) : (
                  'Buscar'
                )}
              </button>
            </form>

            <div className="grid flex-1 min-h-[360px] grid-cols-1 divide-y divide-white/10 overflow-hidden md:grid-cols-[300px_minmax(0,1fr)] md:divide-x md:divide-y-0">
              {/* Lista de resultados */}
              <div className="overflow-y-auto bg-chassis/50 divide-y divide-white/6">
                {onlineError && (
                  <div className="p-4 text-xs text-tally-live">{onlineError}</div>
                )}
                {!onlineLoading && onlineResults.length === 0 && !onlineError && (
                  <div className="p-5 text-center text-xs text-ink-muted">
                    Digite o nome da música ou artista acima para consultar as letras disponíveis.
                  </div>
                )}
                {onlineResults.map((res) => {
                  const active = selectedOnline?.id === res.id;
                  return (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => setSelectedOnline(res)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        active ? 'bg-elevated' : 'hover:bg-elevated/60'
                      }`}
                    >
                      <div className={`text-xs font-semibold ${active ? 'text-gold' : 'text-ink'}`}>
                        {res.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-ink-secondary">{res.artist}</div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-ink-muted">
                        <span className="truncate">{res.album || 'Single'}</span>
                        <span className="ml-2 shrink-0 rounded bg-well px-1.5 py-0.5 font-mono">
                          {res.source}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Prévia da letra */}
              <div className="flex min-h-0 flex-col bg-surface">
                {selectedOnline ? (
                  <>
                    <div className="flex items-center justify-between gap-3 border-b border-white/8 bg-chassis/40 px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-ink">
                          {selectedOnline.title}
                        </div>
                        <div className="truncate text-xs text-ink-secondary">
                          {selectedOnline.artist}
                          {selectedOnline.album ? ` · ${selectedOnline.album}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleImportOnlineResult}
                        disabled={importingOnline}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-tally-preview px-3.5 py-2 text-xs font-semibold text-[#0A0C0F] transition-opacity hover:opacity-90 disabled:opacity-40"
                      >
                        {importingOnline ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Adicionar à Minha Biblioteca
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4">
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-ink">
                        {selectedOnline.lyrics}
                      </pre>
                    </div>
                  </>
                ) : (
                  <div className="flex h-full items-center justify-center p-6 text-xs text-ink-muted">
                    Selecione um resultado à esquerda para ler a letra completa antes de importar.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
