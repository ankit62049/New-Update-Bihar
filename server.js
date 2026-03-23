require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ===== CORS - allow all origins (file:// + localhost) =====
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
app.use(express.static(__dirname));

// ===== MONGODB CONNECTION =====
let dbConnected = false;

mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10000,
})
.then(() => {
    dbConnected = true;
    console.log('✅ MongoDB Connected:', process.env.MONGO_URI.split('@')[1] || 'localhost');
})
.catch(err => {
    console.error('❌ MongoDB Connection Failed:', err.message);
    console.log('⚠️  Server will run but DB operations will fail.');
    console.log('👉 Fix: Set correct MONGO_URI in .env file');
});

// DB health check middleware
function checkDB(req, res, next) {
    if (!dbConnected) {
        return res.status(503).json({
            error: 'Database not connected. Check MONGO_URI in .env',
            hint: 'Use MongoDB Atlas: https://cloud.mongodb.com'
        });
    }
    next();
}

// ===== MODELS =====
const updateSchema = new mongoose.Schema({
    title:    { type: String, required: true },
    category: { type: String, required: true },
    link:     { type: String, default: '#' },
    badge:    { type: String, enum: ['new', 'hot', 'update'], default: 'new' },
    date:     { type: Date, default: Date.now }
});

const Update = mongoose.model('Update', updateSchema);

// ===== AUTH MIDDLEWARE =====
function authMiddleware(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'No token provided' });
    try {
        req.admin = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch (e) {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
}

// ===== STATUS ROUTE =====
app.get('/api/status', (req, res) => {
    res.json({
        server: 'running',
        db: dbConnected ? 'connected' : 'disconnected',
        time: new Date().toISOString()
    });
});

// ===== AUTH ROUTES =====
app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password)
        return res.status(400).json({ error: 'Username and password required' });

    if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
        const token = jwt.sign({ username }, process.env.JWT_SECRET, { expiresIn: '8h' });
        return res.json({ token, username });
    }
    res.status(401).json({ error: 'Invalid credentials' });
});

app.get('/api/admin/verify', authMiddleware, (req, res) => {
    res.json({ valid: true, username: req.admin.username });
});

// ===== PUBLIC ROUTES =====
app.get('/api/updates', checkDB, async (req, res) => {
    try {
        const filter = req.query.category ? { category: req.query.category } : {};
        const data = await Update.find(filter).sort({ date: -1 });
        res.json(data);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.get('/api/updates/:id', checkDB, async (req, res) => {
    try {
        const item = await Update.findById(req.params.id);
        if (!item) return res.status(404).json({ error: 'Not found' });
        res.json(item);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ===== ADMIN PROTECTED ROUTES =====
app.post('/api/updates', authMiddleware, checkDB, async (req, res) => {
    try {
        const { title, category, link, badge } = req.body;
        if (!title || !category)
            return res.status(400).json({ error: 'title and category required' });
        const item = await Update.create({ title, category, link: link || '#', badge: badge || 'new' });
        res.status(201).json(item);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.put('/api/updates/:id', authMiddleware, checkDB, async (req, res) => {
    try {
        const item = await Update.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!item) return res.status(404).json({ error: 'Not found' });
        res.json(item);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.delete('/api/updates/:id', authMiddleware, checkDB, async (req, res) => {
    try {
        const item = await Update.findByIdAndDelete(req.params.id);
        if (!item) return res.status(404).json({ error: 'Not found' });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ===== STATS =====
app.get('/api/stats', authMiddleware, checkDB, async (req, res) => {
    try {
        const total = await Update.countDocuments();
        const byCategory = await Update.aggregate([
            { $group: { _id: '$category', count: { $sum: 1 } } }
        ]);
        const recent = await Update.find().sort({ date: -1 }).limit(5);
        res.json({ total, byCategory, recent });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// ===== START =====
app.listen(PORT, () => {
    console.log('');
    console.log('🚀 ================================');
    console.log(`🌐 Server:   http://localhost:${PORT}`);
    console.log(`📄 Frontend: http://localhost:${PORT}/Updatebihar.html`);
    console.log(`⚙️  Admin:    http://localhost:${PORT}/admin.html`);
    console.log(`🔌 Status:   http://localhost:${PORT}/api/status`);
    console.log('🚀 ================================');
    console.log('');
});
