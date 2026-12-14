import { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Extension, Mark } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatUnderlinedIcon from "@mui/icons-material/FormatUnderlined";
import FormatColorTextIcon from "@mui/icons-material/FormatColorText";
import { MAX_NOTE_LENGTH } from "../helpers/pdf-note.js";
import {
  editorPosition, FORMAT_COLORS, isNoteColor, MAX_FORMAT_RANGES,
  noteDocument, readNoteDocument, sameFormatting,
} from "../helpers/note-formatting.js";
import "./NoteFormatting.css";

const NoteColor = Mark.create({
  name: "noteColor",
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: element => element.getAttribute("data-note-color"),
        renderHTML: ({ color }) => isNoteColor(color) ? {
          "data-note-color": color, style: "color: " + color,
        } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-note-color]", getAttrs: element => isNoteColor(element.getAttribute("data-note-color")) ? null : false }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes, 0];
  },
});

const NoteLimits = Extension.create({
  name: "noteLimits",
  addProseMirrorPlugins() {
    return [new Plugin({
      filterTransaction(transaction) {
        if (!transaction.docChanged) return true;
        const { content, formatting } = readNoteDocument(transaction.doc);
        return content.length <= MAX_NOTE_LENGTH && formatting.length <= MAX_FORMAT_RANGES;
      },
    })];
  },
});

const extensions = [
  StarterKit.configure({
    blockquote: false, bulletList: false, code: false, codeBlock: false,
    dropcursor: false, gapcursor: false, hardBreak: false, heading: false,
    horizontalRule: false, link: false, listItem: false, listKeymap: false,
    orderedList: false, strike: false, trailingNode: false,
  }),
  NoteColor,
  NoteLimits,
];

const markButtons = [
  ["bold", "Bold", FormatBoldIcon],
  ["italic", "Italic", FormatItalicIcon],
  ["underline", "Underline", FormatUnderlinedIcon],
];
const keepSelection = event => event.preventDefault();

function FormattingBar({ editor, locked }) {
  const [showColors, setShowColors] = useState(false);
  const colorTrigger = useRef(null);
  function closeColorsOnEscape(event) {
    if (event.key !== "Escape" || !showColors) return;
    event.stopPropagation();
    setShowColors(false);
    colorTrigger.current?.focus();
  }
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => current && ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      color: current.getAttributes("noteColor").color ?? null,
    }),
  });

  function setColor(color) {
    const command = editor.chain().focus();
    if (color) command.setMark("noteColor", { color }).run();
    else command.unsetMark("noteColor").run();
    setShowColors(false);
  }

  return <div className="bright-format-bar" role="group" aria-label="Text formatting">
    {markButtons.map(([mark, label, Icon]) =>
      <button key={mark} type="button" aria-label={label} title={label} aria-pressed={Boolean(state?.[mark])}
        disabled={locked || !editor} onMouseDown={keepSelection}
        onClick={() => editor.chain().focus().toggleMark(mark).run()}>
        <Icon aria-hidden="true" />
      </button>
    )}
    <div className="bright-format-color" role="group" aria-label="Color controls" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setShowColors(false);
    }}>
      <button ref={colorTrigger} type="button" aria-label="Text color" title="Text color" aria-expanded={showColors && !locked}
        className="bright-format-color-trigger" onKeyDown={closeColorsOnEscape} disabled={locked || !editor} onMouseDown={keepSelection}
        onClick={event => {
          event.currentTarget.focus();
          setShowColors(open => !open);
        }}>
        <FormatColorTextIcon aria-hidden="true" />
        <span style={{ backgroundColor: state?.color ?? "currentColor" }} aria-hidden="true" />
      </button>
      {showColors && !locked && <div className="bright-format-palette" role="group" aria-label="Text colors">
        {[["Default", null], ...FORMAT_COLORS].map(([name, color]) =>
          <button key={name} type="button" aria-label={name} title={name}
            aria-pressed={(state?.color ?? null) === color}
            onMouseDown={keepSelection} onKeyDown={closeColorsOnEscape} onClick={() => setColor(color)}>
            <span className="bright-color-swatch" style={{ backgroundColor: color ?? "#191d1b" }} aria-hidden="true" />
          </button>
        )}
      </div>}
    </div>
  </div>;
}

export default function FormattedNoteBody({ bodyRef, content, formatting, locked, describedBy, onChange }) {
  const editor = useEditor({
    extensions,
    content: noteDocument(content, formatting),
    editable: !locked,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        id: "bright-note-body", class: "bright-body", role: "textbox",
        "aria-multiline": "true", "aria-label": "Content",
        "data-placeholder": "Start writing…",
      },
    },
    onUpdate: ({ editor: current }) => onChange(readNoteDocument(current.state.doc)),
  });

  useLayoutEffect(() => {
    if (!editor) return;
    const current = readNoteDocument(editor.state.doc);
    if (current.content !== content || !sameFormatting(current.formatting, formatting)) {
      editor.commands.setContent(noteDocument(content, formatting), { emitUpdate: false });
    }
    editor.setEditable(!locked, false);
    editor.view.dom.setAttribute("aria-readonly", String(locked));
    if (describedBy) editor.view.dom.setAttribute("aria-describedby", describedBy);
    else editor.view.dom.removeAttribute("aria-describedby");
    editor.view.dom.toggleAttribute("data-empty", !content);
  }, [editor, content, formatting, locked, describedBy]);

  useImperativeHandle(bodyRef, () => editor && ({
    focus: () => editor.view.focus(),
    get value() { return readNoteDocument(editor.state.doc).content; },
    setSelectionRange(start, end) {
      const doc = editor.state.doc;
      editor.chain().setTextSelection({
        from: editorPosition(doc, start), to: editorPosition(doc, end),
      }).scrollIntoView().run();
    },
  }), [editor]);

  return <>
    <FormattingBar editor={editor} locked={locked} />
    <EditorContent className="bright-rich-body" editor={editor} />
  </>;
}
