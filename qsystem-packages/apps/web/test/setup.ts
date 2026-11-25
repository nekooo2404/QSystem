import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { clearApiCache } from '../src/lib/api/cache';

if (typeof HTMLDialogElement !== 'undefined') {
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(
      this: HTMLDialogElement,
      returnValue?: string,
    ) {
      if (returnValue !== undefined) {
        this.returnValue = returnValue;
      }
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
}

if (typeof HTMLElement !== 'undefined') {
  if (typeof HTMLElement.prototype.showPopover !== 'function') {
    HTMLElement.prototype.showPopover = function showPopover(this: HTMLElement) {
      this.dataset.popoverOpen = 'true';
    };
  }
  if (typeof HTMLElement.prototype.hidePopover !== 'function') {
    HTMLElement.prototype.hidePopover = function hidePopover(this: HTMLElement) {
      delete this.dataset.popoverOpen;
    };
  }
  if (typeof HTMLElement.prototype.togglePopover !== 'function') {
    HTMLElement.prototype.togglePopover = function togglePopover(
      this: HTMLElement,
      force?: boolean,
    ) {
      const nextOpen = force ?? this.dataset.popoverOpen !== 'true';
      if (nextOpen) {
        this.showPopover();
      } else {
        this.hidePopover();
      }
      return nextOpen;
    };
  }
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    }),
  });
}

if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

afterEach(() => {
  cleanup();
  if (typeof document !== 'undefined') {
    for (const node of document.querySelectorAll('[data-astryx-live-region]')) {
      node.remove();
    }
  }
  clearApiCache();
  window.localStorage.clear();
  localStorage.clear();
});
