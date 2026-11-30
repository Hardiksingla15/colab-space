import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Bold,
  Italic,
  Underline,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Quote,
  UserPlus,
  Loader2,
  X,
} from "lucide-react";

import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

import {
  getDocumentById,
  updateDocument,
  initializeCollaboration,
  shareDocument,
} from "./services/documentService";

const CARET_COLORS = ["#2f5d7c", "#b42318", "#0f766e", "#b54708", "#4338ca", "#be185d"];

// Give each collaborator a stable caret color based on their name.
function caretColor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return CARET_COLORS[Math.abs(hash) % CARET_COLORS.length];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type DocumentEditorProps = {
  documentId: string | number;
  initialTitle: string;
  collaboratorName: string;
  isOwner: boolean;
  onBack: () => void;
  onTitleChange: (title: string) => void;
};

type CollaborationSession = {
  document: Y.Doc;
  provider: HocuspocusProvider;
};

type Presence = { name: string; color: string };

type Connection = "connecting" | "connected" | "disconnected";

export default function DocumentEditor({
  documentId,
  initialTitle,
  collaboratorName,
  isOwner,
  onBack,
  onTitleChange,
}: DocumentEditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [saved, setSaved] = useState("");
  const [connection, setConnection] = useState<Connection>("connecting");
  const [documentLoaded, setDocumentLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [collaborationSession, setCollaborationSession] =
    useState<CollaborationSession | null>(null);
  const [others, setOthers] = useState<Presence[]>([]);
  const [shareOpen, setShareOpen] = useState(false);

  const documentLoadedRef = useRef(false);
  const collabActiveRef = useRef(false);
  const editorRef = useRef<any>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);

  const contentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useEditor(
    {
      extensions: collaborationSession
        ? [
            StarterKit.configure({ undoRedo: false }),
            Collaboration.configure({
              document: collaborationSession.document,
            }),
            CollaborationCaret.configure({
              provider: collaborationSession.provider,
              user: {
                name: collaboratorName || "Collaborator",
                color: caretColor(collaboratorName || "Collaborator"),
              },
            }),
          ]
        : [StarterKit],

      content: "",

      editorProps: {
        attributes: {
          class: "collab-editor-content",
          "aria-label": "Document content",
        },
      },

      onUpdate: ({ editor }) => {
        // Collaborative documents are stored by the realtime server.
        if (!documentLoadedRef.current || collabActiveRef.current) return;

        setSaved("Unsaved changes");

        if (contentTimer.current) clearTimeout(contentTimer.current);

        const content = editor.getHTML();

        contentTimer.current = setTimeout(async () => {
          try {
            setSaved("Saving…");
            await updateDocument(String(documentId), { content });
            setSaved("Saved");
          } catch (error) {
            console.error("Document save failed:", error);
            setSaved("Save failed");
          }
        }, 1000);
      },
    },
    [collaborationSession, collaboratorName]
  );

  editorRef.current = editor;

  // Re-render toolbar active states when the selection or marks change.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            underline: e.isActive("underline"),
            h1: e.isActive("heading", { level: 1 }),
            h2: e.isActive("heading", { level: 2 }),
            bulletList: e.isActive("bulletList"),
            orderedList: e.isActive("orderedList"),
            blockquote: e.isActive("blockquote"),
          }
        : null,
  });

  // Load content, seed Yjs once, then connect the realtime provider.
  useEffect(() => {
    let cancelled = false;

    async function loadDocument() {
      documentLoadedRef.current = false;
      collabActiveRef.current = false;
      setDocumentLoaded(false);
      setLoadError("");
      setConnection("connecting");

      try {
        const cloudDocument = await getDocumentById(String(documentId));
        if (cancelled) return;

        setTitle(cloudDocument.title);
        onTitleChange(cloudDocument.title);

        const currentEditor = editorRef.current;

        // Load the existing HTML into the temporary non-collaborative editor.
        if (currentEditor && !collaborationSession) {
          currentEditor.commands.setContent(cloudDocument.content || "", {
            emitUpdate: false,
          });
        }

        // Seed Yjs from the editor JSON. The server prevents overwriting
        // an already initialized collaboration state.
        const jsonContent =
          currentEditor?.getJSON() || {
            type: "doc",
            content: [{ type: "paragraph" }],
          };

        await initializeCollaboration(String(documentId), jsonContent);
        if (cancelled) return;

        const token = sessionStorage.getItem("collabspace-token");
        if (!token) throw new Error("Authentication token not found");

        const ydoc = new Y.Doc();
        ydocRef.current = ydoc;

        const provider = new HocuspocusProvider({
          url: import.meta.env.VITE_COLLAB_URL || "ws://localhost:1234",
          name: String(documentId),
          document: ydoc,
          token,
          onAuthenticationFailed: () => {
            if (cancelled) return;
            setLoadError(
              "Realtime access was denied. You may not have access to this document, or your session expired. Please log in again."
            );
            setConnection("disconnected");
          },
        });

        providerRef.current = provider;
        let didSync = false;

        provider.on("synced", () => {
          if (cancelled || didSync) return;
          didSync = true;
          collabActiveRef.current = true;
          setCollaborationSession({ document: ydoc, provider });
          documentLoadedRef.current = true;
          setDocumentLoaded(true);
        });

        provider.on("status", ({ status }: { status: string }) => {
          if (cancelled) return;
          setConnection(
            status === "connected"
              ? "connected"
              : status === "connecting"
                ? "connecting"
                : "disconnected"
          );
        });

      } catch (error) {
        if (cancelled) return;

        console.error("Document loading failed:", error);
        setLoadError(
          "Could not load this document from the server. Please go back and try again."
        );
        setConnection("disconnected");
      }
    }

    loadDocument();

    return () => {
      cancelled = true;
      documentLoadedRef.current = false;
      collabActiveRef.current = false;

      if (contentTimer.current) clearTimeout(contentTimer.current);
      if (titleTimer.current) clearTimeout(titleTimer.current);
      providerRef.current?.destroy();
      providerRef.current = null;
      ydocRef.current?.destroy();
      ydocRef.current = null;
    };
  }, [documentId]);

  // Track other people currently in this document (from realtime awareness).
  useEffect(() => {
    const awareness = collaborationSession?.provider.awareness;
    if (!awareness) return;

    const update = () => {
      const seen = new Map<string, Presence>();

      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        const user = (state as { user?: Presence }).user;
        if (user?.name && user.name !== collaboratorName && !seen.has(user.name)) {
          seen.set(user.name, user);
        }
      });

      setOthers([...seen.values()]);
    };

    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [collaborationSession, collaboratorName]);

  function updateTitle(value: string) {
    setTitle(value);
    onTitleChange(value);

    if (!documentLoadedRef.current) return;

    if (titleTimer.current) clearTimeout(titleTimer.current);

    if (!value.trim()) {
      setSaved("Title cannot be empty");
      return;
    }

    setSaved("Unsaved changes");

    titleTimer.current = setTimeout(async () => {
      try {
        setSaved("Saving…");
        await updateDocument(String(documentId), { title: value });
        setSaved("Saved");
      } catch (error) {
        console.error("Title save failed:", error);
        setSaved("Save failed");
      }
    }, 800);
  }

  const toolbarButton = (
    label: string,
    isActive: boolean,
    action: () => void,
    icon: ReactNode
  ) => (
    <button
      key={label}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={isActive}
      className={`editor-toolbar-button ${isActive ? "active" : ""}`}
      onClick={action}
      disabled={!documentLoaded || !editor}
    >
      {icon}
    </button>
  );

  const connectionLabel =
    connection === "connected"
      ? "Connected"
      : connection === "connecting"
        ? "Connecting…"
        : "Offline";

  return (
    <main className="editor-page">
      <header className="editor-header">
        <button type="button" onClick={onBack} className="button button-ghost">
          <ArrowLeft size={16} /> Back
        </button>

        <input
          aria-label="Document title"
          value={title}
          onChange={(event) => updateTitle(event.target.value)}
          placeholder="Untitled document"
          className="title-input"
          maxLength={150}
          disabled={!documentLoaded}
        />

        <div className="editor-header-right">
          {saved && <span className="save-text">{saved}</span>}

          {others.length > 0 && (
            <div
              className="presence"
              title={`Also here: ${others.map((o) => o.name).join(", ")}`}
              aria-label={`Also editing: ${others.map((o) => o.name).join(", ")}`}
            >
              {others.slice(0, 4).map((person) => (
                <span
                  key={person.name}
                  className="avatar avatar-sm"
                  style={{ background: person.color }}
                >
                  {person.name.charAt(0).toUpperCase()}
                </span>
              ))}
            </div>
          )}

          <span className={`connection connection-${connection}`}>
            <span className="connection-dot" />
            {connectionLabel}
          </span>

          {isOwner && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="button button-secondary"
              disabled={!documentLoaded}
            >
              <UserPlus size={15} /> Share
            </button>
          )}
        </div>
      </header>

      <section className="editor-body">
        {loadError ? (
          <div className="empty-state">
            <p>{loadError}</p>
            <button type="button" className="button button-primary" onClick={onBack}>
              Go back
            </button>
          </div>
        ) : !documentLoaded ? (
          <div className="empty-state">
            <Loader2 size={20} className="spin" />
            <p>Loading document…</p>
          </div>
        ) : (
          editor && (
            <>
              <div className="editor-toolbar" role="toolbar" aria-label="Formatting">
                {toolbarButton(
                  "Bold",
                  !!active?.bold,
                  () => editor.chain().focus().toggleBold().run(),
                  <Bold size={16} />
                )}
                {toolbarButton(
                  "Italic",
                  !!active?.italic,
                  () => editor.chain().focus().toggleItalic().run(),
                  <Italic size={16} />
                )}
                {toolbarButton(
                  "Underline",
                  !!active?.underline,
                  () => editor.chain().focus().toggleUnderline().run(),
                  <Underline size={16} />
                )}

                <span className="editor-toolbar-divider" />

                {toolbarButton(
                  "Heading 1",
                  !!active?.h1,
                  () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
                  <Heading1 size={17} />
                )}
                {toolbarButton(
                  "Heading 2",
                  !!active?.h2,
                  () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
                  <Heading2 size={17} />
                )}

                <span className="editor-toolbar-divider" />

                {toolbarButton(
                  "Bullet list",
                  !!active?.bulletList,
                  () => editor.chain().focus().toggleBulletList().run(),
                  <List size={17} />
                )}
                {toolbarButton(
                  "Numbered list",
                  !!active?.orderedList,
                  () => editor.chain().focus().toggleOrderedList().run(),
                  <ListOrdered size={17} />
                )}
                {toolbarButton(
                  "Quote",
                  !!active?.blockquote,
                  () => editor.chain().focus().toggleBlockquote().run(),
                  <Quote size={16} />
                )}
              </div>

              <div className="editor-paper">
                <EditorContent editor={editor} />
              </div>
            </>
          )
        )}
      </section>

      {shareOpen && (
        <ShareModal
          documentId={String(documentId)}
          onClose={() => setShareOpen(false)}
        />
      )}
    </main>
  );
}

// ── Share modal ─────────────────────────────────────────────────────────────

function ShareModal({
  documentId,
  onClose,
}: {
  documentId: string;
  onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const loadingRef = useRef(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loadingRef.current) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingRef.current) return;

    const value = email.trim();

    if (!EMAIL_PATTERN.test(value)) {
      setResult({ tone: "error", text: "Enter a valid email address." });
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    setResult(null);

    try {
      const response = await shareDocument(documentId, value);
      setResult({
        tone: "success",
        text: response.message || "Document shared successfully.",
      });
      setEmail("");
    } catch (error) {
      setResult({
        tone: "error",
        text: (error as Error).message || "Failed to share document.",
      });
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loadingRef.current) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
      >
        <div className="modal-header">
          <h2 id="share-title">Share document</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close"
            disabled={loading}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (result?.tone === "error") setResult(null);
              }}
              placeholder="name@example.com"
              autoFocus
              disabled={loading}
            />
          </label>

          {result && (
            <p
              className={`form-message form-message-${result.tone}`}
              role={result.tone === "error" ? "alert" : "status"}
            >
              {result.text}
            </p>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={onClose}
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={loading || !email.trim()}
            >
              {loading && <Loader2 size={15} className="spin" />}
              Share
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
