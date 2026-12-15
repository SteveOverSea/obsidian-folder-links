import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { folderLinkHrefFromText, resolveFolderPath } from '../util';
import { folderField } from './FolderStateField';

// Returns the path of the note the given editor view belongs to.
export type SourcePathProvider = (view: EditorView) => string | null;

export const folderMarkPlugin = (getSourcePath: SourcePathProvider) =>
    ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;

            constructor(view: EditorView) {
                this.decorations = this.buildDecorations(view);
            }

            update(update: ViewUpdate) {
                if (
                    update.docChanged ||
                    update.viewportChanged ||
                    update.state.field(folderField) !== update.startState.field(folderField)
                ) {
                    this.decorations = this.buildDecorations(update.view);
                }
            }

            buildDecorations(view: EditorView): DecorationSet {
                const builder = new RangeSetBuilder<Decoration>();
                const folders = view.state.field(folderField);
                const sourcePath = getSourcePath(view);

                let currentStart: number | null = null;
                let currentEnd: number | null = null;

                for (const { from, to } of view.visibleRanges) {
                    syntaxTree(view.state).iterate({
                        from,
                        to,
                        enter(node) {
                            const isInternalLink = node.type.name.includes('hmd-internal-link');

                            // Explicit null checks: a link at document
                            // position 0 would make 0 a falsy "no link".
                            if (currentStart === null && currentEnd === null && isInternalLink) {
                                // start of a link
                                currentStart = node.from;
                                currentEnd = node.to;
                            } else if (currentStart !== null && isInternalLink) {
                                // continue of a link
                                currentEnd = node.to;
                            } else if (
                                currentStart !== null &&
                                currentEnd !== null &&
                                !isInternalLink
                            ) {
                                // end of a link
                                const currentText = view.state.doc.sliceString(
                                    currentStart,
                                    currentEnd
                                );
                                const currentHref = folderLinkHrefFromText(currentText);

                                if (currentHref !== null) {
                                    const resolution = resolveFolderPath(currentHref, sourcePath);
                                    const isResolved =
                                        resolution.kind === 'vault-root' ||
                                        (resolution.kind === 'folder' &&
                                            folders.asPathes.includes(resolution.path));
                                    const resolvedClass = isResolved
                                        ? 'is-resolved'
                                        : 'is-unresolved';

                                    const attributes: Record<string, string> = {
                                        'data-folder-link': currentHref
                                    };
                                    if (sourcePath) {
                                        attributes['data-folder-link-source'] = sourcePath;
                                    }

                                    builder.add(
                                        currentStart,
                                        currentEnd,
                                        Decoration.mark({
                                            class: resolvedClass + ' folder-link',
                                            attributes
                                        })
                                    );
                                }
                                currentStart = null;
                                currentEnd = null;
                            }
                        }
                    });
                }

                return builder.finish();
            }
        },
        {
            decorations: (v) => v.decorations
        }
    );
