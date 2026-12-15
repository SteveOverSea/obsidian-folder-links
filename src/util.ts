import { App } from 'obsidian';
import { IFolderWrapper } from './types';
import { Observable } from 'zen-observable-ts';

export function loadFolders(app: App): IFolderWrapper {
    const allFolders = app.vault.getAllFolders();
    return {
        raw: allFolders,
        asPathes: allFolders.map((f) => f.path)
    };
}

export function hexToDecimalRGB(hex: string) {
    // Remove # if present
    hex = hex.replace('#', '');

    // Parse hex components
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);

    // Combine into single decimal number
    // Formula: (R << 16) + (G << 8) + B
    const decimal = (r << 16) + (g << 8) + b;

    return {
        decimal: decimal,
        r: r,
        g: g,
        b: b,
        hex: hex
    };
}

export function getMarkdownLeaves(app: App) {
    return app.workspace.getLeavesOfType('markdown');
}

// removes last "/"
export function getPathFromFolder(folder: string): string {
    const trimmedFolder = folder.trim();
    return trimmedFolder.substring(0, trimmedFolder.length - 1);
}

// adds "/"
export function getFolderFromPath(path: string): string {
    const trimmedPath = path.trim();
    return trimmedPath + '/';
}

export type FolderLinkResolution =
    // Points at this absolute vault path (no trailing slash).
    | { kind: 'folder'; path: string }
    // Points at the vault root.
    | { kind: 'vault-root' }
    // Escapes the vault root; must never be created.
    | { kind: 'outside-vault' }
    // A relative link without a known source file.
    | { kind: 'no-source' }
    // No usable target (e.g. "[[//]]").
    | { kind: 'invalid' };

// Strips alias, whitespace and the trailing "/" that marks the link as a folder link.
export function getFolderPathTarget(folderLink: string): string {
    let target = folderLink.split('|')[0].trim();
    while (target.endsWith('/')) {
        target = target.slice(0, -1);
    }
    return target;
}

// The folder-link href from the text of an editor internal-link node: the
// part before an alias pipe, without [[ ]]. Null when it is not a folder
// link. The syntax tree does not reliably flag aliases, so the link text is
// the source of truth.
export function folderLinkHrefFromText(text: string): string | null {
    let target = text.replace(/^\[{2}/, '').replace(/\]{2}$/, '');
    const pipe = target.indexOf('|');
    if (pipe !== -1) {
        target = target.slice(0, pipe);
    }
    target = target.trim();
    return target.endsWith('/') ? target : null;
}

export function isRelativeFolderPath(folderLink: string): boolean {
    const target = getFolderPathTarget(folderLink);
    return target === '.' || target === '..' || target.startsWith('./') || target.startsWith('../');
}

// Resolves a folder link to an absolute vault path. Vault-relative links resolve
// from the vault root, file-relative ones ("./x", "../x") from sourcePath's folder.
export function resolveFolderPath(
    folderLink: string,
    sourcePath: string | null | undefined
): FolderLinkResolution {
    const target = getFolderPathTarget(folderLink);
    if (target === '') {
        return { kind: 'invalid' };
    }

    const segments = target.split('/').filter((s) => s !== '' && s !== '.');
    const resolved: string[] = [];

    if (target === '.' || target === '..' || target.startsWith('./') || target.startsWith('../')) {
        if (sourcePath === null || sourcePath === undefined) {
            return { kind: 'no-source' };
        }
        // Start from the folder that contains the source file.
        const sourceSegments = sourcePath.split('/');
        sourceSegments.pop(); // drop the file name
        resolved.push(...sourceSegments.filter((s) => s !== '' && s !== '.'));
    }

    for (const segment of segments) {
        if (segment === '..') {
            if (resolved.length === 0) {
                return { kind: 'outside-vault' };
            }
            resolved.pop();
        } else {
            resolved.push(segment);
        }
    }

    if (resolved.length === 0) {
        return { kind: 'vault-root' };
    }
    return { kind: 'folder', path: resolved.join('/') };
}

// Parent folder of a file/folder path; "" for entries at the vault root.
export function getParentFolderPath(path: string): string {
    const segments = path.split('/');
    segments.pop();
    return segments.join('/');
}

// Relative path from fromDirPath to targetPath; "" when both are the same folder.
export function getRelativeFolderPath(targetPath: string, fromDirPath: string): string {
    const targetSegments = targetPath.split('/').filter((s) => s !== '');
    const fromSegments = fromDirPath.split('/').filter((s) => s !== '');

    let common = 0;
    while (
        common < fromSegments.length &&
        common < targetSegments.length &&
        fromSegments[common] === targetSegments[common]
    ) {
        common++;
    }

    const parts: string[] = [];
    for (let i = common; i < fromSegments.length; i++) {
        parts.push('..');
    }
    parts.push(...targetSegments.slice(common));
    return parts.join('/');
}

export type GraphFolderTarget =
    // Unambiguous target (active note or unanimous sources).
    | { kind: 'folder'; path: string }
    // Every source points at the vault root.
    | { kind: 'vault-root' }
    // Sources resolve to different targets.
    | { kind: 'ambiguous'; paths: string[] }
    // Every source resolves outside the vault.
    | { kind: 'outside-vault' }
    // No source file known for the link.
    | { kind: 'unknown' };

export function resolveGraphFolderTarget(
    linkText: string,
    sourcePaths: string[],
    activeSourcePath: string | null
): GraphFolderTarget {
    // The active note wins when it contains the link.
    if (activeSourcePath && sourcePaths.includes(activeSourcePath)) {
        const resolution = resolveFolderPath(linkText, activeSourcePath);
        if (resolution.kind === 'folder') {
            return { kind: 'folder', path: resolution.path };
        }
        if (resolution.kind === 'vault-root') {
            return { kind: 'vault-root' };
        }
        if (resolution.kind === 'outside-vault') {
            return { kind: 'outside-vault' };
        }
    }

    // Otherwise every source has to agree.
    const paths = new Set<string>();
    let sawVaultRoot = false;
    let sawOutsideVault = false;
    for (const sourcePath of sourcePaths) {
        const resolution = resolveFolderPath(linkText, sourcePath);
        if (resolution.kind === 'folder') {
            paths.add(resolution.path);
        } else if (resolution.kind === 'vault-root') {
            sawVaultRoot = true;
        } else if (resolution.kind === 'outside-vault') {
            sawOutsideVault = true;
        }
    }

    const distinct = paths.size + (sawVaultRoot ? 1 : 0) + (sawOutsideVault ? 1 : 0);
    if (distinct === 0) {
        return { kind: 'unknown' };
    }
    if (distinct === 1) {
        if (paths.size === 1) {
            return { kind: 'folder', path: Array.from(paths)[0] };
        }
        return sawVaultRoot ? { kind: 'vault-root' } : { kind: 'outside-vault' };
    }
    return { kind: 'ambiguous', paths: Array.from(paths) };
}

export function isFolderLink(value: string) {
    return value.endsWith('/');
}

export function getFolderLinkAtLinePosition(line: string, ch: number): string | null {
    const regex = /\[\[([^\]|]+\/)[^\]]*\]\]/g;
    let m;
    while ((m = regex.exec(line)) !== null) {
        if (ch >= m.index && ch <= m.index + m[0].length) {
            return m[1];
        }
    }
    return null;
}

export function isMarkdownFile(value: string) {
    return value.endsWith('.md');
}

export function debounce<T>(source: Observable<T>, delay: number): Observable<T> {
    return new Observable<T>((observer) => {
        let timeoutId: number | null = null;

        const subscription = source.subscribe({
            next(value) {
                if (timeoutId) {
                    window.clearTimeout(timeoutId);
                }
                timeoutId = window.setTimeout(() => {
                    observer.next(value);
                }, delay);
            },
            error(err) {
                observer.error(err);
            },
            complete() {
                observer.complete();
            }
        });

        return () => {
            if (timeoutId) {
                window.clearTimeout(timeoutId);
            }
            subscription.unsubscribe();
        };
    });
}

// some core plugin may are only temporary (like graph only when graph view is there)
export function getCorePlugin<T>(type: string): T {
    const plugins = this.app.workspace.getLeavesOfType(type);

    if (plugins.length !== 1) {
        throw new Error(`Could not load core plugin of type ${type}.`);
    }

    return this.app.workspace.getLeavesOfType(type)[0];
}

export function escapeRegex(string: string): string {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
