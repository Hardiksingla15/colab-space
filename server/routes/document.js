const express = require("express");
const Document = require("../models/Document");
const authenticateToken = require("../middleware/auth");
const { isObjectId } = require("../utils/objectId");

const router = express.Router();

const MAX_WHITEBOARD_LENGTH = 7_000_000;
const MAX_DOCUMENT_LENGTH = 1_500_000;

function invalidId(res) {
    return res.status(400).json({ message: "Invalid document ID" });
}

function isPngDataUrl(value) {
    return value === "" || value.startsWith("data:image/png;base64,");
}

router.get("/", authenticateToken, async (req, res) => {
    try {
        const documents = await Document.find({
            owner: req.user.id,
        })
            .select("-collaborationState -content")
            .sort({ updatedAt: -1 });

        res.json(documents);
    } catch (error) {
        console.error("Fetch documents error:", error.message);
        res.status(500).json({ message: "Failed to fetch documents" });
    }
});

router.post("/", authenticateToken, async (req, res) => {
    try {
        const { title, type, content } = req.body;

        if (typeof title !== "string" || !title.trim() || title.trim().length > 150) {
            return res.status(400).json({ message: "Invalid title" });
        }

        if (!["Document", "Whiteboard"].includes(type)) {
            return res.status(400).json({ message: "Invalid document type" });
        }

        if (content !== undefined && typeof content !== "string") {
            return res.status(400).json({ message: "Invalid content" });
        }

        const storedContent = content || "";

        if (type === "Whiteboard" && !isPngDataUrl(storedContent)) {
            return res.status(400).json({
                message: "Whiteboard content must be a PNG image",
            });
        }

        const maxLength = type === "Whiteboard"
            ? MAX_WHITEBOARD_LENGTH
            : MAX_DOCUMENT_LENGTH;

        if (storedContent.length > maxLength) {
            return res.status(413).json({ message: "Content is too large" });
        }

        const document = await Document.create({
            title: title.trim(),
            type,
            content: storedContent,
            owner: req.user.id,
        });

        res.status(201).json(document);
    } catch (error) {
        console.error("Create document error:", error.message);
        res.status(500).json({ message: "Failed to create document" });
    }
});

router.get("/:id", authenticateToken, async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return invalidId(res);
        }

        const document = await Document.findOne({
            _id: req.params.id,
            owner: req.user.id,
        }).select("-collaborationState");

        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        res.json(document);
    } catch (error) {
        console.error("Fetch document error:", error.message);
        res.status(400).json({ message: "Invalid document ID" });
    }
});

router.put("/:id", authenticateToken, async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return invalidId(res);
        }

        const { title, content } = req.body;
        const existing = await Document.findOne({
            _id: req.params.id,
            owner: req.user.id,
        });

        if (!existing) {
            return res.status(404).json({ message: "Document not found" });
        }

        const updates = {};

        if (typeof title === "string") {
            if (!title.trim() || title.trim().length > 150) {
                return res.status(400).json({ message: "Invalid title" });
            }

            updates.title = title.trim();
        }

        if (typeof content === "string") {
            const collaborativeDocument = existing.type === "Document"
                && Boolean(existing.collaborationState);

            if (collaborativeDocument) {
                if (typeof title !== "string") {
                    return res.status(409).json({
                        message: "Document content is managed by realtime sync",
                    });
                }
            } else {
                const maxLength = existing.type === "Whiteboard"
                    ? MAX_WHITEBOARD_LENGTH
                    : MAX_DOCUMENT_LENGTH;

                if (content.length > maxLength) {
                    return res.status(413).json({ message: "Content is too large" });
                }

                if (existing.type === "Whiteboard" && !isPngDataUrl(content)) {
                    return res.status(400).json({
                        message: "Whiteboard content must be a PNG image",
                    });
                }

                updates.content = content;
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: "No valid updates provided" });
        }

        const document = await Document.findOneAndUpdate({
            _id: existing._id,
            owner: req.user.id,
        }, {
            $set: updates,
        }, {
            new: true,
            runValidators: true,
        }).select("-collaborationState");

        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        res.json(document);
    } catch (error) {
        console.error("Update document error:", error.message);
        res.status(400).json({ message: "Failed to update document" });
    }
});

router.delete("/:id", authenticateToken, async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return invalidId(res);
        }

        const document = await Document.findOneAndDelete({
            _id: req.params.id,
            owner: req.user.id,
        });

        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        res.json({ message: "Document deleted successfully" });
    } catch (error) {
        console.error("Delete document error:", error.message);
        res.status(400).json({ message: "Invalid document ID" });
    }
});

module.exports = router;
