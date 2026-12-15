import {
    getFolderLinkAtLinePosition,
    getRelativeFolderPath,
    getParentFolderPath,
    isRelativeFolderPath,
    resolveFolderPath
} from 'src/util';
import EventService, { EventType } from './EventService';
import FolderService from './FolderService';
import { IFileExplorerPlugin } from 'src/types';
import { MarkdownView, Menu, Modal, Notice, TFile, TFolder, Vault, Workspace } from 'obsidian';
import { ModalService } from './ModalService';
import { TranslationService } from './TranslationService';
import { SettingsService } from './SettingsService';
import { showErrorNotice } from '../error';

// Makes a folder path usable as a relative folder link target ("b/c" -> "./b/c").
function ensureRelativePrefix(path: string): string {
    if (path === '') {
        return '.';
    }
    return path.startsWith('.') ? path : './' + path;
}

export class FolderLinkManager {
    private pendingFolderLink: string | null = null;
    private pendingFolderLinkSource: string | null = null;

    constructor(
        private vault: Vault,
        private workspace: Workspace,
        private settingsService: SettingsService,
        private translationService: TranslationService,
        private eventService: EventService,
        private modalService: ModalService,
        private folderService: FolderService,
        private fileExplorer: IFileExplorerPlugin
    ) {
        this.setupClickListener();
        this.eventService.onVaultEvent(EventType.Rename, this.renameAfterUpdateCb.bind(this));
    }

    private handleFolderLinkAction(folderLinkAttr: string, sourcePath: string | null) {
        const resolution = resolveFolderPath(folderLinkAttr, sourcePath);

        switch (resolution.kind) {
            case 'outside-vault':
                showErrorNotice(`"${folderLinkAttr.trim()}" points outside the vault.`);
                return;
            case 'no-source':
                showErrorNotice(
                    `Cannot resolve the relative folder link "${folderLinkAttr.trim()}" without a source file.`
                );
                return;
            case 'invalid':
                return;
            case 'vault-root':
                // The vault root is not an item in the explorer tree, nothing to reveal.
                new Notice('FolderLinks: The vault root cannot be revealed.');
                return;
            case 'folder': {
                const existingFolder = this.folderService.currentValue.raw.find(
                    (f) => f.path === resolution.path
                );

                if (existingFolder) {
                    this.revealFolder(existingFolder);
                } else {
                    // Create at the resolved location, never at the vault root.
                    this.folderService.createFolder(resolution.path);
                }
                return;
            }
        }
    }

    private revealFolder(folder: TFolder) {
        void this.workspace.revealLeaf(this.fileExplorer);
        this.fileExplorer.view.revealInFolder?.(folder);

        if (this.settingsService.getSetting('expandOnReveal')) {
            this.fileExplorer.view.fileItems[folder.path]?.setCollapsed(false);
        }
    }

    // Source file of a folder-link element: stamped attribute first, then the
    // markdown leaf containing it, then the active view.
    private getSourcePathForElement(el: Element): string | null {
        const stamped = (el as HTMLElement).dataset.folderLinkSource;
        if (stamped) {
            return stamped;
        }
        const leaves = this.workspace.getLeavesOfType('markdown');
        for (const leaf of leaves) {
            if (leaf.view instanceof MarkdownView && leaf.view.containerEl?.contains(el)) {
                return leaf.view.file?.path ?? null;
            }
        }
        return this.workspace.getActiveViewOfType(MarkdownView)?.file?.path ?? null;
    }

    private getFolderLinkAtCursor(): { link: string; source: string | null } | null {
        const activeView = this.workspace.getActiveViewOfType(MarkdownView);
        if (!activeView) return null;
        const cursor = activeView.editor.getCursor();
        const link = getFolderLinkAtLinePosition(activeView.editor.getLine(cursor.line), cursor.ch);
        if (!link) return null;
        return { link, source: activeView.file?.path ?? null };
    }

    private setupClickListener() {
        this.eventService.onDOMEvent(
            window,
            'pointerdown',
            '[data-folder-link]',
            (el) => {
                this.pendingFolderLink = el.dataset.folderLink!;
                this.pendingFolderLinkSource = this.getSourcePathForElement(el);
            },
            true
        );

        this.eventService.onDOMEvent(
            window,
            'click',
            '.follow-link-popover',
            (_el, ev) => {
                let folderLink: string | null = this.pendingFolderLink;
                let sourcePath: string | null = this.pendingFolderLinkSource;

                if (!folderLink) {
                    const atCursor = this.getFolderLinkAtCursor();
                    folderLink = atCursor?.link ?? null;
                    sourcePath = atCursor?.source ?? null;
                }
                this.pendingFolderLink = null;
                this.pendingFolderLinkSource = null;

                if (folderLink) {
                    ev.stopPropagation();
                    ev.preventDefault();
                    this.handleFolderLinkAction(folderLink, sourcePath);
                }
            },
            true
        );

        this.eventService.onDOMEvent(
            window,
            'click',
            '[data-folder-link]',
            (el, ev) => {
                ev.stopPropagation();
                this.handleFolderLinkAction(
                    el.dataset.folderLink!,
                    this.getSourcePathForElement(el)
                );
            },
            true
        );

        this.eventService.onDOMEvent(
            window,
            'contextmenu',
            '[data-folder-link]',
            (el, ev) => {
                ev.stopPropagation();
                ev.preventDefault();

                const folderLink = el.dataset.folderLink!;
                const resolution = resolveFolderPath(folderLink, this.getSourcePathForElement(el));
                if (resolution.kind !== 'folder') return;

                const folder = this.folderService.currentValue.raw.find(
                    (f) => f.path === resolution.path
                );
                if (!folder) return;

                const menu = new Menu();
                this.workspace.trigger('file-menu', menu, folder, 'link-context-menu');
                menu.showAtMouseEvent(ev as MouseEvent);
            },
            true
        );
    }

    private renameAfterUpdateCb(file: TFile, oldPath: string) {
        if (file instanceof TFolder) {
            const filesThatLink = this.folderService.getLinkedFiles(oldPath);
            const linksCount = this.folderService.getFolderLinkCountInFiles(filesThatLink, oldPath);

            if (filesThatLink.length) {
                if (this.settingsService.getSetting('alwaysUpdate')) {
                    void this.renameFolderLinksInFiles(
                        filesThatLink,
                        file.path,
                        oldPath,
                        linksCount,
                        filesThatLink.length
                    );
                } else {
                    let modal: Modal;
                    const modalBody = new DocumentFragment();
                    const firstParagraph = createEl('p');
                    const secondParagraph = createEl('p');

                    firstParagraph.textContent = this.translationService
                        .getTranslation('dialogue.label-confirm-update-link-to-file')
                        .replace(
                            this.translationService.getTranslation(
                                'plugins.bases.label-file-prop-file'
                            ),
                            this.translationService.getTranslation(
                                'plugins.bases.label-file-prop-folder'
                            )
                        );
                    secondParagraph.textContent = this.translationService.getTranslation(
                        'dialogue.label-link-affected',
                        {
                            links: this.translationService.getTranslation(
                                'nouns.link-with-count_plural',
                                { count: linksCount.toString() }
                            ),
                            files: this.translationService.getTranslation(
                                'nouns.file-with-count_plural',
                                { count: filesThatLink.length.toString() }
                            )
                        }
                    );

                    const buttonContainer = createDiv();
                    buttonContainer.classList.add('modal-button-container');
                    const alwaysUpdateButton = createEl('button');
                    alwaysUpdateButton.textContent = 'Always update';
                    alwaysUpdateButton.onclick = async () => {
                        await this.renameFolderLinksInFiles(
                            filesThatLink,
                            file.path,
                            oldPath,
                            linksCount,
                            filesThatLink.length
                        );
                        await this.settingsService.setSetting('alwaysUpdate', true);
                        modal.close();
                    };
                    buttonContainer.appendChild(alwaysUpdateButton);
                    const justOnceButton = createEl('button');
                    justOnceButton.textContent = 'Just once';
                    justOnceButton.onclick = async () => {
                        await this.renameFolderLinksInFiles(
                            filesThatLink,
                            file.path,
                            oldPath,
                            linksCount,
                            filesThatLink.length
                        );
                        modal.close();
                    };
                    buttonContainer.appendChild(justOnceButton);
                    const doNotUpdateButton = createEl('button');
                    doNotUpdateButton.textContent = 'Do not update';
                    doNotUpdateButton.onclick = async () => {
                        modal.close();
                    };
                    buttonContainer.appendChild(doNotUpdateButton);

                    modalBody.append(firstParagraph, secondParagraph);

                    modal = this.modalService.createModal(
                        this.translationService.getTranslation('dialogue.label-update-links'),
                        modalBody
                    );
                    modal.contentEl.parentElement?.appendChild(buttonContainer);
                    modal.open();
                }
            }
        }
    }

    private async renameFolderLinksInFiles(
        files: TFile[],
        newFolderPath: string,
        oldFolderPath: string,
        linkCount: number,
        filesCount: number
    ) {
        // Group 1 is the link target (ends in "/"), group 2 the rest of the link.
        const folderLinkRegex = /\[\[([^\]|]+\/)([^\]]*)\]\]/g;

        for (const file of files) {
            try {
                const content = await this.vault.read(file);
                const sourceDir = getParentFolderPath(file.path);
                const updatedContent = content.replace(
                    folderLinkRegex,
                    (match, rawTarget: string) => {
                        const resolution = resolveFolderPath(rawTarget, file.path);
                        if (resolution.kind !== 'folder') {
                            return match;
                        }
                        // The link points at the renamed folder itself or
                        // somewhere inside it — renaming a parent folder
                        // breaks links through it just the same.
                        const prefix = oldFolderPath + '/';
                        let rest: string;
                        if (resolution.path === oldFolderPath) {
                            rest = '';
                        } else if (resolution.path.startsWith(prefix)) {
                            rest = resolution.path.slice(prefix.length);
                        } else {
                            return match;
                        }
                        const newPath = rest === '' ? newFolderPath : newFolderPath + '/' + rest;
                        // Keep the link's style when rewriting the target.
                        const newTarget = isRelativeFolderPath(rawTarget)
                            ? ensureRelativePrefix(getRelativeFolderPath(newPath, sourceDir))
                            : newPath;
                        return match.replace(rawTarget, newTarget + '/');
                    }
                );

                if (content !== updatedContent) {
                    await this.vault.modify(file, updatedContent);
                }
            } catch {
                throw new Error(`Failed to update links in ${file.path}:`);
            }
        }
        new Notice(
            this.translationService.getTranslation('dialogue.msg-updated-links', {
                links: this.translationService.getTranslation('nouns.link-with-count_plural', {
                    count: linkCount.toString()
                }),
                files: this.translationService.getTranslation('nouns.file-with-count_plural', {
                    count: filesCount.toString()
                })
            })
        );
    }
}
