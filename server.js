const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

// Security packages
let helmet, xssClean, hpp;
try { helmet = require('helmet'); } catch { helmet = null; }
try { xssClean = require('xss-clean'); } catch { xssClean = null; }
try { hpp = require('hpp'); } catch { hpp = null; }

const { sequelize } = require('./models');
const {
  apiLimiter,
  sanitizeInputs,
  blockSuspiciousInput,
  logAdminAction,
} = require('./middleware/security');

const app = express();
const server = http.createServer(app);

// ─── Allowed Origins ──────────────────────────────────────────────────────────
const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://192.168.0.4:3000',
  process.env.FRONTEND_URL,
].filter(Boolean);

const corsOriginFn = (origin, callback) => {
  if (!origin) return callback(null, true);
  if (allowedOrigins.includes(origin)) return callback(null, true);
  if (/^http:\/\/(192\.168\.|10\.|172\.)/.test(origin)) return callback(null, true);
  callback(new Error(`CORS blocked: ${origin}`));
};

const io = new Server(server, {
  cors: {
    origin: corsOriginFn,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

// ─── Security Middleware ──────────────────────────────────────────────────────

// Helmet — sets secure HTTP headers
if (helmet) {
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false, // disable so React works normally
  }));
}

// CORS
app.use(cors({ origin: corsOriginFn, credentials: true }));

// Body parsing
app.use(express.json({ limit: '10kb' })); // block huge payloads
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// XSS protection — clean user input
if (xssClean) app.use(xssClean());

// HTTP Parameter Pollution prevention
if (hpp) app.use(hpp());

// Custom input sanitizer
app.use(sanitizeInputs);

// Block SQL injection and suspicious patterns
app.use(blockSuspiciousInput);

// General API rate limiting
app.use('/api/', apiLimiter);

// Log all admin actions
app.use(logAdminAction);

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Attach io to every request
app.use((req, res, next) => {
  req.io = io;
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/requests', require('./routes/requests'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/notifications', require('./routes/notifications'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'Stock Requisition API is running', timestamp: new Date() });
});

// ─── Error Handlers ───────────────────────────────────────────────────────────
app.use('*', (req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  // Never expose internal errors in production
  const message = process.env.NODE_ENV === 'production'
    ? 'Something went wrong'
    : err.message || 'Internal Server Error';
  res.status(err.status || 500).json({ success: false, message });
});

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`Socket connected: ${socket.id}`);
  socket.on('join', (userId) => {
    socket.join(`user_${userId}`);
    console.log(`User ${userId} joined room user_${userId}`);
  });
  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connected');

    await sequelize.sync({ alter: true });
    console.log('Database synced');

    const { User } = require('./models');
    const adminExists = await User.findOne({ where: { role: 'admin' } });
    if (!adminExists) {
      await User.create({
        firstName: 'IRENE',
        lastName: 'KALINDA',
        email: 'admin@company.com',
        password: 'Admin@123',
        role: 'admin',
        department: 'Administration',
      });
      console.log('Default admin created: admin@company.com / Admin@123');
    }

    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log(`Security middleware active`);
      console.log(`Socket.IO ready`);
    });
  } catch (error) {
    console.error(' Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
