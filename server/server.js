require("dotenv").config();

const authRoutes = require("./routes/auth");
const documentRoutes = require("./routes/document");
const collaborationRoutes = require("./routes/collaboration");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = (
    process.env.CLIENT_ORIGIN || "http://localhost:5173,http://127.0.0.1:5173"
)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

function safeMessage(error) {
    const message = error && error.message ? error.message : "Unknown error";

    if (/mongodb(\+srv)?:|\/\/.+:.+@/i.test(message)) {
        return "Database connection failed";
    }

    return message;
}

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
        }

        callback(null, false);
    },
}));

app.use(express.json({ limit: "8mb" }));

app.use("/api/auth", authRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/collaboration", collaborationRoutes);

app.get("/", (req, res) => {
    res.json({
        message: "CollabSpace backend is running!",
    });
});

app.get("/api/health", (req, res) => {
    res.json({
        status: "OK",
        project: "CollabSpace",
        database: mongoose.connection.readyState === 1
            ? "connected"
            : "disconnected",
    });
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        next(error);
        return;
    }

    if (error && (error.type === "entity.too.large" || error.status === 413)) {
        res.status(413).json({ message: "Upload is too large" });
        return;
    }

    if (error instanceof SyntaxError && error.status === 400) {
        res.status(400).json({ message: "Invalid JSON body" });
        return;
    }

    console.error("Request failed:", safeMessage(error));
    res.status(500).json({ message: "Something went wrong" });
});

async function startServer() {
    try {
        if (!process.env.MONGODB_URI) {
            throw new Error("MONGODB_URI is missing from server/.env");
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is missing from server/.env");
        }

        await mongoose.connect(process.env.MONGODB_URI);
        console.log("MongoDB connected successfully!");

        app.listen(PORT, () => {
            console.log(`CollabSpace backend running at http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Failed to start CollabSpace:", safeMessage(error));
        process.exit(1);
    }
}

startServer();
