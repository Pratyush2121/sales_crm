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
import { seedDatabase } from './seed.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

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

// Database Connection Helper
let isDbConnected = false;

const connectDB = async () => {
  if (isDbConnected || mongoose.connection.readyState >= 1) {
    isDbConnected = true;
    return;
  }

  const DEFAULT_ATLAS_URI = 'mongodb+srv://anum32941_db_user:%23%40k_.USiP3VaHLw@cluster0.pegbvhi.mongodb.net/sitemaster_pro?retryWrites=true&w=majority';
  const MONGODB_URI = process.env.MONGODB_URI || DEFAULT_ATLAS_URI;

  try {
    console.log('Attempting fast MongoDB connection to Atlas Database...');
    await mongoose.connect(MONGODB_URI, { 
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      maxPoolSize: 10,
      socketTimeoutMS: 45000,
    });
    isDbConnected = true;
    console.log('✅ Connected successfully to Live MongoDB Atlas Database!');

    const userCount = await User.countDocuments();
    if (userCount === 0) {
      await seedDatabase();
    }
  } catch (err) {
    console.error('❌ Live MongoDB Connection Error:', err.message);
    if (!process.env.VERCEL) {
      console.warn('⚠️ Initializing MongoMemoryServer fallback instance...');
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      const mongoServer = await MongoMemoryServer.create();
      const mongoUri = mongoServer.getUri();
      await mongoose.connect(mongoUri);
      isDbConnected = true;
      console.log('✅ Connected to In-Memory Fallback MongoDB Database:', mongoUri);
      await seedDatabase();
    } else {
      throw err;
    }
  }
};

// Database connection middleware MUST run before API routes
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error('Database connection middleware error:', err.message);
    res.status(500).json({ 
      message: 'Database Connection Error. Please ensure MongoDB Atlas IP Whitelist (0.0.0.0/0) is enabled in Atlas Network Access.', 
      error: err.message 
    });
  }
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

// Start local server if not on Vercel
if (!process.env.VERCEL) {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 SiteMaster Pro Backend Server listening on port ${PORT}`);
    });
  }).catch((err) => {
    console.error('❌ Database Initialization Failed:', err);
  });
}

export default app;

