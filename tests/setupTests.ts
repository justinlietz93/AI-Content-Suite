import '@testing-library/jest-dom/vitest';

// jsdom lacks layout APIs used by Tabs (ResizeObserver, scrollIntoView); provide inert stand-ins.
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  class MockResizeObserver {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  (window as unknown as { ResizeObserver: typeof MockResizeObserver }).ResizeObserver = MockResizeObserver;
}

if (typeof window !== 'undefined' && typeof window.HTMLElement !== 'undefined') {
  const proto = window.HTMLElement.prototype as { scrollIntoView?: (options?: unknown) => void };
  if (!proto.scrollIntoView) {
    proto.scrollIntoView = () => {};
  }
}
