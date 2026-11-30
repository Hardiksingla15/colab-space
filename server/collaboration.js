require("dotenv").config();

const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const { Server } = require("@hocuspocus/server");

const User = require("./models/User");
const Document = require("./models/Document");
const { isObjectId } = require("./utils/objectId");
const { canAccess } = require("./utils/access");
const {
    decodeState,
    encodeState,
    htmlFromYdoc,
    visibleText,
    ydocFromHtml,
} = require("./collaborationState");

const COLLAB_PORT = process.env.PORT || process.env.COLLAB_PORT || 1234;

function safeMessage(error) {
    const message = error && error.message ? error.message : "Unknown error";

    if (/mongodb(\+srv)?:|\/\/.+:.+@/i.test(message)) {
        return "Database operation failed";
    }

    return message;
}

async function startCollaborationServer() {
    try {
        if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
            throw new Error("Missing MONGODB_URI or JWT_SECRET");
        }

        await mongoose.connect(process.env.MONGODB_URI);
        console.log("Realtime server connected to MongoDB");

        const collaborationServer = new Server({
            port: Number(COLLAB_PORT),
            debounce: 2000,
            maxDebounce: 10000,
            quiet: true,

            async onAuthenticate({ token, documentName }) {
                if (!token || !isObjectId(documentName)) {
                    throw new Error("Authentication failed");
                }

                let decoded;

                try {
                    decoded = jwt.verify(token, process.env.JWT_SECRET);
                } catch {
                    throw new Error("Authentication failed");
                }

                const user = await User.findById(decoded.userId).select("_id name");

                if (!user) {
                    throw new Error("Authentication failed");
                }

                const document = await Document.findOne({
                    _id: documentName,
                    ...canAccess(user._id),
                    type: "Document",
                }).select("_id collaborationState");

                if (!document) {
                    throw new Error("Document not found");
                }

                if (!document.collaborationState) {
                    throw new Error("Document is not ready for collaboration");
                }

                return {
                    user: {
                        id: user._id.toString(),
                        name: user.name,
                    },
                };
            },

            async onLoadDocument({ documentName }) {
                if (!isObjectId(documentName)) {
                    throw new Error("Document not found");
                }

                const record = await Document.findOne({
                    _id: documentName,
                    type: "Document",
                });

                if (!record || !record.collaborationState) {
                    throw new Error("Document not found");
                }

                let ydoc;

                try {
                    ydoc = decodeState(record.collaborationState);
                } catch (error) {
                    console.error(
                        `Could not read collaboration state for ${documentName}:`,
                        safeMessage(error)
                    );
                    throw new Error("Stored collaboration state is unreadable");
                }

                try {
                    const rendered = htmlFromYdoc(ydoc);
                    const stored = record.content || "";
                    const storedHasText = visibleText(stored).length > 0 &&
                        !stored.startsWith("data:image");

                    // Recover documents whose Yjs state was seeded blank
                    // while the HTML copy still has the user's text.
                    if (!visibleText(rendered) && storedHasText) {
                        console.warn(
                            `Repairing blank collaboration state from saved HTML: ${documentName}`
                        );

                        const repaired = ydocFromHtml(stored);

                        await Document.updateOne({
                            _id: record._id,
                            type: "Document",
                            collaborationState: record.collaborationState,
                        }, {
                            $set: { collaborationState: encodeState(repaired) },
                        });

                        ydoc.destroy();
                        return repaired;
                    }
                } catch (error) {
                    console.error(
                        `Could not read collaborative HTML for ${documentName}:`,
                        safeMessage(error)
                    );
                }

                return ydoc;
            },

            async onStoreDocument({ documentName, document }) {
                try {
                    const update = {
                        collaborationState: encodeState(document),
                    };

                    try {
                        update.content = htmlFromYdoc(document);
                    } catch (error) {
                        console.error(
                            `HTML snapshot failed for ${documentName}:`,
                            safeMessage(error)
                        );
                    }

                    const result = await Document.updateOne({
                        _id: documentName,
                        type: "Document",
                    }, {
                        $set: update,
                    });

                    if (result.matchedCount === 0) {
                        console.error(
                            `Collaborative save skipped. Document not found: ${documentName}`
                        );
                        return;
                    }

                    console.log(`Collaborative document saved: ${documentName}`);
                } catch (error) {
                    console.error(
                        `Failed to save collaborative document ${documentName}:`,
                        safeMessage(error)
                    );
                }
            },
        });

        await collaborationServer.listen();

        console.log(
            `CollabSpace realtime server running at ws://localhost:${COLLAB_PORT}`
        );
    } catch (error) {
        console.error("Realtime server startup failed:", safeMessage(error));
        process.exit(1);
    }
}

startCollaborationServer();