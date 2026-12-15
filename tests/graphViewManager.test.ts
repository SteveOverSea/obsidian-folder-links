import type FolderService from '../src/services/FolderService';
import type LinkSourceService from '../src/services/LinkSourceService';
import type { IFileExplorerPlugin } from '../src/types';
import type { SettingsService } from '../src/services/SettingsService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notices } from './obsidian-mock';
import { GraphViewManager } from '../src/services/GraphViewManager';

vi.mock('obsidian', async () => await import('./obsidian-mock'));

type GraphInternals = {
    resolveGraphFolder: (node: string) => unknown;
    handleGraphNodeClick: (path: string) => void;
};

function makeGraphManager(
    options: {
        folders?: { path: string }[];
        settings?: Record<string, unknown>;
        sources?: Record<string, string[]>;
        activeSourcePath?: string | null;
    } = {}
) {
    const folders = options.folders ?? [];
    const settings = options.settings ?? {};
    const sources = options.sources ?? {};
    const activeSourcePath = options.activeSourcePath ?? null;

    const folderService = {
        currentValue: { raw: folders, asPathes: folders.map((f) => f.path) },
        createFolder: vi.fn()
    };
    const fileExplorer = {
        view: {
            revealInFolder: vi.fn(),
            fileItems: {} as Record<string, { setCollapsed: (collapsed: boolean) => void }>
        }
    };
    const settingsService = { getSetting: vi.fn((key: string) => settings[key]) };
    const linkSourceService = {
        getSources: vi.fn((linkText: string) => sources[linkText] ?? [])
    };

    const manager = new GraphViewManager(
        folderService as unknown as FolderService,
        fileExplorer as unknown as IFileExplorerPlugin,
        settingsService as unknown as SettingsService,
        linkSourceService as unknown as LinkSourceService,
        () => activeSourcePath
    );

    return {
        manager,
        internals: manager as unknown as GraphInternals,
        folderService,
        fileExplorer,
        linkSourceService
    };
}

function messages() {
    return notices.map((n) => n.message);
}

describe('GraphViewManager', () => {
    beforeEach(() => {
        notices.length = 0;
    });

    describe('resolveGraphFolder', () => {
        it('resolves vault-relative nodes directly, without the source cache', () => {
            const t = makeGraphManager({});

            expect(t.internals.resolveGraphFolder('project-2/')).toEqual({
                kind: 'folder',
                path: 'project-2'
            });
            expect(t.linkSourceService.getSources).not.toHaveBeenCalled();
        });

        it('lets the active note win for relative nodes', () => {
            const t = makeGraphManager({
                sources: { './sub/': ['project-1/a.md'] },
                activeSourcePath: 'project-1/a.md'
            });

            expect(t.internals.resolveGraphFolder('./sub/')).toEqual({
                kind: 'folder',
                path: 'project-1/sub'
            });
        });

        it('falls back to unanimous sources when the active note is no source', () => {
            const t = makeGraphManager({
                sources: { '../img/': ['a/x.md', 'a/y.md'] },
                activeSourcePath: 'z/w.md'
            });

            expect(t.internals.resolveGraphFolder('../img/')).toEqual({
                kind: 'folder',
                path: 'img'
            });
        });
    });

    describe('handleGraphNodeClick', () => {
        it('reveals an existing folder', () => {
            const folders = [{ path: 'project-2' }];
            const t = makeGraphManager({ folders });

            t.internals.handleGraphNodeClick('project-2/');

            expect(t.fileExplorer.view.revealInFolder).toHaveBeenCalledWith(folders[0]);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('expands the revealed folder when the setting is on', () => {
            const folders = [{ path: 'project-2' }];
            const setCollapsed = vi.fn();
            const t = makeGraphManager({ folders, settings: { expandOnReveal: true } });
            t.fileExplorer.view.fileItems['project-2'] = { setCollapsed };

            t.internals.handleGraphNodeClick('project-2/');

            expect(setCollapsed).toHaveBeenCalledWith(false);
        });

        it('creates a non-existing folder at the resolved location', () => {
            const t = makeGraphManager({
                sources: { './sub/': ['project-1/a.md'] },
                activeSourcePath: 'project-1/a.md'
            });

            t.internals.handleGraphNodeClick('./sub/');

            expect(t.folderService.createFolder).toHaveBeenCalledWith('project-1/sub');
        });

        it('notices about the vault root', () => {
            const t = makeGraphManager({
                sources: { '../': ['project-1/a.md'] },
                activeSourcePath: 'project-1/a.md'
            });

            t.internals.handleGraphNodeClick('../');

            expect(messages()).toEqual(['FolderLinks: The vault root cannot be revealed.']);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('notices about ambiguous links', () => {
            const t = makeGraphManager({
                sources: { './sub/': ['a/x.md', 'b/y.md'] },
                activeSourcePath: null
            });

            t.internals.handleGraphNodeClick('./sub/');

            expect(messages()).toEqual([
                'FolderLinks: This folder link points to different folders in different notes.'
            ]);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('notices about links escaping the vault', () => {
            const t = makeGraphManager({
                sources: { '../../': ['project-1/a.md'] },
                activeSourcePath: 'project-1/a.md'
            });

            t.internals.handleGraphNodeClick('../../');

            expect(messages()).toEqual(['FolderLinks: This folder link points outside the vault.']);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('notices about unresolvable links', () => {
            const t = makeGraphManager({ sources: {}, activeSourcePath: null });

            t.internals.handleGraphNodeClick('./sub/');

            expect(messages()).toEqual(['FolderLinks: This folder link cannot be resolved.']);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });
    });
});
