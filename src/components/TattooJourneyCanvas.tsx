import { useEffect, useRef } from 'react';
import { GalleryScene, type ExploreViewPreset } from '../three/GalleryScene';
import type { SeasonId } from '../data/seasons';
import type { PlacementId } from '../types';

interface TattooJourneyCanvasProps {
  progress: number;
  activeChapter: PlacementId | null;
  freeExplore: boolean;
  explorePreset?: ExploreViewPreset;
  season: SeasonId;
  onSelectPlacement: (id: PlacementId) => void;
  onHoverPlacement: (id: PlacementId | null) => void;
}

export function TattooJourneyCanvas({
  progress,
  activeChapter,
  freeExplore,
  explorePreset = 'full',
  season,
  onSelectPlacement,
  onHoverPlacement,
}: TattooJourneyCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GalleryScene | null>(null);
  const callbacksRef = useRef({ onSelectPlacement, onHoverPlacement });
  callbacksRef.current = { onSelectPlacement, onHoverPlacement };
  const initialSeasonRef = useRef(season);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new GalleryScene(
      el,
      {
        onSelectPlacement: (id) => callbacksRef.current.onSelectPlacement(id),
        onHoverPlacement: (id) => callbacksRef.current.onHoverPlacement(id),
      },
      initialSeasonRef.current,
    );
    sceneRef.current = scene;

    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setProgress(progress);
  }, [progress]);

  useEffect(() => {
    sceneRef.current?.setActiveChapter(activeChapter);
  }, [activeChapter]);

  useEffect(() => {
    sceneRef.current?.setFreeExplore(freeExplore);
  }, [freeExplore]);

  useEffect(() => {
    if (freeExplore) {
      sceneRef.current?.setExplorePreset(explorePreset);
    }
  }, [explorePreset, freeExplore]);

  useEffect(() => {
    sceneRef.current?.setSeason(season);
  }, [season]);

  return (
    <div
      ref={containerRef}
      className={`journey-canvas ${freeExplore ? 'is-interactive' : ''}`}
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0 }}
      aria-label="Interactive 3D photorealistic studio figure highlighting Tattoos by Helen placement markers"
    />
  );
}
