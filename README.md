# Folder Links

Have you ever wanted to link to a folder? This plugin adds a frequently requested feature to Obsidian.

**Features:**

-   Click on link to an existing folder reveals folder in navigation
-   Click on link to a non-existing folder creates new folder
-   File-relative folder links (`[[./Folder/]]`, `[[../Folder/]]`) are resolved against the note that contains them, like Obsidian resolves relative file links
-   resolved/unresolved styling
-   Outgoing links & graph view support (global **and** local graph)
-   Auto-renaming folder links after renaming or moving folder (same as with regular markdown files)
-   supports usage of display text (e.g. `[[MyFolder/ | MyCustomText]]`)

## How to use

Add a `/` at the end of a regular internal link. If the folder exists it will be revealed.

**Warning:** Renaming or moving a folder you already linked won't update those folder links (for now).

```markdown
[[MyFolder/]]
[[MyFolder/MySubfolder/]]

[[./MyFolder/]]
[[../OtherFolder/]]

[[MyFolder/ | MyCustomText]]
```

Folder links without a leading `./` or `../` are vault-relative, exactly like before. Links with `./`/`../` are resolved relative to the folder of the note containing the link; links that would escape the vault are rejected with a notice instead of creating folders. When a linked folder is renamed or moved, folder links are updated in place and keep their style (relative links stay relative).

In the graph view, relative folder links are attributed to the notes containing them: the active note wins when it contains the link, otherwise all notes have to agree on one folder. Conflicting links show a notice when clicked instead of guessing.

## Extension Ideas

-   Fuzzy Folder Suggestion Box (like the Obsidian internal link suggestion)
-   Option to instead of revealing folder in navigation open a index view in a tab/view that shows context of that folder
    -   in combination with [Folder Notes](https://github.com/LostPaul/obsidian-folder-notes)?

...feel free to share your ideas/wishes/needs!
