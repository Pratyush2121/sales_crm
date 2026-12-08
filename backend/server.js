import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import siteRoutes from './routes/siteRoutes.js';
import requestRoutes from './routes/requestRoutes.js';
import activityRoutes from './routes/activityRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import auditLogRoutes from './routes/auditLogRoutes.js';
import siteFinanceRoutes from './routes/siteFinanceRoutes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

const requiredEnvironment = ['MONGODB_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
const missingEnvironment = requiredEnvironment.filter(key => !process.env[key]?.trim());

// Security Middlewares
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Healthcheck & Root Endpoints
app.get('/', (req, res) => {
  res.json({ message: '🚀 SiteMaster Pro Backend API is running live!', status: 'ok', timestamp: new Date() });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'SiteMaster Pro API', timestamp: new Date() });
});

let connecting;

const connectDB = async () => {
  if (missingEnvironment.length) {
    const error = new Error('Required backend environment is missing');
    error.code = 'MISSING_CONFIGURATION';
    throw error;
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    const uri = process.env.MONGODB_URI;
    connecting = mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      maxPoolSize: 10,
    }).finally(() => {
      connecting = undefined;
    });
  }
  await connecting;
};

function logDatabaseFailure(error) {
  if (error.code === 'MISSING_CONFIGURATION') {
    console.error('Missing backend environment variables:', missingEnvironment.join(', '));
    return;
  }
  console.error('MongoDB unavailable:', error.name, error.code ?? '');
}

app.get('/ready', async (req, res) => {
  try {
    await connectDB();
    await mongoose.connection.db.command({ ping: 1 });
    return res.json({ status: 'ready' });
  } catch (error) {
    logDatabaseFailure(error);
    return res.status(503).json({ status: 'unavailable' });
  }
});

app.use(async (req, res, next) => {
  try {
    await connectDB();
  } catch (error) {
    logDatabaseFailure(error);
    return res.status(503).json({ message: 'Database temporarily unavailable' });
  }

  next();
});

// API Routes
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/sites', siteRoutes);
app.use('/requests', requestRoutes);
app.use('/activity', activityRoutes);
app.use('/inventory', inventoryRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/audit-log', auditLogRoutes);
app.use('/site-finance', siteFinanceRoutes);

// Global 404 Handler
app.use((req, res) => {
  res.status(404).json({ message: `Cannot ${req.method} ${req.originalUrl}` });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Backend Error:', err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
    error: process.env.NODE_ENV === 'development' ? err : undefined,
  });
});

// Start the HTTP listener independently of the database so liveness stays available.
if (!process.env.VERCEL) {
  const server = app.listen(PORT, () => {
    console.log('SiteMaster Pro API listening on port ' + PORT);
  });
  server.on('error', error => {
    console.error('HTTP listener could not start:', error.code ?? error.name);
    process.exitCode = 1;
  });
}

export default app;
