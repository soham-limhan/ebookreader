import { useEffect, useState, type RefObject } from "react";

export interface BookLayout {
  pageWidth: number;
  pageHeight: number;
  isPortrait: boolean;
  ready: boolean;
}

const PORTRAIT_BREAKPOINT = 760;

export function useBookLayout(
  stageRef: RefObject<HTMLElement | null>,
  aspectRatio: number,
  zoom: number,
): BookLayout {
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    let timer: number | null = null;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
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
  }, [stageRef]);

  if (stageSize.width === 0 || stageSize.height === 0) {
    return { pageWidth: 420, pageHeight: 580, isPortrait: false, ready: false };
  }

  const isPortrait = stageSize.width < PORTRAIT_BREAKPOINT;
  const horizontalPad = isPortrait ? 24 : 64;
  const verticalPad = isPortrait ? 28 : 56;
  const availWidth = Math.max(240, stageSize.width - horizontalPad);
  const availHeight = Math.max(300, stageSize.height - verticalPad);

  const safeRatio = aspectRatio > 0.2 && aspectRatio < 3 ? aspectRatio : 0.72;
  const maxSingleWidth = isPortrait ? availWidth : availWidth / 2;

  let baseWidth = maxSingleWidth;
  let baseHeight = baseWidth / safeRatio;

  if (baseHeight > availHeight) {
    baseHeight = availHeight;
    baseWidth = baseHeight * safeRatio;
  }

  return {
    pageWidth: Math.max(220, Math.round(baseWidth * zoom)),
    pageHeight: Math.max(300, Math.round(baseHeight * zoom)),
    isPortrait,
    ready: true,
  };
}
