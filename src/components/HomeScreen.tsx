import React from 'react';
import {
  Play,
  Scan,
  Layers,
  Scissors,
  Image as ImageIcon,
  FolderOpen,
  SlidersHorizontal,
} from 'lucide-react';
import { PreferredMode } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeScreenProps {
  videoCount: number;
  onSelectMode: (mode: PreferredMode, openTrim?: boolean) => void;
  onOpenLibrary: () => void;
  onOpenPhotoEditor: () => void;
  onOpenCustomize: () => void;
}

interface CardTileProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  gradient: string;
  borderColor?: string;
  onClick: () => void;
  compact?: boolean;
}

function CardTile({
  icon,
  title,
  subtitle,
  gradient,
  borderColor = 'rgba(255,255,255,0.16)',
  onClick,
  compact = false,
}: CardTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: gradient, borderColor }}
      className={`group relative w-full rounded-[20px] border text-white transition-all duration-150 hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#31A8FF] flex flex-col items-center justify-center cursor-pointer shadow-lg ${
        compact ? 'min-h-[76px] px-2.5 sm:px-4 py-3' : 'min-h-[120px] sm:min-h-[126px] px-2.5 sm:px-4 py-4 sm:py-5'
      }`}
    >
      <div className="mb-1.5 transition-transform duration-150 group-hover:scale-105">
        {icon}
      </div>
      <span className="text-[12.5px] sm:text-[14px] font-semibold tracking-[0.03em] sm:tracking-[0.04em] leading-tight whitespace-nowrap">
        {title}
      </span>
      <span className="mt-1 text-[10.5px] sm:text-[11px] text-white/75 leading-tight whitespace-nowrap">
        {subtitle}
      </span>
    </button>
  );
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  videoCount,
  onSelectMode,
  onOpenLibrary,
  onOpenPhotoEditor,
  onOpenCustomize,
}) => {
  return (
    <div className="min-h-screen w-full bg-[#0B0F14] flex flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-[460px] flex flex-col items-center">
        {/* Hero Header */}
        <img
          src="/icon.png"
          alt="TRUE NAIN logo"
          className="w-12 h-12 rounded-xl mb-3 shadow-md"
        />
        <h1 className="text-[34px] font-bold tracking-[0.12em] text-white text-center leading-none">
          TRUE NAIN
        </h1>
        <p className="mt-2.5 text-[10.5px] font-semibold tracking-[0.12em] text-[#9E9E9E] text-center uppercase">
          Offline Video Player · Frame Inspector
        </p>

        <div className="w-14 h-[2px] bg-white/20 mt-4 mb-6 rounded-full" />

        {/* Row 1 — Playback modes */}
        <div className="grid grid-cols-2 gap-3 w-full">
          <CardTile
            icon={<Play className="w-6 h-6 fill-white" strokeWidth={1.8} />}
            title="MEDIA PLAYER"
            subtitle="Playback · speeds"
            gradient="linear-gradient(135deg, #31A8FF 0%, #0076D6 100%)"
            onClick={() => onSelectMode('player')}
          />
          <CardTile
            icon={<Scan className="w-6 h-6" strokeWidth={2} />}
            title="FRAME MODE"
            subtitle="Frame inspection"
            gradient="linear-gradient(135deg, #00E5C8 0%, #00897B 100%)"
            onClick={() => onSelectMode('frame')}
          />
        </div>

        {/* Row 2 — Tools */}
        <div className="grid grid-cols-2 gap-3 w-full mt-3">
          <CardTile
            icon={<Layers className="w-6 h-6" strokeWidth={2} />}
            title="EXTRACTOR"
            subtitle="Batch frame export"
            gradient="linear-gradient(135deg, #00C9B7 0%, #00796B 100%)"
            onClick={() => onSelectMode('extractor')}
          />
          <CardTile
            icon={<Scissors className="w-6 h-6" strokeWidth={2} />}
            title="VIDEO EDITOR"
            subtitle="Trim & merge clips"
            gradient="linear-gradient(135deg, #FF9A00 0%, #E65100 100%)"
            onClick={() => onSelectMode('player', true)}
          />
        </div>

        {/* Row 3 — Photo Editor & Library */}
        <div className="grid grid-cols-2 gap-3 w-full mt-3">
          <CardTile
            compact
            icon={<ImageIcon className="w-5 h-5" strokeWidth={2} />}
            title="PHOTO EDITOR"
            subtitle="Crop · rotate · save"
            gradient="linear-gradient(135deg, #6366F1 0%, #4338CA 100%)"
            onClick={onOpenPhotoEditor}
          />
          <CardTile
            compact
            icon={<FolderOpen className="w-5 h-5" strokeWidth={2} />}
            title="VIDEO LIBRARY"
            subtitle={
              videoCount > 0
                ? `${videoCount} saved ${videoCount === 1 ? 'video' : 'videos'}`
                : 'All your videos'
            }
            gradient="linear-gradient(135deg, #1E75C4 0%, #0058A3 100%)"
            onClick={onOpenLibrary}
          />
        </div>

        {/* Full-width Customize Controls Card */}
        <div className="w-full mt-3">
          <CardTile
            compact
            icon={<SlidersHorizontal className="w-5 h-5" strokeWidth={2} />}
            title="CUSTOMIZE CONTROLS"
            subtitle="Buttons · layout · order"
            gradient="linear-gradient(135deg, #242933 0%, #141820 100%)"
            borderColor="rgba(255,255,255,0.14)"
            onClick={onOpenCustomize}
          />
        </div>

        {/* In-App PWA Install Button (auto-hides when already installed) */}
        <div className="w-full mt-3 empty:hidden">
          <PWAInstallButton />
        </div>

        <p className="mt-6 text-[11px] text-[#9E9E9E] text-center">
          100% offline · no internet · no ads
        </p>
      </div>
    </div>
  );
};
