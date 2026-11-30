import { useCallback, useEffect, useRef, useState } from "react";

import Auth from "./auth";
import Whiteboard from "./Whiteboard";
import {
  FileText,
  LayoutGrid,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  PencilRuler,
  Plus,
  Search,
  Trash2,
  Users,
  Check,
  X,
} from "lucide-react";
import DocumentEditor from "./DocumentEditor";
import "./App.css";

import {
  getDocuments,
  createDocument as createCloudDocument,
  updateDocument as updateCloudDocument,
  deleteDocument as deleteCloudDocument,
  type CloudDocument,
} from "./services/documentService";

// ── Types ────────────────────────────────────────────────────────────────────

type DocumentItem = {
  id: string;
  title: string;
  type: "Document" | "Whiteboard";
  updatedAt: string;
  isOwner: boolean;
  ownerName: string;
};

type User = {
  id?: string;
  name: string;
  email: string;
};

type Notice = { text: string; tone: "success" | "error" | "info" };

type NavKey = "All" | "Documents" | "Whiteboards" | "Shared";

const TOKEN_KEY = "collabspace-token";

// Use localhost during development and the deployed backend URL in production.
const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

const NAV_ITEMS: { key: NavKey; label: string; icon: typeof FileText }[] = [
  { key: "All", label: "All files", icon: LayoutGrid },
  { key: "Documents", label: "Documents", icon: FileText },
  { key: "Whiteboards", label: "Whiteboards", icon: PencilRuler },
  { key: "Shared", label: "Shared with me", icon: Users },
];

// Convert MongoDB document data into the format used by the dashboard.
function mapCloudDocument(
  document: CloudDocument,
  currentUserId?: string
): DocumentItem {
  return {
    id: document._id,
    title: document.title,
    type: document.type,
    updatedAt: document.updatedAt,
    // Prefer the server's flag; fall back to comparing ids.
    isOwner:
      typeof document.isOwner === "boolean"
        ? document.isOwner
        : !currentUserId || String(document.owner) === currentUserId,
    ownerName: document.ownerName || "",
  };
}

function formatUpdated(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── App ──────────────────────────────────────────────────────────────────────

function App() {
  // ── Authentication state ──────────────────────────────────────────────────

  const [token, setToken] = useState<string | null>(() =>
    sessionStorage.getItem(TOKEN_KEY)
  );

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [backendError, setBackendError] = useState("");

  const verifyingRef = useRef(false);

  // ── Dashboard state ───────────────────────────────────────────────────────

  const [activeNav, setActiveNav] = useState<NavKey>("All");
  const [search, setSearch] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [notice, setNotice] = useState<Notice | null>(null);

  const [creatingType, setCreatingType] = useState<
    "Document" | "Whiteboard" | null
  >(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(
    null
  );
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const [selectedDocument, setSelectedDocument] =
    useState<DocumentItem | null>(null);

  const showNotice = (text: string, tone: Notice["tone"] = "info") =>
    setNotice({ text, tone });

  // ── Session verification ──────────────────────────────────────────────────

  const runVerification = useCallback(async () => {
    if (verifyingRef.current) return;

    verifyingRef.current = true;
    setBackendError("");

    const savedToken = sessionStorage.getItem(TOKEN_KEY);

    if (!savedToken) {
      setToken(null);
      setCurrentUser(null);
      setAuthChecked(true);
      verifyingRef.current = false;
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${savedToken}`,
        },
        signal: controller.signal,
      });

      if (response.ok) {
        const data = await response.json();

        setCurrentUser(data.user ?? null);
        setToken(savedToken);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setCurrentUser(null);
      }
    } catch (error) {
      const isTimeout = (error as Error).name === "AbortError";

      setBackendError(
        isTimeout
          ? "Request timed out. Make sure the CollabSpace backend is running."
          : "Cannot connect to the CollabSpace backend. Check whether the server is running."
      );
    } finally {
      clearTimeout(timeoutId);
      setAuthChecked(true);
      verifyingRef.current = false;
    }
  }, []);

  useEffect(() => {
    runVerification();
  }, [runVerification]);

  // ── Load documents from MongoDB ───────────────────────────────────────────

  useEffect(() => {
    let cancelled = false;

    async function loadCloudDocuments() {
      if (!token || !currentUser) {
        setDocuments([]);
        setDocumentsLoading(false);
        return;
      }

      setDocumentsLoading(true);

      try {
        const cloudDocuments = await getDocuments();

        if (cancelled) return;

        setDocuments(
          cloudDocuments.map((document) =>
            mapCloudDocument(document, currentUser.id)
          )
        );
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load documents:", error);
        showNotice(
          "Could not load your documents from the server. Please refresh and try again.",
          "error"
        );
      } finally {
        if (!cancelled) {
          setDocumentsLoading(false);
        }
      }
    }

    loadCloudDocuments();

    return () => {
      cancelled = true;
    };
  }, [token, currentUser]);

  // ── Close the row menu on outside click / Escape ──────────────────────────

  useEffect(() => {
    if (!openMenuId) return;

    const close = () => setOpenMenuId(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };

    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  // ── Authentication callbacks ──────────────────────────────────────────────

  function handleLogin(newToken: string, user: User) {
    sessionStorage.setItem(TOKEN_KEY, newToken);

    setToken(newToken);
    setCurrentUser({ ...user, id: user.id ? String(user.id) : undefined });
    setBackendError("");
    setNotice(null);
  }

  function handleLogout() {
    sessionStorage.removeItem(TOKEN_KEY);

    setToken(null);
    setCurrentUser(null);
    setDocuments([]);
    setSelectedDocument(null);
    setBackendError("");
    setNotice(null);
    setSearch("");
    setActiveNav("All");
  }

  // ── Update document title in dashboard state ──────────────────────────────
  // DocumentEditor / Whiteboard handle their own cloud save.

  function updateDocumentTitle(id: string, title: string) {
    setDocuments((current) =>
      current.map((doc) =>
        doc.id === id
          ? { ...doc, title, updatedAt: new Date().toISOString() }
          : doc
      )
    );

    setSelectedDocument((current) =>
      current && current.id === id ? { ...current, title } : current
    );
  }

  // ── Create document in MongoDB ─────────────────────────────────────────────

  async function createDocument(type: "Document" | "Whiteboard") {
    if (creatingType) return;

    const title =
      type === "Document" ? "Untitled document" : "Untitled whiteboard";

    try {
      setCreatingType(type);
      setNotice(null);

      const createdDocument = await createCloudDocument(title, type, "");
      const newDocument = mapCloudDocument(createdDocument, currentUser?.id);

      setDocuments((current) => [newDocument, ...current]);
      setSearch("");

      // Open the new item straight away.
      setSelectedDocument(newDocument);
    } catch (error) {
      console.error("Document creation failed:", error);
      showNotice(
        `Could not create the ${type.toLowerCase()}. Please try again.`,
        "error"
      );
    } finally {
      setCreatingType(null);
    }
  }

  // ── Rename document in MongoDB ────────────────────────────────────────────

  const startRename = (doc: DocumentItem) => {
    setEditingDocumentId(doc.id);
    setEditTitle(doc.title);
  };

  const cancelRename = () => {
    setEditingDocumentId(null);
    setEditTitle("");
  };

  async function saveRename(doc: DocumentItem) {
    if (busyId) return;

    const title = editTitle.trim();

    if (!title) {
      showNotice("Title cannot be empty.", "error");
      return;
    }

    if (title === doc.title) {
      cancelRename();
      return;
    }

    try {
      setBusyId(doc.id);
      await updateCloudDocument(doc.id, { title });

      updateDocumentTitle(doc.id, title);
      cancelRename();
      showNotice("Renamed.", "success");
    } catch (error) {
      console.error("Document rename failed:", error);
      showNotice("Could not rename. Please try again.", "error");
    } finally {
      setBusyId(null);
    }
  }

  // ── Delete document from MongoDB ──────────────────────────────────────────

  async function deleteDocument(doc: DocumentItem) {
    if (busyId) return;

    const confirmed = window.confirm(`Delete "${doc.title}"?`);

    if (!confirmed) return;

    try {
      setBusyId(doc.id);
      await deleteCloudDocument(doc.id);

      setDocuments((current) =>
        current.filter((item) => item.id !== doc.id)
      );

      if (selectedDocument?.id === doc.id) {
        setSelectedDocument(null);
      }

      showNotice("Deleted.", "success");
    } catch (error) {
      console.error("Document deletion failed:", error);
      showNotice("Could not delete. Please try again.", "error");
    } finally {
      setBusyId(null);
    }
  }

  // ── Loading state ─────────────────────────────────────────────────────────

  if (!authChecked) {
    return (
      <div className="center-screen">
        <Loader2 size={22} className="spin" />
      </div>
    );
  }

  // ── Backend unreachable ───────────────────────────────────────────────────

  if (backendError && !currentUser) {
    return (
      <div className="center-screen">
        <p className="center-error">{backendError}</p>

        <button
          className="button button-primary"
          onClick={() => {
            verifyingRef.current = false;
            setAuthChecked(false);
            runVerification();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  // ── Unauthenticated ───────────────────────────────────────────────────────

  if (!token || !currentUser) {
    return <Auth onLogin={handleLogin} />;
  }

  // ── Open document or whiteboard ───────────────────────────────────────────

  if (selectedDocument) {
    if (selectedDocument.type === "Whiteboard") {
      return (
        <Whiteboard
          documentId={selectedDocument.id}
          initialTitle={selectedDocument.title}
          onTitleChange={(title) =>
            updateDocumentTitle(selectedDocument.id, title)
          }
          onBack={() => setSelectedDocument(null)}
        />
      );
    }

    return (
      <DocumentEditor
        key={selectedDocument.id}
        documentId={selectedDocument.id}
        initialTitle={selectedDocument.title}
        collaboratorName={currentUser.name}
        isOwner={selectedDocument.isOwner}
        onBack={() => setSelectedDocument(null)}
        onTitleChange={(title) =>
          updateDocumentTitle(selectedDocument.id, title)
        }
      />
    );
  }

  // ── Filter documents ──────────────────────────────────────────────────────

  const query = search.trim().toLowerCase();

  const filteredDocuments = documents.filter((doc) => {
    const matchesSearch = doc.title.toLowerCase().includes(query);

    const matchesNav =
      activeNav === "All" ||
      (activeNav === "Documents" && doc.type === "Document") ||
      (activeNav === "Whiteboards" && doc.type === "Whiteboard") ||
      (activeNav === "Shared" && !doc.isOwner);

    return matchesSearch && matchesNav;
  });

  const countFor = (key: NavKey) =>
    documents.filter(
      (doc) =>
        key === "All" ||
        (key === "Documents" && doc.type === "Document") ||
        (key === "Whiteboards" && doc.type === "Whiteboard") ||
        (key === "Shared" && !doc.isOwner)
    ).length;

  const activeLabel =
    NAV_ITEMS.find((item) => item.key === activeNav)?.label ?? "All files";

  // ── Dashboard UI ──────────────────────────────────────────────────────────

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">CollabSpace</div>

        <nav className="navigation" aria-label="Sections">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className={`nav-item ${activeNav === key ? "active" : ""}`}
              aria-current={activeNav === key ? "page" : undefined}
              onClick={() => {
                setActiveNav(key);
                setNotice(null);
              }}
            >
              <Icon size={16} />
              <span>{label}</span>
              <span className="nav-count">{countFor(key)}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar" aria-hidden="true">
              {currentUser.name.charAt(0).toUpperCase()}
            </div>

            <div className="profile-copy">
              <strong>{currentUser.name}</strong>
              <small>{currentUser.email}</small>
            </div>
          </div>

          <button type="button" className="nav-item" onClick={handleLogout}>
            <LogOut size={16} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="page-header">
          <h1>{activeLabel}</h1>

          <div className="page-actions">
            <label className="search-box">
              <Search size={15} />
              <input
                type="search"
                placeholder="Search"
                aria-label="Search by title"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <button
              type="button"
              className="button button-secondary"
              onClick={() => createDocument("Whiteboard")}
              disabled={creatingType !== null}
            >
              {creatingType === "Whiteboard" ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <PencilRuler size={15} />
              )}
              New whiteboard
            </button>

            <button
              type="button"
              className="button button-primary"
              onClick={() => createDocument("Document")}
              disabled={creatingType !== null}
            >
              {creatingType === "Document" ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <Plus size={15} />
              )}
              New document
            </button>
          </div>
        </header>

        {notice && (
          <div className={`notice notice-${notice.tone}`} role="status">
            <span>{notice.text}</span>

            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setNotice(null)}
            >
              <X size={14} />
            </button>
          </div>
        )}

        <section className="file-list" aria-label={activeLabel}>
          {documentsLoading ? (
            <div className="empty-state">
              <Loader2 size={20} className="spin" />
              <p>Loading…</p>
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="empty-state">
              <p>
                {query
                  ? "No files match your search."
                  : activeNav === "Shared"
                    ? "Nothing has been shared with you yet."
                    : "No files yet."}
              </p>
            </div>
          ) : (
            <>
              <div className="file-row file-row-head" aria-hidden="true">
                <span>Name</span>
                <span>Access</span>
                <span>Last updated</span>
                <span />
              </div>

              {filteredDocuments.map((doc) => (
                <div className="file-row" key={doc.id}>
                  <div className="file-name">
                    <span className={`file-icon file-icon-${doc.type}`}>
                      {doc.type === "Document" ? (
                        <FileText size={16} />
                      ) : (
                        <PencilRuler size={16} />
                      )}
                    </span>

                    {editingDocumentId === doc.id ? (
                      <div className="rename-field">
                        <input
                          value={editTitle}
                          onChange={(event) => setEditTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") saveRename(doc);
                            if (event.key === "Escape") cancelRename();
                          }}
                          maxLength={150}
                          autoFocus
                          aria-label="New title"
                          disabled={busyId === doc.id}
                        />
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => saveRename(doc)}
                          aria-label="Save title"
                          disabled={busyId === doc.id}
                        >
                          <Check size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={cancelRename}
                          aria-label="Cancel rename"
                          disabled={busyId === doc.id}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="file-open"
                        onClick={() => setSelectedDocument(doc)}
                      >
                        <span className="file-title">{doc.title}</span>
                        <span className="file-type">
                          {doc.type === "Document" ? "Document" : "Whiteboard"}
                          {!doc.isOwner && doc.ownerName
                            ? ` · Shared by ${doc.ownerName}`
                            : ""}
                        </span>
                      </button>
                    )}
                  </div>

                  <span className={`badge ${doc.isOwner ? "" : "badge-shared"}`}>
                    {doc.isOwner ? "Owned" : "Shared"}
                  </span>

                  <span className="file-updated">
                    {formatUpdated(doc.updatedAt)}
                  </span>

                  <div className="file-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Options for ${doc.title}`}
                      aria-haspopup="menu"
                      aria-expanded={openMenuId === doc.id}
                      disabled={busyId === doc.id}
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpenMenuId(openMenuId === doc.id ? null : doc.id);
                      }}
                    >
                      {busyId === doc.id ? (
                        <Loader2 size={16} className="spin" />
                      ) : (
                        <MoreHorizontal size={16} />
                      )}
                    </button>

                    {openMenuId === doc.id && (
                      <div
                        className="menu"
                        role="menu"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setSelectedDocument(doc);
                          }}
                        >
                          <FileText size={14} /> Open
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            startRename(doc);
                          }}
                        >
                          <Pencil size={14} /> Rename
                        </button>

                        {doc.isOwner && (
                          <button
                            type="button"
                            role="menuitem"
                            className="menu-danger"
                            onClick={() => {
                              setOpenMenuId(null);
                              deleteDocument(doc);
                            }}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
