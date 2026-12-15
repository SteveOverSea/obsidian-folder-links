import type { MetadataCache, Plugin } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventService from '../src/services/EventService';
import LinkSourceService from '../src/services/LinkSourceService';

type VaultHandlers = Record<string, (file: unknown) => void>;
type CacheWithHandler = MetadataCache & { onHandler: (() => void) | null };

function makeMetadataCache(unresolvedLinks: Record<string, Record<string, number>>) {
    const cache = {
        unresolvedLinks,
        onHandler: null as (() => void) | null,
        on: vi.fn((_name: string, callback: () => void) => {
            cache.onHandler = callback;
            return { name: 'resolved' };
        }),
        offref: vi.fn()
    };
    return cache as unknown as CacheWithHandler;
}

function makeEventService(handlers: VaultHandlers) {
    const plugin = {
        app: {
            vault: {
                on: vi.fn((type: string, callback: (file: unknown) => void) => {
                    handlers[type] = callback;
                    return {};
                })
            }
        },
        registerEvent: vi.fn()
    } as unknown as Plugin;
    return new EventService(plugin);
}

describe('LinkSourceService', () => {
    let handlers: VaultHandlers;

    beforeEach(() => {
        vi.useFakeTimers();
        handlers = {};
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('maps folder-link text to the notes containing it', () => {
        const cache = makeMetadataCache({
            'a/x.md': { './sub/': 1, note: 2 },
            'a/y.md': { './sub/': 1 }
        });
        const service = new LinkSourceService(cache, makeEventService(handlers));

        expect(service.getSources('./sub/').sort()).toEqual(['a/x.md', 'a/y.md']);
        // Links without a trailing slash are not folder links.
        expect(service.getSources('note')).toEqual([]);
        expect(service.getSources('unknown/')).toEqual([]);
    });

    it('rebuilds after a vault event', () => {
        const cache = makeMetadataCache({ 'a/x.md': { './sub/': 1 } });
        const service = new LinkSourceService(cache, makeEventService(handlers));

        cache.unresolvedLinks = { 'b/z.md': { './sub/': 1 } };
        handlers['modify']({});
        vi.advanceTimersByTime(50);

        expect(service.getSources('./sub/')).toEqual(['b/z.md']);
    });

    it('rebuilds after the metadata cache resolves', () => {
        const cache = makeMetadataCache({});
        const service = new LinkSourceService(cache, makeEventService(handlers));
        expect(cache.on).toHaveBeenCalledWith('resolved', expect.any(Function));

        cache.unresolvedLinks = { 'a/x.md': { '../img/': 1 } };
        cache.onHandler?.();
        vi.advanceTimersByTime(50);

        expect(service.getSources('../img/')).toEqual(['a/x.md']);
    });

    it('rebuilds at most once per burst of events', () => {
        const cache = makeMetadataCache({ 'a/x.md': { './sub/': 1 } });
        const service = new LinkSourceService(cache, makeEventService(handlers));
        const rebuild = vi.spyOn(service as unknown as { rebuild: () => void }, 'rebuild');

        handlers['create']({});
        handlers['rename']({});
        handlers['delete']({});
        handlers['modify']({});
        cache.onHandler?.();
        vi.advanceTimersByTime(50);

        expect(rebuild).toHaveBeenCalledTimes(1);
    });

    it('dispose removes the cache listener and cancels a pending refresh', () => {
        const cache = makeMetadataCache({ 'a/x.md': { './sub/': 1 } });
        const service = new LinkSourceService(cache, makeEventService(handlers));
        const rebuild = vi.spyOn(service as unknown as { rebuild: () => void }, 'rebuild');

        handlers['modify']({});
        service.dispose();
        vi.advanceTimersByTime(100);

        expect(cache.offref).toHaveBeenCalledWith({ name: 'resolved' });
        expect(rebuild).not.toHaveBeenCalled();
        expect(service.getSources('./sub/')).toEqual([]);
    });
});
