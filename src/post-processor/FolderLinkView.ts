import { MarkdownRenderChild } from 'obsidian';
import { RESOLVED_LINK_CLASS, UNRESOLVED_LINK_CLASS } from '../constants';
import { IFileExplorerPlugin, IFolderWrapper } from '../types';
import { resolveFolderPath } from 'src/util';

export class FolderLinkView extends MarkdownRenderChild {
    static filesCorePlugin: IFileExplorerPlugin;
    static folders: IFolderWrapper;

    constructor(
        container: HTMLElement,
        private targets: HTMLElement[],
        // The note these links are rendered in.
        private sourcePath: string | null
    ) {
        super(container);
    }

    onload(): void {
        this.render();
    }

    render(): void {
        this.targets.forEach((target) => {
            const rawLink = target.dataset.href ?? target.dataset.folderLink;
            if (!rawLink || !FolderLinkView.folders) {
                return;
            }

            // Stamp the raw link and its source for the click handlers.
            target.dataset.folderLink = rawLink;
            if (this.sourcePath) {
                target.dataset.folderLinkSource = this.sourcePath;
            }

            const resolution = resolveFolderPath(rawLink, this.sourcePath);
            const exists =
                resolution.kind === 'vault-root' ||
                (resolution.kind === 'folder' &&
                    FolderLinkView.folders.asPathes.includes(resolution.path));

            if (exists) {
                target.addClass(RESOLVED_LINK_CLASS);
                target.removeClass(UNRESOLVED_LINK_CLASS);
                target.removeAttribute('data-href');
                target.removeAttribute('href');
                target.removeAttribute('target');
            } else {
                target.addClass(UNRESOLVED_LINK_CLASS);
                target.removeClass(RESOLVED_LINK_CLASS);
            }
        });
    }
}
