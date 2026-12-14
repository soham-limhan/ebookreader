import { useEffect, useState, type RefObject } from "react";
import type { SpreadMode } from "../types";

export interface BookLayout {
  pageWidth: number;
  pageHeight: number;
  isPortrait: boolean;
  ready: boolean;
}

const COMPACT_WIDTH = 760;
const TABLET_PORTRAIT_MAX_WIDTH = 1024;

export function useBookLayout(
  stageRef: RefObject<HTMLElement | null>,
  aspectRatio: number,
  zoom: number,
  spreadMode: SpreadMode = "auto",
  reservedTop = 84,
): BookLayout {
  const [stageSize, setStageSize] = useState({
    width: 0,
    height: 0,
    padX: 64,
    padY: 108,
  });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    let timer: number | null = null;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const styles = window.getComputedStyle(el);
      const padLeft = Number.parseFloat(styles.paddingLeft) || 0;
      const padRight = Number.parseFloat(styles.paddingRight) || 0;
      const padTop = Number.parseFloat(styles.paddingTop) || 0;
      const padBottom = Number.parseFloat(styles.paddingBottom) || 0;

      setStageSize({
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
        padX: padLeft + padRight,
        padY: Math.max(padTop + padBottom, reservedTop + 16),
      });
    };

    measure();

    const observer = new ResizeObserver(() => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(measure, 150);
    });

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [reservedTop, stageRef]);

  if (stageSize.width === 0 || stageSize.height === 0) {
    return { pageWidth: 420, pageHeight: 580, isPortrait: false, ready: false };
  }

  // Use single-page portrait on phones and tall portrait tablets/iPads;
  // switch to two-page spread when landscape tablet or desktop has room.
  const isTallTablet =
    stageSize.width <= TABLET_PORTRAIT_MAX_WIDTH &&
    stageSize.height > stageSize.width * 1.05;
  const isShortPhoneLandscape = stageSize.height < 460 && stageSize.width < 920;

  const isPortrait =
    spreadMode === "single"
      ? true
      : spreadMode === "spread"
        ? false
        : stageSize.width < COMPACT_WIDTH || isTallTablet || isShortPhoneLandscape;

  const availWidth = Math.max(140, stageSize.width - stageSize.padX);
  const availHeight = Math.max(180, stageSize.height - stageSize.padY);

  const safeRatio = aspectRatio > 0.2 && aspectRatio < 3 ? aspectRatio : 0.72;
  const maxSingleWidth = isPortrait ? availWidth : availWidth / 2;

  let baseWidth = maxSingleWidth;
  let baseHeight = baseWidth / safeRatio;

  if (baseHeight > availHeight) {
    baseHeight = availHeight;
    baseWidth = baseHeight * safeRatio;
  }

  return {
    pageWidth: Math.max(140, Math.round(baseWidth * zoom)),
    pageHeight: Math.max(180, Math.round(baseHeight * zoom)),
    isPortrait,
    ready: true,
  };
}
