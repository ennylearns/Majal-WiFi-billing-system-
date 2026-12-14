import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cron from 'node-cron';

import authRoutes from './routes/auth';
import { createAdminRouter } from './routes/admin';
import wireguardService from './services/wireguardService';
import publicRoutes from './routes/public';
import paymentRoutes from './routes/payments';
import billingRoutes from './routes/billing';
import platformRoutes from './routes/platform';

import { errorHandler } from './middleware/errorHandler';
import sessionService from './services/sessionService';
import subscriptionService from './services/subscriptionService';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'development' ? 1000 : 100,
  skip: (req) => {
    return process.env.NODE_ENV === 'development' && req.path.includes('/auth/');
  }
});
app.use(limiter);

app.use(express.json({
  limit: '10mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));

app.use('/api/auth', authRoutes);
app.use(
  '/api/admin',
  createAdminRouter({
    wireguard: wireguardService,
    bachsConfigured: Boolean(process.env.BACHS_API_KEY?.trim()),
  })
);
app.use('/api/public', publicRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/platform', platformRoutes);

app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

app.use(errorHandler);

cron.schedule('*/5 * * * *', () => {
  void sessionService.cleanupExpiredSessions();
});

cron.schedule('0 8 * * *', () => {
  void subscriptionService.runSubscriptionSweep();
});

app.listen(PORT, () => {
  console.log(`🚀 MAJAL ISP Server running on port ${PORT}`);
  console.log(`📱 Environment: ${process.env.NODE_ENV}`);
});

export default app;
