require("dotenv").config();

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const cloudinary = require("cloudinary").v2;

const app = express();
const PORT = process.env.PORT || 5000;

// Don't advertise the framework, and send a few safe defaults on every
// response. This is a JSON API, so nothing here should ever be framed or
// executed as a page.
app.disable("x-powered-by");
app.use((req, res, next) => {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "Cross-Origin-Resource-Policy": "cross-origin",
    });
    next();
});

// Comma-separated list of allowed frontend origins, e.g.
// FRONTEND_URL=https://your-app.vercel.app,http://localhost:5173
const allowedOrigins = (process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, callback) => {
            // Allow tools like curl/Postman (no origin), and everything if
            // FRONTEND_URL is not set (useful for local development).
            const allowed =
                !origin ||
                allowedOrigins.length === 0 ||
                allowedOrigins.includes(origin.replace(/\/$/, ""));

            // `false` just omits the CORS headers so the browser blocks the
            // response, instead of turning it into a server error.
            callback(null, allowed);
        },
        methods: ["GET", "POST", "DELETE"],
        allowedHeaders: ["x-admin-token"],
        // Let browsers reuse the preflight result for 10 minutes.
        maxAge: 600,
    }),
);

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

const ROOT_FOLDER = "portfolio";

const categories = {
    "brand-identity": "pdf",
    "print-work": "image",
    hollywood: "image",
    software: "video",
};

// Cloudinary resource types: PDFs are stored as "raw" so they download/render as-is.
const resourceTypes = {
    pdf: "raw",
    image: "image",
    video: "video",
};

// A client error whose message is safe to show to the user.
class ClientError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

// ---------- Admin auth ----------

// Writes (upload/delete) require ADMIN_TOKEN. If it is not configured, writes
// are disabled entirely rather than left open.
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";

if (!ADMIN_TOKEN) {
    console.warn("ADMIN_TOKEN is not set: uploads and deletes are disabled.");
} else if (ADMIN_TOKEN.length < 24) {
    console.warn("ADMIN_TOKEN is short; use at least 32 random characters.");
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest();
const ADMIN_TOKEN_HASH = ADMIN_TOKEN ? sha256(ADMIN_TOKEN) : null;

function requireAdmin(req, res, next) {
    if (!ADMIN_TOKEN_HASH) {
        return res.status(503).json({error: "Uploads are disabled."});
    }

    const provided = req.get("x-admin-token") || "";

    // Compare fixed-length hashes in constant time so the check doesn't leak
    // how much of the token was correct.
    if (!crypto.timingSafeEqual(sha256(provided), ADMIN_TOKEN_HASH)) {
        return res.status(401).json({error: "Unauthorized"});
    }

    next();
}

// ---------- Helpers ----------

function getCategory(req, res, next) {
    if (!Object.hasOwn(categories, req.params.category)) {
        return res.status(400).json({
            error: "Invalid portfolio category",
        });
    }

    next();
}

function categoryFolder(category) {
    return `${ROOT_FOLDER}/${category}`;
}

function resourceTypeFor(category) {
    return resourceTypes[categories[category]];
}

// Convert a Cloudinary resource into the same shape the frontend uses.
function toPublicFile(resource) {
    const filename = resource.public_id.split("/").pop();
    const custom = (resource.context && resource.context.custom) || {};
    const originalName = custom.originalName || filename;

    return {
        filename,
        originalName,
        title:
            custom.title ||
            path.basename(originalName, path.extname(originalName)),
        mimeType: custom.mimeType || null,
        size: resource.bytes || null,
        uploadedAt: resource.created_at || null,
        src: resource.secure_url, // absolute, permanent URL
        uploaded: true,
    };
}

// Run `worker` over `items` with at most `limit` in flight at once.
async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;

    const runners = Array.from(
        {length: Math.min(limit, items.length)},
        async () => {
            while (next < items.length) {
                const index = next++;
                results[index] = await worker(items[index]);
            }
        },
    );

    await Promise.all(runners);
    return results;
}

// ---------- File list cache ----------

// Listing uses Cloudinary's Admin API, which is slow (hundreds of ms) and
// rate limited per hour. Every visitor opening a category used to spend one
// call, so a burst of traffic could exhaust the quota and break the site.
// Cache each category's list in memory, share in-flight requests, and drop
// the cache whenever this server uploads or deletes.
const LIST_TTL_MS = 5 * 60 * 1000;
const listCache = new Map(); // category -> {expires, promise}

async function loadFiles(category) {
    const resources = [];
    let nextCursor;

    do {
        const result = await cloudinary.api.resources({
            type: "upload",
            resource_type: resourceTypeFor(category),
            prefix: `${categoryFolder(category)}/`,
            context: true,
            max_results: 500,
            next_cursor: nextCursor,
        });

        resources.push(...result.resources);
        nextCursor = result.next_cursor;
    } while (nextCursor);

    const files = resources.map(toPublicFile);

    // Stable ordering for consistent UI display.
    files.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, {
            sensitivity: "base",
        }),
    );

    return files;
}

function getFiles(category) {
    const cached = listCache.get(category);
    if (cached && cached.expires > Date.now()) return cached.promise;

    const promise = loadFiles(category);
    listCache.set(category, {expires: Date.now() + LIST_TTL_MS, promise});

    // Don't keep a failed request cached.
    promise.catch(() => {
        if (listCache.get(category)?.promise === promise) {
            listCache.delete(category);
        }
    });

    return promise;
}

// ---------- Uploads ----------

// Temporary local storage only while the file is being forwarded to Cloudinary.
const storage = multer.diskStorage({
    destination: (req, file, callback) => callback(null, os.tmpdir()),
    filename: (req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        // Keep only a simple extension; the name itself is random.
        const safeExtension = /^\.[a-z0-9]{1,8}$/.test(extension)
            ? extension
            : "";
        callback(null, `${crypto.randomUUID()}${safeExtension}`);
    },
});

const upload = multer({
    storage,
    limits: {
        files: 50,
        fileSize: 100 * 1024 * 1024,
        fields: 10,
    },

    fileFilter: (req, file, callback) => {
        const type = categories[req.params.category];
        const mime = file.mimetype || "";

        const valid =
            type === "pdf"
                ? mime === "application/pdf"
                : type === "image"
                  ? // SVGs can carry scripts, so only raster images are allowed.
                    mime.startsWith("image/") && mime !== "image/svg+xml"
                  : mime.startsWith("video/");

        if (!valid) {
            return callback(
                new ClientError(`Unsupported file type: ${file.originalname}`),
            );
        }

        callback(null, true);
    },
});

function removeTempFiles(files = []) {
    for (const file of files) {
        fs.unlink(file.path, () => {});
    }
}

// ---------- Routes ----------

// GET: list every saved file in the requested category.
app.get("/api/portfolio/:category", getCategory, async (req, res, next) => {
    try {
        const files = await getFiles(req.params.category);

        // Short browser/CDN cache; the server-side cache is the main one.
        res.set(
            "Cache-Control",
            "public, max-age=60, stale-while-revalidate=300",
        );
        res.json(files);
    } catch (error) {
        next(error);
    }
});

// POST: add new files without removing existing files.
app.post(
    "/api/portfolio/:category",
    getCategory,
    // Check auth before multer, so unauthenticated requests never get to
    // write anything to disk.
    requireAdmin,
    (req, res, next) => {
        upload.array("files", 50)(req, res, (error) => {
            if (error) return next(error);
            next();
        });
    },
    async (req, res, next) => {
        const tempFiles = req.files || [];

        try {
            const {category} = req.params;
            const resourceType = resourceTypeFor(category);

            if (!tempFiles.length) {
                throw new ClientError("No files were uploaded.");
            }

            // Upload a few files at a time instead of strictly one by one.
            const uploaded = await mapWithConcurrency(
                tempFiles,
                4,
                async (file) => {
                    const extension = path
                        .extname(file.originalname)
                        .toLowerCase();
                    const id = crypto.randomUUID();

                    // Raw files keep their extension in the public_id; images/videos don't.
                    const publicId =
                        resourceType === "raw" &&
                        /^\.[a-z0-9]{1,8}$/.test(extension)
                            ? `${id}${extension}`
                            : id;

                    const meta = {
                        originalName: file.originalname.slice(0, 200),
                        title: path
                            .basename(
                                file.originalname,
                                path.extname(file.originalname),
                            )
                            .slice(0, 200),
                        mimeType: file.mimetype,
                    };

                    const result = await cloudinary.uploader.upload(file.path, {
                        resource_type: resourceType,
                        folder: categoryFolder(category),
                        public_id: publicId,
                        use_filename: false,
                        unique_filename: false,
                        overwrite: false,
                        context: meta,
                    });

                    if (!result || !result.public_id) {
                        throw new Error(
                            `Cloudinary upload failed for ${file.originalname}`,
                        );
                    }

                    return toPublicFile({...result, context: {custom: meta}});
                },
            );

            res.status(201).json({files: uploaded});
        } catch (error) {
            next(error);
        } finally {
            listCache.delete(req.params.category);
            removeTempFiles(tempFiles);
        }
    },
);

// DELETE: remove one file (its metadata lives on the Cloudinary asset).
app.delete(
    "/api/portfolio/:category/:filename",
    getCategory,
    requireAdmin,
    async (req, res, next) => {
        try {
            const {category, filename} = req.params;

            if (
                filename !== path.basename(filename) ||
                !/^[\w-]+(?:\.[a-zA-Z0-9]+)?$/.test(filename)
            ) {
                return res.status(400).json({
                    error: "Invalid filename",
                });
            }

            const publicId = `${categoryFolder(category)}/${filename}`;

            const result = await cloudinary.uploader.destroy(publicId, {
                resource_type: resourceTypeFor(category),
                invalidate: true,
            });

            listCache.delete(category);

            if (result.result === "not found") {
                return res.status(404).json({
                    error: "File not found",
                });
            }

            res.json({message: "File deleted", filename});
        } catch (error) {
            next(error);
        }
    },
);

app.use((req, res) => {
    res.status(404).json({error: "Not found"});
});

// Handle upload and server errors. Only messages we wrote ourselves (or from
// multer, which describe the request) go back to the client; anything else,
// such as Cloudinary or filesystem errors, is logged and replaced with a
// generic message so internal details aren't exposed.
app.use((error, req, res, next) => {
    console.error(error.stack || error.message);

    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof ClientError) {
        return res.status(error.status).json({error: error.message});
    }

    if (error instanceof multer.MulterError) {
        const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        return res.status(status).json({error: error.message});
    }

    res.status(500).json({error: "Portfolio request failed"});
});

app.listen(PORT, () => {
    console.log(`Portfolio backend running on port ${PORT}`);
});
