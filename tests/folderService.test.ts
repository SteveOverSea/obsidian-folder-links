import type { MetadataCache, Plugin, TFile, Vault } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventService from '../src/services/EventService';
import FolderService from '../src/services/FolderService';

type VaultHandlers = Record<string, (file: unknown) => void>;

function makeVault(folderPaths: string[], filePaths: string[] = []) {
    const folders = folderPaths.map((path) => ({ path }));
    const vault = {
        getAllFolders: vi.fn(() => folders),
        createFolder: vi.fn(),
        getFileByPath: vi.fn((path: string) =>
            filePaths.includes(path) ? ({ path } as TFile) : null
        )
    };
    return { vault: vault as unknown as Vault, folders, raw: vault };
}

function makeMetadataCache(unresolvedLinks: Record<string, Record<string, number>>) {
    return { unresolvedLinks } as unknown as MetadataCache;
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

describe('FolderService', () => {
    let handlers: VaultHandlers;

    beforeEach(() => {
        vi.useFakeTimers();
        handlers = {};
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('loads the folder list once on construction', () => {
        const { vault, raw } = makeVault(['project-1']);
        new FolderService(vault, makeMetadataCache({}), makeEventService(handlers));
        expect(raw.getAllFolders).toHaveBeenCalledTimes(1);
    });

    it('createFolder delegates to the vault', () => {
        const { vault, raw } = makeVault([]);
        const service = new FolderService(vault, makeMetadataCache({}), makeEventService(handlers));
        service.createFolder('brand-new');
        expect(raw.createFolder).toHaveBeenCalledWith('brand-new');
    });

    describe('getLinkedFiles', () => {
        it('finds files with a vault-relative link to the folder', () => {
            const { vault, raw } = makeVault(['project-2'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { 'project-2/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('project-2')).toEqual([{ path: 'a/x.md' }]);
            expect(raw.getFileByPath).toHaveBeenCalledWith('a/x.md');
        });

        it('resolves relative links against the linking file', () => {
            const { vault } = makeVault(['a/sub', 'b/sub'], ['a/x.md', 'b/y.md']);
            const cache = makeMetadataCache({
                'a/x.md': { './sub/': 1 },
                'b/y.md': { './sub/': 1 }
            });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('a/sub')).toEqual([{ path: 'a/x.md' }]);
            expect(service.getLinkedFiles('b/sub')).toEqual([{ path: 'b/y.md' }]);
        });

        it('ignores links without a trailing slash and links to other folders', () => {
            const { vault } = makeVault(['project-2'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { note: 1, 'other/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('project-2')).toEqual([]);
        });

        it('filters out files the vault no longer knows', () => {
            const { vault } = makeVault(['project-2'], []);
            const cache = makeMetadataCache({ 'gone/x.md': { 'project-2/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('project-2')).toEqual([]);
        });

        it('finds files with links through the folder (ancestor rename)', () => {
            const { vault } = makeVault(['old'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { 'old/child/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('old')).toEqual([{ path: 'a/x.md' }]);
        });

        it('does not confuse folders sharing a name prefix', () => {
            const { vault } = makeVault(['folder1'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { 'folder10/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(service.getLinkedFiles('folder1')).toEqual([]);
        });
    });

    describe('getFolderLinkCountInFile(s)', () => {
        it('sums the counts of all links pointing at the folder', () => {
            const { vault } = makeVault(['a/old'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { './old/': 2, './new/': 3, 'old/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));
            const file = { path: 'a/x.md' } as TFile;

            // './old/' resolves to a/old (2x); the vault-relative 'old/' points elsewhere.
            expect(service.getFolderLinkCountInFile(file, 'a/old')).toBe(2);
        });

        it('is zero for files without cached links', () => {
            const { vault } = makeVault([], []);
            const service = new FolderService(
                vault,
                makeMetadataCache({}),
                makeEventService(handlers)
            );

            expect(service.getFolderLinkCountInFile({ path: 'a/x.md' } as TFile, 'a')).toBe(0);
        });

        it('sums across files', () => {
            const { vault } = makeVault(['a/old'], ['a/x.md', 'b/y.md']);
            const cache = makeMetadataCache({
                'a/x.md': { './old/': 2 },
                'b/y.md': { '../a/old/': 3 }
            });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            expect(
                service.getFolderLinkCountInFiles(
                    [{ path: 'a/x.md' }, { path: 'b/y.md' }] as TFile[],
                    'a/old'
                )
            ).toBe(5);
        });

        it('counts links through the folder as well', () => {
            const { vault } = makeVault(['a/old'], ['a/x.md']);
            const cache = makeMetadataCache({ 'a/x.md': { './old/child/': 4, './other/': 1 } });
            const service = new FolderService(vault, cache, makeEventService(handlers));

            // './old/child/' resolves to a/old/child, inside a/old.
            expect(service.getFolderLinkCountInFile({ path: 'a/x.md' } as TFile, 'a/old')).toBe(4);
        });
    });

    describe('refresh scheduling (#14)', () => {
        it('rescans the vault once per burst of events, not once per event', () => {
            const { vault, raw } = makeVault(['project-1']);
            new FolderService(vault, makeMetadataCache({}), makeEventService(handlers));
            expect(raw.getAllFolders).toHaveBeenCalledTimes(1);

            for (let i = 0; i < 100; i++) {
                handlers['create']({});
            }
            vi.advanceTimersByTime(50);

            expect(raw.getAllFolders).toHaveBeenCalledTimes(2);
        });

        it('delivers the cached list to subscribers after the burst', () => {
            const { vault, raw } = makeVault(['project-1']);
            const service = new FolderService(
                vault,
                makeMetadataCache({}),
                makeEventService(handlers)
            );
            const received: unknown[] = [];
            service.observable.subscribe({ next: (value) => received.push(value) });

            // Subscribing alone only publishes the cache; no rescan happens.
            vi.advanceTimersByTime(50);
            expect(received).toEqual([service.currentValue]);
            expect(raw.getAllFolders).toHaveBeenCalledTimes(1);

            handlers['rename']({});
            vi.advanceTimersByTime(50);
            expect(received).toHaveLength(2);
            expect(received[1]).toBe(service.currentValue);
            expect(raw.getAllFolders).toHaveBeenCalledTimes(2);
        });

        it('does not rescan or notify after dispose', () => {
            const { vault, raw } = makeVault(['project-1']);
            const service = new FolderService(
                vault,
                makeMetadataCache({}),
                makeEventService(handlers)
            );
            const received: unknown[] = [];
            service.observable.subscribe({ next: (value) => received.push(value) });
            service.dispose();

            vi.advanceTimersByTime(100);
            expect(received).toEqual([]);
            expect(raw.getAllFolders).toHaveBeenCalledTimes(1);
        });
    });
});
