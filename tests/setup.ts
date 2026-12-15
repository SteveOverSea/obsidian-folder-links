// The services use window.setTimeout/clearTimeout for popout-window compatibility.
// Vitest's node environment has no window object; alias it to globalThis so
// vi.useFakeTimers() patches the very functions the services call.
export {};

(globalThis as unknown as { window: unknown }).window = globalThis;

// GraphViewManager.updateInstance reads the theme's --graph-node colour through
// getComputedStyle(activeDocument.body); neither exists in the node environment.
(globalThis as unknown as { activeDocument: unknown }).activeDocument = { body: {} };
(globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({
    getPropertyValue: () => ''
});
