import type FolderService from '../src/services/FolderService';
import type LinkSourceService from '../src/services/LinkSourceService';
import type { IFileExplorerPlugin, IGraphView } from '../src/types';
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
    // Mirrors DEFAULT_SETTINGS so the tests see production defaults.
    const settings = Object.assign({ showSlashInGraphView: true }, options.settings);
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
        linkSourceService,
        settings
    };
}

function messages() {
    return notices.map((n) => n.message);
}

// Minimal stand-in for the graph view: nodes derive their label from the id at
// the last "/" (the engine's behaviour — empty for ids ending in "/"), and the
// label sprite only exists once the engine "renders" the node.
type FakeNode = {
    id: string;
    text?: { text: string };
    getDisplayText: () => string;
    getFillColor: () => { a: number; rgb: number };
};

function makeFakeGraphView(nodeIds: string[], options: { local?: boolean } = {}) {
    const nodes: Record<string, FakeNode> = {};
    const makeNode = (id: string): FakeNode => ({
        id,
        text: undefined,
        getDisplayText() {
            const cut = this.id.lastIndexOf('/');
            return cut === -1 ? this.id : this.id.slice(cut + 1);
        },
        getFillColor: () => ({ a: 1, rgb: 0 })
    });
    for (const id of nodeIds) {
        nodes[id] = makeNode(id);
    }

    const renderer = {
        nodeLookup: nodes,
        onNodeClick: vi.fn(),
        getHighlightNode: () => null,
        nodes: [],
        // Stands in for the engine's setData: adds nodes the graph learned about.
        setData: vi.fn((data: { nodes: Record<string, unknown> }) => {
            for (const id of Object.keys(data.nodes)) {
                if (!nodes[id]) {
                    nodes[id] = makeNode(id);
                }
            }
        })
    };

    // The global graph view names the engine `dataEngine`, the local graph
    // view names it `engine`.
    const engine = { renderer };
    const graphView = {
        view: options.local ? { engine } : { dataEngine: engine },
        onResize: vi.fn()
    };
    return { graphView, renderer, nodes };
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

    describe('graph node labelling', () => {
        it('overrides the label derivation even before the sprite exists', () => {
            const t = makeGraphManager({ folders: [{ path: 'project-2' }] });
            const { graphView, nodes } = makeFakeGraphView(['project-2/', 'note.md']);

            t.manager.addInstance(graphView as unknown as IGraphView);

            expect(nodes['project-2/'].getDisplayText()).toBe('project-2/');
            expect(nodes['note.md'].getDisplayText()).toBe('note.md');
        });

        it('refreshes a sprite that already exists', () => {
            const t = makeGraphManager({});
            const { graphView, nodes } = makeFakeGraphView(['a/b/']);
            // The engine builds the sprite from the empty default derivation.
            nodes['a/b/'].text = { text: nodes['a/b/'].getDisplayText() };

            t.manager.addInstance(graphView as unknown as IGraphView);

            expect(nodes['a/b/'].text?.text).toBe('b/');
        });

        it('labels folder nodes the engine creates later via setData', () => {
            const t = makeGraphManager({});
            const { graphView, renderer, nodes } = makeFakeGraphView(['known/']);

            t.manager.addInstance(graphView as unknown as IGraphView);

            // A later graph render (metadata change) adds a new folder node.
            renderer.setData({ nodes: { 'late/': {} } });

            expect(nodes['late/'].getDisplayText()).toBe('late/');
        });

        it('omits the trailing slash when the setting is off', () => {
            const t = makeGraphManager({ settings: { showSlashInGraphView: false } });
            const { graphView, nodes } = makeFakeGraphView(['a/b/']);
            nodes['a/b/'].text = { text: 'b/' };

            t.manager.addInstance(graphView as unknown as IGraphView);

            expect(nodes['a/b/'].getDisplayText()).toBe('b');
            expect(nodes['a/b/'].text?.text).toBe('b');
        });

        it('picks up a setting toggle without a reload', () => {
            const t = makeGraphManager({});
            const { graphView, nodes } = makeFakeGraphView(['a/b/']);
            nodes['a/b/'].text = { text: 'b/' };

            t.manager.addInstance(graphView as unknown as IGraphView);
            expect(nodes['a/b/'].text?.text).toBe('b/');

            t.settings.showSlashInGraphView = false;

            // New sprites read the setting when they are created ...
            expect(nodes['a/b/'].getDisplayText()).toBe('b');
            // ... and existing ones refresh on the next label pass.
            t.manager.update();
            expect(nodes['a/b/'].text?.text).toBe('b');
        });
    });

    describe('local graph view (engine field)', () => {
        it('labels folder nodes of views that name the engine `engine`', () => {
            const t = makeGraphManager({});
            const { graphView, nodes } = makeFakeGraphView(['a/b/'], { local: true });

            t.manager.addInstance(graphView as unknown as IGraphView);

            expect(nodes['a/b/'].getDisplayText()).toBe('b/');
        });

        it('routes folder-node clicks of local graph views to the folder action', () => {
            const t = makeGraphManager({ folders: [{ path: 'a/b' }] });
            const { graphView, renderer } = makeFakeGraphView(['a/b/'], { local: true });

            t.manager.addInstance(graphView as unknown as IGraphView);

            renderer.onNodeClick(null as unknown as MouseEvent, 'a/b/');

            expect(t.folderService.createFolder).not.toHaveBeenCalled();
            expect(t.fileExplorer.view.revealInFolder).toHaveBeenCalled();
        });
    });
});
