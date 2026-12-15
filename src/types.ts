import { TFile, TFolder, WorkspaceLeaf } from 'obsidian';

interface IGraphNode {
    id: string;
    type: string;
    text?: { text: string };
    _folderLink?: TFolder | null;
    getFillColor: () => { a: number; rgb: number };
    // Engine hook the label sprite is built from; folder links override it.
    getDisplayText: () => string;
    __proto__: IGraphNode;
}

type IGraphDataEngine = {
    renderer: {
        onNodeClick: (event: MouseEvent, path: string) => void;
        getHighlightNode: () => IGraphNode | null;
        nodes: IGraphNode[];
        nodeLookup: { [key: string]: IGraphNode };
        // Entry point through which the engine creates graph nodes.
        setData: (data: unknown) => void;
    };
};

export interface IGraphView extends WorkspaceLeaf {
    view: WorkspaceLeaf['view'] & {
        // The global graph view names its data engine `dataEngine`, the local
        // graph view names it `engine` — same class, different field.
        dataEngine?: IGraphDataEngine;
        engine?: IGraphDataEngine;
        // Legacy renderer of the graph view; only the highlight node is used.
        renderer?: {
            getHighlightNode: () => IGraphNode | null;
        };
    };
}

export interface IOutgoingLink extends WorkspaceLeaf {
    view: WorkspaceLeaf['view'] & {
        file: TFile;
    };
}

export interface IFileExplorerItem {
    setCollapsed: (collapsed: boolean) => void;
}

export interface IFileExplorerPlugin extends WorkspaceLeaf {
    view: WorkspaceLeaf['view'] & {
        fileItems: Record<string, IFileExplorerItem>;
        revealInFolder?: (folder: TFolder) => void;
    };
}

export type IFolderWrapper = {
    raw: TFolder[];
    asPathes: string[];
};

export interface I18next {
    t(key: string, placeholders?: Record<string, string>): string;
}

declare global {
    interface Window {
        // Obsidian's internal i18n instance; not part of lib.dom.
        i18next?: I18next;
    }
}

export interface ISettingsPlugin {
    saveSettings(): Promise<void>;
}
