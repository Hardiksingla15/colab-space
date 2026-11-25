const { generateHTML, generateJSON } = require("@tiptap/html/server");
const { StarterKit } = require("@tiptap/starter-kit");
const { TiptapTransformer } = require("@hocuspocus/transformer");
const Y = require("yjs");

const extensions = [StarterKit];

const EMPTY_DOC = {
    type: "doc",
    content: [{ type: "paragraph" }],
};

function visibleText(html) {
    return String(html || "")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function editorJsonFromHtml(html) {
    const source = String(html || "").trim();

    if (!source || source.startsWith("data:image")) {
        return EMPTY_DOC;
    }

    try {
        const json = generateJSON(source, extensions);

        if (json && json.type === "doc") {
            return json;
        }
    } catch (error) {
        console.error("Could not convert stored HTML to editor JSON:", error.message);
    }

    const text = visibleText(source);

    if (!text) {
        return EMPTY_DOC;
    }

    return {
        type: "doc",
        content: [
            {
                type: "paragraph",
                content: [{ type: "text", text: text.slice(0, 100000) }],
            },
        ],
    };
}

function ydocFromHtml(html) {
    return TiptapTransformer.toYdoc(
        editorJsonFromHtml(html),
        "default",
        extensions
    );
}

function htmlFromYdoc(ydoc) {
    const json = TiptapTransformer.fromYdoc(ydoc, "default");

    if (!json || json.type !== "doc") {
        throw new Error("Collaborative document did not contain editor content");
    }

    return generateHTML(json, extensions);
}

function encodeState(ydoc) {
    return Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString("base64");
}

function decodeState(base64) {
    if (typeof base64 !== "string" || !base64) {
        throw new Error("Collaboration state is empty");
    }

    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, Uint8Array.from(Buffer.from(base64, "base64")));
    return ydoc;
}

module.exports = {
    visibleText,
    editorJsonFromHtml,
    ydocFromHtml,
    htmlFromYdoc,
    encodeState,
    decodeState,
};
