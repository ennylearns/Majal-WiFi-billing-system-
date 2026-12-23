import 'dotenv/config';
import cron from 'node-cron';
import { createApp, createBackendServices } from './app';

const PORT = process.env.PORT || 5000;
const services = createBackendServices();
const app = createApp(services);

cron.schedule('* * * * *', () => {
  void services.sessionService.cleanupExpiredSessions();
});

cron.schedule('0 8 * * *', () => {
  void services.subscriptionService.runSubscriptionSweep();
});

app.listen(PORT, () => {
  console.log(`🚀 MAJAL ISP Server running on port ${PORT}`);
  console.log(`📱 Environment: ${process.env.NODE_ENV}`);
});

export default app;
