import { Notice } from 'obsidian';
import {
    getPathFromFolder,
    hexToDecimalRGB,
    isFolderLink,
    resolveFolderPath,
    resolveGraphFolderTarget,
    GraphFolderTarget
} from 'src/util';
import FolderService from './FolderService';
import LinkSourceService from './LinkSourceService';
import { SettingsService } from './SettingsService';
import { IFileExplorerPlugin, IGraphView } from 'src/types';

export class GraphViewManager {
    private instances: Set<IGraphView> = new Set();

    constructor(
        private folderService: FolderService,
        private fileExplorer: IFileExplorerPlugin,
        private settingsService: SettingsService,
        private linkSourceService: LinkSourceService,
        // The note the user is looking at, tie-breaker for relative folder links.
        private getActiveSourcePath: () => string | null
    ) {
        this.update();
    }

    // The global graph view names its data engine `dataEngine`, the local
    // graph view names it `engine` — same class, different field name.
    private engineOf(graphView: IGraphView) {
        return graphView.view.dataEngine ?? graphView.view.engine;
    }

    addInstance(graphView: IGraphView) {
        if (!this.engineOf(graphView)?.renderer) {
            return;
        }

        this.instances.add(graphView);
        this.wrapRendererSetData(graphView);
        this.updateInstance(graphView);
    }

    removeInstance(graphView: IGraphView) {
        this.instances.delete(graphView);
    }

    update() {
        this.instances.forEach((graphView) => {
            this.updateInstance(graphView);
        });
    }

    // Vault-relative nodes resolve directly; relative nodes are attributed to
    // the notes containing them.
    private resolveGraphFolder(node: string): GraphFolderTarget {
        const direct = resolveFolderPath(node, null);
        switch (direct.kind) {
            case 'folder':
            case 'outside-vault':
                return direct;
            case 'no-source':
                return resolveGraphFolderTarget(
                    node,
                    this.linkSourceService.getSources(node),
                    this.getActiveSourcePath()
                );
            default:
                // "vault-root" or "invalid" as a graph node: nothing sensible.
                return { kind: 'unknown' };
        }
    }

    private handleGraphNodeClick(path: string) {
        const target = this.resolveGraphFolder(path);

        switch (target.kind) {
            case 'folder': {
                const folder = this.folderService.currentValue.raw.find(
                    (f) => f.path === target.path
                );
                if (folder) {
                    this.fileExplorer.view.revealInFolder?.(folder);

                    if (this.settingsService.getSetting('expandOnReveal')) {
                        this.fileExplorer.view.fileItems[folder.path]?.setCollapsed(false);
                    }
                } else {
                    // Create at the resolved location, never at the vault root.
                    this.folderService.createFolder(target.path);
                }
                return;
            }
            case 'vault-root':
                new Notice('FolderLinks: The vault root cannot be revealed.');
                return;
            case 'ambiguous':
                new Notice(
                    'FolderLinks: This folder link points to different folders in different notes.'
                );
                return;
            case 'outside-vault':
                new Notice('FolderLinks: This folder link points outside the vault.');
                return;
            case 'unknown':
                new Notice('FolderLinks: This folder link cannot be resolved.');
                return;
        }
    }

    updateInstance(graphView: IGraphView) {
        const renderer = this.engineOf(graphView)?.renderer;
        if (!renderer) {
            return;
        }
        const onNodeClick = renderer.onNodeClick;
        renderer.onNodeClick = (event, path) => {
            if (isFolderLink(path)) {
                this.handleGraphNodeClick(path);
                return;
            }
            onNodeClick(event, path);
        };

        const graphNodeColor = getComputedStyle(activeDocument.body)
            .getPropertyValue('--graph-node')
            .trim();
        const nodes = Object.keys(renderer.nodeLookup);

        for (const node of nodes) {
            if (isFolderLink(node)) {
                const target = this.resolveGraphFolder(node);
                const existingFolder =
                    target.kind === 'folder'
                        ? this.folderService.currentValue.raw.find((f) => f.path === target.path)
                        : undefined;

                this.labelGraphNode(graphView, node);

                const element = renderer.nodeLookup[node];
                if (existingFolder) {
                    element._folderLink = existingFolder;

                    const viewRenderer = graphView.view.renderer;

                    element.getFillColor = () => {
                        if (
                            element.type === 'unresolved' &&
                            viewRenderer?.getHighlightNode()?.id != element.id
                        ) {
                            return { a: 1, rgb: hexToDecimalRGB(graphNodeColor).decimal };
                        } else {
                            return element.__proto__.getFillColor.call(element);
                        }
                    };
                } else {
                    element.getFillColor = element.__proto__.getFillColor;
                    element._folderLink = null;
                }
                // trigger rerender
                graphView.onResize();
            }
        }
    }

    // Folder-link labels show the folder's name, not the full link path. The
    // trailing "/" mirrors the editor and can be turned off (#13).
    private folderLinkLabel(nodeId: string): string {
        const folderPath = getPathFromFolder(nodeId);
        const name = folderPath.split('/').pop() ?? folderPath;
        return this.settingsService.getSetting('showSlashInGraphView') ? name + '/' : name;
    }

    // The engine builds a node's label sprite from getDisplayText(), which cuts
    // the id at the last "/" — folder-link ids end in "/" and would come out
    // empty (#11). Override the derivation so sprites created at any point get
    // the right label, and refresh a sprite that already exists.
    private labelGraphNode(graphView: IGraphView, node: string) {
        const graphNode = this.engineOf(graphView)?.renderer.nodeLookup[node];
        if (!graphNode) {
            return;
        }
        // The setting is read when the sprite is built, so toggling it applies
        // without a reload.
        graphNode.getDisplayText = () => this.folderLinkLabel(node);
        if (graphNode.text) {
            graphNode.text.text = this.folderLinkLabel(node);
        }
    }

    // renderer.setData is the engine's node-creation entry point; re-label
    // afterwards so folder nodes added after addInstance are labelled too.
    private wrapRendererSetData(graphView: IGraphView) {
        const renderer = this.engineOf(graphView)?.renderer;
        if (!renderer) {
            return;
        }
        const original = renderer.setData.bind(renderer);
        renderer.setData = (data: unknown) => {
            original(data);
            this.relabelFolderNodes(graphView);
        };
    }

    private relabelFolderNodes(graphView: IGraphView) {
        const renderer = this.engineOf(graphView)?.renderer;
        if (!renderer) {
            return;
        }
        for (const node of Object.keys(renderer.nodeLookup)) {
            if (isFolderLink(node)) {
                this.labelGraphNode(graphView, node);
            }
        }
    }
}
