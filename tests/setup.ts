// The services use window.setTimeout/clearTimeout for popout-window compatibility.
// Vitest's node environment has no window object; alias it to globalThis so
// vi.useFakeTimers() patches the very functions the services call.
export {};

(globalThis as unknown as { window: unknown }).window = globalThis;
