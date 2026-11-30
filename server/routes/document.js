const express = require("express");
const Document = require("../models/Document");
const authenticateToken = require("../middleware/auth");
const { isObjectId } = require("../utils/objectId");
const { canAccess } = require("../utils/access");
const User = require("../models/User");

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
        const documents = await Document.find(canAccess(req.user.id))
            .select("-collaborationState -content")
            .populate("owner", "name")
            .sort({ updatedAt: -1 })
            .lean();

        // Tell the client which items are its own and who shared the rest.
        res.json(documents.map((doc) => {
            const ownerId = doc.owner && doc.owner._id
                ? doc.owner._id.toString()
                : String(doc.owner);

            return {
                ...doc,
                owner: ownerId,
                ownerName: doc.owner && doc.owner.name ? doc.owner.name : "",
                isOwner: ownerId === req.user.id,
            };
        }));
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
            ...canAccess(req.user.id),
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
            ...canAccess(req.user.id),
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
            ...canAccess(req.user.id),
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

// Share a document with another registered user by email (owner only).
const MAX_COLLABORATORS = 3;

router.post("/:id/share", authenticateToken, async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return invalidId(res);
        }

        const email = typeof req.body.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";

        if (!email) {
            return res.status(400).json({ message: "Email is required." });
        }

        const document = await Document.findOne({
            _id: req.params.id,
            ...canAccess(req.user.id),
        }).select("_id owner collaborators");

        if (!document) {
            return res.status(404).json({ message: "Document not found." });
        }

        if (document.owner.toString() !== req.user.id) {
            return res.status(403).json({
                message: "Only the owner can share this document.",
            });
        }

        // Registered-user lookup happens here, server-side. No account is
        // ever created and nothing changes if the email is not registered.
        const target = await User.findOne({ email }).select("_id name email");

        if (!target) {
            return res.status(404).json({
                message: "User not found. This email is not registered on CollabSpace.",
            });
        }

        if (target._id.toString() === req.user.id) {
            return res.status(400).json({ message: "You already own this document." });
        }

        const collaborators = document.collaborators || [];

        if (collaborators.some((id) => id.toString() === target._id.toString())) {
            return res.status(409).json({
                message: "User already has access to this document.",
            });
        }

        if (collaborators.length >= MAX_COLLABORATORS) {
            return res.status(400).json({
                message: `Sharing limit reached. A document can be shared with up to ${MAX_COLLABORATORS} people.`,
            });
        }

        // Guarded update so parallel requests cannot exceed the limit
        // or add the same person twice.
        const result = await Document.updateOne({
            _id: document._id,
            owner: req.user.id,
            collaborators: { $ne: target._id },
            [`collaborators.${MAX_COLLABORATORS - 1}`]: { $exists: false },
        }, {
            $push: { collaborators: target._id },
        });

        if (result.modifiedCount !== 1) {
            return res.status(409).json({
                message: "Could not share the document. Please try again.",
            });
        }

        res.json({
            message: "Document shared successfully.",
            collaborator: { name: target.name, email: target.email },
        });
    } catch (error) {
        console.error("Share document error:", error.message);
        res.status(500).json({ message: "Failed to share document." });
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
