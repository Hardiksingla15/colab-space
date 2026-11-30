const express = require("express");

const authenticateToken = require("../middleware/auth");
const Document = require("../models/Document");
const { isObjectId } = require("../utils/objectId");
const { canAccess } = require("../utils/access");
const { ydocFromHtml, encodeState } = require("../collaborationState");

const router = express.Router();

// Seed Yjs from the document already stored in MongoDB.
// Client content is ignored so a blank editor cannot wipe saved HTML.
router.post("/:id/initialize", authenticateToken, async (req, res) => {
    try {
        if (!isObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid document ID" });
        }

        const document = await Document.findOne({
            _id: req.params.id,
            ...canAccess(req.user.id),
            type: "Document",
        });

        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        if (document.collaborationState) {
            return res.json({
                initialized: false,
                message: "Already initialized",
            });
        }

        const ydoc = ydocFromHtml(document.content);
        const state = encodeState(ydoc);
        ydoc.destroy();

        const result = await Document.updateOne({
            _id: document._id,
            type: "Document",
            $or: [
                { collaborationState: "" },
                { collaborationState: null },
                { collaborationState: { $exists: false } },
            ],
        }, {
            $set: { collaborationState: state },
        });

        if (result.modifiedCount === 1) {
            return res.json({ initialized: true });
        }

        return res.json({
            initialized: false,
            message: "Initialization already completed",
        });
    } catch (error) {
        console.error("Collaboration initialization error:", error.message);
        return res.status(500).json({ message: "Initialization failed" });
    }
});

module.exports = router;
