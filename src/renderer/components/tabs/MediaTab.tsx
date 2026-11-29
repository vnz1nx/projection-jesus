import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Eye,
  Film,
  Image as ImageIcon,
  ListPlus,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  MediaAppearanceConfig,
  MediaImportKind,
  MediaItem,
  ScheduleItemInput,
} from '@shared/types';
import {
  invalidateVideoThumbnail,
  resolveMediaUrl,
  useVideoThumbnail,
} from '../../hooks/useLiveStateSync';
import {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuPosition,
} from '../ui/ContextMenu';

export interface MediaTabProps {
  mediaList: MediaItem[];
  previewBackgroundMedia: MediaItem | null;
  liveBackgroundMedia: MediaItem | null;
  httpBase: string;
  previewEnabled?: boolean;
  onRefreshMedia: () => Promise<void> | void;
  onApplyBackground: (mediaId: string | null, target: 'preview' | 'live' | 'both') => void;
  onAddToSchedule: (item: ScheduleItemInput) => void;
  onEditMedia?: (media: MediaItem) => void;
}

function hasCustomAppearance(appearance?: MediaAppearanceConfig | null): boolean {
  if (!appearance) return false;
  return Object.values(appearance).some((val) => val !== undefined && val !== null);
}

function getEditLabelForMedia(kind: MediaItem['kind']): string {
  if (kind === 'video') return 'Editar Vídeo';
  if (kind === 'image') return 'Editar Imagem';
  return 'Editar Fundo';
}

function buildGeneratorSwatchStyle(item: MediaItem): React.CSSProperties {
  const colors = item.generator_config?.colors ?? ['#0D0F12', '#1D212A', '#B45309'];
  if (item.generator_id === 'particles') {
    return {
      background: `radial-gradient(circle at 28% 35%, ${colors[3] ?? '#FEF3C7'}44 0%, transparent 28%), radial-gradient(circle at 75% 65%, ${colors[2] ?? '#D97706'}55 0%, transparent 38%), linear-gradient(145deg, ${colors[0]} 0%, ${colors[1]} 100%)`,
    };
  }
  if (item.generator_id === 'waves') {
    return {
      background: `radial-gradient(ellipse at 50% 85%, ${colors[2] ?? '#155E75'}99 0%, transparent 62%), linear-gradient(160deg, ${colors[0]} 0%, ${colors[1]} 55%, ${colors[3] ?? '#38BDF8'}55 100%)`,
    };
  }
  return {
    background: `radial-gradient(ellipse at 25% 25%, ${colors[2] ?? '#B45309'}88 0%, transparent 58%), linear-gradient(135deg, ${colors[0]} 0%, ${colors[1]} 58%, ${colors[3] ?? colors[2] ?? '#451A03'}88 100%)`,
  };
}

interface UserMediaCardProps {
  item: MediaItem;
  mediaSrc: string | null;
  isSelected: boolean;
  isPreview: boolean;
  isLive: boolean;
  isDeleting: boolean;
  onSelect: (mediaId: string) => void;
  onDoubleClick: (mediaId: string) => void;
  onContextMenu: (item: MediaItem, e: React.MouseEvent) => void;
  onGoLive: (mediaId: string) => void;
  onAddToSchedule: (item: MediaItem) => void;
  onEdit?: (item: MediaItem) => void;
  onDelete: (item: MediaItem, mediaSrc: string | null) => void;
}

/**
 * Cartão de mídia do usuário 100% leve: vídeos exibem poster JPEG em cache (fila sequencial 1 por vez),
 * sem montar tags <video> simultâneas no DOM.
 */
const UserMediaCard = React.memo<UserMediaCardProps>(
  ({
    item,
    mediaSrc,
    isSelected,
    isPreview,
    isLive,
    isDeleting,
    onSelect,
    onDoubleClick,
    onContextMenu,
    onGoLive,
    onAddToSchedule,
    onEdit,
    onDelete,
  }) => {
    const cardRef = useRef<HTMLDivElement | null>(null);
    const [inView, setInView] = useState(false);

    useEffect(() => {
      if (item.kind !== 'video') return;
      const node = cardRef.current;
      if (!node || typeof IntersectionObserver === 'undefined') {
        setInView(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            setInView(true);
            observer.disconnect();
          }
        },
        { rootMargin: '120px' }
      );
      observer.observe(node);
      return () => observer.disconnect();
    }, [item.kind]);

    const videoPoster = useVideoThumbnail(
      item.kind === 'video' ? mediaSrc : null,
      item.kind === 'video' && inView
    );

    const hasEdits = hasCustomAppearance(item.appearance);
    const editLabel = getEditLabelForMedia(item.kind);

    return (
      <div
        ref={cardRef}
        onClick={() => onSelect(item.id)}
        onDoubleClick={() => onDoubleClick(item.id)}
        onContextMenu={(e) => onContextMenu(item, e)}
        className={`group flex cursor-pointer flex-col overflow-hidden rounded-md border bg-chassis transition-colors ${
          isLive
            ? isSelected
              ? 'border-tally-live ring-1 ring-gold/70'
              : 'border-tally-live/70'
            : isSelected
              ? 'border-gold ring-1 ring-gold/40'
              : isPreview
                ? 'border-tally-preview/70'
                : 'border-white/10 hover:border-gold/50'
        }`}
      >
        <div className="relative aspect-video w-full overflow-hidden bg-well">
          {mediaSrc && item.kind === 'image' && (
            <img
              src={mediaSrc}
              alt={item.name}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          )}
          {item.kind === 'video' &&
            (videoPoster ? (
              <img
                src={videoPoster}
                alt={item.name}
                className="h-full w-full object-cover"
                decoding="async"
                draggable={false}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#0B0D11] text-ink-muted">
                <Film className="h-5 w-5 opacity-55" />
                <span className="font-mono text-[9px]">Miniatura</span>
              </div>
            ))}
          <div className="absolute left-2 top-2 flex items-center gap-1">
            {isLive && (
              <span className="inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-tally-live">
                <span className="tally-led tally-led-live" />
                NO AR
              </span>
            )}
            {isPreview && (
              <span className="inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-tally-preview">
                <span className="tally-led tally-led-preview" />
                PRÉVIA
              </span>
            )}
          </div>
          {hasEdits && (
            <span
              title="Mídia com ajustes personalizados"
              className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-gold/40 bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-gold"
            >
              <SlidersHorizontal className="h-2.5 w-2.5" />
              Editado
            </span>
          )}
          <span className="absolute bottom-1.5 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
            {item.kind === 'video' ? 'Vídeo' : 'Imagem'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
          <span
            className={`min-w-0 truncate text-xs font-medium ${isSelected ? 'text-gold' : 'text-ink'}`}
          >
            {item.name}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(item);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title={editLabel}
                aria-label={editLabel}
                className={`rounded p-1 transition-colors hover:bg-elevated ${
                  hasEdits ? 'text-gold' : 'text-ink-muted hover:text-gold'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToSchedule(item);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              title="Adicionar ao Culto"
              className="rounded p-1 text-ink-muted hover:bg-elevated hover:text-gold"
            >
              <ListPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onGoLive(item.id);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className="rounded bg-tally-live/90 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-tally-live"
            >
              Ao Vivo
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(item, mediaSrc);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              title={isDeleting ? 'Clique para confirmar exclusão' : 'Excluir mídia'}
              className={`rounded px-1 py-0.5 text-[10px] font-medium ${
                isDeleting
                  ? 'bg-tally-live text-white'
                  : 'text-ink-muted hover:bg-elevated hover:text-tally-live'
              }`}
            >
              {isDeleting ? 'Excluir?' : <Trash2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    );
  }
);

export const MediaTab = React.memo(function MediaTab({
  mediaList,
  previewBackgroundMedia,
  liveBackgroundMedia,
  httpBase,
  previewEnabled = true,
  onRefreshMedia,
  onApplyBackground,
  onAddToSchedule,
  onEditMedia,
}: MediaTabProps) {
  const [importingKind, setImportingKind] = useState<MediaImportKind | null>(null);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    position: ContextMenuPosition;
    item: MediaItem;
  } | null>(null);

  const generators = useMemo(
    () => mediaList.filter((m) => m.kind === 'generator'),
    [mediaList]
  );

  const userMedia = useMemo(
    () => mediaList.filter((m) => m.kind === 'video' || m.kind === 'image'),
    [mediaList]
  );

  const handleImport = async (kind: MediaImportKind) => {
    if (!window.pjApi?.media) return;
    setImportingKind(kind);
    try {
      const added = await window.pjApi.media.importDialog(kind);
      if (added.length > 0) {
        await onRefreshMedia();
      }
    } finally {
      setImportingKind(null);
    }
  };

  const deleteMediaDirect = useCallback(
    async (item: MediaItem, mediaSrc: string | null) => {
      if (window.pjApi?.media) {
        await window.pjApi.media.delete(item.id);
        invalidateVideoThumbnail(mediaSrc);
        await onRefreshMedia();
      }
      setConfirmDeleteId(null);
      setSelectedMediaId((prev) => (prev === item.id ? null : prev));
    },
    [onRefreshMedia]
  );

  const handleDeleteMedia = useCallback(
    async (item: MediaItem, mediaSrc: string | null) => {
      if (confirmDeleteId !== item.id) {
        setConfirmDeleteId(item.id);
        return;
      }
      await deleteMediaDirect(item, mediaSrc);
    },
    [confirmDeleteId, deleteMediaDirect]
  );

  const handleAddMediaToSchedule = useCallback(
    (item: MediaItem) => {
      onAddToSchedule({
        kind: 'media',
        ref_id: item.id,
        title: item.name,
        subtitle:
          item.kind === 'generator'
            ? 'Fundo Animado'
            : item.kind === 'video'
              ? 'Vídeo de Fundo'
              : 'Imagem de Fundo',
        payload_json: JSON.stringify({
          mediaId: item.id,
          kind: 'media',
          title: item.name,
          subtitle: item.kind,
          slides: [{ index: 0, label: 'Mídia', text: '' }],
          activeSlideIndex: 0,
        }),
      });
    },
    [onAddToSchedule]
  );

  const handleSelectCard = useCallback((mediaId: string) => {
    setSelectedMediaId(mediaId);
    setConfirmDeleteId(null);
  }, []);

  const handleDoubleClickCard = useCallback(
    (mediaId: string) => {
      setSelectedMediaId(mediaId);
      setConfirmDeleteId(null);
      onApplyBackground(mediaId, previewEnabled ? 'preview' : 'both');
    },
    [onApplyBackground, previewEnabled]
  );

  const handleGoLiveCard = useCallback(
    (mediaId: string) => {
      setSelectedMediaId(mediaId);
      onApplyBackground(mediaId, 'both');
    },
    [onApplyBackground]
  );

  const handleContextMenuCard = useCallback((item: MediaItem, e: React.MouseEvent) => {
    e.preventDefault();
    setSelectedMediaId(item.id);
    setConfirmDeleteId(null);
    setContextMenu({
      position: { x: e.clientX, y: e.clientY },
      item,
    });
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const { item } = contextMenu;
    const isUserMedia = item.kind === 'video' || item.kind === 'image';
    const items: ContextMenuItem[] = [
      {
        id: 'present-live',
        label: 'Apresentar Ao Vivo',
        icon: <Radio className="h-3.5 w-3.5" />,
        variant: 'live',
        onSelect: () => onApplyBackground(item.id, 'both'),
      },
      {
        id: 'present-preview',
        label: 'Apresentar na Prévia',
        icon: <Eye className="h-3.5 w-3.5" />,
        variant: 'preview',
        onSelect: () => onApplyBackground(item.id, 'preview'),
      },
      { id: 'div-1', type: 'divider' },
      {
        id: 'edit-media',
        label: getEditLabelForMedia(item.kind),
        icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
        variant: 'highlight',
        disabled: !onEditMedia,
        onSelect: () => onEditMedia?.(item),
      },
      {
        id: 'add-schedule',
        label: 'Adicionar ao Culto',
        icon: <ListPlus className="h-3.5 w-3.5" />,
        onSelect: () => handleAddMediaToSchedule(item),
      },
    ];

    if (isUserMedia) {
      items.push(
        { id: 'div-2', type: 'divider' },
        {
          id: 'delete-media',
          label: 'Excluir',
          icon: <Trash2 className="h-3.5 w-3.5" />,
          variant: 'danger',
          onSelect: () => void deleteMediaDirect(item, resolveMediaUrl(item, httpBase)),
        }
      );
    }

    return items;
  }, [
    contextMenu,
    deleteMediaDirect,
    handleAddMediaToSchedule,
    httpBase,
    onApplyBackground,
    onEditMedia,
  ]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface">
      {/* Barra superior de importação */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-chassis/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleImport('any')}
            disabled={importingKind !== null || !window.pjApi}
            className="inline-flex items-center gap-1.5 rounded-md bg-gold px-3 py-1.5 text-xs font-semibold text-[#0D0F12] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            {importingKind === 'any' ? 'Importando...' : 'Importar Fundo (Imagem / Vídeo)'}
          </button>

          <button
            type="button"
            onClick={() => void handleImport('video')}
            disabled={importingKind !== null || !window.pjApi}
            title="Importar somente vídeos (MP4, WebM, MOV)"
            className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
          >
            <Film className="h-3.5 w-3.5" />
            {importingKind === 'video' ? 'Importando...' : 'Vídeo'}
          </button>

          <button
            type="button"
            onClick={() => void handleImport('image')}
            disabled={importingKind !== null || !window.pjApi}
            title="Importar somente imagens (JPG, PNG, WebP)"
            className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-gold/50 hover:text-gold disabled:opacity-40"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            {importingKind === 'image' ? 'Importando...' : 'Imagem'}
          </button>

          <button
            type="button"
            onClick={() => onApplyBackground(null, 'both')}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-tally-live/50 hover:text-tally-live"
          >
            <Ban className="h-3.5 w-3.5" />
            Remover fundo
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="tally-led tally-led-preview" />
            Prévia: <strong className="text-ink">{previewBackgroundMedia?.name ?? 'Sem fundo'}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="tally-led tally-led-live" />
            No Ar: <strong className="text-ink">{liveBackgroundMedia?.name ?? 'Sem fundo'}</strong>
          </span>
        </div>
      </div>

      {/* Conteúdo rolável com 2 seções claras */}
      <div className="flex-1 space-y-5 overflow-y-auto p-3">
        {/* Seção 1: Fundos Animados Integrados */}
        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
              <Sparkles className="h-3.5 w-3.5 text-gold" />
              Fundos Animados Integrados (Canvas 60fps — Leves e Offline)
            </div>
            <span className="text-[11px] text-ink-muted">
              1 clique seleciona · Duplo clique envia para {previewEnabled ? 'Prévia' : 'Ao Vivo'} · Botão direito abre opções
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {generators.map((item) => {
              const isSelected = selectedMediaId === item.id;
              const isPreview = previewBackgroundMedia?.id === item.id;
              const isLive = liveBackgroundMedia?.id === item.id;
              const hasEdits = hasCustomAppearance(item.appearance);
              return (
                <div
                  key={item.id}
                  onClick={() => handleSelectCard(item.id)}
                  onDoubleClick={() => handleDoubleClickCard(item.id)}
                  onContextMenu={(e) => handleContextMenuCard(item, e)}
                  className={`group flex cursor-pointer flex-col overflow-hidden rounded-md border bg-chassis transition-colors ${
                    isLive
                      ? isSelected
                        ? 'border-tally-live ring-1 ring-gold/70'
                        : 'border-tally-live/70'
                      : isSelected
                        ? 'border-gold ring-1 ring-gold/40'
                        : isPreview
                          ? 'border-tally-preview/70'
                          : 'border-white/10 hover:border-gold/50'
                  }`}
                >
                  <div
                    className="relative aspect-video w-full overflow-hidden"
                    style={buildGeneratorSwatchStyle(item)}
                  >
                    <div className="absolute left-2 top-2 flex items-center gap-1">
                      {isLive && (
                        <span className="inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-tally-live">
                          <span className="tally-led tally-led-live" />
                          NO AR
                        </span>
                      )}
                      {isPreview && (
                        <span className="inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-tally-preview">
                          <span className="tally-led tally-led-preview" />
                          PRÉVIA
                        </span>
                      )}
                    </div>
                    {hasEdits && (
                      <span
                        title="Fundo com ajustes personalizados"
                        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-gold/40 bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-gold"
                      >
                        <SlidersHorizontal className="h-2.5 w-2.5" />
                        Editado
                      </span>
                    )}
                    <span className="absolute bottom-1.5 right-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                      Canvas
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                    <div className="min-w-0">
                      <div
                        className={`truncate text-xs font-medium ${isSelected ? 'text-gold' : 'text-ink'}`}
                      >
                        {item.name}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {onEditMedia && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditMedia(item);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          title="Editar Fundo"
                          aria-label="Editar Fundo"
                          className={`rounded p-1 transition-colors hover:bg-elevated ${
                            hasEdits ? 'text-gold' : 'text-ink-muted hover:text-gold'
                          }`}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAddMediaToSchedule(item);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title="Adicionar ao Culto"
                        className="rounded p-1 text-ink-muted hover:bg-elevated hover:text-gold"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleGoLiveCard(item.id);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 rounded bg-tally-live/90 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-tally-live"
                      >
                        <Radio className="h-2.5 w-2.5" />
                        Ao Vivo
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Seção 2: Meus Vídeos e Imagens */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
            <Film className="h-3.5 w-3.5 text-ink-secondary" />
            Meus Vídeos & Imagens ({userMedia.length})
          </div>

          {userMedia.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-white/12 bg-chassis/50 px-6 py-7 text-center">
              <p className="text-xs font-medium text-ink">
                Nenhum vídeo ou imagem importado do computador ainda.
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                Importe loops de vídeo MP4/WebM/MOV ou imagens JPG/PNG/WebP. Eles ficam salvos localmente para uso offline com loop suave.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {userMedia.map((item) => (
                <UserMediaCard
                  key={item.id}
                  item={item}
                  mediaSrc={resolveMediaUrl(item, httpBase)}
                  isSelected={selectedMediaId === item.id}
                  isPreview={previewBackgroundMedia?.id === item.id}
                  isLive={liveBackgroundMedia?.id === item.id}
                  isDeleting={confirmDeleteId === item.id}
                  onSelect={handleSelectCard}
                  onDoubleClick={handleDoubleClickCard}
                  onContextMenu={handleContextMenuCard}
                  onGoLive={handleGoLiveCard}
                  onAddToSchedule={handleAddMediaToSchedule}
                  onEdit={onEditMedia}
                  onDelete={(target, src) => void handleDeleteMedia(target, src)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <ContextMenu
        position={contextMenu?.position ?? null}
        header={contextMenu?.item.name}
        items={contextMenuItems}
        onClose={closeContextMenu}
      />
    </div>
  );
});
