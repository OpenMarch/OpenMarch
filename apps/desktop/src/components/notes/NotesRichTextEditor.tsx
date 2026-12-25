import { useEffect, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import HardBreak from "@tiptap/extension-hard-break";
import clsx from "clsx";
import "./NotesRichTextEditor.css";

type NotesRichTextEditorProps = {
    /** Whose notes these are. Another one starts afresh: its own text and undo history. */
    documentId: number;
    value: string;
    /** When false, editor is read-only. Default true. */
    editable?: boolean;
    /** Receives the HTML each time the person changes it, or "" once it's empty. */
    onChange?: (next: string) => void;
    /** Called when the editor loses focus. */
    onBlur?: () => void;
    className?: string;
};

/**
 * Rich text editor used for page notes.
 *
 * - Uses HTML as the underlying storage format.
 * - Supports basic formatting (bold, italic, lists, headings) via Tiptap.
 * - Emits the current HTML string on every document update.
 */
export function NotesRichTextEditor({
    documentId,
    value,
    editable = true,
    onChange,
    onBlur,
    className,
}: NotesRichTextEditorProps) {
    const onChangeRef = useRef(onChange);
    const onBlurRef = useRef(onBlur);

    useEffect(() => {
        onChangeRef.current = onChange;
        onBlurRef.current = onBlur;
    }, [onChange, onBlur]);

    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                // History is enabled by default for undo/redo support (Cmd+Z / Cmd+Shift+Z)
                codeBlock: false,
                blockquote: false,
                // We handle Enter as a hard break ourselves to avoid extra paragraph spacing.
                hardBreak: false,
            }),
            HardBreak.extend({
                addKeyboardShortcuts() {
                    return {
                        // Treat Enter as a single line break, not a new paragraph.
                        Enter: () =>
                            this.editor.chain().focus().setHardBreak().run(),
                    };
                },
            }),
        ],
        content: value || "",
        editorProps: {
            attributes: {
                class: clsx(
                    // Typography and spacing only; container handles borders/height.
                    "prose max-w-none w-full px-8 py-6 text-body text-text focus-visible:outline-none h-[12rem]",
                    className,
                ),
                spellcheck: "true",
                autocapitalize: "sentences",
                autocomplete: "off",
            },
        },
        onUpdate({ editor }) {
            const html = editor.isEmpty ? "" : editor.getHTML();
            onChangeRef.current?.(html);
        },
        onBlur() {
            onBlurRef.current?.();
        },
    });

    useEffect(() => {
        // Without an update event: nobody typed anything
        if (editor) editor.setEditable(editable, false);
    }, [editor, editable]);

    // Keep editor content in sync when the external value changes (e.g. page switched)
    const loadedId = useRef(documentId);
    useEffect(() => {
        if (!editor) return;
        // Even with the same text: the undo history isn't this document's
        const switched = loadedId.current !== documentId;
        loadedId.current = documentId;

        // Fast-path: if both the prop and editor are effectively empty, skip any work.
        if (!switched && !value && editor.isEmpty) {
            return;
        }

        const current = editor.getHTML();
        if (switched || value !== current) {
            // Use setContent with emitUpdate = false to avoid cascading updates.
            editor.commands.setContent(value || "", false);
            // Forget the edits before it: undoing back to another page's text would put it here.
            // Plugins start over when they're added again, the undo history among them
            const { state, view } = editor;
            view.updateState(
                state
                    .reconfigure({ plugins: [] })
                    .reconfigure({ plugins: state.plugins }),
            );
        }
    }, [editor, value, documentId]);

    return <EditorContent editor={editor} />;
}
