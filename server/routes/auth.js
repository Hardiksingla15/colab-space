const express = require("express");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const jwt = require("jsonwebtoken");
const authenticateToken = require("../middleware/auth");
const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Test authentication route
router.get("/status", (req, res) => {
    res.json({
        message: "CollabSpace authentication routes are ready",
    });
});

// Register a new user
router.post("/signup", async(req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                message: "Name, email, and password are required",
            });
        }

        if (
            typeof name !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                message: "Name, email, and password are required",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const normalizedName = name.trim();

        if (normalizedName.length < 2 || normalizedName.length > 60) {
            return res.status(400).json({
                message: "Name must be between 2 and 60 characters",
            });
        }

        if (!EMAIL_PATTERN.test(normalizedEmail) || normalizedEmail.length > 254) {
            return res.status(400).json({
                message: "Enter a valid email address",
            });
        }

        if (password.length < 8 || password.length > 128) {
            return res.status(400).json({
                message: "Password must be between 8 and 128 characters",
            });
        }

        const existingUser = await User.findOne({
            email: normalizedEmail,
        });

        if (existingUser) {
            return res.status(409).json({
                message: "An account with this email already exists",
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const user = await User.create({
            name: normalizedName,
            email: normalizedEmail,
            password: hashedPassword,
        });

        return res.status(201).json({
            message: "Account created successfully",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
            },
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "An account with this email already exists",
            });
        }

        console.error("Signup error:", error.message);

        return res.status(500).json({
            message: "Could not create account",
        });
    }
});


router.post("/login", async(req, res) => {
    try {
        const { email, password } = req.body;

        if (
            typeof email !== "string" ||
            typeof password !== "string" ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                message: "Email and password are required",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        if (!EMAIL_PATTERN.test(normalizedEmail)) {
            return res.status(400).json({
                message: "Enter a valid email address",
            });
        }

        if (!process.env.JWT_SECRET) {
            console.error("JWT_SECRET is missing from server/.env");
            return res.status(500).json({
                message: "Server authentication is not configured",
            });
        }

        const user = await User.findOne({
            email: normalizedEmail,
        }).select("+password");

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({
                message: "Invalid email or password",
            });
        }

        const token = jwt.sign({ userId: user._id.toString() },
            process.env.JWT_SECRET, { expiresIn: "2h" }
        );

        return res.json({
            message: "Login successful",
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
            },
        });
    } catch (error) {
        console.error("Login error:", error.message);

        return res.status(500).json({
            message: "Could not log in",
        });
    }
});


router.get("/me", authenticateToken, (req, res) => {
    res.json({
        message: "Authentication verified",
        user: req.user,
    });
});

module.exports = router;