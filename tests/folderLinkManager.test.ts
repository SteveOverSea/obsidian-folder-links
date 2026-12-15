import type { Vault, Workspace } from 'obsidian';
import type FolderService from '../src/services/FolderService';
import type { IFileExplorerPlugin } from '../src/types';
import type { ModalService } from '../src/services/ModalService';
import type { SettingsService } from '../src/services/SettingsService';
import type { TranslationService } from '../src/services/TranslationService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownView, TFile, TFolder, notices } from './obsidian-mock';
import { FolderLinkManager } from '../src/services/FolderLinkManager';

vi.mock('obsidian', async () => await import('./obsidian-mock'));

type ManagerInternals = {
    handleFolderLinkAction: (folderLinkAttr: string, sourcePath: string | null) => void;
    getSourcePathForElement: (el: Element) => string | null;
    renameFolderLinksInFiles: (
        files: TFile[],
        newFolderPath: string,
        oldFolderPath: string,
        linkCount: number,
        filesCount: number
    ) => Promise<void>;
};

type DomHandler = {
    type: string;
    selector: string;
    handler: (el: HTMLElement, ev: Event) => void;
};

function makeManager(
    options: {
        folders?: { path: string }[];
        settings?: Record<string, unknown>;
        contents?: Record<string, string>;
        linkedFiles?: TFile[];
    } = {}
) {
    const folders = options.folders ?? [];
    const settings = options.settings ?? {};
    const contents = options.contents ?? {};
    const modifyCalls: { path: string; content: string }[] = [];

    const vault = {
        read: vi.fn(async (file: TFile) => contents[file.path] ?? ''),
        modify: vi.fn(async (file: TFile, content: string) => {
            contents[file.path] = content;
            modifyCalls.push({ path: file.path, content });
        })
    };
    const workspace = {
        revealLeaf: vi.fn(),
        getLeavesOfType: vi.fn((_type: string): { view: unknown }[] => []),
        getActiveViewOfType: vi.fn(
            (_viewType: unknown): { file: { path: string } | null } | null => null
        ),
        trigger: vi.fn()
    };
    const settingsService = {
        getSetting: vi.fn((key: string) => settings[key]),
        setSetting: vi.fn()
    };
    const translationService = { getTranslation: vi.fn((key: string) => key) };
    const domHandlers: DomHandler[] = [];
    let renameCb: ((file: TFile, oldPath: string) => void) | null = null;
    const eventService = {
        onDOMEvent: vi.fn(
            (
                _target: unknown,
                type: string,
                selector: string,
                handler: (el: HTMLElement, ev: Event) => void
            ) => {
                domHandlers.push({ type, selector, handler });
            }
        ),
        onVaultEvent: vi.fn((type: string, callback: (file: TFile, oldPath: string) => void) => {
            if (type === 'rename') {
                renameCb = callback;
            }
        })
    };
    const modalService = { createModal: vi.fn() };
    const folderService = {
        currentValue: { raw: folders, asPathes: folders.map((f) => f.path) },
        createFolder: vi.fn(),
        getLinkedFiles: vi.fn(() => options.linkedFiles ?? []),
        getFolderLinkCountInFiles: vi.fn(() => 1)
    };
    const fileExplorer = {
        view: {
            revealInFolder: vi.fn(),
            fileItems: {} as Record<string, { setCollapsed: (collapsed: boolean) => void }>
        }
    };

    const manager = new FolderLinkManager(
        vault as unknown as Vault,
        workspace as unknown as Workspace,
        settingsService as unknown as SettingsService,
        translationService as unknown as TranslationService,
        eventService as unknown as import('../src/services/EventService').default,
        modalService as unknown as ModalService,
        folderService as unknown as FolderService,
        fileExplorer as unknown as IFileExplorerPlugin
    );

    const internals = manager as unknown as ManagerInternals;
    return {
        manager,
        internals,
        vault,
        workspace,
        settingsService,
        eventService,
        folderService,
        fileExplorer,
        domHandlers,
        modifyCalls,
        contents,
        getRenameCb: () => renameCb,
        handler: (type: string, selector?: string) => {
            const found = domHandlers.find(
                (h) => h.type === type && (selector === undefined || h.selector === selector)
            );
            if (!found) {
                throw new Error(`no DOM handler for ${type} ${selector ?? ''}`);
            }
            return found.handler;
        }
    };
}

function fakeEvent() {
    return { stopPropagation: vi.fn(), preventDefault: vi.fn() };
}

function messages() {
    return notices.map((n) => n.message);
}

describe('FolderLinkManager', () => {
    beforeEach(() => {
        notices.length = 0;
    });

    describe('handleFolderLinkAction', () => {
        it('reveals an existing vault-relative folder', () => {
            const folders = [{ path: 'project-2' }];
            const t = makeManager({ folders });

            t.internals.handleFolderLinkAction('project-2/', null);

            expect(t.fileExplorer.view.revealInFolder).toHaveBeenCalledWith(folders[0]);
            expect(t.workspace.revealLeaf).toHaveBeenCalledTimes(1);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('expands the revealed folder when the setting is on', () => {
            const folders = [{ path: 'project-2' }];
            const setCollapsed = vi.fn();
            const t = makeManager({
                folders,
                settings: { expandOnReveal: true }
            });
            t.fileExplorer.view.fileItems['project-2'] = { setCollapsed };

            t.internals.handleFolderLinkAction('project-2/', null);

            expect(setCollapsed).toHaveBeenCalledWith(false);
        });

        it('creates a non-existing vault-relative folder', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('brand-new/', null);

            expect(t.folderService.createFolder).toHaveBeenCalledWith('brand-new');
            expect(t.fileExplorer.view.revealInFolder).not.toHaveBeenCalled();
        });

        it('creates a non-existing relative folder next to the source note', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('./will-be-created/', 'project-1/a.md');

            expect(t.folderService.createFolder).toHaveBeenCalledWith('project-1/will-be-created');
        });

        it('notices about links escaping the vault and creates nothing', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('../../', 'project-1/a.md');

            expect(messages()).toEqual(['FolderLinks: Error: "../../" points outside the vault.']);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('notices about relative links without a source and creates nothing', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('./x/', null);

            expect(messages()).toEqual([
                'FolderLinks: Error: Cannot resolve the relative folder link "./x/" without a source file.'
            ]);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('notices about the vault root and creates nothing', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('../', 'project-1/a.md');

            expect(messages()).toEqual(['FolderLinks: The vault root cannot be revealed.']);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
        });

        it('does nothing for links without a usable target', () => {
            const t = makeManager({});

            t.internals.handleFolderLinkAction('//', 'project-1/a.md');

            expect(messages()).toEqual([]);
            expect(t.folderService.createFolder).not.toHaveBeenCalled();
            expect(t.fileExplorer.view.revealInFolder).not.toHaveBeenCalled();
        });
    });

    describe('getSourcePathForElement', () => {
        it('prefers the stamped source attribute', () => {
            const t = makeManager({});
            const el = { dataset: { folderLinkSource: 'stamped.md' } };

            expect(t.internals.getSourcePathForElement(el as unknown as Element)).toBe(
                'stamped.md'
            );
            expect(t.workspace.getLeavesOfType).not.toHaveBeenCalled();
        });

        it('falls back to the markdown leaf containing the element', () => {
            const t = makeManager({});
            const view = new MarkdownView();
            view.file = { path: 'leaf.md' };
            view.containerEl = { contains: () => true };
            t.workspace.getLeavesOfType.mockReturnValue([{ view }]);

            expect(t.internals.getSourcePathForElement({ dataset: {} } as unknown as Element)).toBe(
                'leaf.md'
            );
        });

        it('falls back to the active view', () => {
            const t = makeManager({});
            t.workspace.getActiveViewOfType.mockReturnValue({ file: { path: 'active.md' } });

            expect(t.internals.getSourcePathForElement({ dataset: {} } as unknown as Element)).toBe(
                'active.md'
            );
        });

        it('is null without stamp, leaf or active view', () => {
            const t = makeManager({});

            expect(
                t.internals.getSourcePathForElement({ dataset: {} } as unknown as Element)
            ).toBeNull();
        });
    });

    describe('DOM handlers', () => {
        it('click on a stamped element reveals the folder of its source', () => {
            const folders = [{ path: 'project-2' }];
            const t = makeManager({ folders });
            const ev = fakeEvent();

            t.handler('click', '[data-folder-link]')(
                {
                    dataset: { folderLink: 'project-2/', folderLinkSource: 'a/x.md' }
                } as unknown as HTMLElement,
                ev as unknown as Event
            );

            expect(ev.stopPropagation).toHaveBeenCalled();
            expect(t.fileExplorer.view.revealInFolder).toHaveBeenCalledWith(folders[0]);
        });

        it('pointerdown followed by the popover click uses the pending link', () => {
            const t = makeManager({});
            const el = {
                dataset: { folderLink: './will-be-created/', folderLinkSource: 'project-1/a.md' }
            };

            t.handler('pointerdown', '[data-folder-link]')(
                el as unknown as HTMLElement,
                fakeEvent() as unknown as Event
            );
            t.handler('click', '.follow-link-popover')(
                {} as unknown as HTMLElement,
                fakeEvent() as unknown as Event
            );

            expect(t.folderService.createFolder).toHaveBeenCalledWith('project-1/will-be-created');
            // The pending link is consumed once.
            t.handler('click', '.follow-link-popover')(
                {} as unknown as HTMLElement,
                fakeEvent() as unknown as Event
            );
            expect(t.folderService.createFolder).toHaveBeenCalledTimes(1);
        });

        it('context menu opens only for existing folders', () => {
            const folders = [{ path: 'project-2' }];
            const t = makeManager({ folders });
            const ev = fakeEvent();

            t.handler('contextmenu', '[data-folder-link]')(
                {
                    dataset: { folderLink: 'project-2/', folderLinkSource: 'a/x.md' }
                } as unknown as HTMLElement,
                ev as unknown as Event
            );
            expect(t.workspace.trigger).toHaveBeenCalledTimes(1);
            const [menuType, menu, folder] = t.workspace.trigger.mock.calls[0];
            expect(menuType).toBe('file-menu');
            expect(folder).toBe(folders[0]);
            expect(menu.shownAtEvent).toBe(ev);

            t.handler('contextmenu', '[data-folder-link]')(
                {
                    dataset: { folderLink: 'brand-new/', folderLinkSource: 'a/x.md' }
                } as unknown as HTMLElement,
                fakeEvent() as unknown as Event
            );
            expect(t.workspace.trigger).toHaveBeenCalledTimes(1);
        });
    });

    describe('renameFolderLinksInFiles', () => {
        it('rewrites vault-relative links, keeping the rest of the text', async () => {
            const file = new TFile('note.md');
            const t = makeManager({ contents: { 'note.md': 'See [[old/]] and [[old/]] again.' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 2, 1);

            expect(t.modifyCalls).toEqual([
                { path: 'note.md', content: 'See [[new/]] and [[new/]] again.' }
            ]);
            expect(messages()).toEqual(['dialogue.msg-updated-links']);
        });

        it('keeps the alias when rewriting', async () => {
            const file = new TFile('note.md');
            const t = makeManager({ contents: { 'note.md': '[[old/ | label]]' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 1, 1);

            expect(t.modifyCalls[0].content).toBe('[[new/ | label]]');
        });

        it('rewrites relative links relative to the linking file', async () => {
            const file = new TFile('project-1/a.md');
            const t = makeManager({ contents: { 'project-1/a.md': '[[./old/]]' } });

            await t.internals.renameFolderLinksInFiles(
                [file],
                'project-1/new',
                'project-1/old',
                1,
                1
            );

            expect(t.modifyCalls[0].content).toBe('[[./new/]]');
        });

        it('rewrites parent-relative links from nested files', async () => {
            const file = new TFile('project-1/sub/a.md');
            const t = makeManager({ contents: { 'project-1/sub/a.md': '[[../old/]]' } });

            await t.internals.renameFolderLinksInFiles(
                [file],
                'project-1/new',
                'project-1/old',
                1,
                1
            );

            expect(t.modifyCalls[0].content).toBe('[[../new/]]');
        });

        it('leaves links to other folders untouched', async () => {
            const file = new TFile('note.md');
            const t = makeManager({ contents: { 'note.md': '[[other/]] and [[./elsewhere/]]' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 0, 0);

            expect(t.vault.modify).not.toHaveBeenCalled();
        });

        it('rewrites links through a renamed parent folder', async () => {
            const file = new TFile('note.md');
            const t = makeManager({ contents: { 'note.md': '[[old/child/]] and [[old/]]' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 2, 1);

            expect(t.modifyCalls[0].content).toBe('[[new/child/]] and [[new/]]');
        });

        it('rewrites relative links that reach into a renamed folder', async () => {
            // The note did not move: ../.. still reaches into the renamed folder.
            const file = new TFile('a/b/note.md');
            const t = makeManager({ contents: { 'a/b/note.md': '[[../../old/child/]]' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 1, 1);

            expect(t.modifyCalls[0].content).toBe('[[../../new/child/]]');
        });

        it('leaves relative links inside the renamed folder alone', async () => {
            // The note moved with the folder; its relative link is still correct.
            const file = new TFile('new/a.md');
            const t = makeManager({ contents: { 'new/a.md': '[[./child/]]' } });

            await t.internals.renameFolderLinksInFiles([file], 'new', 'old', 0, 1);

            expect(t.vault.modify).not.toHaveBeenCalled();
        });
    });

    describe('renameAfterUpdateCb', () => {
        it('ignores files that are not folders', () => {
            const t = makeManager({});

            t.getRenameCb()?.(new TFile('note.md'), 'old');

            expect(t.folderService.getLinkedFiles).not.toHaveBeenCalled();
        });

        it('rewrites linked files directly when alwaysUpdate is on', async () => {
            const note = new TFile('note.md');
            const t = makeManager({
                settings: { alwaysUpdate: true },
                contents: { 'note.md': '[[old/]]' },
                linkedFiles: [note]
            });

            // The callback does not await the rewrite; wait for it to settle.
            t.getRenameCb()?.(new TFolder('new') as unknown as TFile, 'old');
            await vi.waitFor(() => {
                expect(t.modifyCalls).toEqual([{ path: 'note.md', content: '[[new/]]' }]);
            });

            expect(t.folderService.getLinkedFiles).toHaveBeenCalledWith('old');
        });
    });
});
