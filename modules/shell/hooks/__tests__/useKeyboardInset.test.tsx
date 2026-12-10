/* @vitest-environment jsdom */

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { editableHasFocus, measureKeyboardInset, useKeyboardInset } from "@/modules/shell/hooks/useKeyboardInset";

describe("measureKeyboardInset", () => {
  it("measures the part of the page the keyboard covers", () => {
    expect(measureKeyboardInset(852, { height: 516, offsetTop: 0, scale: 1 })).toBe(336);
    // iOS scrolled the page up to show the field: the keyboard still starts at the visual bottom.
    expect(measureKeyboardInset(852, { height: 516, offsetTop: 40, scale: 1 })).toBe(296);
  });

  it("ignores toolbars and pinch zoom", () => {
    expect(measureKeyboardInset(852, { height: 800, offsetTop: 0, scale: 1 })).toBe(0);
    expect(measureKeyboardInset(852, { height: 400, offsetTop: 0, scale: 2 })).toBe(0);
  });
});

describe("useKeyboardInset", () => {
  const original = window.visualViewport;
  afterEach(() => {
    Object.defineProperty(window, "visualViewport", { value: original, configurable: true });
  });

  it("publishes the inset to CSS while the keyboard is up", () => {
    const listeners = new Set<() => void>();
    const viewport = {
      height: window.innerHeight,
      offsetTop: 0,
      scale: 1,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
    Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });

    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const { result, unmount } = renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);

    act(() => {
      viewport.height = window.innerHeight - 300;
      listeners.forEach((listener) => listener());
    });
    expect(result.current).toBe(300);
    expect(document.documentElement.style.getPropertyValue("--keyboard-inset")).toBe("300px");

    unmount();
    expect(document.documentElement.style.getPropertyValue("--keyboard-inset")).toBe("");
    field.remove();
  });

  it("does not take a turning screen for a keyboard", () => {
    const listeners = new Set<() => void>();
    const viewport = {
      height: window.innerHeight,
      offsetTop: 0,
      scale: 1,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
    Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
    (document.activeElement as HTMLElement | null)?.blur?.();

    const { result, unmount } = renderHook(() => useKeyboardInset());
    act(() => {
      // Mid-rotation: the visual viewport already has the landscape height.
      viewport.height = window.innerHeight - 459;
      listeners.forEach((listener) => listener());
    });
    expect(result.current).toBe(0);
    expect(document.documentElement.style.getPropertyValue("--keyboard-inset")).toBe("");
    unmount();
  });
});

describe("editableHasFocus", () => {
  it("counts text fields, not buttons or checkboxes", () => {
    const text = document.createElement("input");
    const box = document.createElement("input");
    box.type = "checkbox";
    const area = document.createElement("textarea");
    document.body.append(text, box, area);
    text.focus();
    expect(editableHasFocus()).toBe(true);
    box.focus();
    expect(editableHasFocus()).toBe(false);
    area.focus();
    expect(editableHasFocus()).toBe(true);
    area.blur();
    expect(editableHasFocus()).toBe(false);
    text.remove();
    box.remove();
    area.remove();
  });
});
