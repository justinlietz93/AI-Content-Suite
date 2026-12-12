import React from 'react';
import type { Mode } from '../../types';
import { Sidebar } from './Sidebar';

interface MobileSidebarOverlayProps {
  activeMode: Mode;
  onSelectMode: (mode: Mode) => void;
  onClose: () => void;
}

/**
 * Full-screen navigation drawer for small screens (hidden from `md` up).
 */
export const MobileSidebarOverlay: React.FC<MobileSidebarOverlayProps> = ({ activeMode, onSelectMode, onClose }) => (
  <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
    <button
      type="button"
      className="flex-1 bg-black/60"
      aria-label="Close feature navigation overlay"
      onClick={onClose}
    />
    <div className="relative h-full">
      <Sidebar
        collapsed={false}
        onToggle={onClose}
        activeMode={activeMode}
        onSelectMode={onSelectMode}
        variant="overlay"
        showCollapseToggle={false}
        className="h-full w-64 max-w-[80vw] shadow-2xl"
      />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 rounded-full bg-secondary/80 px-3 py-1 text-sm font-semibold text-text-primary shadow transition-colors duration-150 hover:bg-secondary/70 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-surface"
        aria-label="Close feature navigation"
      >
        Close
      </button>
    </div>
  </div>
);
