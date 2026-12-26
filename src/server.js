require('dotenv').config();
require('dns').setServers(['8.8.8.8']);
const app = require('./app');
const environment = require('./config/environment');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const logger = require('./utils/logger'); const { enforceAbsentForToday, autoCloseLongFlexibleSessions, sendDailyAttendanceSummaries } = require('./controllers/workspaceController');

let server = null;

async function startServer() {
  try {
    await connectDatabase();

    const {runMaintenance}=require('./services/maintenance');
    const tick=()=>runMaintenance().catch(err=>logger.warn('Maintenance failed:',err.name));
    const maintenanceTimer=setInterval(tick,60000);
    maintenanceTimer.unref?.();
    tick();

    server = app.listen(environment.port, () => {
      logger.info(`=======================================================`);
      logger.info(`A&C SOLUTIONS PVT. LTD. — BACKEND SERVER ACTIVE`);
      logger.info(`Server URL: http://localhost:${environment.port}`);
      logger.info(`Environment: ${environment.nodeEnv}`);
      logger.info(`Health check: http://localhost:${environment.port}/api/health`);
      logger.info(`=======================================================`);
    });

    const shutdown = async (signal) => {
      logger.info(`Received ${signal}. Gracefully shutting down...`);
      if (server) {
        clearInterval(maintenanceTimer);
        server.close(async () => {
          logger.info('HTTP server closed.');
          await disconnectDatabase();
          process.exit(0);
        });
      } else {
        await disconnectDatabase();
        process.exit(0);
      }
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    return server;
  } catch (error) {
    logger.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  startServer
};
