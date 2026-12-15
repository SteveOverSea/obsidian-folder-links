import { describe, expect, it } from 'vitest';
import {
    folderLinkHrefFromText,
    getFolderPathTarget,
    getParentFolderPath,
    getRelativeFolderPath,
    isRelativeFolderPath,
    resolveFolderPath,
    resolveGraphFolderTarget
} from '../src/util';

describe('folderLinkHrefFromText', () => {
    it.each([
        ['project-2/', 'project-2/'],
        ['project-2/ | label', 'project-2/'],
        ['a/b/ | alias with | pipe', 'a/b/'],
        ['./sub/ | sub', './sub/'],
        // Defensive: some grammar versions may include the brackets.
        ['[[project-2/]]', 'project-2/'],
        ['[[project-2/ | label]]', 'project-2/'],
        ['  x/  ', 'x/']
    ])('extracts %j to %j', (input, expected) => {
        expect(folderLinkHrefFromText(input)).toBe(expected);
    });

    it.each(['project-2', 'note.md | label', ''])('rejects non-folder-link text %j', (input) => {
        expect(folderLinkHrefFromText(input)).toBeNull();
    });
});

describe('getFolderPathTarget', () => {
    it.each([
        ['project-2/', 'project-2'],
        ['./sub/', './sub'],
        ['./', '.'],
        ['../', '..'],
        ['a/b/ | alias', 'a/b'],
        ['  x/  ', 'x'],
        ['//', '']
    ])('normalizes %j to %j', (input, expected) => {
        expect(getFolderPathTarget(input)).toBe(expected);
    });
});

describe('resolveFolderPath — vault-relative links (existing behavior)', () => {
    it('resolves a top-level folder', () => {
        expect(resolveFolderPath('project-2/', null)).toEqual({
            kind: 'folder',
            path: 'project-2'
        });
    });

    it('resolves a nested folder', () => {
        expect(resolveFolderPath('project-1/sub-project-1-1/', 'anything/README.md')).toEqual({
            kind: 'folder',
            path: 'project-1/sub-project-1-1'
        });
    });

    it('is independent of the source file', () => {
        const fromA = resolveFolderPath('project-2/', 'a/README.md');
        const fromB = resolveFolderPath('project-2/', 'a/b/README.md');
        expect(fromA).toEqual(fromB);
    });

    it('normalizes redundant segments in bare links', () => {
        expect(resolveFolderPath('a//b/', null)).toEqual({ kind: 'folder', path: 'a/b' });
        expect(resolveFolderPath('a/./b/', null)).toEqual({ kind: 'folder', path: 'a/b' });
    });

    it('resolves ".." inside a bare link', () => {
        expect(resolveFolderPath('a/c/../b/', null)).toEqual({ kind: 'folder', path: 'a/b' });
    });

    it('rejects bare links that escape the vault', () => {
        expect(resolveFolderPath('a/../../b/', null)).toEqual({ kind: 'outside-vault' });
    });

    it('treats an empty target as invalid', () => {
        expect(resolveFolderPath('', null)).toEqual({ kind: 'invalid' });
        expect(resolveFolderPath('//', null)).toEqual({ kind: 'invalid' });
    });
});

describe('resolveFolderPath — file-relative links (issue #15)', () => {
    const source = 'project-1/README-1.md';

    it('resolves "./x" against the source folder', () => {
        expect(resolveFolderPath('./sub-project-1-1/', source)).toEqual({
            kind: 'folder',
            path: 'project-1/sub-project-1-1'
        });
    });

    it('resolves "../x" against the source folder', () => {
        expect(resolveFolderPath('../project-2/', source)).toEqual({
            kind: 'folder',
            path: 'project-2'
        });
    });

    it('resolves multi-level "../.." links', () => {
        expect(
            resolveFolderPath('../../project-2/', 'project-1/sub-project-1-1/README-1-1.md')
        ).toEqual({ kind: 'folder', path: 'project-2' });
    });

    it('resolves "./" to the source folder itself', () => {
        expect(resolveFolderPath('./', 'project-1/sub-project-1-1/README-1-1.md')).toEqual({
            kind: 'folder',
            path: 'project-1/sub-project-1-1'
        });
    });

    it('resolves "../" to the parent folder', () => {
        expect(resolveFolderPath('../', 'project-1/sub-project-1-1/README-1-1.md')).toEqual({
            kind: 'folder',
            path: 'project-1'
        });
    });

    it('resolves "../" from a depth-1 note to the vault root', () => {
        expect(resolveFolderPath('../', 'project-1/README-1.md')).toEqual({ kind: 'vault-root' });
    });

    it('resolves "./" in a root note to the vault root', () => {
        expect(resolveFolderPath('./', 'README.md')).toEqual({ kind: 'vault-root' });
    });

    it('reports links that escape the vault', () => {
        expect(resolveFolderPath('../../', 'project-1/README-1.md')).toEqual({
            kind: 'outside-vault'
        });
        expect(resolveFolderPath('../../../', 'project-1/sub/README.md')).toEqual({
            kind: 'outside-vault'
        });
        expect(resolveFolderPath('../', 'README.md')).toEqual({ kind: 'outside-vault' });
    });

    it('needs a source file', () => {
        expect(resolveFolderPath('./x/', null)).toEqual({ kind: 'no-source' });
        expect(resolveFolderPath('../x/', undefined)).toEqual({ kind: 'no-source' });
        expect(resolveFolderPath('./', null)).toEqual({ kind: 'no-source' });
    });

    it('strips aliases and whitespace', () => {
        expect(resolveFolderPath('./sub/ | my alias', source)).toEqual({
            kind: 'folder',
            path: 'project-1/sub'
        });
        expect(resolveFolderPath('  ../project-2/  ', source)).toEqual({
            kind: 'folder',
            path: 'project-2'
        });
    });

    it('resolves a relative link pointing at a deeper target', () => {
        expect(resolveFolderPath('./sub/deep/', 'project-1/README.md')).toEqual({
            kind: 'folder',
            path: 'project-1/sub/deep'
        });
    });
});

describe('resolveFolderPath — issue #15 reported links (from project-1/README-1.md)', () => {
    const source = 'project-1/README-1.md';

    it.each([
        ['project-1/sub-project-1-1/', { kind: 'folder', path: 'project-1/sub-project-1-1' }],
        ['./sub-project-1-1/', { kind: 'folder', path: 'project-1/sub-project-1-1' }],
        ['project-2/', { kind: 'folder', path: 'project-2' }],
        ['../project-2/', { kind: 'folder', path: 'project-2' }]
    ])('resolves %j', (link, expected) => {
        expect(resolveFolderPath(link, source)).toEqual(expected);
    });
});

describe('isRelativeFolderPath', () => {
    it.each(['./x/', '../x/', './', '../', ' ./x/ '])('%j is relative', (link) => {
        expect(isRelativeFolderPath(link)).toBe(true);
    });

    it.each(['x/', 'a/b/', 'x/ | alias', '/x/'])('%j is not relative', (link) => {
        expect(isRelativeFolderPath(link)).toBe(false);
    });
});

describe('getRelativeFolderPath', () => {
    it('returns "" for the same folder', () => {
        expect(getRelativeFolderPath('a/b', 'a/b')).toBe('');
    });

    it('goes up to a sibling', () => {
        expect(getRelativeFolderPath('project-2', 'project-1')).toBe('../project-2');
    });

    it('goes down into a child', () => {
        expect(getRelativeFolderPath('a/b/c', 'a')).toBe('b/c');
    });

    it('handles root targets', () => {
        expect(getRelativeFolderPath('a', '')).toBe('a');
        expect(getRelativeFolderPath('a', 'x/y')).toBe('../../a');
    });

    it('handles partial common prefixes', () => {
        expect(getRelativeFolderPath('a/b/c', 'a/x/y')).toBe('../../b/c');
    });
});

describe('getParentFolderPath', () => {
    it('drops the last segment', () => {
        expect(getParentFolderPath('a/b/c.md')).toBe('a/b');
        expect(getParentFolderPath('c.md')).toBe('');
    });
});

describe('resolveGraphFolderTarget', () => {
    it('lets the active note win when it contains the link', () => {
        expect(resolveGraphFolderTarget('./sub/', ['a/x.md', 'b/y.md'], 'a/x.md')).toEqual({
            kind: 'folder',
            path: 'a/sub'
        });
    });

    it('falls back to unanimous sources when the active note is no source', () => {
        expect(resolveGraphFolderTarget('../img/', ['a/x.md', 'b/y.md'], 'c/z.md')).toEqual({
            kind: 'folder',
            path: 'img'
        });
    });

    it('reports ambiguity when sources disagree', () => {
        const result = resolveGraphFolderTarget('./sub/', ['a/x.md', 'b/y.md'], null);
        if (result.kind !== 'ambiguous') {
            throw new Error('expected ambiguous');
        }
        expect(result.paths.sort()).toEqual(['a/sub', 'b/sub']);
    });

    it('is unknown without sources', () => {
        expect(resolveGraphFolderTarget('./sub/', [], null)).toEqual({ kind: 'unknown' });
    });

    it('is outside-vault when every source escapes', () => {
        expect(resolveGraphFolderTarget('../../', ['a/x.md'], null)).toEqual({
            kind: 'outside-vault'
        });
    });

    it('is ambiguous when one source escapes and another does not', () => {
        const result = resolveGraphFolderTarget('../../x/', ['a/x.md', 'a/b/c/d.md'], null);
        // 'a/x.md' escapes the vault, 'a/b/c/d.md' resolves to 'a/x'
        if (result.kind !== 'ambiguous') {
            throw new Error('expected ambiguous');
        }
        expect(result.paths).toEqual(['a/x']);
    });

    it('reports outside-vault when the active note escapes', () => {
        expect(resolveGraphFolderTarget('../../', ['a/x.md'], 'a/x.md')).toEqual({
            kind: 'outside-vault'
        });
    });

    it('is vault-root when the active note resolves to the vault root', () => {
        expect(resolveGraphFolderTarget('../', ['a/x.md'], 'a/x.md')).toEqual({
            kind: 'vault-root'
        });
    });

    it('is vault-root when every source points at the vault root', () => {
        expect(resolveGraphFolderTarget('../', ['a/x.md', 'a/y.md'], null)).toEqual({
            kind: 'vault-root'
        });
    });

    it('is ambiguous when sources split between vault root and a folder', () => {
        const result = resolveGraphFolderTarget('../', ['a/x.md', 'a/b/c.md'], null);
        // 'a/x.md' resolves to the vault root, 'a/b/c.md' resolves to 'a'
        if (result.kind !== 'ambiguous') {
            throw new Error('expected ambiguous');
        }
        expect(result.paths).toEqual(['a']);
    });
});
