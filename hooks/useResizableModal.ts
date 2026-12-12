/**
 * Resizable, viewport-clamped modal window behaviour for the settings dialog.
 *
 * Purpose: own the modal's size state, the drag-to-resize gesture, window-resize clamping, the
 * themed scrollbar style, and the overlay-click guard that stops a resize from closing the modal.
 * Extracted from `SettingsModal.tsx` to keep that file under the 500-line limit.
 *
 * External dependencies: DOM (window pointer/resize events, document.body styles, <style> tag).
 * Fallback semantics: outside a browser (SSR/tests without window) sizes pass through unclamped.
 * Timeout strategy: a short `RESIZE_OVERLAY_SUPPRESSION_MS` timer ignores the click that ends a
 * resize gesture; it is cleared on unmount.
 */
import React, { useCallback, useEffect, useRef, useState, MouseEvent } from 'react';
import { UI_DIMENSIONS, SETTINGS_SCROLLBAR_THEME } from '../config/uiConfig';

const {
  settingsModal: {
    defaultWidth: DEFAULT_MODAL_WIDTH,
    defaultHeight: DEFAULT_MODAL_HEIGHT,
    minWidth: MIN_MODAL_WIDTH,
    minHeight: MIN_MODAL_HEIGHT,
    maxWidth: MAX_MODAL_WIDTH,
    maxHeight: MAX_MODAL_HEIGHT,
    viewportMarginX: VIEWPORT_MARGIN_X,
    viewportMarginY: VIEWPORT_MARGIN_Y,
  },
} = UI_DIMENSIONS;

const WORKSPACE_SCROLLBAR_STYLE_ID = SETTINGS_SCROLLBAR_THEME.styleId;
const WORKSPACE_SCROLLBAR_CLASS = SETTINGS_SCROLLBAR_THEME.className;
const RESIZE_OVERLAY_SUPPRESSION_MS = 150;

interface ModalSize {
  width: number;
  height: number;
}

/**
 * Manages size, resizing, and overlay-click behaviour for a resizable modal.
 *
 * @param isOpen - Whether the modal is open; opening applies the initial (maximum) size.
 * @param onClose - Invoked for a genuine overlay click (not one ending a resize).
 * @returns Size state, the resize handle's pointer-down handler, the overlay click handler, and
 *   the scrollbar class name to apply to scroll regions.
 * @remarks Side effects: adds/removes window listeners and temporarily changes body cursor styles.
 */
export const useResizableModal = (isOpen: boolean, onClose: () => void) => {
  const [modalSize, setModalSize] = useState<ModalSize>({
    width: DEFAULT_MODAL_WIDTH,
    height: DEFAULT_MODAL_HEIGHT,
  });
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);
  const initialSizeAppliedRef = useRef(false);
  const resizeStateRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);
  const resizeHandlersRef = useRef<{
    move: (event: PointerEvent) => void;
    end: (event: PointerEvent) => void;
  } | null>(null);
  const previousBodyStylesRef = useRef<{ cursor: string; userSelect: string } | null>(null);
  const ignoreOverlayClickRef = useRef(false);
  const suppressOverlayClickTimeoutRef = useRef<number | null>(null);

  const setResizingState = useCallback((value: boolean) => {
    isResizingRef.current = value;
    setIsResizing(value);
  }, []);

  /**
   * Constrains the requested modal dimensions so the window remains within the viewport bounds
   * while respecting the design minimum and maximum breakpoints.
   *
   * @param width - Proposed modal width in pixels.
   * @param height - Proposed modal height in pixels.
   * @returns A sanitized pair of width and height values that fit the viewport.
   */
  const clampModalSize = useCallback(
    (width: number, height: number): ModalSize => {
      if (typeof window === 'undefined') {
        return { width, height };
      }

      const availableWidth = Math.max(
        window.innerWidth - VIEWPORT_MARGIN_X,
        Math.min(window.innerWidth, 320),
      );
      const availableHeight = Math.max(
        window.innerHeight - VIEWPORT_MARGIN_Y,
        Math.min(window.innerHeight, 360),
      );
      const minWidth = Math.min(MIN_MODAL_WIDTH, availableWidth);
      const minHeight = Math.min(MIN_MODAL_HEIGHT, availableHeight);
      const maxWidth = Math.min(MAX_MODAL_WIDTH, availableWidth);
      const maxHeight = Math.min(MAX_MODAL_HEIGHT, availableHeight);

      const clampedWidth = Math.min(Math.max(width, minWidth), maxWidth);
      const clampedHeight = Math.min(Math.max(height, minHeight), maxHeight);

      return { width: clampedWidth, height: clampedHeight };
    },
    [],
  );

  /**
   * Ensures the workspace-themed scrollbar styling is present so modal scroll regions
   * inherit the darker treatment that matches the rest of the application chrome.
   */
  const ensureScrollbarTheme = useCallback(() => {
    if (typeof document === 'undefined') {
      return;
    }

    if (document.getElementById(WORKSPACE_SCROLLBAR_STYLE_ID)) {
      return;
    }

    const styleElement = document.createElement('style');
    styleElement.id = WORKSPACE_SCROLLBAR_STYLE_ID;
    styleElement.textContent = `
.${WORKSPACE_SCROLLBAR_CLASS} {
  scrollbar-width: thin;
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
}
.${WORKSPACE_SCROLLBAR_CLASS}::-webkit-scrollbar {
  width: 12px;
}
.${WORKSPACE_SCROLLBAR_CLASS}::-webkit-scrollbar-track {
  background: var(--scrollbar-track);
}
.${WORKSPACE_SCROLLBAR_CLASS}::-webkit-scrollbar-thumb {
  background-color: var(--scrollbar-thumb);
  border-radius: 9999px;
  border: 2px solid var(--scrollbar-track);
}
.${WORKSPACE_SCROLLBAR_CLASS}::-webkit-scrollbar-thumb:hover {
  background-color: var(--scrollbar-thumb-hover);
}
`;
    document.head.appendChild(styleElement);
  }, []);

  /**
   * Cleans up any active resize gesture by removing event listeners and restoring the document
   * cursor and selection styles.
   */
  const endResize = useCallback(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handlers = resizeHandlersRef.current;
    if (handlers) {
      window.removeEventListener('pointermove', handlers.move);
      window.removeEventListener('pointerup', handlers.end);
      window.removeEventListener('pointercancel', handlers.end);
      resizeHandlersRef.current = null;
    }

    resizeStateRef.current = null;
    setResizingState(false);

    if (previousBodyStylesRef.current) {
      document.body.style.cursor = previousBodyStylesRef.current.cursor;
      document.body.style.userSelect = previousBodyStylesRef.current.userSelect;
      previousBodyStylesRef.current = null;
    }

    if (suppressOverlayClickTimeoutRef.current !== null) {
      window.clearTimeout(suppressOverlayClickTimeoutRef.current);
      suppressOverlayClickTimeoutRef.current = null;
    }

    ignoreOverlayClickRef.current = true;

    suppressOverlayClickTimeoutRef.current = window.setTimeout(() => {
      ignoreOverlayClickRef.current = false;
      suppressOverlayClickTimeoutRef.current = null;
    }, RESIZE_OVERLAY_SUPPRESSION_MS);
  }, [setResizingState]);

  /**
   * Begins a resize gesture when the resize affordance is activated, tracking pointer movement
   * to update the modal dimensions in real time.
   *
   * @param event - Pointer event emitted from the resize affordance.
   */
  const handleResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (typeof window === 'undefined') {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (suppressOverlayClickTimeoutRef.current !== null) {
        window.clearTimeout(suppressOverlayClickTimeoutRef.current);
        suppressOverlayClickTimeoutRef.current = null;
      }
      ignoreOverlayClickRef.current = true;

      resizeStateRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startWidth: modalSize.width,
        startHeight: modalSize.height,
      };

      setResizingState(true);

      if (!previousBodyStylesRef.current) {
        previousBodyStylesRef.current = {
          cursor: document.body.style.cursor,
          userSelect: document.body.style.userSelect,
        };
      }

      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const resizeState = resizeStateRef.current;
        if (!resizeState) {
          return;
        }

        const nextWidth = resizeState.startWidth + (moveEvent.clientX - resizeState.startX);
        const nextHeight = resizeState.startHeight + (moveEvent.clientY - resizeState.startY);

        setModalSize(prevSize => {
          const constrainedSize = clampModalSize(nextWidth, nextHeight);
          if (
            constrainedSize.width === prevSize.width &&
            constrainedSize.height === prevSize.height
          ) {
            return prevSize;
          }
          return constrainedSize;
        });
      };

      const handlePointerEnd = () => {
        endResize();
      };

      resizeHandlersRef.current = {
        move: handlePointerMove,
        end: handlePointerEnd,
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerEnd);
      window.addEventListener('pointercancel', handlePointerEnd);
    },
    [clampModalSize, endResize, modalSize.height, modalSize.width, setResizingState],
  );

  /**
   * Determines the largest modal footprint permitted by viewport constraints so the settings
   * window opens at the maximum available size on first render.
   */
  const computeWorkspaceAlignedSize = useCallback((): ModalSize => {
    return clampModalSize(MAX_MODAL_WIDTH, MAX_MODAL_HEIGHT);
  }, [clampModalSize]);

  useEffect(() => {
    ensureScrollbarTheme();
  }, [ensureScrollbarTheme]);

  useEffect(() => {
    if (!isOpen) {
      initialSizeAppliedRef.current = false;
      return;
    }
    if (!initialSizeAppliedRef.current) {
      const defaultSize = computeWorkspaceAlignedSize();
      setModalSize(prevSize =>
        prevSize.width === defaultSize.width && prevSize.height === defaultSize.height ? prevSize : defaultSize);
      initialSizeAppliedRef.current = true;
    } else {
      setModalSize(prevSize => {
        const constrainedSize = clampModalSize(prevSize.width, prevSize.height);
        return constrainedSize.width === prevSize.width && constrainedSize.height === prevSize.height
          ? prevSize
          : constrainedSize;
      });
    }
  }, [isOpen, clampModalSize, computeWorkspaceAlignedSize]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      return;
    }

    const handleWindowResize = () => {
      setModalSize(prevSize => {
        const constrainedSize = clampModalSize(prevSize.width, prevSize.height);
        if (
          constrainedSize.width === prevSize.width &&
          constrainedSize.height === prevSize.height
        ) {
          return prevSize;
        }
        return constrainedSize;
      });
    };

    window.addEventListener('resize', handleWindowResize);
    return () => {
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [isOpen, clampModalSize]);

  useEffect(() => () => {
    if (typeof window !== 'undefined' && suppressOverlayClickTimeoutRef.current !== null) {
      window.clearTimeout(suppressOverlayClickTimeoutRef.current);
      suppressOverlayClickTimeoutRef.current = null;
    }
    endResize();
  }, [endResize]);

  const handleOverlayClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (isResizingRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (ignoreOverlayClickRef.current) {
        ignoreOverlayClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.target === event.currentTarget) {
        onClose();
      }
    },
    [onClose],
  );

  const windowStyle: React.CSSProperties = {
    width: modalSize.width,
    height: modalSize.height,
    minWidth: `min(${MIN_MODAL_WIDTH}px, calc(100vw - 3rem))`,
    minHeight: `min(${MIN_MODAL_HEIGHT}px, calc(100vh - 4rem))`,
    maxWidth: `min(${MAX_MODAL_WIDTH}px, calc(100vw - 2rem))`,
    maxHeight: `min(${MAX_MODAL_HEIGHT}px, calc(100vh - 2rem))`,
    transition: isResizing ? 'none' : 'box-shadow 220ms ease, opacity 220ms ease',
  };

  return {
    modalSize,
    windowStyle,
    isResizing,
    handleResizePointerDown,
    handleOverlayClick,
    scrollbarClassName: WORKSPACE_SCROLLBAR_CLASS,
  };
};
